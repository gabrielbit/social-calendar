-- Nominal slot in the current rule, distinct from the actual time of an
-- exception and its original time. Legacy rows need no destructive backfill.
alter table public.event_occurrences add column series_starts_at timestamptz;

-- One transaction for an author edit and all its dates, or an append-only
-- worker pass. Serialize the two on the event, rejecting stale expansions.
create function public.save_event_schedule(
  p_event_id uuid,
  p_version timestamptz,
  p_rows jsonb,
  p_author_id uuid default null,
  p_patch jsonb default null,
  p_tags text[] default null,
  p_publisher jsonb default null
) returns jsonb
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare
  current_event public.events;
  e public.events;
  inserted_count integer := 0;
begin
  if p_patch is not null then
    perform 1 from public.profiles p
    where p.id = p_author_id and p.deleted_at is null
      and (p_publisher is null or (
        p.id = (p_publisher->>'id')::uuid
        and p.display_name = p_publisher->>'name'
        and p.slug = p_publisher->>'slug'
        and p.is_private = (p_publisher->>'isPrivate')::boolean
      )) for share;
    if not found then
      raise exception 'Cambió tu perfil o tu audiencia. Actualizá la página y volvé a confirmar.';
    end if;
  end if;

  if p_event_id is null then
    e := jsonb_populate_record(null::public.events, p_patch);
    if not exists (select 1 from public.agendas where id = e.agenda_id and owner_id = p_author_id and is_primary) then
      raise exception 'Agenda no disponible';
    end if;
    insert into public.events (
      author_id, agenda_id, slug, title, description_html, visibility, editorial_status,
      starts_at, ends_at, all_day, timezone, rrule, location_mode, venue_id, online_url,
      site_url, tickets_url, is_free, price_label, ticket_deadline_at,
      allow_contact, contact_type, contact_value, contact_instagram, contact_whatsapp, contact_email,
      capacity, language, age_restriction, accessibility_notes, cover_image_url, gallery_urls, linked_birthday
    ) values (
      p_author_id, e.agenda_id, e.slug, e.title, e.description_html, e.visibility, e.editorial_status,
      e.starts_at, e.ends_at, e.all_day, e.timezone, e.rrule, e.location_mode, e.venue_id, e.online_url,
      e.site_url, e.tickets_url, e.is_free, e.price_label, e.ticket_deadline_at,
      e.allow_contact, e.contact_type, e.contact_value, e.contact_instagram, e.contact_whatsapp, e.contact_email,
      e.capacity, e.language, e.age_restriction, e.accessibility_notes, e.cover_image_url, e.gallery_urls, e.linked_birthday
    ) returning * into current_event;
  else
    select * into current_event from public.events
    where id = p_event_id and deleted_at is null
      and (p_patch is null or author_id = p_author_id) for update;
    if not found then raise exception 'Event not found'; end if;
    if current_event.updated_at is distinct from p_version then
      raise exception 'El plan cambió. Actualizá la página antes de guardar.' using errcode = '40001';
    end if;
    if p_patch is not null then
      e := jsonb_populate_record(current_event, p_patch);
      if current_event.editorial_status = 'cancelled' and e.editorial_status <> 'cancelled' then
        raise exception 'El plan ya está cancelado.';
      end if;
      update public.events set
        slug = e.slug, title = e.title, description_html = e.description_html,
        visibility = e.visibility, editorial_status = e.editorial_status,
        starts_at = e.starts_at, ends_at = e.ends_at, all_day = e.all_day,
        timezone = e.timezone, rrule = e.rrule, location_mode = e.location_mode,
        venue_id = e.venue_id, online_url = e.online_url, site_url = e.site_url,
        tickets_url = e.tickets_url, is_free = e.is_free, price_label = e.price_label,
        ticket_deadline_at = e.ticket_deadline_at, allow_contact = e.allow_contact,
        contact_type = e.contact_type, contact_value = e.contact_value,
        contact_instagram = e.contact_instagram, contact_whatsapp = e.contact_whatsapp,
        contact_email = e.contact_email, capacity = e.capacity, language = e.language,
        age_restriction = e.age_restriction, accessibility_notes = e.accessibility_notes,
        cover_image_url = e.cover_image_url, gallery_urls = e.gallery_urls,
        linked_birthday = e.linked_birthday, updated_at = clock_timestamp()
      where id = p_event_id returning * into current_event;
    end if;
  end if;

  if p_patch is not null and p_tags is not null then
    delete from public.event_tags where event_id = current_event.id;
    insert into public.event_tags(event_id, tag_id)
    select current_event.id, id from public.tags where slug = any(p_tags);
  end if;

  if current_event.editorial_status = 'cancelled' then
    update public.event_occurrences set cancelled = true
    where event_id = current_event.id and not cancelled;
  elsif p_rows is not null then
    if p_event_id is not null and p_patch is not null then
      -- A concurrent individual cancellation must be observed before matching.
      perform 1 from public.event_occurrences where event_id = current_event.id for update;
      -- A shortened series retains the IDs of removed dates as cancellations.
      -- No synthetic delete / reinsert, even transiently (cascading FKs).
      with targets as (
        select * from jsonb_to_recordset(p_rows) as r(
          previous_starts_at timestamptz, starts_at timestamptz, ends_at timestamptz,
          all_day boolean, timezone text
        )
      ), matched as (
        select o.id, t.*, o.is_exception or o.cancelled as frozen
        from public.event_occurrences o
        left join targets t on t.previous_starts_at =
          date_trunc('milliseconds', coalesce(o.series_starts_at, o.original_starts_at, o.starts_at))
        where o.event_id = current_event.id
      )
      update public.event_occurrences o set
        starts_at = case when not m.frozen then coalesce(m.starts_at, o.starts_at) else o.starts_at end,
        ends_at = case when not m.frozen then coalesce(m.ends_at, o.ends_at) else o.ends_at end,
        all_day = case when not m.frozen then coalesce(m.all_day, o.all_day) else o.all_day end,
        timezone = case when not m.frozen then coalesce(m.timezone, o.timezone) else o.timezone end,
        series_starts_at = case when m.frozen then coalesce(m.starts_at, o.series_starts_at) end,
        cancelled = o.cancelled or (m.starts_at is null and not o.is_exception and o.ends_at > now())
      from matched m where o.id = m.id and (
        (not m.frozen and m.starts_at is null and o.ends_at > now())
        or (m.frozen and m.starts_at is not null and m.starts_at is distinct from
            coalesce(o.series_starts_at, o.original_starts_at, o.starts_at))
        or (not m.frozen and m.starts_at is not null and
          (o.starts_at, o.ends_at, o.all_day, o.timezone) is distinct from
          (m.starts_at, m.ends_at, m.all_day, m.timezone))
      );
    end if;

    -- An exception reserves its nominal slot as well as its actual time.
    -- Include cancelled rows in this check: a retry must never revive them.
    insert into public.event_occurrences(event_id, starts_at, ends_at, all_day, timezone)
    select current_event.id, t.starts_at, t.ends_at, t.all_day, t.timezone
    from jsonb_to_recordset(p_rows) as t(
      starts_at timestamptz, ends_at timestamptz, all_day boolean, timezone text
    )
    where not exists (
      select 1 from public.event_occurrences o where o.event_id = current_event.id
        and date_trunc('milliseconds', coalesce(o.series_starts_at, o.original_starts_at, o.starts_at)) = t.starts_at
    )
    on conflict (event_id, starts_at) do nothing;
    get diagnostics inserted_count = row_count;
  end if;

  if p_patch is null then return jsonb_build_object('inserted', inserted_count); end if;
  return jsonb_build_object('event', to_jsonb(current_event), 'occurrences', (
    select coalesce(jsonb_agg(o order by o.starts_at), '[]'::jsonb)
    from public.event_occurrences o where o.event_id = current_event.id
  ));
