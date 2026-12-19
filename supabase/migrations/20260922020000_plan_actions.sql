-- Personal decisions are by occurrence. A repost is neither a save nor an RSVP.
alter table public.event_rsvps
  add column confirmed_privately boolean not null default false,
  alter column profile_visible set default false;
drop policy if exists rsvps_select on public.event_rsvps;
drop policy if exists rsvps_write on public.event_rsvps;
create policy my_decisions on public.event_rsvps for select using (user_id = auth.uid());
revoke insert, update, delete on public.event_rsvps from anon, authenticated;

alter table public.events add column published_at timestamptz;
update public.events set published_at = created_at where editorial_status = 'published';
create function private.first_publication() returns trigger language plpgsql as $$
begin
  new.published_at := case when tg_op = 'UPDATE' then old.published_at end;
  if new.editorial_status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end $$;
create trigger first_publication before insert or update on public.events
  for each row execute function private.first_publication();
grant select (published_at) on public.events to authenticated, anon;

create table public.plan_saves (
  user_id uuid references public.profiles on delete cascade,
  occurrence_id uuid references public.event_occurrences on delete cascade,
  saved_at timestamptz not null default now(),
  reviewed jsonb,
  primary key(user_id, occurrence_id)
);
create table public.plan_reposts (
  user_id uuid references public.profiles on delete cascade,
  occurrence_id uuid references public.event_occurrences on delete cascade,
  note text not null default '' check (length(note) <= 240),
  shared_at timestamptz not null default now(),
  primary key(user_id, occurrence_id)
);
create index plan_reposts_date on public.plan_reposts(occurrence_id,shared_at desc);
create table public.week_visits (
  user_id uuid primary key references public.profiles on delete cascade,
  previous_at timestamptz,
  visited_at timestamptz not null default now()
);
alter table public.plan_saves enable row level security;
alter table public.plan_reposts enable row level security;
alter table public.week_visits enable row level security;
revoke all on public.plan_saves,public.plan_reposts,public.week_visits from anon, authenticated;
grant select on public.plan_saves,public.plan_reposts,public.week_visits to authenticated;
grant select on public.plan_reposts to anon;
create policy own_saves on public.plan_saves for select using (auth.uid() = user_id);
create policy own_visits on public.week_visits for select using (auth.uid() = user_id);

-- Check both the source and the sharer on every read, including old links.
create function private.repost_allowed(occ uuid, sharer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.event_occurrences o join public.events e on e.id=o.event_id
    join public.profiles p on p.id=e.author_id
    where o.id=occ and not o.cancelled and e.deleted_at is null
      and e.editorial_status='published' and e.visibility='public'
      and not p.is_private and p.deleted_at is null and p.id<>sharer
      and not exists(select 1 from public.author_aggregation_blocks b
        where b.author_id=p.id and b.blocked_profile_id=sharer)
  )
$$;
create policy visible_reposts on public.plan_reposts for select using (
  public.can_read_profile(user_id) and private.repost_allowed(occurrence_id,user_id)
);

