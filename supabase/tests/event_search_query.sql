-- Ejecutar con psql -v ON_ERROR_STOP=1 -f supabase/tests/event_search_query.sql
-- sobre una base migrada. La búsqueda aplica permisos antes de ordenar y no guarda visitas.
begin;
set local plpgsql.check_asserts = on;

do $test$
<<search_query_test>>
declare
  author uuid := 'c0100000-0000-4000-8000-000000000001';
  follower uuid := 'c0100000-0000-4000-8000-000000000002';
  stranger uuid := 'c0100000-0000-4000-8000-000000000003';
  agenda uuid := gen_random_uuid();
  venue uuid := gen_random_uuid();
  public_event uuid := gen_random_uuid();
  private_event uuid := gen_random_uuid();
  other_event uuid := gen_random_uuid();
  going_occ uuid := gen_random_uuid();
  saved_occ uuid := gen_random_uuid();
  plain_occ uuid := gen_random_uuid();
  private_occ uuid := gen_random_uuid();
  other_occ uuid := gen_random_uuid();
  embedding jsonb;
  hash text;
  hits integer;
  first_label text;
  first_occ uuid;
begin
  if has_function_privilege('anon', 'public.search_index_match_text(text,integer)', 'execute') then
    raise exception 'el índice interno quedó expuesto';
  end if;

  insert into auth.users (id) values (author), (follower), (stranger);
  insert into public.profiles (id, slug, display_name, is_private) values
    (author, 'casa-busqueda', 'Casa Búsqueda', false),
    (follower, 'lector-seguidor', 'Lector', false),
    (stranger, 'lector-ajeno', 'Ajeno', false);
  insert into public.agendas (id, owner_id, slug, title) values (agenda, author, 'principal', 'Agenda');
  insert into public.venues (id, name, address, city, zone, created_by)
    values (venue, 'Club Almagro', 'Medrano 700', 'Buenos Aires', 'Almagro', author);

  insert into public.events (
    id, author_id, agenda_id, venue_id, slug, title, description_html,
    visibility, editorial_status, starts_at, ends_at
  ) values
    (public_event, author, agenda, venue, 'clase-almagro', 'Clase de tango',
     '<p>Práctica abierta.</p>', 'public', 'published',
     now() - interval '20 days', now() - interval '20 days' + interval '2 hours'),
    (private_event, author, agenda, venue, 'ensayo-privado', 'Ensayo privado Almagro',
     '<p>Solo el autor.</p>', 'private', 'published',
     now() - interval '18 days', now() - interval '18 days' + interval '2 hours'),
    (other_event, author, agenda, venue, 'milonga-otra', 'Milonga distinta',
     '<p>Otra noche.</p>', 'public', 'published',
     now() - interval '10 days', now() - interval '10 days' + interval '2 hours');

  insert into public.event_occurrences (id, event_id, starts_at, ends_at) values
    (going_occ, public_event, now() - interval '20 days', now() - interval '20 days' + interval '2 hours'),
    (saved_occ, other_event, now() - interval '10 days', now() - interval '10 days' + interval '2 hours'),
    (plain_occ, public_event, now() - interval '40 days', now() - interval '40 days' + interval '2 hours'),
    (private_occ, private_event, now() - interval '18 days', now() - interval '18 days' + interval '2 hours');

  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  assert exists (
    select from public.search_events('Almagro', null, now() - interval '60 days', now(), '', '', 40, true)
    where event_id = public_event and memory_label is null
  ), 'sin sesión encuentra el evento público por texto y no personaliza';
  reset role;

  insert into public.follows (follower_id, following_id) values (follower, author);
  update public.profiles set is_private = true where id = author;

  insert into public.event_rsvps (user_id, occurrence_id, status, profile_visible, confirmed_privately)
    values (follower, going_occ, 'going', false, true);
  insert into public.plan_saves (user_id, occurrence_id) values (follower, saved_occ);

  select jsonb_agg(case when n = 1 then 1 else 0 end) into embedding from generate_series(1, 384) as n;
  select content_hash into hash from private.event_search_documents d where d.event_id = public_event;
  perform public.search_index_apply_embedding(public_event, hash, 'multilingual-e5-small', embedding, '[]'::jsonb);

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  select count(*) into hits from public.search_events('Almagro', null, now() - interval '60 days', now(), '', '', 40, true);
  assert hits = 0, 'sin acceso al perfil privado no aparecen sus eventos';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', follower::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', follower, 'role', 'authenticated')::text, true);

  select memory_label, occurrence_id into first_label, first_occ
  from public.search_events('Almagro', embedding, now() - interval '60 days', now(), '', '', 40, true)
  limit 1;
  assert first_label = 'Marcaste Voy', 'entre resultados relevantes prioriza Marcaste Voy';
  assert first_occ = going_occ, 'el recuerdo se cruza por occurrence_id';
  assert not exists (
    select from public.search_events('Almagro', null, now() - interval '60 days', now(), '', '', 40, true)
    where occurrence_id = private_occ
  ), 'un seguidor no ve el evento privado del autor';
  assert exists (
    select from public.search_events('Almagro', null, now() - interval '60 days', now(), '', '', 40, true)
    where memory_label = 'Lo guardaste' and occurrence_id = saved_occ
  ), 'también reconoce un guardado propio';
  assert not exists (select from public.week_visits where user_id = follower), 'la búsqueda no registra visitas';

  perform set_config('request.jwt.claim.sub', author::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', author, 'role', 'authenticated')::text, true);
  assert exists (
    select from public.search_events('privado', null, now() - interval '60 days', now(), '', '', 40, true)
    where occurrence_id = private_occ
  ), 'el autor encuentra su evento privado';

  reset role;
  delete from public.follows where follower_id = follower and following_id = author;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', follower::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', follower, 'role', 'authenticated')::text, true);
  select count(*) into hits from public.search_events('Almagro', null, now() - interval '60 days', now(), '', '', 40, true);
  assert hits = 0, 'revocar el seguimiento oculta los resultados en la siguiente búsqueda';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', stranger::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  assert not exists (
    select from public.search_events('Almagro', embedding, now() - interval '60 days', now(), '', '', 40, true)
    where memory_label is not null
  ), 'nadie ve la actividad de otra persona';
end;
$test$;

rollback;
