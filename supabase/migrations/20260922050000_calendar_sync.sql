-- Calendarios optativos. Sólo el servidor puede decidir qué calendario y qué
-- copias pertenecen a la aplicación. El prototipo no verificaba esos datos.
drop policy if exists calendar_conn_owner on public.calendar_connections;
drop policy if exists external_sync_owner on public.external_event_syncs;
revoke all on public.calendar_connections, public.external_event_syncs from public, anon, authenticated;
grant select (user_id, provider, status) on public.calendar_connections to authenticated;
create policy calendar_status_owner on public.calendar_connections
  for select to authenticated using (user_id = auth.uid() and status <> 'legacy');

-- Conservar el historial anterior aislado: ni jobs atrasados ni nuevas
-- autorizaciones deben poder usar sus identificadores o credenciales.
update public.calendar_connections set status = 'legacy';
update public.outbox_jobs set status = 'done', last_error = 'Contrato obsoleto'
where job_type in ('google_calendar_sync','google_sync_create','google_sync_update','google_sync_delete')
  and status in ('pending','processing');

alter table public.calendar_connections
  drop constraint calendar_connections_user_id_provider_key,
  add column account_id text,
  add column account_email text,
  add column lease_id uuid,
  add column lease_until timestamptz,
  add column cleanup_requested boolean not null default false,
  add column manual_cleanup boolean not null default false,
  add constraint calendar_status check (status = 'legacy' or
    (provider in ('google','microsoft') and account_id is not null and account_email is not null
      and status in ('active','reconnect','disconnecting','disconnected')));
create unique index calendar_current on public.calendar_connections (user_id,provider)
  where status <> 'legacy';

-- Una eliminación en cascada de la fecha nunca debe destruir la referencia remota.
alter table public.external_event_syncs
  drop constraint external_event_syncs_rsvp_id_fkey,
  alter column rsvp_id drop not null,
  add foreign key (rsvp_id) references public.event_rsvps(id) on delete set null,
  add column occurrence_id uuid,
  add column remote_start timestamptz,
  add column external_version text,
  add unique (connection_id, occurrence_id);

create table public.calendar_authorizations (
  state_hash text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null check (provider in ('google','microsoft')),
  verifier text not null,
  account_email text not null,
  occurrence_id uuid,
  expires_at timestamptz not null default now() + interval '10 minutes',
  unique (user_id, provider)
);
create table public.calendar_dismissals (
  user_id uuid primary key references public.profiles(id) on delete cascade
);
alter table public.calendar_authorizations enable row level security;
alter table public.calendar_dismissals enable row level security;
revoke all on public.calendar_authorizations, public.calendar_dismissals from public, anon, authenticated;
grant all on public.calendar_authorizations, public.calendar_dismissals to service_role;

-- Única proyección exportable. Nada de notas, seguidores, enlaces de acceso,
-- contactos, series, grupos ni RSVP anteriores a la confirmación privada.
create view private.calendar_targets as
select r.user_id, r.id as rsvp_id, o.id as occurrence_id, o.starts_at,
  jsonb_build_object(
    'occurrenceId', o.id, 'title', e.title, 'startsAt', o.starts_at,
    'endsAt', o.ends_at, 'timezone', o.timezone, 'allDay', o.all_day,
    'location', case when e.location_mode = 'online' then 'Online'
      else concat_ws(' · ', v.name, nullif(v.address,v.name), v.city,
        case when e.location_mode = 'hybrid' then 'Online' end) end
  ) as content
from public.event_rsvps r
join public.profiles viewer on viewer.id = r.user_id and viewer.deleted_at is null
join public.event_occurrences o on o.id = r.occurrence_id
join public.events e on e.id = o.event_id
join public.profiles p on p.id = e.author_id and p.deleted_at is null
left join public.venues v on v.id = e.venue_id
where r.confirmed_privately and r.status = 'going' and not o.cancelled
  and o.starts_at > now() and e.editorial_status = 'published' and e.deleted_at is null
  and private.can_view_event(e, r.user_id);

-- Las filas con external_event_id nulo son POST reservados: una caída antes
-- de guardar la respuesta obliga a buscar la marca propia, incluso al borrar.
create view private.calendar_deltas as
select c.id as connection_id, s.id as sync_id, s.occurrence_id,
  s.external_event_id, t.content, md5(t.content::text) as version,
  coalesce(s.last_status = 'writing' and s.updated_at > now()-interval '2 minutes',false) as uncertain
from public.calendar_connections c
join public.external_event_syncs s on s.connection_id = c.id
left join private.calendar_targets t on c.status = 'active'
  and t.user_id = c.user_id and t.occurrence_id = s.occurrence_id
