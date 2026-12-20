-- Ejecutar con psql -v ON_ERROR_STOP=1 -f supabase/tests/private_groups.sql
-- en la base local migrada. Cambiamos de usuario y rol, sin simular las RLS.
begin;
set local plpgsql.check_asserts = on;

do $test$
declare
  admin_id uuid := gen_random_uuid();
  member_id uuid := gen_random_uuid();
  author_id uuid := gen_random_uuid();
  agenda uuid := gen_random_uuid();
  event uuid := gen_random_uuid();
  occurrence uuid := gen_random_uuid();
  expired uuid := gen_random_uuid();
  cancelled uuid := gen_random_uuid();
  dance uuid;
  music uuid;
  invite uuid;
  old_invite uuid;
  invalid uuid;
begin
  insert into auth.users (id) values (admin_id), (member_id), (author_id);
  insert into public.profiles (id, slug, display_name, is_private) values
    (admin_id, admin_id::text, 'Ana', false),
    (member_id, member_id::text, 'Nico', true),
    (author_id, author_id::text, 'Autora', false);
  insert into public.agendas (id, owner_id, slug, title)
    values (agenda, author_id, 'clases', 'Clases');
  insert into public.events (id, author_id, agenda_id, slug, title, visibility, editorial_status, starts_at, ends_at)
    values (event, author_id, agenda, 'taller', 'Taller', 'public', 'published', now(), now() + interval '1 hour');
  insert into public.event_occurrences (id, event_id, starts_at, ends_at, cancelled) values
    (occurrence, event, now(), now() + interval '1 hour', false),
    (expired, event, now() - interval '2 hours', now() - interval '1 hour', false),
    (cancelled, event, now() + interval '2 hours', now() + interval '3 hours', true);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  dance := public.create_plan_group(' Danza ');
  music := public.create_plan_group('Música');
  assert (select name = 'Danza' and owner_id = admin_id from public.plan_groups where id = dance);
  assert (select count(*) = 2 from public.group_members);
  begin
    perform public.create_plan_group('  ');
    raise exception 'Aceptó nombre vacío';
  exception when check_violation then null; end;
  begin
    perform public.remove_group_member(dance, admin_id);
    raise exception 'El grupo quedó sin administrador';
  exception when insufficient_privilege then null; end;
  select token into old_invite from public.manage_group_invitation(dance, true);
  select token into invite from public.manage_group_invitation(dance, true);
  assert invite <> old_invite;
  assert not exists (select from public.preview_group_invitation(old_invite));
  assert (select expires_at > now() + interval '6 days' from public.group_invitations where group_id = dance);

  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  assert (select name is null from public.preview_group_invitation(invite));
  assert not has_table_privilege('public.plan_groups', 'select');
  assert not has_table_privilege('public.group_plans', 'select');
  assert not has_table_privilege('public.group_series', 'select');
  assert not has_function_privilege('public.accept_group_invitation(uuid)', 'execute');
  assert not has_function_privilege('public.edit_group_plans(uuid, uuid[], uuid[], text)', 'execute');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  assert (select name = 'Danza' from public.preview_group_invitation(invite));
  assert not exists (select from public.plan_groups);
  assert not exists (select from public.group_roster);
  assert not exists (select from public.group_invitations);
  assert not has_column_privilege('public.group_invitations', 'token_hash', 'select');
  assert not has_table_privilege('public.group_members', 'insert');
  assert not has_table_privilege('public.group_plans', 'insert');
  assert not has_table_privilege('public.group_plans', 'delete');
  assert not has_table_privilege('public.plan_groups', 'update');
  begin
    perform public.edit_group_plans(occurrence, array[dance], '{}');
    raise exception 'Un invitado aportó antes de aceptar';
  exception when insufficient_privilege then null; end;
  assert public.accept_group_invitation(invite) = dance;
  assert public.accept_group_invitation(invite) = dance;
  assert (select count(*) = 1 from public.plan_groups);
  assert (select count(*) = 2 from public.group_members);
  assert not exists (select from public.group_invitations);
  assert not exists (select from public.follows);
  begin
    perform public.manage_group_invitation(dance, false);
    raise exception 'Un miembro revocó el enlace';
  exception when insufficient_privilege then null; end;
  begin
    perform public.remove_group_member(dance, admin_id);
    raise exception 'Un miembro quitó a quien administra';
  exception when insufficient_privilege then null; end;

  -- Ninguna modificación parcial si un destino no pertenece al usuario.
  begin
    perform public.edit_group_plans(occurrence, array[dance, music], '{}');
    raise exception 'Se incorporó una fecha en un grupo ajeno';
  exception when insufficient_privilege then null; end;
  assert not exists (select from public.group_plans);
  foreach invalid in array array[expired, cancelled] loop
    begin
      perform public.edit_group_plans(invalid, array[dance], '{}');
      raise exception 'Se incorporó una fecha inactiva';
    exception when insufficient_privilege then null; end;
  end loop;

  perform public.edit_group_plans(occurrence, array[dance, dance], '{}');
  assert (select count(*) = 1 from public.group_plans);
  assert not exists (select from public.group_series);
  assert not exists (select from public.plan_saves);
  assert not exists (select from public.plan_reposts where user_id = member_id);
  perform public.edit_group_plans(occurrence, '{}', array[dance]);
  assert not exists (select from public.group_plans);
  perform public.edit_group_plans(occurrence, array[dance], '{}');

  perform set_config('request.jwt.claim.sub', author_id::text, true);
  assert not exists (select from public.group_plans);
  assert not exists (select from public.group_roster);
  assert (select contributions = '[]'::jsonb from public.my_plan_context(array[occurrence]));
  assert public.accept_group_invitation(invite) = dance;
  assert (select contributions->0->>'name' = 'Nico' from public.my_plan_context(array[occurrence]));
  begin
    perform public.remove_group_member(dance, member_id);
    raise exception 'Un miembro expulsó a otro';
  exception when insufficient_privilege then null; end;
  begin
    perform public.edit_group_plans(occurrence, '{}', array[dance]);
    raise exception 'El autor quitó un aporte ajeno';
  exception when insufficient_privilege then null; end;
  perform public.remove_group_member(dance, author_id);
  assert not exists (select from public.group_plans);
  assert not exists (select from public.plan_groups);

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  assert (select display_name = 'Nico' from public.group_roster where user_id = member_id);
  perform public.edit_group_plans(occurrence, array[music, dance], '{}');
  assert (select count(*) = 2 from public.group_plans);
  assert (select added_by = member_id from public.group_plans where group_id = dance);
  assert (select jsonb_array_length(contributions) = 2 and not saved and not going
          from public.my_plan_context(array[occurrence]));
  perform public.set_plan_state(occurrence, 'save');
  perform public.edit_group_plans(occurrence, '{}', array[dance, music]);
  assert not exists (select from public.group_plans);
  assert exists (select from public.plan_saves where occurrence_id = occurrence);
  perform public.edit_group_plans(occurrence, array[dance], '{}');

  -- Una serie se suma entera y las fechas nuevas heredan el aporte.
  reset role;
  update public.events set rrule = 'FREQ=WEEKLY' where id = event;
  insert into public.event_occurrences (event_id, starts_at, ends_at)
    values (event, now() + interval '7 days', now() + interval '7 days 1 hour');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.edit_group_plans(occurrence, '{}', array[dance]);
  perform public.edit_group_plans(occurrence, array[dance], '{}', 'series');
  assert (select count(*) = 2 from public.group_plans where group_id = dance);
  assert exists (select from public.group_series where group_id = dance and event_id = event);
  reset role;
  insert into public.event_occurrences (event_id, starts_at, ends_at)
    values (event, now() + interval '14 days', now() + interval '14 days 1 hour');
  set local role authenticated;
  assert (select count(*) = 3 from public.group_plans where group_id = dance);
  perform public.edit_group_plans(occurrence, '{}', array[dance], 'occurrence');
  assert (select count(*) = 2 from public.group_plans where group_id = dance);
  assert exists (select from public.group_series where group_id = dance and event_id = event);
  perform public.edit_group_plans(occurrence, array[dance], '{}', 'series');
  perform public.edit_group_plans(occurrence, '{}', array[dance], 'series');
  assert not exists (select from public.group_plans where group_id = dance);
  assert not exists (select from public.group_series where group_id = dance);
  perform public.edit_group_plans(occurrence, array[dance], '{}');

  -- Retirar visibilidad de origen oculta incluso aportes previos.
  reset role;
  update public.profiles set is_private = true where id = author_id;
  set local role authenticated;
  assert not exists (select from public.group_plans);
  begin
    perform public.edit_group_plans(occurrence, array[music], '{}');
    raise exception 'Se incorporó un plan de origen privado';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.profiles set is_private = false where id = author_id;
  update public.events set visibility = 'shared' where id = event;
  set local role authenticated;
  assert not exists (select from public.group_plans);
  begin
    perform public.edit_group_plans(occurrence, array[music], '{}');
    raise exception 'Se redistribuyó una ficha no pública';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.events set visibility = 'public' where id = event;
  update public.event_occurrences set cancelled = true where id = occurrence;
  set local role authenticated;
  assert not exists (select from public.group_plans);
  reset role;
  update public.event_occurrences set cancelled = false where id = occurrence;
  set local role authenticated;
  assert (select count(*) = 1 from public.group_plans);
  perform public.remove_group_member(dance, member_id);
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  assert not exists (select from public.group_roster);
  assert not exists (select from public.plan_groups);
  assert not exists (select from public.group_plans);
  assert not exists (select from public.plan_saves);
  assert (select contributions = '[]'::jsonb and not saved from public.my_plan_context(array[occurrence]));
  begin
    perform public.edit_group_plans(occurrence, array[dance], '{}');
    raise exception 'La expulsión no retiró el permiso de escritura';
  exception when insufficient_privilege then null; end;
  begin
    perform public.accept_group_invitation(invite);
    raise exception 'La expulsión dejó vigente un enlace anterior';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  select token into invite from public.manage_group_invitation(dance, true);
  perform public.manage_group_invitation(dance, false);
  assert not exists (select from public.preview_group_invitation(invite));
  select token into invite from public.manage_group_invitation(dance, true);
  reset role;
  update public.group_invitations set expires_at = now() - interval '1 second' where group_id = dance;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  assert not exists (select from public.preview_group_invitation(invite));
  begin
    perform public.accept_group_invitation(invite);
    raise exception 'Se aceptó un enlace vencido';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$test$;

rollback;
