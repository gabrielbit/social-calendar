-- Los perfiles existentes conservan su audiencia y sus seguidores aceptados.
alter table public.profiles add column is_private boolean not null default false;
grant select (is_private) on public.profiles to anon, authenticated;

create table public.follow_requests (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create index follow_requests_incoming on public.follow_requests (following_id, created_at desc);
create index follows_incoming on public.follows (following_id, created_at desc);
alter table public.follow_requests enable row level security;
drop policy follows_select on public.follows;
drop policy follows_write on public.follows;
create policy follows_participants on public.follows for select to authenticated
  using (auth.uid() in (follower_id, following_id));
create policy requests_participants on public.follow_requests for select to authenticated
  using (auth.uid() in (follower_id, following_id));
revoke all on public.follows, public.follow_requests from public, anon, authenticated;
-- Los joins del muro anónimo deben devolver cero filas, no un error de permisos.
grant select on public.follows to anon;
grant select on public.follows, public.follow_requests to authenticated;
grant all on public.follows, public.follow_requests to service_role;

-- El actor lo identifica la API. Serializar por destino también ordena cambios
-- de privacidad, cancelaciones, aceptaciones y bajas concurrentes.
create function public.change_follow(p_actor uuid, p_other uuid, p_action text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  sender uuid := p_actor;
  target uuid := p_other;
  locked boolean;
begin
  if p_actor = p_other or p_action is null or
     p_action not in ('follow', 'unfollow', 'accept', 'reject', 'remove') then
    raise exception 'Acción de seguimiento inválida';
  end if;
  if p_action in ('accept', 'reject', 'remove') then
    sender := p_other;
    target := p_actor;
  end if;
  select p.is_private into locked from public.profiles p
    where p.id = target and p.deleted_at is null for no key update;
  if not found or not exists (
    select from public.profiles where id = sender and deleted_at is null
  ) then
    raise exception 'Profile not found';
  end if;

  if p_action = 'follow' then
    if exists (select from public.follows where follower_id = sender and following_id = target) then
      return 'following';
    end if;
    if locked then
      insert into public.follow_requests (follower_id, following_id)
        values (sender, target) on conflict do nothing;
      return 'pending';
    end if;
  end if;

  if p_action <> 'remove' then
    delete from public.follow_requests where follower_id = sender and following_id = target;
    if p_action = 'accept' and not found then
      if exists (select from public.follows where follower_id = sender and following_id = target) then
        return 'following';
      end if;
      raise exception 'Request not found';
    end if;
  end if;
  if p_action in ('accept', 'follow') then
    insert into public.follows (follower_id, following_id)
      values (sender, target) on conflict do nothing;
    return 'following';
  end if;
  if p_action in ('unfollow', 'remove') then
    delete from public.follows where follower_id = sender and following_id = target;
  end if;
  return 'none';
end;
$$;
revoke all on function public.change_follow(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.change_follow(uuid, uuid, text) to service_role;

-- La variante con un lector explícito queda encapsulada: ningún cliente puede
-- usarla para consultar si otras dos personas se siguen.
create function private.can_read_profile_as(p_id uuid, p_viewer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.profiles p where p.id = p_id and p.deleted_at is null
      and (not p.is_private or p.id = p_viewer or exists (
        select from public.follows f where f.following_id = p.id and f.follower_id = p_viewer
      ))
  );
$$;
revoke all on function private.can_read_profile_as(uuid, uuid) from public, anon, authenticated;

create function public.can_read_profile(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_read_profile_as(p_id, auth.uid());
$$;
revoke all on function public.can_read_profile(uuid) from public;
grant execute on function public.can_read_profile(uuid) to anon, authenticated, service_role;

drop policy profiles_select_public on public.profiles;
create policy profiles_select_audience on public.profiles for select
  using (deleted_at is null and public.can_read_profile(id));

-- Vista de identidad: atraviesa RLS únicamente para devolver las columnas
-- básicas. La barrera impide adelantar filtros del cliente al enmascarado.
create or replace view public.profiles_public
with (security_invoker = false, security_barrier = true) as
select
  id, slug, display_name, profile_type,
  case when readable then bio end as bio,
  avatar_url,
  case when readable then cover_url end as cover_url,
  case when readable then public_location end as public_location,
  case when readable then links else '[]'::jsonb end as links,
  case when readable then default_event_visibility end as default_event_visibility,
  case when readable and birthday_visibility = 'public' then birthday_month end as birthday_month,
  case when readable and birthday_visibility = 'public' then birthday_day end as birthday_day,
  case when readable then birthday_visibility end as birthday_visibility,
  case when readable and allow_contact then instagram_handle end as instagram_handle,
  case when readable and allow_contact then whatsapp_phone end as whatsapp_phone,
  case when readable and allow_contact then contact_email end as contact_email,
  readable and allow_contact as allow_contact,
  case when readable then created_at end as created_at,
  is_private
from public.profiles p
cross join lateral (select not p.is_private or public.can_read_profile(p.id) as readable) access
where deleted_at is null;
revoke all on public.profiles_public from public, anon, authenticated, service_role;
grant select on public.profiles_public to anon, authenticated, service_role;

drop policy agendas_select on public.agendas;
create policy agendas_select on public.agendas for select using (public.can_read_profile(owner_id));
drop policy events_select on public.events;
create policy events_select on public.events for select using (
  deleted_at is null and public.can_read_profile(author_id)
  and editorial_status = 'published' and visibility in ('shared', 'public')
);
-- events_write_own permite al autor sus borradores y eventos personales.
-- Las ocurrencias ya consultan events bajo RLS; también las etiquetas y sedes.
drop policy event_tags_select on public.event_tags;
create policy event_tags_select on public.event_tags for select using (
  exists (select from public.events e where e.id = event_id)
);
drop policy venues_select on public.venues;
create index events_venue_idx on public.events(venue_id) where venue_id is not null;
create policy venues_select on public.venues for select using (
  created_by = auth.uid() or exists (
    select from public.events e where e.venue_id = venues.id
      and (venues.created_by is null or venues.created_by = e.author_id)
  )
);

-- La curación antigua nunca redistribuye una ficha de origen privado,
-- ni siquiera si el visitante sigue tanto al autor como a la agenda.
drop policy sources_select on public.agenda_sources;
drop policy pins_select on public.agenda_event_pins;
create policy sources_select on public.agenda_sources for select using (
  enabled and exists (select from public.agendas a where a.id = agenda_id)
);
create policy pins_select on public.agenda_event_pins for select using (
  pin_type = 'include' and exists (select from public.agendas a where a.id = agenda_id)
);
create policy sources_public_origin on public.agenda_sources as restrictive for all using (
  source_profile_id is null or exists (
    select from public.profiles p where p.id = source_profile_id and not p.is_private
  )
);
create policy pins_public_origin on public.agenda_event_pins as restrictive for all using (
  exists (
    select from public.events e join public.profiles p on p.id = e.author_id
    where e.id = event_id and e.deleted_at is null and not p.is_private
      and e.visibility = 'public' and e.editorial_status = 'published' and not e.linked_birthday
  )
);

-- Sólo la API autenticada con service_role puede aportar p_viewer. Para el
-- resto ni un UUID ajeno ni un NULL sustituyen al lector de la sesión.
create or replace function private.can_view_event(p_event public.events, viewer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_event.deleted_at is null
    and private.can_read_profile_as(p_event.author_id, viewer)
    and (p_event.author_id = viewer or
      (p_event.editorial_status = 'published' and p_event.visibility in ('shared','public')));
$$;
revoke all on function private.can_view_event(public.events, uuid) from public, anon, authenticated;

create or replace function public.agenda_occurrences(
  p_agenda_id uuid, p_from timestamptz, p_to timestamptz, p_viewer uuid default auth.uid()
)
returns table (
  occurrence_id uuid, event_id uuid, starts_at timestamptz, ends_at timestamptz,
  all_day boolean, timezone text, title text, cover_image_url text, visibility public.event_visibility,
  original_promoter_id uuid, original_promoter_slug text, original_promoter_name text,
  host_agenda_id uuid, inclusion_reason text
)
language sql stable security definer set search_path = '' as $$
  with viewer as (
    select case when current_setting('role', true) = 'service_role' then p_viewer else auth.uid() end as id
  ), agenda as (
    select a.id, a.owner_id, v.id as viewer_id
    from public.agendas a cross join viewer v
    where a.id = p_agenda_id and private.can_read_profile_as(a.owner_id, v.id)
  )
  select o.id, e.id, o.starts_at, o.ends_at, o.all_day, o.timezone,
    e.title, e.cover_image_url, e.visibility, p.id, p.slug, p.display_name, a.id,
    case when e.agenda_id = a.id then 'own' when pin.id is not null then 'pin' else 'source' end
  from agenda a
  join public.event_occurrences o on not o.cancelled and o.starts_at < p_to and o.ends_at > p_from
  join public.events e on e.id = o.event_id
  join public.profiles p on p.id = e.author_id
  left join public.agenda_event_pins pin on pin.agenda_id = a.id and pin.event_id = e.id
  where private.can_view_event(e, a.viewer_id)
    and pin.pin_type is distinct from 'exclude'
    and (
      (e.agenda_id = a.id and e.author_id = a.owner_id)
      or (
        not p.is_private and e.visibility = 'public' and e.editorial_status = 'published'
        and not e.linked_birthday
        and not exists (
          select from public.author_aggregation_blocks b
          where b.author_id = p.id and b.blocked_profile_id = a.owner_id
        )
        and (pin.pin_type = 'include' or exists (
          select from public.agenda_sources s
          where s.agenda_id = a.id and s.source_profile_id = p.id and s.enabled
            and (s.mode = 'all_public' or exists (
              select from public.event_tags et join public.tags t on t.id = et.tag_id
              where et.event_id = e.id and t.slug = any (s.tag_slugs)
            ))
        ))
      )
    )
  order by o.starts_at, o.id;
$$;
revoke all on function public.agenda_occurrences(uuid, timestamptz, timestamptz, uuid) from public;
grant execute on function public.agenda_occurrences(uuid, timestamptz, timestamptz, uuid)
  to anon, authenticated, service_role;

-- Aplicar todos los filtros, incluida la audiencia (RLS), antes del límite.
create function public.search_people(p_query text)
returns table (id uuid, slug text, display_name text, is_private boolean)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.slug, p.display_name, p.is_private
  from public.profiles_public p
  where p_query <> '' and (
    strpos(lower(p.display_name), lower(p_query)) > 0 or strpos(p.slug, lower(p_query)) > 0
  )
  order by (p.slug = lower(p_query)) desc, p.display_name, p.slug limit 12;
$$;

create function public.search_plans(
  p_query text, p_from timestamptz, p_to timestamptz, p_zone text, p_tag text
)
returns table (
  occurrence_id uuid, title text, starts_at timestamptz, ends_at timestamptz,
  all_day boolean, timezone text, cover_image_url text, author_slug text,
  author_name text, zone text, tag_slugs text[]
)
language sql stable security invoker set search_path = '' as $$
  select o.id, e.title, o.starts_at, o.ends_at, o.all_day, o.timezone,
    e.cover_image_url, p.slug, p.display_name, v.zone, tags.slugs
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
    and (p_query = '' or strpos(lower(e.title), lower(p_query)) > 0)
    and (p_zone = '' or strpos(lower(v.zone), lower(p_zone)) > 0)
    and (p_tag = '' or p_tag = any(tags.slugs))
  order by o.starts_at, o.id limit 40;
$$;
revoke all on function public.search_people(text),
  public.search_plans(text,timestamptz,timestamptz,text,text) from public;
grant execute on function public.search_people(text),
  public.search_plans(text,timestamptz,timestamptz,text,text) to anon, authenticated;

-- RLS no interviene en /object/public: cerrar también el bucket. Una URL
-- puesta por otro autor no concede acceso a la carpeta del propietario.
update storage.buckets set public = false where id = 'media';
drop policy "media_public_read" on storage.objects;
create policy media_audience_read on storage.objects for select using (
  bucket_id = 'media' and (
    (storage.foldername(name))[1] = auth.uid()::text or exists (
      select from public.events e
      where e.author_id::text = (storage.foldername(objects.name))[1]
        and exists (
          select from unnest(array_prepend(e.cover_image_url, e.gallery_urls)) as images(url)
          where split_part(images.url, '/storage/v1/object/public/media/', 2) = objects.name
        )
    ) or exists (
      select from public.profiles_public p
      where p.id::text = (storage.foldername(objects.name))[1] and (
        split_part(p.avatar_url, '/storage/v1/object/public/media/', 2) = objects.name
        or split_part(p.cover_url, '/storage/v1/object/public/media/', 2) = objects.name
      )
    )
  )
);
