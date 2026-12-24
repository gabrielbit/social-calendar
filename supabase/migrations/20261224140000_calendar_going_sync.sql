-- La conexión al calendario y el alta automática de «Voy» son decisiones distintas.
-- Las conexiones ya activas conservan el alta, que era el comportamiento anterior.
alter table public.calendar_connections
  add column if not exists sync_going boolean not null default true;
alter table public.calendar_authorizations
  add column if not exists sync_going boolean not null default true;

grant select (user_id, provider, status, sync_going) on public.calendar_connections to authenticated;

create or replace view private.calendar_deltas as
select c.id as connection_id, s.id as sync_id, s.occurrence_id,
  s.external_event_id, t.content, md5(t.content::text) as version,
  coalesce(s.last_status = 'writing' and s.updated_at > now()-interval '2 minutes',false) as uncertain
from public.calendar_connections c
join public.external_event_syncs s on s.connection_id = c.id
left join private.calendar_targets t on c.status = 'active' and c.sync_going
  and t.user_id = c.user_id and t.occurrence_id = s.occurrence_id
where (c.status = 'active' or (c.status = 'disconnecting' and c.cleanup_requested))
  and ((t.content is null and s.remote_start > now())
    or (t.content is not null and (s.external_event_id is null or s.last_status = 'writing'
      or s.last_synced_version is distinct from md5(t.content::text))));

create or replace function private.calendar_changed() returns trigger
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
    -- El trigger también corre al cambiar sync_going. Una conexión activa
    -- vuelve a reconciliar: da de alta los «Voy» o retira las copias futuras.
    if new.status in ('active','disconnecting') then
      perform private.calendar_queue(new.id);
    end if;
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

drop trigger if exists calendar_connection_change on public.calendar_connections;
create trigger calendar_connection_change
  after insert or update of status, sync_going on public.calendar_connections
  for each row execute function private.calendar_changed();

create or replace function public.calendar_status_for(p_user uuid, p_occurrence uuid default null)
returns jsonb language sql stable security definer set search_path = pg_catalog, public as $$
  select jsonb_build_object(
    'count', (select count(*) from private.calendar_targets where user_id = p_user),
    'eligible', exists (select from private.calendar_targets where user_id = p_user and occurrence_id = p_occurrence),
    'dismissed', exists (select from public.calendar_dismissals where user_id = p_user),
    'connections', coalesce((select jsonb_agg(jsonb_build_object(
      'provider',c.provider, 'email', c.account_email, 'status',c.status,
      'syncGoing', c.sync_going,
      'manualCleanup',c.manual_cleanup, 'cleanupRequested',c.cleanup_requested,
      'pending', exists (
        select from private.calendar_deltas d where d.connection_id = c.id
          and (p_occurrence is null or d.occurrence_id = p_occurrence)
      ) or (c.sync_going and (
        c.external_calendar_id is null or exists (
          select from private.calendar_targets t where t.user_id = c.user_id
            and (p_occurrence is null or t.occurrence_id = p_occurrence)
            and not exists (select from external_event_syncs s where s.connection_id = c.id
              and s.occurrence_id = t.occurrence_id)
        )
      ))
    )) from public.calendar_connections c where c.user_id = p_user and c.status <> 'legacy'), '[]'::jsonb)
  );
$$;

drop function if exists public.calendar_connect(uuid, text, text, text, text);
create function public.calendar_connect(p_user uuid, p_provider text, p_account text,
  p_email text, p_tokens text, p_sync_going boolean default true) returns boolean
language plpgsql security definer set search_path = pg_catalog, public as $$
declare k uuid;
begin
  insert into public.calendar_connections as c (
      user_id,provider,account_id,account_email,encrypted_tokens,sync_going)
    values (p_user,p_provider,p_account,p_email,p_tokens,coalesce(p_sync_going,true))
  on conflict (user_id,provider) where status <> 'legacy' do update set encrypted_tokens = excluded.encrypted_tokens,
    account_email = excluded.account_email, lease_id = null, lease_until = null,
    status = case when c.cleanup_requested then 'disconnecting' else 'active' end,
    sync_going = case when c.cleanup_requested then c.sync_going else excluded.sync_going end,
    manual_cleanup = false, updated_at = now()
    where c.account_id = excluded.account_id and c.status <> 'disconnecting'
      and (c.lease_until is null or c.lease_until < now())
  returning id into k;
  if k is null then return false; end if;
  update public.external_event_syncs set last_synced_version = null where connection_id = k;
  insert into public.calendar_dismissals values (p_user) on conflict do nothing;
  return true;
end $$;

create or replace function public.calendar_next(p_connection uuid, p_lease uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare c public.calendar_connections;
declare task jsonb;
begin
  update public.calendar_connections set lease_until = now()+interval '2 minutes'
    where id = p_connection and lease_id = p_lease and lease_until > now()
    returning * into c;
  if not found then raise exception 'Calendar lease expired'; end if;
  if c.status = 'active' and c.sync_going then
    insert into public.external_event_syncs (connection_id,rsvp_id,occurrence_id,remote_start)
      select c.id,t.rsvp_id,t.occurrence_id,t.starts_at from private.calendar_targets t
      where t.user_id = c.user_id
      on conflict (connection_id,occurrence_id) do nothing;
  end if;
  select to_jsonb(d) into task from private.calendar_deltas d where d.connection_id = c.id
    order by d.content is null desc, d.sync_id limit 1;
  return task;
end $$;

revoke all on function public.calendar_connect(uuid, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.calendar_connect(uuid, text, text, text, text, boolean) to service_role;