where (c.status = 'active' or (c.status = 'disconnecting' and c.cleanup_requested))
  and ((t.content is null and s.remote_start > now())
    or (t.content is not null and (s.external_event_id is null or s.last_status = 'writing'
      or s.last_synced_version is distinct from md5(t.content::text))));

create index calendar_jobs_idx on public.outbox_jobs ((payload->>'connectionId'))
  where job_type = 'calendar_sync' and status in ('pending','processing');

create function private.calendar_queue(p_connection uuid) returns void
language sql security definer set search_path = pg_catalog, public as $$
  insert into public.outbox_jobs (job_type, payload)
  select 'calendar_sync', jsonb_build_object('connectionId', p_connection)
  where not exists (select from public.outbox_jobs where job_type = 'calendar_sync'
    and status = 'pending' and payload->>'connectionId' = p_connection::text);
$$;

create function private.calendar_changed() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  k uuid;
  viewer uuid;
  author uuid;
  evt uuid;
  occ uuid;
  venue uuid;
begin
  if tg_table_name = 'calendar_connections' then
    if new.status in ('active','disconnecting') then perform private.calendar_queue(new.id); end if;
    return null;
  end if;
  if not exists (select from public.calendar_connections where status = 'active') then return null; end if;
  case tg_table_name
    when 'event_rsvps' then
      if not coalesce(new.confirmed_privately,false) and not coalesce(old.confirmed_privately,false)
        then return null; end if;
      viewer := coalesce(new.user_id,old.user_id);
    when 'follows' then viewer := coalesce(new.follower_id,old.follower_id);
    when 'profiles' then author := new.id;
    when 'events' then evt := new.id;
    when 'event_occurrences' then occ := new.id;
    when 'venues' then venue := new.id;
  end case;
  -- Los DELETE en cascada también disparan el trigger de RSVP.
  for k in select c.id from public.calendar_connections c where c.status = 'active'
    and (c.user_id = viewer or c.user_id = author or (viewer is null and exists (
      select from public.event_rsvps r
      join public.event_occurrences o on o.id = r.occurrence_id
      join public.events e on e.id = o.event_id
      where r.user_id = c.user_id and r.confirmed_privately and
        (e.author_id = author or e.id = evt or o.id = occ or e.venue_id = venue)
    )))
  loop perform private.calendar_queue(k); end loop;
  return null;
end $$;

create trigger calendar_connection_change after insert or update of status on public.calendar_connections
  for each row execute function private.calendar_changed();
create trigger calendar_rsvp_change after insert or update or delete on public.event_rsvps
  for each row execute function private.calendar_changed();
create trigger calendar_occurrence_change after update on public.event_occurrences
  for each row execute function private.calendar_changed();
create trigger calendar_event_change after update on public.events
  for each row execute function private.calendar_changed();
create trigger calendar_venue_change after update on public.venues
  for each row execute function private.calendar_changed();
create trigger calendar_follow_change after insert or update or delete on public.follows
  for each row execute function private.calendar_changed();
create trigger calendar_profile_change after update of is_private, deleted_at on public.profiles
  for each row execute function private.calendar_changed();

create function public.calendar_status_for(p_user uuid, p_occurrence uuid default null)
returns jsonb language sql stable security definer set search_path = pg_catalog, public as $$
  select jsonb_build_object(
    'count', (select count(*) from private.calendar_targets where user_id = p_user),
    'eligible', exists (select from private.calendar_targets where user_id = p_user and occurrence_id = p_occurrence),
    'dismissed', exists (select from public.calendar_dismissals where user_id = p_user),
    'connections', coalesce((select jsonb_agg(jsonb_build_object(
      'provider',c.provider, 'email', c.account_email, 'status',c.status,
      'manualCleanup',c.manual_cleanup, 'cleanupRequested',c.cleanup_requested,
      'pending', c.external_calendar_id is null or exists (
        select from private.calendar_deltas d where d.connection_id = c.id
          and (p_occurrence is null or d.occurrence_id = p_occurrence)
      ) or exists (
        select from private.calendar_targets t where t.user_id = c.user_id
          and (p_occurrence is null or t.occurrence_id = p_occurrence)
          and not exists (select from external_event_syncs s where s.connection_id = c.id
            and s.occurrence_id = t.occurrence_id)
      )
    )) from public.calendar_connections c where c.user_id = p_user and c.status <> 'legacy'), '[]'::jsonb)
  );
$$;

-- Nunca reutilizar IDs externos con otra cuenta. Al reconectar, volver a
-- comprobar las copias aunque el contenido local no haya cambiado.
create function public.calendar_connect(p_user uuid, p_provider text, p_account text,
  p_email text, p_tokens text) returns boolean
