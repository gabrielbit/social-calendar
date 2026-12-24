-- Búsqueda compartida: permisos vigentes antes de ordenar o limitar.
-- La similitud semántica solo conserva vecinos cercanos, para que un guardado lejano no desplace un resultado más relevante.
-- La actividad propia se cruza por occurrence_id solo al consultar.
-- No guarda visitas, no comparte caché y no indexa guardados, «Voy» ni reposts.

create or replace function public.search_events(
  p_query text,
  p_embedding jsonb,
  p_from timestamptz,
  p_to timestamptz,
  p_zone text default '',
  p_tag text default '',
  p_limit integer default 40,
  p_past boolean default false
)
returns table (
  occurrence_id uuid,
  event_id uuid,
  title text,
  starts_at timestamptz,
  ends_at timestamptz,
  all_day boolean,
  timezone text,
  cover_image_url text,
  author_slug text,
  author_name text,
  zone text,
  tag_slugs text[],
  venue_name text,
  venue_slug text,
  relevance real,
  memory_kind text,
  memory_label text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private
as $$
declare
  viewer uuid := auth.uid();
  query_text text := btrim(coalesce(p_query, ''));
  query_embedding public.vector(384);
  result_limit integer := greatest(1, least(coalesce(p_limit, 40), 40));
  tsq tsquery;
begin
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'El rango de fechas no es válido';
  end if;

  if p_embedding is not null then
    begin
      query_embedding := private.jsonb_to_vector384(p_embedding);
    exception
      when others then
        query_embedding := null;
    end;
  end if;

  if query_text <> '' then
    tsq := websearch_to_tsquery('public.spanish_unaccent', query_text);
  end if;

  return query
  with readable as (
    select
      o.id as occurrence_id,
      e.id as event_id,
      e.title,
      o.starts_at,
      o.ends_at,
      o.all_day,
      o.timezone,
      coalesce(e.cover_image_url, v.avatar_url) as cover_image_url,
      p.slug as author_slug,
      p.display_name as author_name,
      v.zone,
      tags.slugs as tag_slugs,
      case when e.location_mode = 'online' then 'Online' else v.name end as venue_name,
      case when e.location_mode = 'online' then null else v.slug end as venue_slug,
      d.search_vector,
      d.document_text,
      d.embedding as document_embedding,
      d.title as document_title,
      d.place_name,
      d.neighborhood,
      d.city
    from public.event_occurrences o
    join public.events e on e.id = o.event_id
    join public.profiles p on p.id = e.author_id
    left join public.venues v on v.id = e.venue_id
    left join private.event_search_documents d on d.event_id = e.id
    cross join lateral (
      select array(
        select t.slug
        from public.event_tags et
        join public.tags t on t.id = et.tag_id
        where et.event_id = e.id
        order by t.slug
      ) as slugs
    ) tags
    where not o.cancelled
      and o.ends_at > p_from
      and o.starts_at <= p_to
      and p.deleted_at is null
      and private.can_view_event(e, viewer)
      and (coalesce(p_zone, '') = '' or strpos(lower(coalesce(v.zone, '')), lower(p_zone)) > 0)
      and (coalesce(p_tag, '') = '' or p_tag = any (tags.slugs))
  ),
  readable_events as (
    select distinct readable.event_id from readable
  ),
  text_hits as (
    select
      re.event_id,
      greatest(
        coalesce(ts_rank(d.search_vector, tsq), 0),
        case
          when query_text <> '' and (
            strpos(lower(private.immutable_unaccent(coalesce(d.document_text, e.title, ''))), lower(private.immutable_unaccent(query_text))) > 0
            or strpos(lower(private.immutable_unaccent(coalesce(e.title, ''))), lower(private.immutable_unaccent(query_text))) > 0
            or strpos(lower(private.immutable_unaccent(coalesce(v.name, ''))), lower(private.immutable_unaccent(query_text))) > 0
            or strpos(lower(private.immutable_unaccent(coalesce(v.zone, ''))), lower(private.immutable_unaccent(query_text))) > 0
          ) then 0.05
          else 0
        end
      ) as text_score
    from readable_events re
    join public.events e on e.id = re.event_id
    left join private.event_search_documents d on d.event_id = re.event_id
    left join public.venues v on v.id = e.venue_id
    where query_text = ''
      or (tsq is not null and d.search_vector @@ tsq)
      or strpos(lower(private.immutable_unaccent(coalesce(d.document_text, ''))), lower(private.immutable_unaccent(query_text))) > 0
      or strpos(lower(private.immutable_unaccent(coalesce(e.title, ''))), lower(private.immutable_unaccent(query_text))) > 0
      or strpos(lower(private.immutable_unaccent(coalesce(v.name, ''))), lower(private.immutable_unaccent(query_text))) > 0
      or strpos(lower(private.immutable_unaccent(coalesce(v.zone, ''))), lower(private.immutable_unaccent(query_text))) > 0
      or strpos(lower(private.immutable_unaccent(coalesce(v.city, ''))), lower(private.immutable_unaccent(query_text))) > 0
  ),
  semantic_docs as (
    select
      d.event_id,
      (d.embedding <=> query_embedding)::real as distance
    from private.event_search_documents d
    join readable_events re on re.event_id = d.event_id
    where query_embedding is not null
      and d.embedding is not null
    union all
    select
      c.event_id,
      (c.embedding <=> query_embedding)::real as distance
    from private.event_search_chunks c
    join readable_events re on re.event_id = c.event_id
    where query_embedding is not null
  ),
  semantic_best as (
    select min(semantic_docs.distance) as distance
    from semantic_docs
  ),
  -- semantic_distance_limit: vecinos cercanos del mejor resultado, no todo el índice.
  semantic_hits as (
    select semantic_docs.event_id, min(semantic_docs.distance) as distance
    from semantic_docs
    cross join semantic_best
    group by semantic_docs.event_id, semantic_best.distance
    having min(semantic_docs.distance) <= 0.20
       and min(semantic_docs.distance) <= coalesce(semantic_best.distance, 1) + 0.035
  ),
  text_ranked as (
    select
      text_hits.event_id,
      text_hits.text_score,
      rank() over (order by text_hits.text_score desc, text_hits.event_id) as text_rank
    from text_hits
  ),
  semantic_ranked as (
    select
      semantic_hits.event_id,
      semantic_hits.distance,
      rank() over (order by semantic_hits.distance, semantic_hits.event_id) as semantic_rank
    from semantic_hits
  ),
  scored_events as (
    select
      re.event_id,
      (
        coalesce(1.0 / (60 + text_ranked.text_rank), 0)
        + coalesce(1.0 / (60 + semantic_ranked.semantic_rank), 0)
        + case when query_text = '' then 0.01 else 0 end
      )::real as relevance
    from readable_events re
    left join text_ranked on text_ranked.event_id = re.event_id
    left join semantic_ranked on semantic_ranked.event_id = re.event_id
    where query_text = ''
      or text_ranked.event_id is not null
      or semantic_ranked.event_id is not null
  ),
  personalized as (
    select
      readable.occurrence_id,
      readable.event_id,
      readable.title,
      readable.starts_at,
      readable.ends_at,
      readable.all_day,
      readable.timezone,
      readable.cover_image_url,
      readable.author_slug,
      readable.author_name,
      readable.zone,
      readable.tag_slugs,
      readable.venue_name,
      readable.venue_slug,
      scored_events.relevance,
      case
        when viewer is null then null
        when going.occurrence_id is not null then 'going'
        when saved.occurrence_id is not null then 'saved'
        when reposted.occurrence_id is not null then 'reposted'
        else null
      end as memory_kind,
      case
        when viewer is null then null
        when going.occurrence_id is not null then 'Marcaste Voy'
        when saved.occurrence_id is not null then 'Lo guardaste'
        when reposted.occurrence_id is not null then 'Lo reposteaste'
        else null
      end as memory_label,
      case
        when viewer is null then 3
        when going.occurrence_id is not null then 0
        when saved.occurrence_id is not null then 1
        when reposted.occurrence_id is not null then 2
        else 3
      end as memory_rank
    from readable
    join scored_events on scored_events.event_id = readable.event_id
    left join public.event_rsvps going
      on viewer is not null
      and going.user_id = viewer
      and going.occurrence_id = readable.occurrence_id
      and going.status = 'going'
      and going.confirmed_privately
    left join public.plan_saves saved
      on viewer is not null
      and saved.user_id = viewer
      and saved.occurrence_id = readable.occurrence_id
    left join public.plan_reposts reposted
      on viewer is not null
      and reposted.user_id = viewer
      and reposted.occurrence_id = readable.occurrence_id
  )
  select
    personalized.occurrence_id,
    personalized.event_id,
    personalized.title,
    personalized.starts_at,
    personalized.ends_at,
    personalized.all_day,
    personalized.timezone,
    personalized.cover_image_url,
    personalized.author_slug,
    personalized.author_name,
    personalized.zone,
    personalized.tag_slugs,
    personalized.venue_name,
    personalized.venue_slug,
    personalized.relevance,
    personalized.memory_kind,
    personalized.memory_label
  from personalized
  order by
    personalized.memory_rank,
    personalized.relevance desc,
    case when p_past then personalized.starts_at end desc,
    case when not p_past then personalized.starts_at end asc,
    personalized.occurrence_id
  limit result_limit;
end;
$$;

revoke all on function public.search_events(text, jsonb, timestamptz, timestamptz, text, text, integer, boolean)
  from public;
grant execute on function public.search_events(text, jsonb, timestamptz, timestamptz, text, text, integer, boolean)
  to anon, authenticated, service_role;
