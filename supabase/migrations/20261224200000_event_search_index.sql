-- Índice híbrido por evento: texto sin tildes y vectores de 384 dimensiones.
-- Las fechas se vinculan al consultar; no hay un documento por ocurrencia.
-- El índice no guarda actividad personal (guardados, «Voy», reposts).

create extension if not exists "unaccent";

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_ts_config c
    join pg_catalog.pg_namespace n on n.oid = c.cfgnamespace
    where n.nspname = 'public' and c.cfgname = 'spanish_unaccent'
  ) then
    create text search configuration public.spanish_unaccent (copy = pg_catalog.spanish);
    alter text search configuration public.spanish_unaccent
      alter mapping for hword, hword_part, word
      with unaccent, spanish_stem;
  end if;
end $$;

create table if not exists private.event_search_documents (
  event_id uuid primary key references public.events(id) on delete cascade,
  title text not null,
  description_text text not null default '',
  tags_text text not null default '',
  publisher_name text not null default '',
  publisher_slug text not null default '',
  place_name text not null default '',
  neighborhood text not null default '',
  city text not null default '',
  mentions_text text not null default '',
  document_text text not null,
  content_hash text not null,
  search_vector tsvector not null,
  embedding public.vector(384),
  embedding_model text,
  embedding_hash text,
  embedding_error text,
  text_updated_at timestamptz not null default now(),
  embedding_updated_at timestamptz
);

create table if not exists private.event_search_chunks (
  event_id uuid not null references private.event_search_documents(event_id) on delete cascade,
  chunk_index integer not null,
  chunk_text text not null,
  embedding public.vector(384) not null,
  primary key (event_id, chunk_index)
);

create index if not exists event_search_documents_fts_idx
  on private.event_search_documents using gin (search_vector);

create index if not exists event_search_documents_embedding_idx
  on private.event_search_documents using hnsw (embedding public.vector_cosine_ops)
  where embedding is not null;

create index if not exists event_search_chunks_embedding_idx
  on private.event_search_chunks using hnsw (embedding public.vector_cosine_ops);

revoke all on table private.event_search_documents, private.event_search_chunks
  from public, anon, authenticated;
grant all on table private.event_search_documents, private.event_search_chunks
  to postgres, service_role;

