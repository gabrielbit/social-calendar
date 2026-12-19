-- Ejecutar como postgres en una base de prueba migrada. No deja datos.
begin;
set local plpgsql.check_asserts = on;
insert into auth.users(id) values
  ('b0100000-0000-4000-8000-000000000001'),
  ('b0100000-0000-4000-8000-000000000002');
insert into public.profiles(id, slug, display_name, is_private, bio, contact_email) values
  ('b0100000-0000-4000-8000-000000000001','test-privacidad-ana','Ana',true,'Bio','ana@example.org'),
  ('b0100000-0000-4000-8000-000000000002','test-privacidad-luz','Luz',false,null,null);
insert into public.agendas(id, owner_id, slug, title)
  select id, id, 'principal', 'Prueba' from public.profiles where slug in ('test-privacidad-ana','test-privacidad-luz');
insert into public.venues(id, name, created_by)
  select id, 'Sala privada', id from public.profiles where slug='test-privacidad-ana';
insert into public.events(author_id, agenda_id, venue_id, slug, title, visibility, editorial_status,
  starts_at, ends_at, cover_image_url)
select p.id, p.id, p.id, v::text, 'Prueba de privacidad', v, 'published', now(), now()+interval '1 hour',
  'https://example.org/storage/v1/object/public/media/' || p.id || '/events/cover.jpg'
from public.profiles p cross join unnest(enum_range(null::public.event_visibility)) as v
where slug='test-privacidad-ana';
insert into public.event_occurrences(id,event_id, starts_at, ends_at)
  select case when visibility='public' then author_id else gen_random_uuid() end, id, starts_at, ends_at
  from public.events where author_id='b0100000-0000-4000-8000-000000000001';
insert into public.agenda_event_pins(agenda_id, event_id, pin_type)
  select 'b0100000-0000-4000-8000-000000000002', id, 'include' from public.events
  where author_id='b0100000-0000-4000-8000-000000000001' and visibility='public';
insert into public.agenda_sources(agenda_id, source_profile_id)
  values ('b0100000-0000-4000-8000-000000000002', 'b0100000-0000-4000-8000-000000000001');
insert into storage.objects(bucket_id,name)
  values ('media','b0100000-0000-4000-8000-000000000001/events/cover.jpg');

set local role anon;
do $$
declare
  ana uuid := 'b0100000-0000-4000-8000-000000000001';
begin
  assert exists (select from public.search_people('test-privacidad-ana') where id=ana and is_private);
  assert exists (select from public.profiles_public where id=ana and bio is null and contact_email is null);
  assert not exists (select id from public.profiles where id=ana);
  assert not exists (select from public.venues where id=ana);
  assert not exists (select from public.agendas where owner_id=ana);
  assert not exists (select from public.event_occurrences where id=ana);
  assert not exists (select from public.agenda_occurrences(ana, now(), now()+interval '1 day', ana));
  assert not exists (select from storage.objects where name=ana||'/events/cover.jpg');
  assert not exists (select from public.search_plans('privacidad', now(), now()+interval '1 day','','')
    where author_slug='test-privacidad-ana');
end;
$$;

set local role service_role;
do $$
declare
  ana uuid := 'b0100000-0000-4000-8000-000000000001';
  luz uuid := 'b0100000-0000-4000-8000-000000000002';
begin
  assert public.change_follow(luz,ana,'follow') = 'pending';
  assert public.change_follow(luz,ana,'follow') = 'pending';
  assert not exists (select from public.agenda_occurrences(ana, now(), now()+interval '1 day', luz));
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'b0100000-0000-4000-8000-000000000002';
do $$
declare
  ana uuid := 'b0100000-0000-4000-8000-000000000001';
begin
  assert not has_function_privilege(current_user,'public.change_follow(uuid,uuid,text)','EXECUTE');
  assert not has_table_privilege(current_user,'public.follows','INSERT');
  assert not has_table_privilege(current_user,'public.profiles_public','UPDATE');
  assert not has_column_privilege(current_user,'public.profiles','birthday_year','SELECT');
  assert (select count(*) from public.follow_requests where following_id=ana) = 1;
  assert not public.can_read_profile(ana);
  assert not exists (select from public.events where author_id=ana);
  assert not exists (select from public.event_occurrences where id=ana);
  assert not exists (select from public.agenda_event_pins where agenda_id=auth.uid());
  assert not exists (select from public.agenda_sources where agenda_id=auth.uid());
end;
$$;

set local role service_role;
do $$
declare
  ana uuid := 'b0100000-0000-4000-8000-000000000001';
  luz uuid := 'b0100000-0000-4000-8000-000000000002';
begin
  assert public.change_follow(ana,luz,'reject') = 'none';
  assert public.change_follow(luz,ana,'follow') = 'pending';
  assert public.change_follow(luz,ana,'unfollow') = 'none';
  assert not exists (select from public.follow_requests where following_id=ana);
  assert public.change_follow(luz,ana,'follow') = 'pending';
  assert public.change_follow(ana,luz,'accept') = 'following';
  assert public.change_follow(ana,luz,'accept') = 'following';
  assert public.change_follow(luz,ana,'follow') = 'following';
  assert (select count(*) from public.agenda_occurrences(ana,now(),now()+interval '1 day',luz)) = 2;
  assert not exists (select from public.agenda_occurrences(ana,now(),now()+interval '1 day',null));
end;
$$;

set local role authenticated;
do $$
declare
  ana uuid := 'b0100000-0000-4000-8000-000000000001';
begin
  assert public.can_read_profile(ana);
  assert exists (select from public.profiles_public where id=ana and bio='Bio');
  assert (select count(*) from public.events where author_id=ana) = 2;
  assert exists (select from public.event_occurrences where id=ana);
  begin
    insert into public.agenda_sources(agenda_id,source_profile_id) values (auth.uid(),ana);
    raise exception 'Se pudo habilitar una fuente privada';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from public.search_plans('privacidad', now(), now()+interval '1 day','','')
    where author_slug='test-privacidad-ana') = 2;
  assert exists (select from storage.objects where name=ana||'/events/cover.jpg');
  assert not exists (select from public.agenda_occurrences(auth.uid(),now(),now()+interval '1 day'));
end;
$$;

set local role service_role;
select public.change_follow('b0100000-0000-4000-8000-000000000001','b0100000-0000-4000-8000-000000000002','remove');
set local role authenticated;
do $$
declare
  ana uuid := 'b0100000-0000-4000-8000-000000000001';
begin
  assert not public.can_read_profile(ana);
  assert not exists (select from public.event_occurrences where id=ana);
  assert not exists (select from storage.objects where name=ana||'/events/cover.jpg');
  assert not exists (select from public.agenda_occurrences(ana,now(),now()+interval '1 day'));
end;
$$;
set local request.jwt.claim.sub = 'b0100000-0000-4000-8000-000000000001';
update public.profiles set is_private=false where id=auth.uid();
set local role service_role;
do $$
declare
  ana uuid := 'b0100000-0000-4000-8000-000000000001';
  luz uuid := 'b0100000-0000-4000-8000-000000000002';
begin
  assert public.change_follow(luz,ana,'follow') = 'following';
  assert public.change_follow(luz,ana,'follow') = 'following';
  assert (select count(*) from public.agenda_occurrences(ana,now(),now()+interval '1 day',null)) = 2;
  assert (select count(*) from public.agenda_occurrences(luz,now(),now()+interval '1 day',null)) = 1;
end;
$$;
rollback;
