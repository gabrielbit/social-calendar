-- Ejecutar con psql -v ON_ERROR_STOP=1 -f supabase/tests/venues.sql
-- en la base local migrada. Cambiamos de usuario y rol, sin simular las RLS.
begin;
set local plpgsql.check_asserts = on;

do $test$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  agenda uuid := gen_random_uuid();
  public_event uuid := gen_random_uuid();
  private_event uuid := gen_random_uuid();
  place uuid := gen_random_uuid();
  address uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (owner_id), (other_id);
  insert into public.profiles (id, slug, display_name, is_private) values
    (owner_id, owner_id::text, 'Dueña', false),
    (other_id, other_id::text, 'Otro', false);
  insert into public.agendas (id, owner_id, slug, title)
    values (agenda, owner_id, 'principal', 'Agenda principal');
  insert into public.venues (id, name, kind, slug, address, avatar_url, created_by, owner_id)
    values (place, 'Bebop Club', 'place', 'bebop-club', 'Moreno 364', 'https://example.supabase.co/storage/v1/object/public/media/bebop.jpg', owner_id, owner_id),
           (address, 'Casa', 'address', null, 'Mi calle 123', owner_id, owner_id);
  insert into public.events (id, author_id, agenda_id, slug, title, visibility, editorial_status, starts_at, ends_at, venue_id)
    values (public_event, owner_id, agenda, 'show-publico', 'Show público', 'public', 'published', now() + interval '1 day', now() + interval '1 day 2 hours', place),
           (private_event, owner_id, agenda, 'show-privado', 'Show privado', 'private', 'published', now() + interval '2 days', now() + interval '2 days 2 hours', place);
  insert into public.event_occurrences (event_id, starts_at, ends_at, cancelled)
    values (public_event, now() + interval '1 day', now() + interval '1 day 2 hours', false),
           (private_event, now() + interval '2 days', now() + interval '2 days 2 hours', false);

  -- Sin sesión: el lugar público se ve, la dirección ajena no.
  set local role anon;
  assert exists (select from public.venues where id = place);
  assert not exists (select from public.venues where id = address);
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
    from public.venue_occurrences(address, now(), now() + interval '7 days'));
  reset role;

  -- Otro usuario ve el lugar, puede seguirlo y asignarlo, pero no editarlo
  -- ni seguir una dirección privada.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', other_id::text, true);
  assert exists (select from public.venues where id = place);
  assert not exists (select from public.venues where id = address);
  assert (select array_agg(event_id order by starts_at) = array[public_event]
    from public.venue_occurrences(place, now(), now() + interval '7 days'));
  insert into public.venue_follows (follower_id, venue_id) values (other_id, place);
  begin
    insert into public.venue_follows (follower_id, venue_id) values (other_id, address);
    raise exception 'Siguió una dirección privada';
  exception when insufficient_privilege then null; end;
  update public.venues set name = 'Bebop de otro' where id = place;
  assert (select name = 'Bebop Club' from public.venues where id = place);
  begin
    insert into public.venue_follows (follower_id, venue_id) values (owner_id, place);
    raise exception 'Siguió un lugar en nombre de otro';
  exception when insufficient_privilege then null; end;

  -- La dueña sí edita su lugar y ve también su evento privado en el lugar.
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  update public.venues set name = 'Bebop Club de Jazz' where id = place;
  assert (select name = 'Bebop Club de Jazz' from public.venues where id = place);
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
  reset role;
end;
$test$;

rollback;