end;
$$;

revoke all on function public.save_event_schedule(uuid,timestamptz,jsonb,uuid,jsonb,text[],jsonb)
  from public, anon, authenticated;
grant execute on function public.save_event_schedule(uuid,timestamptz,jsonb,uuid,jsonb,text[],jsonb)
  to service_role;

-- Only suggest public originals that can be reposted, even to a follower
-- who can read additional private plans. No wildcard interpretation of input.
create function public.repost_matches(p_title text, p_day date)
returns table(id uuid, title text, starts_at timestamptz, all_day boolean, author text)
language sql stable security invoker set search_path = '' as $$
  with query as (
    select translate(lower(trim(p_title)), 'áéíóúü', 'aeiouu') as term
  )
  select o.id, e.title, o.starts_at, o.all_day, p.display_name
  from public.event_occurrences o
  join public.events e on e.id = o.event_id
  join public.profiles p on p.id = e.author_id
  cross join query q
  where not o.cancelled and o.ends_at > now()
    and o.starts_at >= p_day::timestamp at time zone 'America/Argentina/Buenos_Aires'
    and o.starts_at < (p_day + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'
    and e.visibility = 'public' and e.editorial_status = 'published'
    and not e.linked_birthday and e.deleted_at is null
    and not p.is_private and p.deleted_at is null and p.id is distinct from auth.uid()
    and not exists (select 1 from public.author_aggregation_blocks b
      where b.author_id = p.id and b.blocked_profile_id = auth.uid())
    and length(q.term) between 3 and 200
    and (strpos(translate(lower(e.title), 'áéíóúü', 'aeiouu'), q.term) > 0
      or (length(e.title) >= 3 and strpos(q.term, translate(lower(e.title), 'áéíóúü', 'aeiouu')) > 0))
  order by (lower(e.title) = lower(trim(p_title))) desc, o.starts_at, o.id
  limit 3;
$$;
revoke all on function public.repost_matches(text,date) from public;
grant execute on function public.repost_matches(text,date) to anon, authenticated;