-- Keep the last reviewed details server-side. Never return a stale snapshot if access is lost.
create function private.plan_snapshot(occ uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('start',o.starts_at,'end',o.ends_at,'zone',o.timezone,
    'day',o.all_day,'place',concat_ws(' · ',v.name,v.address,v.city),
    'mode',e.location_mode,'link',e.online_url,'cancelled',o.cancelled)
  from public.event_occurrences o join public.events e on e.id=o.event_id
  left join public.venues v on v.id=e.venue_id where o.id=occ
$$;
revoke select on public.plan_saves from authenticated;
grant select(user_id, occurrence_id, saved_at) on public.plan_saves to authenticated;

create function public.set_plan_state(p_id uuid, p_action text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  available boolean;
  active boolean;
begin
  if me is null then raise exception 'Iniciá sesión'; end if;
  -- Serialize rapid taps from different devices without locking other people's calendars.
  perform 1 from public.profiles where id=me and deleted_at is null for update;
  if not found then raise exception 'Completá tu perfil'; end if;
  select true, (not o.cancelled and o.ends_at>now()) into available,active
  from public.event_occurrences o join public.events e on e.id=o.event_id
  where o.id=p_id and e.deleted_at is null and e.editorial_status='published'
    and (e.author_id=me or (e.visibility in ('shared','public') and public.can_read_profile(e.author_id)));

  if p_action in ('save','going','repost') and active is not true then
    raise exception 'El plan ya no está disponible';
  end if;
  if p_action in ('save','going') then
    insert into public.plan_saves(user_id, occurrence_id, reviewed)
    values(me,p_id,private.plan_snapshot(p_id)) on conflict do nothing;
  end if;
  case p_action
    when 'save' then null;
    when 'going' then
      insert into public.event_rsvps(user_id,occurrence_id,status,profile_visible,confirmed_privately)
      values(me,p_id,'going',false,true)
      on conflict(user_id,occurrence_id) do update set status='going',profile_visible=false,
        confirmed_privately=true, updated_at=now()
        where event_rsvps.status<>'going' or not event_rsvps.confirmed_privately;
    when 'not_going','unsave','remove_confirmed' then
      if p_action='unsave' and exists(select from public.event_rsvps
        where user_id=me and occurrence_id=p_id and status='going' and confirmed_privately)
        then raise exception 'Confirmá que ya no vas'; end if;
      update public.event_rsvps set status='not_going',profile_visible=false,updated_at=now()
        where user_id=me and occurrence_id=p_id and status='going';
      if p_action<>'not_going' then
        delete from public.plan_saves where user_id=me and occurrence_id=p_id;
      end if;
    when 'repost' then
      if not private.repost_allowed(p_id,me) then raise exception 'No se puede repostear este plan'; end if;
      insert into public.plan_reposts(user_id,occurrence_id,note)
        values(me,p_id,btrim(p_note)) on conflict(user_id,occurrence_id)
        do update set note=excluded.note;
    when 'unrepost' then
      delete from public.plan_reposts where user_id=me and occurrence_id=p_id;
    when 'review' then
      update public.plan_saves set reviewed=case when available then private.plan_snapshot(p_id) end
        where user_id=me and occurrence_id=p_id;
    else raise exception 'Acción desconocida';
  end case;
end $$;
revoke all on function public.set_plan_state(uuid,text,text) from public;
grant execute on function public.set_plan_state(uuid,text,text) to authenticated;

create function public.plan_changes()
returns table(occurrence_id uuid,title text,previous jsonb,current_details jsonb,going boolean)
language sql stable security definer set search_path = '' as $$
  with changes as (
    select s.occurrence_id,e.title,s.reviewed,
      case when e.id is not null then private.plan_snapshot(s.occurrence_id) end as current_details,
      exists(select from public.event_rsvps r where r.user_id=s.user_id
        and r.occurrence_id=s.occurrence_id and r.status='going' and r.confirmed_privately) as going
    from public.plan_saves s join public.event_occurrences o on o.id=s.occurrence_id
    left join public.events e on e.id=o.event_id and e.deleted_at is null
      and e.editorial_status='published' and (e.author_id=auth.uid()
      or (e.visibility in ('shared','public') and public.can_read_profile(e.author_id)))
    where s.user_id=auth.uid()
  )
  select c.occurrence_id,c.title,case when c.title is not null then c.reviewed end,
    c.current_details,c.going from changes c
  where c.reviewed is distinct from c.current_details order by c.going desc
$$;
revoke all on function public.plan_changes() from public;
grant execute on function public.plan_changes() to authenticated;

-- Freeze the previous visit across reloads and tabs during a short consultation.
create function public.visit_week() returns timestamptz
language sql security definer set search_path = '' as $$
  insert into public.week_visits(user_id) values(auth.uid())
  on conflict(user_id) do update set
    previous_at=case when week_visits.visited_at<now()-interval '30 minutes'
      then week_visits.visited_at else week_visits.previous_at end,visited_at=now()
  returning previous_at
$$;
revoke all on function public.visit_week() from public;
grant execute on function public.visit_week() to authenticated;