create or replace function private.immutable_unaccent(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog, public
as $$
  select public.unaccent('public.unaccent', coalesce(p_text, ''));
$$;

create or replace function private.html_to_plain_text(p_html text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog, public
as $$
  select trim(regexp_replace(
    regexp_replace(
      replace(replace(replace(replace(replace(
        coalesce(p_html, ''),
        '&nbsp;', ' '), '&amp;', '&'), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'),
      '<[^>]+>',
      ' ',
      'g'
    ),
    '\s+',
    ' ',
    'g'
  ));
$$;

-- Menciones de DJ o docente en el texto. No crea campos ni asigna ese rol al publicador.
create or replace function private.extract_event_mentions(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog, public
as $$
  select coalesce(string_agg(mention, ' '), '')
  from (
    select distinct trim(m[1]) as mention
    from regexp_matches(
      coalesce(p_text, ''),
      '(?:^|[^[:alnum:]])((?:djs?|disc[[:space:]]*jockeys?|docentes?|profesor(?:a|es|as)?|maestr[oa]s?|teachers?)[[:space:]]+[[:alpha:]][[:alnum:]''.-]*(?:[[:space:]]+[[:alpha:]][[:alnum:]''.-]*){0,3})',
      'gi'
    ) as m
  ) mentions
  where mention <> '';
$$;

create or replace function private.event_search_source(p_event_id uuid)
returns table (
  event_id uuid,
  title text,
  description_text text,
  tags_text text,
  publisher_name text,
  publisher_slug text,
  place_name text,
  neighborhood text,
  city text,
  mentions_text text,
  document_text text,
  content_hash text,
  search_vector tsvector
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private
as $$
declare
  ev public.events;
  publisher public.profiles;
  venue public.venues;
  tags text;
  description text;
  mentions text;
  place text;
  zone text;
  city_name text;
  assembled text;
begin
  select * into ev from public.events e where e.id = p_event_id;
  if not found or ev.deleted_at is not null then
    return;
  end if;

  select * into publisher from public.profiles p where p.id = ev.author_id;
  if ev.venue_id is not null then
    select * into venue from public.venues v where v.id = ev.venue_id;
  end if;

  select coalesce(string_agg(concat_ws(' ', t.name, t.slug, array_to_string(t.aliases, ' ')), ' ' order by t.slug), '')
    into tags
  from public.event_tags et
  join public.tags t on t.id = et.tag_id
  where et.event_id = ev.id;

  description := private.html_to_plain_text(ev.description_html);
  mentions := private.extract_event_mentions(concat_ws(' ', ev.title, description));
  place := case
    when ev.location_mode = 'online' and venue.id is null then 'Online'
    else coalesce(venue.name, '')
  end;
  zone := coalesce(venue.zone, '');
  city_name := coalesce(venue.city, '');

  assembled := trim(concat_ws(
    E'\n',
    nullif(ev.title, ''),
    nullif(description, ''),
    nullif(tags, ''),
    nullif(concat_ws(' ', publisher.display_name, publisher.slug), ''),
    nullif(concat_ws(' ', place, zone, city_name), ''),
    nullif(mentions, '')
  ));

  event_id := ev.id;
  title := ev.title;
  description_text := description;
  tags_text := tags;
  publisher_name := coalesce(publisher.display_name, '');
  publisher_slug := coalesce(publisher.slug, '');
  place_name := place;
  neighborhood := zone;
  city := city_name;
  mentions_text := mentions;
  document_text := assembled;
  content_hash := encode(private.extensions_digest(assembled), 'hex');
  search_vector :=
    setweight(to_tsvector('public.spanish_unaccent', coalesce(ev.title, '')), 'A')
    || setweight(to_tsvector('public.spanish_unaccent', coalesce(mentions, '')), 'A')
    || setweight(to_tsvector('public.spanish_unaccent', coalesce(tags, '')), 'B')
    || setweight(to_tsvector('public.spanish_unaccent', concat_ws(' ', place, zone, city_name)), 'B')
    || setweight(to_tsvector('public.spanish_unaccent', concat_ws(' ', publisher.display_name, publisher.slug)), 'C')
    || setweight(to_tsvector('public.spanish_unaccent', coalesce(description, '')), 'C');
  return next;
end;
$$;

-- pgcrypto vive en public en este esquema; envolver digest para el search_path vacío de otras funciones.
create or replace function private.extensions_digest(p_text text)
returns bytea
language sql
immutable
parallel safe
set search_path = pg_catalog, public
as $$
  select public.digest(convert_to(coalesce(p_text, ''), 'utf8'), 'sha256');
$$;

create or replace function private.enqueue_event_search(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.outbox_jobs (job_type, payload)
  select 'index_event_search', jsonb_build_object('eventId', p_event_id)
  where not exists (
    select 1
    from public.outbox_jobs
    where job_type = 'index_event_search'
      and status = 'pending'
      and payload->>'eventId' = p_event_id::text
  );
end;
$$;

create or replace function private.refresh_event_search_text(p_event_id uuid, p_enqueue boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  src record;
  previous_hash text;
begin
  select * into src from private.event_search_source(p_event_id);
  if not found then
    delete from private.event_search_documents where event_id = p_event_id;
    return jsonb_build_object('eventId', p_event_id, 'deleted', true);
  end if;

  select d.content_hash into previous_hash
  from private.event_search_documents d
  where d.event_id = p_event_id;

  insert into private.event_search_documents as d (
    event_id, title, description_text, tags_text, publisher_name, publisher_slug,
    place_name, neighborhood, city, mentions_text, document_text, content_hash,
    search_vector, text_updated_at
  ) values (
    src.event_id, src.title, src.description_text, src.tags_text, src.publisher_name, src.publisher_slug,
    src.place_name, src.neighborhood, src.city, src.mentions_text, src.document_text, src.content_hash,
    src.search_vector, now()
  )
  on conflict (event_id) do update set
    title = excluded.title,
    description_text = excluded.description_text,
    tags_text = excluded.tags_text,
    publisher_name = excluded.publisher_name,
    publisher_slug = excluded.publisher_slug,
    place_name = excluded.place_name,
    neighborhood = excluded.neighborhood,
    city = excluded.city,
    mentions_text = excluded.mentions_text,
    document_text = excluded.document_text,
    content_hash = excluded.content_hash,
    search_vector = excluded.search_vector,
    text_updated_at = now(),
    embedding = case when d.content_hash is distinct from excluded.content_hash then null else d.embedding end,
    embedding_model = case when d.content_hash is distinct from excluded.content_hash then null else d.embedding_model end,
    embedding_hash = case when d.content_hash is distinct from excluded.content_hash then null else d.embedding_hash end,
    embedding_error = case when d.content_hash is distinct from excluded.content_hash then null else d.embedding_error end,
    embedding_updated_at = case when d.content_hash is distinct from excluded.content_hash then null else d.embedding_updated_at end;

  if previous_hash is distinct from src.content_hash then
    delete from private.event_search_chunks where event_id = p_event_id;
  end if;

  if p_enqueue then
    perform private.enqueue_event_search(p_event_id);
  end if;

  return jsonb_build_object(
    'eventId', src.event_id,
    'deleted', false,
    'contentHash', src.content_hash,
    'documentText', src.document_text
  );
end;
$$;

create or replace function private.jsonb_to_vector384(p_embedding jsonb)
returns public.vector(384)
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  values float8[];
begin
  if p_embedding is null or jsonb_typeof(p_embedding) <> 'array' or jsonb_array_length(p_embedding) <> 384 then
    raise exception 'El vector debe tener 384 dimensiones';
  end if;
  select array_agg(value::float8 order by ordinality)
    into values
  from jsonb_array_elements_text(p_embedding) with ordinality as t(value, ordinality);
  return values::public.vector(384);
end;
$$;

create or replace function private.event_search_on_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
begin
  if tg_op = 'DELETE' then
    delete from private.event_search_documents where event_id = old.id;
    return old;
  end if;
  perform private.refresh_event_search_text(new.id, true);
  return new;
end;
$$;

create or replace function private.event_search_on_event_tags()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
begin
  perform private.refresh_event_search_text(coalesce(new.event_id, old.event_id), true);
  return coalesce(new, old);
end;
$$;

create or replace function private.event_search_on_related()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  target uuid;
begin
  if tg_table_name = 'venues' then
    for target in select e.id from public.events e where e.venue_id = new.id and e.deleted_at is null loop
      perform private.refresh_event_search_text(target, true);
    end loop;
  elsif tg_table_name = 'profiles' then
    for target in select e.id from public.events e where e.author_id = new.id and e.deleted_at is null loop
      perform private.refresh_event_search_text(target, true);
    end loop;
  elsif tg_table_name = 'tags' then
    for target in
      select et.event_id
      from public.event_tags et
      join public.events e on e.id = et.event_id
      where et.tag_id = new.id and e.deleted_at is null
    loop
      perform private.refresh_event_search_text(target, true);
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists event_search_event_change on public.events;
create trigger event_search_event_change
after insert or update of title, description_html, venue_id, location_mode, author_id, deleted_at
or delete on public.events
for each row execute function private.event_search_on_event();

drop trigger if exists event_search_event_tags_change on public.event_tags;
create trigger event_search_event_tags_change
after insert or delete on public.event_tags
for each row execute function private.event_search_on_event_tags();

drop trigger if exists event_search_venue_change on public.venues;
create trigger event_search_venue_change
after update of name, zone, city on public.venues
for each row execute function private.event_search_on_related();

drop trigger if exists event_search_profile_change on public.profiles;
create trigger event_search_profile_change
after update of display_name, slug on public.profiles
for each row execute function private.event_search_on_related();

drop trigger if exists event_search_tag_change on public.tags;
create trigger event_search_tag_change
after update of name, slug, aliases on public.tags
for each row execute function private.event_search_on_related();

-- Carga histórica del texto: la búsqueda textual queda disponible aunque falte el modelo.
do $$
declare
  target uuid;
begin
  for target in select e.id from public.events e where e.deleted_at is null loop
    perform private.refresh_event_search_text(target, false);
  end loop;
end $$;

insert into public.outbox_jobs (job_type, payload)
select 'search_index_backfill', jsonb_build_object('reason', 'history')
where exists (select 1 from public.events e where e.deleted_at is null)
  and not exists (
    select 1 from public.outbox_jobs
    where job_type = 'search_index_backfill' and status in ('pending', 'processing')
  );

-- RPC de servicio: PostgREST no expone el esquema private.
create or replace function public.search_index_prepare(p_event_id uuid)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public, private
as $$
  select private.refresh_event_search_text(p_event_id, false);
$$;

create or replace function public.search_index_pending(p_model text, p_limit integer default 8)
returns table (
  event_id uuid,
  content_hash text,
  document_text text
)
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $$
  select d.event_id, d.content_hash, d.document_text
  from private.event_search_documents d
  join public.events e on e.id = d.event_id
  where e.deleted_at is null
    and (
      d.embedding is null
      or d.embedding_hash is distinct from d.content_hash
      or d.embedding_model is distinct from p_model
    )
  order by d.text_updated_at, d.event_id
  limit greatest(1, least(coalesce(p_limit, 8), 32));
$$;

create or replace function public.search_index_ensure_text(p_limit integer default 50)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  target uuid;
  refreshed integer := 0;
begin
  for target in
    select e.id
    from public.events e
    left join private.event_search_documents d on d.event_id = e.id
    where e.deleted_at is null and d.event_id is null
    order by e.created_at, e.id
    limit greatest(1, least(coalesce(p_limit, 50), 200))
  loop
    perform private.refresh_event_search_text(target, false);
    refreshed := refreshed + 1;
  end loop;
  return refreshed;
end;
$$;

create or replace function public.search_index_needs_work(p_model text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $$
  select exists (
    select 1
    from public.events e
    left join private.event_search_documents d on d.event_id = e.id
    where e.deleted_at is null
      and (
        d.event_id is null
        or d.embedding is null
        or d.embedding_hash is distinct from d.content_hash
        or d.embedding_model is distinct from p_model
      )
  );
$$;

create or replace function public.search_index_apply_embedding(
  p_event_id uuid,
  p_content_hash text,
  p_model text,
  p_embedding jsonb,
  p_chunks jsonb default '[]'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  current_hash text;
  chunk jsonb;
begin
  select d.content_hash into current_hash
  from private.event_search_documents d
  where d.event_id = p_event_id
  for update;

  if current_hash is null then
    return false;
  end if;
  if current_hash is distinct from p_content_hash then
    return false;
  end if;

  update private.event_search_documents
  set embedding = private.jsonb_to_vector384(p_embedding),
      embedding_model = p_model,
      embedding_hash = p_content_hash,
      embedding_error = null,
      embedding_updated_at = now()
  where event_id = p_event_id;

  delete from private.event_search_chunks where event_id = p_event_id;
  if p_chunks is not null and jsonb_typeof(p_chunks) = 'array' then
    for chunk in select value from jsonb_array_elements(p_chunks)
    loop
      insert into private.event_search_chunks (event_id, chunk_index, chunk_text, embedding)
      values (
        p_event_id,
        coalesce((chunk->>'index')::integer, 0),
        coalesce(chunk->>'text', ''),
        private.jsonb_to_vector384(chunk->'embedding')
      );
    end loop;
  end if;
  return true;
end;
$$;

create or replace function public.search_index_mark_embedding_error(p_event_id uuid, p_error text)
returns void
language sql
security definer
set search_path = pg_catalog, public, private
as $$
  update private.event_search_documents
  set embedding_error = left(coalesce(p_error, 'modelo no disponible'), 500)
  where event_id = p_event_id;
$$;

create or replace function public.search_index_enqueue_backfill()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.outbox_jobs (job_type, payload)
  select 'search_index_backfill', jsonb_build_object('reason', 'recover')
  where not exists (
    select 1 from public.outbox_jobs
    where job_type = 'search_index_backfill' and status in ('pending', 'processing')
  );
end;
$$;

-- Consultas internas para verificar el índice. No son la API de búsqueda.
create or replace function public.search_index_match_text(p_query text, p_limit integer default 20)
returns table (event_id uuid, rank real)
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $$
  select d.event_id, ts_rank(d.search_vector, query.tsq) as rank
  from private.event_search_documents d
  cross join lateral (
    select websearch_to_tsquery('public.spanish_unaccent', coalesce(p_query, '')) as tsq
  ) query
  where query.tsq @@ d.search_vector
  order by rank desc, d.event_id
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

create or replace function public.search_index_match_semantic(p_embedding jsonb, p_limit integer default 20)
returns table (event_id uuid, distance real)
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $$
  with query as (
    select private.jsonb_to_vector384(p_embedding) as embedding
  ), scored as (
    select d.event_id, (d.embedding <=> query.embedding)::real as distance
    from private.event_search_documents d
    cross join query
    where d.embedding is not null
    union all
    select c.event_id, (c.embedding <=> query.embedding)::real as distance
    from private.event_search_chunks c
    cross join query
  )
  select scored.event_id, min(scored.distance) as distance
  from scored
  group by scored.event_id
  order by min(scored.distance), scored.event_id
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

revoke all on function public.search_index_prepare(uuid) from public, anon, authenticated;
revoke all on function public.search_index_pending(text, integer) from public, anon, authenticated;
revoke all on function public.search_index_ensure_text(integer) from public, anon, authenticated;
revoke all on function public.search_index_needs_work(text) from public, anon, authenticated;
revoke all on function public.search_index_apply_embedding(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.search_index_mark_embedding_error(uuid, text) from public, anon, authenticated;
revoke all on function public.search_index_enqueue_backfill() from public, anon, authenticated;
revoke all on function public.search_index_match_text(text, integer) from public, anon, authenticated;
revoke all on function public.search_index_match_semantic(jsonb, integer) from public, anon, authenticated;

grant execute on function public.search_index_prepare(uuid) to service_role;
grant execute on function public.search_index_pending(text, integer) to service_role;
grant execute on function public.search_index_ensure_text(integer) to service_role;
grant execute on function public.search_index_needs_work(text) to service_role;
grant execute on function public.search_index_apply_embedding(uuid, text, text, jsonb, jsonb) to service_role;
grant execute on function public.search_index_mark_embedding_error(uuid, text) to service_role;
grant execute on function public.search_index_enqueue_backfill() to service_role;
grant execute on function public.search_index_match_text(text, integer) to service_role;
grant execute on function public.search_index_match_semantic(jsonb, integer) to service_role;

revoke all on function private.immutable_unaccent(text) from public, anon, authenticated;
revoke all on function private.html_to_plain_text(text) from public, anon, authenticated;
revoke all on function private.extract_event_mentions(text) from public, anon, authenticated;
revoke all on function private.event_search_source(uuid) from public, anon, authenticated;
revoke all on function private.extensions_digest(text) from public, anon, authenticated;
revoke all on function private.enqueue_event_search(uuid) from public, anon, authenticated;
revoke all on function private.refresh_event_search_text(uuid, boolean) from public, anon, authenticated;
revoke all on function private.jsonb_to_vector384(jsonb) from public, anon, authenticated;
revoke all on function private.event_search_on_event() from public, anon, authenticated;
revoke all on function private.event_search_on_event_tags() from public, anon, authenticated;
revoke all on function private.event_search_on_related() from public, anon, authenticated;
