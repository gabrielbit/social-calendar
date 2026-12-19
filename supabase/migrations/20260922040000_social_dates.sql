-- One row per date, regardless of the number of visible recommendations.
-- Caller RLS applies before aggregating notes or computing the last share.
create view public.social_dates with (security_invoker=true) as
select
  o.id as occurrence_id, o.event_id, o.starts_at, o.ends_at, o.all_day, o.timezone,
  e.title,e.cover_image_url,e.author_id,p.slug as author_slug,p.display_name as author_name,
  e.visibility='public' and not p.is_private as distributable,
  case when e.location_mode='online' then 'Online' else v.name end as venue_name,
  v.zone,v.city,
  greatest(e.published_at,o.created_at) as published_at,
  greatest(e.published_at,o.created_at,posts.last_shared) as activity_at,
  coalesce(posts.items,'[]'::jsonb) as reposts,
  coalesce(posts.users,'{}'::uuid[]) as reposted_by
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
revoke all on public.social_dates from public, anon, authenticated;
grant select on public.social_dates to anon, authenticated;

-- The public list doesn't require any access to personal data. Only authenticated
-- readers augment each page with their own state and group memberships.
create function public.my_plan_context(ids uuid[])
returns table (occurrence_id uuid,saved boolean,going boolean,contributions jsonb,overlap boolean)
language sql stable security invoker set search_path = '' as $$
  select o.id, s.user_id is not null, r.user_id is not null,
    coalesce((
      select jsonb_agg(jsonb_build_object('group_id',g.group_id,'added_by',g.added_by,
        'name',p.display_name)) from public.group_plans g
        join public.profiles_public p on p.id=g.added_by where g.occurrence_id=o.id
    ),'[]'::jsonb),
    exists (select 1 from public.event_rsvps mine join public.event_occurrences other
      on other.id=mine.occurrence_id where mine.user_id=auth.uid() and mine.confirmed_privately
      and mine.status='going' and other.id<>o.id and not other.cancelled
      and other.starts_at<o.ends_at and other.ends_at>o.starts_at)
  from public.event_occurrences o
  left join public.plan_saves s on s.occurrence_id=o.id and s.user_id=auth.uid()
  left join public.event_rsvps r on r.occurrence_id=o.id and r.user_id=auth.uid()
    and r.confirmed_privately and r.status='going'
  where o.id=any(ids)
$$;
revoke all on function public.my_plan_context(uuid[]) from public,anon;
grant execute on function public.my_plan_context(uuid[]) to authenticated;
