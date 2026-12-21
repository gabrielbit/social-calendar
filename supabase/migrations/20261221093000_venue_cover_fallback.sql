-- Si el evento no tiene foto propia, usa la foto de perfil del lugar.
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
  e.is_free, e.price_label, e.site_url, e.rrule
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

create or replace function public.search_plans(
  p_query text, p_from timestamptz, p_to timestamptz, p_zone text, p_tag text
)
returns table (
  occurrence_id uuid, title text, starts_at timestamptz, ends_at timestamptz,
  all_day boolean, timezone text, cover_image_url text, author_slug text,
  author_name text, zone text, tag_slugs text[]
)
language sql stable security invoker set search_path = '' as $$
  select o.id, e.title, o.starts_at, o.ends_at, o.all_day, o.timezone,
    coalesce(e.cover_image_url, v.avatar_url), p.slug, p.display_name, v.zone, tags.slugs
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
    e.title, coalesce(e.cover_image_url, ve.avatar_url), e.visibility, p.id, p.slug, p.display_name, a.id,
    case when e.agenda_id = a.id then 'own' when pin.id is not null then 'pin' else 'source' end
  from agenda a
  join public.event_occurrences o on not o.cancelled and o.starts_at < p_to and o.ends_at > p_from
  join public.events e on e.id = o.event_id
  join public.profiles p on p.id = e.author_id
  left join public.venues ve on ve.id = e.venue_id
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
