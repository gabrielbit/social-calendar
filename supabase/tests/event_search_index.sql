-- Ejecutar con psql -v ON_ERROR_STOP=1 -f supabase/tests/event_search_index.sql
-- sobre una base migrada. El índice es privado y no depende de la API de búsqueda.
begin;
set local plpgsql.check_asserts = on;

do $test$
<<search_index_test>>
declare
  author uuid := gen_random_uuid();
  agenda uuid := gen_random_uuid();
  venue uuid := gen_random_uuid();
  event_id uuid := gen_random_uuid();
  other_event uuid := gen_random_uuid();
  tag_id uuid;
  occurrence_count integer;
  document_count integer;
  hash_before text;
  hash_after text;
  embedding jsonb;
  applied boolean;
  query tsquery;
begin
  if has_table_privilege('anon', 'private.event_search_documents', 'select')
    or has_table_privilege('authenticated', 'private.event_search_documents', 'select')
    or has_function_privilege('anon', 'public.search_index_match_text(text,integer)', 'execute')
    or has_function_privilege('authenticated', 'public.search_index_apply_embedding(uuid,text,text,jsonb,jsonb)', 'execute')
  then
    raise exception 'el índice de búsqueda quedó expuesto';
  end if;

  insert into auth.users (id) values (author);
  insert into public.profiles (id, slug, display_name)
    values (author, 'casa-almagro', 'Casa Almagro');
  insert into public.agendas (id, owner_id, slug, title)
    values (agenda, author, 'principal', 'Agenda');
  insert into public.venues (id, name, address, city, zone, created_by)
    values (venue, 'Club Almagro', 'Medrano 700', 'Buenos Aires', 'Almagro', author);
  insert into public.events (
    id, author_id, agenda_id, venue_id, slug, title, description_html,
    visibility, editorial_status, starts_at, ends_at
  ) values (
    event_id, author, agenda, venue, 'milonga-coco', 'Milonga del sábado',
    '<p>Noche con <strong>DJ Coco</strong> y la docente Lucía Pérez.</p>',
    'public', 'published', now() + interval '1 day', now() + interval '1 day 3 hours'
  );
  insert into public.event_occurrences (event_id, starts_at, ends_at)
    values
      (event_id, now() + interval '1 day', now() + interval '1 day 3 hours'),
      (event_id, now() + interval '8 days', now() + interval '8 days 3 hours'),
      (event_id, now() + interval '15 days', now() + interval '15 days 3 hours');

  select id into tag_id from public.tags where slug = 'milonga';
  insert into public.event_tags (event_id, tag_id) values (event_id, tag_id);

  select count(*) into document_count from private.event_search_documents where event_search_documents.event_id = search_index_test.event_id;
  assert document_count = 1, 'debe haber un documento por evento, no por fecha';

  select count(*) into occurrence_count from public.event_occurrences where event_occurrences.event_id = search_index_test.event_id;
  assert occurrence_count = 3, 'las recurrencias siguen en ocurrencias';

  assert exists (
    select from public.search_index_match_text('almagro')
    where search_index_match_text.event_id = search_index_test.event_id
  ), 'la búsqueda textual ignora tildes y mayúsculas del barrio';

  assert exists (
    select from public.search_index_match_text('lucia')
    where search_index_match_text.event_id = search_index_test.event_id
  ), 'encuentra a la docente mencionada en la descripción';

  assert exists (
    select from public.search_index_match_text('coco')
    where search_index_match_text.event_id = search_index_test.event_id
  ), 'encuentra al DJ mencionado';

  assert (
    select mentions_text from private.event_search_documents d where d.event_id = search_index_test.event_id
  ) ilike '%DJ Coco%', 'guarda la mención del DJ';
  assert (
    select publisher_name from private.event_search_documents d where d.event_id = search_index_test.event_id
  ) = 'Casa Almagro', 'el publicador se indexa como publicador';
  assert (
    select mentions_text from private.event_search_documents d where d.event_id = search_index_test.event_id
  ) not ilike '%Casa Almagro%', 'no atribuye el rol de DJ o docente al publicador';

  query := websearch_to_tsquery('public.spanish_unaccent', 'Núñez');
  assert query is not null;

  select content_hash into hash_before from private.event_search_documents d where d.event_id = search_index_test.event_id;
  select jsonb_agg(case when n = 1 then 1 else 0 end) into embedding from generate_series(1, 384) as n;
  applied := public.search_index_apply_embedding(
    event_id, hash_before, 'multilingual-e5-small', embedding, jsonb_build_array(
      jsonb_build_object('index', 0, 'text', 'Milonga', 'embedding', embedding)
    )
  );
  assert applied, 'aplica el vector cuando el hash coincide';

  assert exists (
    select from public.search_index_match_semantic(embedding)
    where search_index_match_semantic.event_id = search_index_test.event_id
  ), 'la similitud por coseno recupera el evento';

  update public.events set title = 'Milonga del domingo' where id = event_id;
  select content_hash into hash_after from private.event_search_documents d where d.event_id = search_index_test.event_id;
  assert hash_after is distinct from hash_before, 'el cambio de título actualiza el hash';
  assert (
    select d.embedding is null from private.event_search_documents d where d.event_id = search_index_test.event_id
  ), 'al cambiar el texto se suelta el vector viejo y queda la búsqueda textual';
  assert exists (
    select from public.search_index_match_text('domingo')
    where search_index_match_text.event_id = search_index_test.event_id
  ), 'el texto nuevo ya se puede buscar';

  applied := public.search_index_apply_embedding(
    event_id, hash_before, 'multilingual-e5-small', embedding, '[]'::jsonb
  );
  assert not applied, 'rechaza un vector calculado sobre contenido obsoleto';

  assert exists (
    select from public.outbox_jobs
    where job_type = 'index_event_search' and payload->>'eventId' = event_id::text
  ), 'el cambio encola la actualización';

  update public.venues set zone = 'Villa Crespo' where id = venue;
  assert (
    select neighborhood from private.event_search_documents d where d.event_id = search_index_test.event_id
  ) = 'Villa Crespo', 'un cambio de barrio reindexa el evento';

  update public.profiles set display_name = 'Casa Crespo' where id = author;
  assert (
    select publisher_name from private.event_search_documents d where d.event_id = search_index_test.event_id
  ) = 'Casa Crespo', 'un cambio de perfil reindexa el publicador';

  insert into public.events (
    id, author_id, agenda_id, slug, title, visibility, editorial_status, starts_at, ends_at, location_mode
  ) values (
    other_event, author, agenda, 'online', 'Charla online', 'public', 'published',
    now() + interval '2 days', now() + interval '2 days 1 hour', 'online'
  );
  assert (
    select place_name from private.event_search_documents d where d.event_id = other_event
  ) = 'Online';

  update public.events set deleted_at = now() where id = other_event;
  assert not exists (
    select from private.event_search_documents d where d.event_id = other_event
  ), 'un evento borrado sale del índice';
end;
$test$;

rollback;
