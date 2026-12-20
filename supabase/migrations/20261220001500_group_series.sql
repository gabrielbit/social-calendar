-- Una serie sumada al grupo cubre las fechas vigentes y las que se generen después.
create table public.group_series (
  group_id uuid not null references public.plan_groups(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  added_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, event_id)
);
create index group_series_event_idx on public.group_series (event_id);

alter table public.group_series enable row level security;
revoke all on public.group_series from public, anon, authenticated;
grant select on public.group_series to authenticated;

create policy group_series_members on public.group_series for select to authenticated
  using (group_id in (select private.my_plan_groups()));

create function private.attach_group_series_occurrence() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cancelled or new.ends_at <= now() then
    return new;
  end if;
  insert into public.group_plans (group_id, occurrence_id, added_by)
  select s.group_id, new.id, s.added_by
  from public.group_series s
  where s.event_id = new.event_id
    and private.group_plan_available(new.id)
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.attach_group_series_occurrence() from public, anon, authenticated;

create trigger event_occurrences_group_series
after insert on public.event_occurrences
for each row execute function private.attach_group_series_occurrence();

drop function public.edit_group_plans(uuid, uuid[], uuid[]);

create function public.edit_group_plans(
  p_occurrence_id uuid,
  p_add uuid[],
  p_remove uuid[],
  p_scope text default 'occurrence'
) returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target uuid;
  admin_id uuid;
  series_event uuid;
  series_rule text;
  occurrence_ids uuid[];
begin
  if actor is null or p_add is null or p_remove is null or p_add && p_remove then
    raise exception 'group_access_denied' using errcode = '42501';
  end if;
  if p_scope is null or p_scope not in ('occurrence', 'series') then
    raise exception 'group_access_denied' using errcode = '42501';
  end if;
  if not private.group_plan_available(p_occurrence_id) then
    raise exception 'group_plan_unavailable' using errcode = '42501';
  end if;

  select e.id, e.rrule into series_event, series_rule
  from public.event_occurrences o
  join public.events e on e.id = o.event_id
  where o.id = p_occurrence_id;

  if p_scope = 'series' and (series_rule is null or series_rule = '') then
    raise exception 'group_plan_unavailable' using errcode = '42501';
  end if;

  if p_scope = 'series' then
    select coalesce(array_agg(o.id), '{}') into occurrence_ids
    from public.event_occurrences o
    where o.event_id = series_event and private.group_plan_available(o.id);
  else
    occurrence_ids := array[p_occurrence_id];
  end if;

  for target in select distinct id from unnest(p_add || p_remove) as changes(id) order by id loop
    admin_id := private.lock_plan_group(target);
    if target = any(p_add) then
      if p_scope = 'series' then
        insert into public.group_series (group_id, event_id, added_by)
          values (target, series_event, actor) on conflict do nothing;
      end if;
      insert into public.group_plans (group_id, occurrence_id, added_by)
      select target, occurrence_id, actor
      from unnest(occurrence_ids) as occurrence_id
      on conflict do nothing;
    else
      if actor <> admin_id and exists (
        select 1 from public.group_plans
        where group_id = target and occurrence_id = p_occurrence_id and added_by <> actor
      ) then
        raise exception 'group_access_denied' using errcode = '42501';
      end if;
      if p_scope = 'series' then
        delete from public.group_series
        where group_id = target and event_id = series_event
          and (actor = admin_id or added_by = actor);
      end if;
      delete from public.group_plans
      where group_id = target
        and occurrence_id = any(occurrence_ids)
        and (actor = admin_id or added_by = actor);
    end if;
  end loop;
end;
$$;

revoke all on function public.edit_group_plans(uuid, uuid[], uuid[], text)
  from public, anon, authenticated;
grant execute on function public.edit_group_plans(uuid, uuid[], uuid[], text)
  to authenticated;
