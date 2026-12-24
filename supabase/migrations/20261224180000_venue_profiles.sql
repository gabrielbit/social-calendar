-- Perfil completo de los lugares, reclamo con aprobación de un admin y permisos
-- según el dueño vigente.

alter table public.venues
  add column if not exists venue_type text,
  add column if not exists instagram_handle text,
  add column if not exists whatsapp_phone text,
  add column if not exists contact_email text,
  add column if not exists verified_at timestamptz;

alter table public.venues
  add constraint venues_type_format check (venue_type is null or venue_type ~ '^[a-z]+(?:-[a-z]+)*$'),
  add constraint venues_instagram_format check (
    instagram_handle is null or instagram_handle ~ '^[A-Za-z0-9._]{1,30}$'
  ),
  add constraint venues_whatsapp_format check (whatsapp_phone is null or whatsapp_phone ~ '^[0-9]{8,15}$'),
  add constraint venues_email_length check (contact_email is null or char_length(contact_email) <= 200);

-- ---------------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------------

-- Las altas y ediciones pasan por la API. Con escritura directa, el dueño podría
-- marcarse como verificado y quien cargó el lugar seguiría editándolo después de
-- que el lugar real lo reclame.
drop policy if exists venues_insert on public.venues;
drop policy if exists venues_update on public.venues;
revoke insert, update, delete, truncate on public.venues from public, anon, authenticated;

-- Una dirección se ve en los eventos visibles de quien la cargó o de su dueño
-- vigente. Lo segundo cubre los eventos del catálogo, que cambian de autor.
drop policy if exists venues_select on public.venues;
create policy venues_select on public.venues for select using (
  kind = 'place'
  or created_by = auth.uid()
  or owner_id = auth.uid()
  or exists (
    select from public.events e where e.venue_id = venues.id
      and (venues.created_by is null or venues.created_by = e.author_id or venues.owner_id = e.author_id)
  )
);

drop policy if exists venue_follows_select on public.venue_follows;
create policy venue_follows_select on public.venue_follows for select to authenticated
  using (
    follower_id = auth.uid()
    or exists (
      select from public.venues v
      where v.id = venue_id and coalesce(v.owner_id, v.created_by) = auth.uid()
    )
  );

-- El total es público; quiénes siguen al lugar solo lo ve el dueño.
create or replace function public.venue_followers_count(p_venue_id uuid)
returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from public.venue_follows f
  join public.venues v on v.id = f.venue_id and v.kind = 'place'
  where f.venue_id = p_venue_id;