language plpgsql security definer set search_path = pg_catalog, public as $$
declare k uuid;
begin
  insert into public.calendar_connections as c (user_id,provider,account_id,account_email,encrypted_tokens)
    values (p_user,p_provider,p_account,p_email,p_tokens)
  on conflict (user_id,provider) where status <> 'legacy' do update set encrypted_tokens = excluded.encrypted_tokens,
    account_email = excluded.account_email, lease_id = null, lease_until = null,
    status = case when c.cleanup_requested then 'disconnecting' else 'active' end,
    manual_cleanup = false, updated_at = now()
    where c.account_id = excluded.account_id and c.status <> 'disconnecting'
      and (c.lease_until is null or c.lease_until < now())
  returning id into k;
  if k is null then return false; end if;
  update public.external_event_syncs set last_synced_version = null where connection_id = k;
  insert into public.calendar_dismissals values (p_user) on conflict do nothing;
  return true;
end $$;

-- Un solo escritor por conexión, con vencimiento para sobrevivir reinicios.
create function public.calendar_claim(p_connection uuid, p_lease uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare c public.calendar_connections;
begin
  select * into c from public.calendar_connections where id = p_connection for update;
  if not found or c.status not in ('active','disconnecting') then return null; end if;
  if c.lease_until > now() then raise exception 'Calendar busy'; end if;
  update public.calendar_connections set lease_id = p_lease, lease_until = now()+interval '2 minutes'
    where id = c.id;
  return to_jsonb(c);
end $$;

create function public.calendar_next(p_connection uuid, p_lease uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare c public.calendar_connections;
declare task jsonb;
begin
  update public.calendar_connections set lease_until = now()+interval '2 minutes'
    where id = p_connection and lease_id = p_lease and lease_until > now()
    returning * into c;
  if not found then raise exception 'Calendar lease expired'; end if;
  if c.status = 'active' then
    insert into public.external_event_syncs (connection_id,rsvp_id,occurrence_id,remote_start)
      select c.id,t.rsvp_id,t.occurrence_id,t.starts_at from private.calendar_targets t
      where t.user_id = c.user_id
      on conflict (connection_id,occurrence_id) do nothing;
  end if;
  select to_jsonb(d) into task from private.calendar_deltas d where d.connection_id = c.id
    order by d.content is null desc, d.sync_id limit 1;
  return task;
end $$;

-- Revalidar entre el GET remoto y la escritura. Si el POST/PATCH/DELETE
-- llegó pero no volvió la respuesta, no confiar en la versión local previa.
create function public.calendar_prepare(p_connection uuid, p_lease uuid, p_sync uuid, p_version text)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform from public.calendar_connections where id = p_connection and lease_id = p_lease
    and lease_until > now() for update;
  if not found then raise exception 'Calendar lease expired'; end if;
  update public.external_event_syncs s set last_status = 'writing', updated_at = now()
  where s.id = p_sync and s.connection_id = p_connection and exists (
    select from private.calendar_deltas d where d.sync_id = p_sync
      and d.version is not distinct from p_version
  );
  return found;
end $$;

create function public.calendar_record(p_connection uuid, p_lease uuid, p_sync uuid,
  p_external text, p_etag text, p_version text, p_start timestamptz)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform from public.calendar_connections where id = p_connection and lease_id = p_lease
    and lease_until > now() for update;
  if not found then raise exception 'Calendar lease expired'; end if;
  if p_external is null then
    delete from public.external_event_syncs where connection_id = p_connection and id = p_sync;
  else
    update public.external_event_syncs set external_event_id = p_external, external_version = p_etag,
      last_synced_version = p_version, last_status = 'synced', remote_start = p_start, updated_at = now()
      where connection_id = p_connection and id = p_sync;
  end if;
end $$;

create function public.calendar_recover() returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare k uuid;
begin
  delete from public.calendar_authorizations where expires_at < now();
  update public.outbox_jobs set status = 'failed', last_error = 'Worker interrumpido'
    where job_type = 'calendar_sync' and status = 'processing' and updated_at < now()-interval '10 minutes';
  for k in select c.id from public.calendar_connections c
    where c.status in ('active','disconnecting') and (c.lease_until is null or c.lease_until < now())
    and not exists (select from public.outbox_jobs j where j.job_type = 'calendar_sync'
      and j.payload->>'connectionId' = c.id::text and j.status in ('processing','pending'))
    and (c.updated_at < now()-interval '15 minutes' or c.status = 'disconnecting')
  loop perform private.calendar_queue(k); end loop;
end $$;

do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace in ('private'::regnamespace,'public'::regnamespace)
    and proname in ('calendar_queue','calendar_changed','calendar_status_for','calendar_connect',
      'calendar_claim','calendar_next','calendar_prepare','calendar_record','calendar_recover')
  loop
    execute format('revoke all on function %s from public, anon, authenticated',f);
    execute format('grant execute on function %s to service_role',f);
  end loop;
end $$;
