-- Run after all migrations against a local test project. Nothing persists.
begin;
insert into auth.users(id) values
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002'),
 ('00000000-0000-4000-8000-000000000003');
insert into profiles(id,slug,display_name,is_private) values
 ('00000000-0000-4000-8000-000000000001','test-plan-ana','Ana',false),
 ('00000000-0000-4000-8000-000000000002','test-plan-nico','Nico',true),
 ('00000000-0000-4000-8000-000000000003','test-plan-luz','Luz',false);
insert into agendas(id,owner_id,slug,title) values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','principal','Clases');
insert into events(id,agenda_id,author_id,slug,title,visibility,editorial_status,starts_at,ends_at) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000001','test-clase','Clase','public','published',now()+interval '1 day',now()+interval '25 hours');
insert into event_occurrences(id,event_id,starts_at,ends_at) values
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',now()+interval '1 day',now()+interval '25 hours'),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001',now()+interval '2 days',now()+interval '49 hours');
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
select set_plan_state('30000000-0000-4000-8000-000000000001','repost','Solo para mis seguidores');
select set_plan_state('30000000-0000-4000-8000-000000000001','going');
select set_plan_state('30000000-0000-4000-8000-000000000001','going');
do $$
declare
  gid uuid;
  occ uuid := '30000000-0000-4000-8000-000000000001';
begin
  gid := create_plan_group('Danza');
  perform edit_group_plans(occ,array[gid],'{}');
  assert (select saved and going and jsonb_array_length(contributions)=1 from my_plan_context(array[occ]));
  assert (select count(*)=1 from event_rsvps);
  assert (select count(*)=1 from plan_saves);
  assert (select count(*)=0 from plan_changes());
  assert (select visit_week() is null);
  assert (select visit_week() is null);
end $$;
reset role;
set local request.jwt.claim.sub='';
set local role anon;
do $$ begin
  assert (select reposts='[]'::jsonb from social_dates where occurrence_id='30000000-0000-4000-8000-000000000001');
  assert not exists(select from event_rsvps);
end $$;
reset role;
set local role service_role;
select change_follow('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','follow');
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000003';
do $$ begin
  assert not exists(select from plan_reposts);
  assert not exists(select from plan_groups);
  assert not exists(select from event_rsvps);
  assert not exists(select occurrence_id from plan_saves);
end $$;
set local role service_role;
select change_follow('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','accept');
set local role authenticated;
select set_plan_state('30000000-0000-4000-8000-000000000001','repost','También lo recomiendo');
do $$
declare occ uuid := '30000000-0000-4000-8000-000000000001';
begin
  assert (select jsonb_array_length(reposts)=2 from social_dates where occurrence_id=occ);
  assert (select not saved and not going and contributions='[]'::jsonb from my_plan_context(array[occ]));
  assert (select reposts='[]'::jsonb from social_dates where occurrence_id='30000000-0000-4000-8000-000000000002');
end $$;
reset role;
update event_occurrences set starts_at=starts_at+interval '1 hour',ends_at=ends_at+interval '1 hour'
  where id='30000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
do $$
declare occ uuid := '30000000-0000-4000-8000-000000000001';
begin
  assert (select going and previous<>current_details from plan_changes());
  perform set_plan_state(occ,'review');
  assert not exists(select from plan_changes());
  perform set_plan_state(occ,'not_going');
  assert (select saved and not going from my_plan_context(array[occ]));
end $$;
reset role;
update profiles set is_private=true where slug='test-plan-ana';
set local role authenticated;
do $$ begin
  assert (select title is null and previous is null and current_details is null from plan_changes());
  assert not exists(select from plan_reposts);
  assert not exists(select from group_plans);
  assert not exists(select from social_dates where author_slug='test-plan-ana');
end $$;
rollback;