$$;
revoke all on function public.venue_followers_count(uuid) from public;
grant execute on function public.venue_followers_count(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Catálogo: la dirección acompaña al evento cuando cambia de autor
-- ---------------------------------------------------------------------------

create or replace function public.reassign_catalog_events(p_from_slug text, p_publisher_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  source_id uuid;
  target_agenda uuid;
  moved integer := 0;
  row record;
  new_slug text;
begin
  select id into source_id
  from public.profiles
  where slug = p_from_slug and deleted_at is null;
  if source_id is null or source_id = p_publisher_id then
    return 0;
  end if;

  select id into target_agenda
  from public.agendas
  where owner_id = p_publisher_id and is_primary
  limit 1;
  if target_agenda is null then
    raise exception 'El publicador no tiene agenda';
  end if;

  for row in
    select id, slug, venue_id
    from public.events
    where author_id = source_id
      and deleted_at is null
      and visibility = 'public'
      and linked_birthday = false
  loop
    new_slug := row.slug;
    if exists (
      select 1 from public.events
      where agenda_id = target_agenda and slug = new_slug and id <> row.id
    ) then
      new_slug := left(row.slug, 50) || '-' || substr(row.id::text, 1, 8);
    end if;

    update public.events set
      author_id = p_publisher_id,
      agenda_id = target_agenda,
      slug = new_slug,
      allow_contact = false,
      contact_type = null,
      contact_value = null,
      contact_instagram = null,
      contact_whatsapp = null,
      contact_email = null,
      updated_at = now()
    where id = row.id;

    update public.venues set owner_id = p_publisher_id, updated_at = now()
    where id = row.venue_id and kind = 'address'
      and created_by = source_id and owner_id is distinct from p_publisher_id;
    moved := moved + 1;
  end loop;

  return moved;
end;
$$;
revoke all on function public.reassign_catalog_events(text, uuid) from public, anon, authenticated;
grant execute on function public.reassign_catalog_events(text, uuid) to service_role;

-- Corrige lo que ya se haya reasignado antes de esta migración.
update public.venues v set owner_id = e.author_id, updated_at = now()
from public.events e, public.app_settings s
where s.key = 'platform_publisher_id'
  and e.author_id::text = s.value #>> '{}'
  and e.venue_id = v.id and e.visibility = 'public' and e.deleted_at is null
  and v.kind = 'address' and v.owner_id is distinct from e.author_id;

-- ---------------------------------------------------------------------------
-- Reclamos
-- ---------------------------------------------------------------------------

create table if not exists public.venue_claims (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete cascade,
  claimant_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (char_length(role) between 1 and 80),
  contact text not null check (char_length(contact) between 1 and 200),
  message text check (message is null or char_length(message) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null
);
create unique index if not exists venue_claims_pending_idx
  on public.venue_claims (venue_id, claimant_id) where status = 'pending';
create index if not exists venue_claims_queue_idx
  on public.venue_claims (created_at) where status = 'pending';

-- El contacto del reclamo es un dato personal: solo lo leen la API y el admin.
alter table public.venue_claims enable row level security;
revoke all on public.venue_claims from public, anon, authenticated;
grant all on public.venue_claims to service_role;

create or replace function public.resolve_venue_claim(
  p_claim_id uuid, p_admin_id uuid, p_approve boolean, p_note text default null
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  claim public.venue_claims;
begin
  select * into claim from public.venue_claims where id = p_claim_id;
  if claim.id is null then
    raise exception 'Pedido no encontrado' using errcode = 'P0002';
  end if;
  -- Serializa las decisiones sobre un mismo lugar.
  perform from public.venues where id = claim.venue_id for update;
  select * into claim from public.venue_claims where id = p_claim_id for update;
  if claim.status <> 'pending' then
    raise exception 'Ese pedido ya está resuelto' using errcode = '55000';
  end if;

  update public.venue_claims set
    status = case when p_approve then 'approved' else 'rejected' end,
    resolution_note = nullif(btrim(p_note), ''), resolved_at = now(), resolved_by = p_admin_id
  where id = claim.id;

  if p_approve then
    update public.venues set owner_id = claim.claimant_id, verified_at = now(), updated_at = now()
    where id = claim.venue_id;
    update public.venue_claims set
      status = 'rejected', resolution_note = 'Se aprobó otro pedido para este lugar.',
      resolved_at = now(), resolved_by = p_admin_id
    where venue_id = claim.venue_id and status = 'pending';
    delete from public.venue_follows
    where venue_id = claim.venue_id and follower_id = claim.claimant_id;
  end if;
  return claim.venue_id;
end;
$$;
revoke all on function public.resolve_venue_claim(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.resolve_venue_claim(uuid, uuid, boolean, text) to service_role;

-- Une una ficha repetida con la que queda: mueve fechas, seguidores y fuentes.
create or replace function public.merge_venues(p_from uuid, p_into uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  source public.venues;
  target public.venues;
  moved integer;
begin
  if p_from = p_into then
    raise exception 'Elegí dos lugares distintos' using errcode = '22023';
  end if;
  perform from public.venues where id in (p_from, p_into) order by id for update;
  select * into source from public.venues where id = p_from;
  select * into target from public.venues where id = p_into;
  if source.id is null or target.id is null then
    raise exception 'Lugar no encontrado' using errcode = 'P0002';
  end if;
  if target.kind <> 'place' then
    raise exception 'El lugar que queda tiene que ser público' using errcode = '22023';
  end if;
  if source.verified_at is not null then
    raise exception 'No se puede unir un lugar verificado dentro de otro' using errcode = '22023';
  end if;

  update public.events set venue_id = p_into, updated_at = now() where venue_id = p_from;
  get diagnostics moved = row_count;
  insert into public.venue_follows (follower_id, venue_id, created_at)
    select follower_id, p_into, created_at from public.venue_follows
    where venue_id = p_from and follower_id is distinct from coalesce(target.owner_id, target.created_by)
    on conflict do nothing;
  insert into public.catalog_sources (venue_id, kind, url, enabled)
    select p_into, kind, url, enabled from public.catalog_sources where venue_id = p_from
    on conflict do nothing;
  update public.catalog_reviews set venue_id = p_into where venue_id = p_from;

  delete from public.venues where id = p_from;
  update public.venues set
    address = coalesce(target.address, source.address),
    city = coalesce(target.city, source.city),
    zone = coalesce(target.zone, source.zone),
    location = coalesce(target.location, source.location),
    google_place_id = coalesce(target.google_place_id, source.google_place_id),
    updated_at = now()
  where id = p_into;
  return moved;
end;
$$;
revoke all on function public.merge_venues(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_venues(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Lecturas: dirección para «Cómo llegar» y lugar en la búsqueda
-- ---------------------------------------------------------------------------

create or replace view public.social_dates with (security_invoker=true) as
select
  o.id as occurrence_id, o.event_id, o.starts_at, o.ends_at, o.all_day, o.timezone,
  e.title, coalesce(e.cover_image_url, v.avatar_url) as cover_image_url,
  e.author_id, p.slug as author_slug, p.display_name as author_name,
  e.visibility='public' and not p.is_private as distributable,
  case when e.location_mode='online' then 'Online' else v.name end as venue_name,
  v.zone, v.city,
  greatest(e.published_at, o.created_at) as published_at,
  greatest(e.published_at, o.created_at, posts.last_shared) as activity_at,
  coalesce(posts.items, '[]'::jsonb) as reposts,
  coalesce(posts.users, '{}'::uuid[]) as reposted_by,
  e.is_free, e.price_label, e.site_url, e.rrule,
  v.id as venue_id, v.slug as venue_slug,
  v.address as venue_address, v.google_place_id as venue_google_place_id
from public.event_occurrences o
join public.events e on e.id=o.event_id
join public.profiles p on p.id=e.author_id
left join public.venues v on v.id=e.venue_id
left join lateral (
  select max(r.shared_at) as last_shared, array_agg(r.user_id) as users,
    jsonb_agg(jsonb_build_object('id',s.id,'name',s.display_name,'slug',s.slug,
      'shared_at',r.shared_at,'note',r.note) order by r.shared_at desc,r.user_id) as items
  from public.plan_reposts r join public.profiles s on s.id=r.user_id
  where r.occurrence_id=o.id
) posts on true
where not o.cancelled and e.editorial_status='published' and e.deleted_at is null
  and e.visibility in ('shared','public') and not e.linked_birthday;
grant select on public.social_dates to anon, authenticated;

drop function if exists public.search_plans(text, timestamptz, timestamptz, text, text);
create function public.search_plans(
  p_query text, p_from timestamptz, p_to timestamptz, p_zone text, p_tag text
)
returns table (
  occurrence_id uuid, title text, starts_at timestamptz, ends_at timestamptz,
  all_day boolean, timezone text, cover_image_url text, author_slug text,
  author_name text, zone text, tag_slugs text[], venue_name text, venue_slug text
)
language sql stable security invoker set search_path = '' as $$
  select o.id, e.title, o.starts_at, o.ends_at, o.all_day, o.timezone,
    coalesce(e.cover_image_url, v.avatar_url), p.slug, p.display_name, v.zone, tags.slugs,
    case when e.location_mode = 'online' then 'Online' else v.name end,
    case when e.location_mode = 'online' then null else v.slug end
  from public.event_occurrences o
  join public.events e on e.id = o.event_id
  join public.profiles p on p.id = e.author_id
  left join public.venues v on v.id = e.venue_id
  cross join lateral (
    select array(
      select t.slug from public.event_tags et join public.tags t on t.id = et.tag_id
      where et.event_id = e.id order by t.slug
    ) as slugs
  ) tags
  where not o.cancelled and o.ends_at > p_from and o.starts_at <= p_to
    and p.deleted_at is null and (not p.is_private or public.can_read_profile(p.id))
    and e.deleted_at is null and e.editorial_status = 'published' and e.visibility in ('shared','public')
    and (
      p_query = '' or strpos(lower(e.title), lower(p_query)) > 0
      or strpos(lower(v.name), lower(p_query)) > 0
    )
    and (p_zone = '' or strpos(lower(v.zone), lower(p_zone)) > 0)
    and (p_tag = '' or p_tag = any(tags.slugs))
  order by o.starts_at, o.id limit 40;
$$;
revoke all on function public.search_plans(text, timestamptz, timestamptz, text, text) from public;
grant execute on function public.search_plans(text, timestamptz, timestamptz, text, text)
  to anon, authenticated, service_role;

create or replace function public.search_places(p_query text, p_zone text default '')
returns table (
  id uuid, slug text, name text, venue_type text, address text, zone text, city text,
  avatar_url text, verified boolean
)
language sql stable security invoker set search_path = '' as $$
  select v.id, v.slug, v.name, v.venue_type, v.address, v.zone, v.city, v.avatar_url,
    v.verified_at is not null and v.owner_id is not null
  from public.venues v
  where v.kind = 'place' and (p_query <> '' or p_zone <> '')
    and (
      p_query = '' or strpos(lower(v.name), lower(p_query)) > 0
      or strpos(v.slug, lower(p_query)) > 0 or strpos(lower(v.address), lower(p_query)) > 0
    )
    and (p_zone = '' or strpos(lower(v.zone), lower(p_zone)) > 0)
  order by (v.slug = lower(p_query)) desc, v.name, v.slug limit 12;
$$;
revoke all on function public.search_places(text, text) from public;
grant execute on function public.search_places(text, text) to anon, authenticated, service_role;
