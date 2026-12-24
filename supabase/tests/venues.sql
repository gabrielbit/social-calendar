-- Ejecutar con psql -v ON_ERROR_STOP=1 -f supabase/tests/venues.sql
-- en la base local migrada. Cambiamos de usuario y rol, sin simular las RLS.
begin;
set local plpgsql.check_asserts = on;

do $test$
<<venues_test>>
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  agenda uuid := gen_random_uuid();
  public_event uuid := gen_random_uuid();
  private_event uuid := gen_random_uuid();
  place uuid := gen_random_uuid();
  home uuid := gen_random_uuid();
  duplicate uuid := gen_random_uuid();
  third_id uuid := gen_random_uuid();
  claim uuid := gen_random_uuid();
  rival_claim uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (owner_id), (other_id), (third_id);
  insert into public.profiles (id, slug, display_name, is_private) values
    (owner_id, owner_id::text, 'Dueña', false),
    (other_id, other_id::text, 'Otro', false),
    (third_id, third_id::text, 'Tercera', false);
  insert into public.agendas (id, owner_id, slug, title)
    values (agenda, owner_id, 'principal', 'Agenda principal');
  insert into public.venues (id, name, kind, slug, address, avatar_url, created_by, owner_id)
    values (place, 'Bebop Club', 'place', 'bebop-club', 'Moreno 364', 'https://example.supabase.co/storage/v1/object/public/media/bebop.jpg', owner_id, owner_id),
           (home, 'Casa', 'address', null, 'Mi calle 123', null, owner_id, owner_id);
  insert into public.events (id, author_id, agenda_id, slug, title, visibility, editorial_status, starts_at, ends_at, venue_id)
    values (public_event, owner_id, agenda, 'show-publico', 'Show público', 'public', 'published', now() + interval '1 day', now() + interval '1 day 2 hours', place),
           (private_event, owner_id, agenda, 'show-privado', 'Show privado', 'private', 'published', now() + interval '2 days', now() + interval '2 days 2 hours', place);
  insert into public.event_occurrences (event_id, starts_at, ends_at, cancelled)
    values (public_event, now() + interval '1 day', now() + interval '1 day 2 hours', false),
           (private_event, now() + interval '2 days', now() + interval '2 days 2 hours', false);

  -- Sin sesión: el lugar público se ve, la dirección ajena no.
  set local role anon;
  assert exists (select from public.venues where id = place);
  assert not exists (select from public.venues where id = home);
  -- Las ocurrencias del lugar respetan la audiencia de cada evento.
  assert (select array_agg(event_id order by starts_at) = array[public_event]
    from public.venue_occurrences(place, now(), now() + interval '7 days'));
  -- social_dates expone el lugar y usa su foto cuando el evento no tiene flyer.
  assert (select cover_image_url = 'https://example.supabase.co/storage/v1/object/public/media/bebop.jpg'
      and venue_slug = 'bebop-club' and venue_id = place
    from public.social_dates where event_id = public_event);
  assert (select count(*) = 0
    from public.social_dates where event_id = private_event);
  assert (select count(*) = 0
    from public.venue_occurrences(home, now(), now() + interval '7 days'));
  reset role;

  -- Otro usuario ve el lugar, puede seguirlo y asignarlo, pero no editarlo
  -- ni seguir una dirección privada.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', other_id::text, true);
  assert exists (select from public.venues where id = place);
  assert not exists (select from public.venues where id = home);
  assert (select array_agg(event_id order by starts_at) = array[public_event]
    from public.venue_occurrences(place, now(), now() + interval '7 days'));
  insert into public.venue_follows (follower_id, venue_id) values (other_id, place);
  begin
    insert into public.venue_follows (follower_id, venue_id) values (other_id, home);
    raise exception 'Siguió una dirección privada';
  exception when insufficient_privilege then null; end;
  assert public.venue_followers_count(place) = 1;
  begin
    update public.venues set name = 'Bebop de otro' where id = place;
    raise exception 'Editó un lugar ajeno';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.venue_follows (follower_id, venue_id) values (owner_id, place);
    raise exception 'Siguió un lugar en nombre de otro';
  exception when insufficient_privilege then null; end;

  -- La dueña edita por la API: con escritura directa podría verificarse sola.
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  begin
    update public.venues set verified_at = now() where id = place;
    raise exception 'La dueña se marcó como verificada';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.venues (name, kind, slug, created_by, verified_at)
      values ('Falso', 'place', 'falso-verificado', owner_id, now());
    raise exception 'Creó un lugar verificado';
  exception when insufficient_privilege then null; end;
  begin
    perform from public.venue_claims;
    raise exception 'Leyó los reclamos';
  exception when insufficient_privilege then null; end;
  assert (select count(*) = 1 from public.venue_follows where venue_id = place);
  assert (select count(*) = 2
    from public.venue_occurrences(place, now(), now() + interval '7 days'));

  -- Slug único entre lugares; una dirección no puede tener slug público.
  reset role;
  begin
    insert into public.venues (name, kind, slug, created_by, owner_id)
      values ('Bebop copia', 'place', 'bebop-club', owner_id, owner_id);
    raise exception 'Aceptó un slug duplicado';
  exception when unique_violation then null; end;
  begin
    insert into public.venues (name, kind, slug, created_by, owner_id)
      values ('Dirección con slug', 'address', 'mi-direccion', owner_id, owner_id);
    raise exception 'Aceptó un slug en una dirección';
  exception when check_violation then null; end;
  begin
    insert into public.venues (name, kind, slug, created_by, owner_id)
      values ('Lugar sin slug', 'place', null, owner_id, owner_id);
    raise exception 'Aceptó un lugar sin slug';
  exception when check_violation then null; end;

  -- Buscar por el nombre del lugar encuentra el lugar y sus fechas.
  set local role anon;
  assert (select count(*) = 1 from public.search_places('bebop') where slug = 'bebop-club' and not verified);
  assert (select count(*) = 1 from public.search_plans('bebop', now(), now() + interval '7 days', '', '')
    where venue_slug = 'bebop-club');
  assert (select venue_address = 'Moreno 364' from public.social_dates where event_id = public_event);
  assert public.venue_followers_count(place) = 1;
  reset role;

  -- Aprobar un reclamo cambia el dueño, verifica y cierra los demás pedidos.
  insert into public.venue_claims (id, venue_id, claimant_id, role, contact)
    values (claim, place, other_id, 'Encargado', 'otro@example.com'),
           (rival_claim, place, owner_id, 'Dueña', 'dueña@example.com');
  assert public.resolve_venue_claim(claim, owner_id, true, null) = place;
  assert (select v.owner_id = other_id and v.verified_at is not null and v.created_by = venues_test.owner_id
    from public.venues v where v.id = place);
  assert (select status = 'rejected' from public.venue_claims where id = rival_claim);
  assert not exists (select from public.venue_follows where venue_id = place and follower_id = other_id);
  begin
    perform public.resolve_venue_claim(claim, owner_id, false, null);
    raise exception 'Resolvió dos veces el mismo pedido';
  exception when object_not_in_prerequisite_state then null; end;

  -- Quien lo cargó deja de ver a los seguidores cuando el dueño es otro.
  insert into public.venue_follows (follower_id, venue_id) values (third_id, place);
  set local role authenticated;
  assert not exists (select from public.venue_follows where venue_id = place);
  perform set_config('request.jwt.claim.sub', other_id::text, true);
  assert exists (select from public.venue_follows where venue_id = place);
  begin
    perform public.resolve_venue_claim(rival_claim, other_id, true, null);
    raise exception 'Resolvió un pedido sin ser el servicio';
  exception when insufficient_privilege then null; end;
  reset role;

  -- Unir fichas mueve fechas y seguidores y completa lo que falta.
  insert into public.venues (id, name, kind, slug, city, google_place_id, created_by, owner_id)
    values (duplicate, 'Bebop (sótano)', 'place', 'bebop-sotano', 'Buenos Aires', 'google-bebop-test', owner_id, owner_id);
  insert into public.venue_follows (follower_id, venue_id) values (third_id, duplicate), (other_id, duplicate);
  update public.events set venue_id = duplicate where id = private_event;
  assert public.merge_venues(duplicate, place) = 1;
  assert not exists (select from public.venues where id = duplicate);
  assert (select venue_id = place from public.events where id = private_event);
  assert (select array_agg(follower_id) = array[third_id] from public.venue_follows where venue_id = place);
  assert (select city = 'Buenos Aires' and google_place_id = 'google-bebop-test' and address = 'Moreno 364'
    from public.venues where id = place);
  begin
    perform public.merge_venues(place, home);
    raise exception 'Unió un lugar dentro de una dirección privada';
  exception when invalid_parameter_value then null; end;

  -- Al pasar el catálogo al publicador, la dirección sigue visible en el evento.
  update public.events set venue_id = home where id = public_event;
  insert into public.agendas (owner_id, slug, title, is_primary)
    values (third_id, 'principal', 'Agenda principal', true);
  assert public.reassign_catalog_events(owner_id::text, third_id) = 1;
  set local role anon;
  assert (select venue_name = 'Casa' and venue_slug is null
    from public.social_dates where event_id = public_event);
  reset role;
end;
$test$;

rollback;
