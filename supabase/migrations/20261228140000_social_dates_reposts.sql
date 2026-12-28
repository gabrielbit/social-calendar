-- Mismas columnas y mismos permisos. Cambia cómo se buscan los reposts: antes el
-- planificador podía recorrer todos los perfiles, con su chequeo de permisos, por
-- cada fecha del muro. «offset 0» lo obliga a encontrar primero los reposts de la
-- fecha y leer sólo esos perfiles. Una fecha sin reposts ya no consulta perfiles.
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
  from public.plan_reposts r
  cross join lateral (
    select p2.id, p2.display_name, p2.slug from public.profiles p2 where p2.id=r.user_id offset 0
  ) s
  where r.occurrence_id=o.id
) posts on true
where not o.cancelled and e.editorial_status='published' and e.deleted_at is null
  and e.visibility in ('shared','public') and not e.linked_birthday;
grant select on public.social_dates to anon, authenticated;
