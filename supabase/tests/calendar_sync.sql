-- Ejecutar sólo sobre una base de prueba ya migrada. No requiere cuentas OAuth.
begin;
do $$
declare
  viewer uuid := gen_random_uuid();
  author uuid := gen_random_uuid();
  agenda uuid := gen_random_uuid();
  event_id uuid := gen_random_uuid();
  day_id uuid := gen_random_uuid();
  conn uuid;
  lease uuid := gen_random_uuid();
  task jsonb;
  copy_id uuid;
begin
  if has_column_privilege('authenticated','public.calendar_connections','encrypted_tokens','SELECT')
    or has_column_privilege('authenticated','public.calendar_connections','sync_going','UPDATE')
    or not has_column_privilege('authenticated','public.calendar_connections','sync_going','SELECT')
    or has_table_privilege('authenticated','public.external_event_syncs','UPDATE')
    or has_function_privilege('anon','public.calendar_claim(uuid,uuid)','EXECUTE')
    then raise exception 'permisos de calendario expuestos'; end if;

  insert into auth.users(id) values (viewer), (author);
  insert into public.profiles(id,slug,display_name) values
    (viewer,viewer::text,'Persona'), (author,author::text,'Autor');
  insert into public.agendas(id,owner_id,slug,title) values (agenda,author,'danza','Danza');
  insert into public.events(id,author_id,agenda_id,slug,title,visibility,editorial_status,starts_at,ends_at)
    values (event_id,author,agenda,'clase','Clase','public','published',now()+interval '1 day',now()+interval '2 days');
  insert into public.event_occurrences(id,event_id,starts_at,ends_at)
    values (day_id,event_id,now()+interval '1 day',now()+interval '2 days');
  insert into public.event_rsvps(user_id,occurrence_id,status) values (viewer,day_id,'going');
  if not public.calendar_connect(viewer,'google','sub','persona@example.com','simulado')
    then raise exception 'conexión rechazada'; end if;
  select id into strict conn from public.calendar_connections where user_id = viewer;
  perform public.calendar_claim(conn,lease);
  if public.calendar_next(conn,lease) is not null then raise exception 'se exportó RSVP antiguo'; end if;
  if not exists (select from public.outbox_jobs where job_type='calendar_sync' and payload->>'connectionId'=conn::text)
    then raise exception 'no se generó reconciliación inicial'; end if;
  update public.outbox_jobs set status='processing' where payload->>'connectionId'=conn::text;
  update public.calendar_connections set external_calendar_id='separado' where id=conn;
  update public.event_rsvps set confirmed_privately=true where user_id=viewer;
  if not exists (select from public.outbox_jobs where status='pending' and payload->>'connectionId'=conn::text)
    then raise exception 'falta trigger de Voy durante procesamiento'; end if;
  task := public.calendar_next(conn,lease);
  copy_id := (task->>'sync_id')::uuid;
  if copy_id is null or task->'content'->>'title' <> 'Clase' then raise exception 'sin alta'; end if;
  if not public.calendar_prepare(conn,lease,copy_id,task->>'version')
    then raise exception 'rechazó alta vigente'; end if;
  perform public.calendar_record(conn,lease,copy_id,'remoto','v1',task->>'version',now()+interval '1 day');
  if public.calendar_next(conn,lease) is not null then raise exception 'duplicado'; end if;
  update public.event_occurrences set starts_at=starts_at+interval '1 hour' where id=day_id;
  update public.events set title='Nuevo título' where id=event_id;
  task := public.calendar_next(conn,lease);
  if task->>'external_event_id' is distinct from 'remoto' or task->'content'->>'title' <> 'Nuevo título'
    then raise exception 'reprogramación sin ID estable'; end if;
  update public.event_rsvps set status='not_going' where user_id=viewer;
  if public.calendar_prepare(conn,lease,copy_id,task->>'version')
    then raise exception 'aceptó PATCH obsoleto'; end if;
  -- Simular la respuesta tardía de un PATCH que coincidió con "Ya no voy".
  perform public.calendar_record(conn,lease,copy_id,'remoto','v2',task->>'version',now()+interval '1 day');
  task := public.calendar_next(conn,lease);
  if task->>'external_event_id' is distinct from 'remoto' or task->>'content' is not null
    then raise exception 'baja perdida por respuesta tardía'; end if;
  if not public.calendar_prepare(conn,lease,copy_id,null)
    then raise exception 'rechazó baja vigente'; end if;
  update public.event_rsvps set status='going' where user_id=viewer;
  if public.calendar_prepare(conn,lease,copy_id,null) then raise exception 'baja obsoleta'; end if;
  if public.calendar_next(conn,lease)->>'content' is null then raise exception 'baja incierta sin revisar'; end if;
  update public.profiles set is_private=true where id=author;
  if public.calendar_next(conn,lease)->>'content' is not null then raise exception 'perfil restringido'; end if;
  insert into public.follows(follower_id,following_id) values(viewer,author);
  if (public.calendar_status_for(viewer)->>'count')::int <> 1 then raise exception 'seguidor aceptado'; end if;
  delete from public.follows where follower_id=viewer;
  if (public.calendar_status_for(viewer)->>'count')::int <> 0 then raise exception 'exseguidor'; end if;
  update public.profiles set is_private=false where id=author;
  update public.event_occurrences set cancelled=true where id=day_id;
  task := public.calendar_next(conn,lease);
  if task->>'external_event_id' is distinct from 'remoto' or task->>'content' is not null
    then raise exception 'sin baja por cancelación'; end if;
  delete from public.event_occurrences where id=day_id;
  if public.calendar_next(conn,lease)->>'external_event_id' is distinct from 'remoto'
    then raise exception 'borrado en cascada perdió la referencia'; end if;
  perform public.calendar_record(conn,lease,copy_id,null,null,null,null);
  if public.calendar_next(conn,lease) is not null then raise exception 'baja no completada'; end if;
  update public.calendar_connections set lease_id=null,lease_until=null,status='reconnect' where id=conn;
  if public.calendar_connect(viewer,'google','otra','otra@example.com','simulado')
    then raise exception 'reutilizó IDs de otra cuenta'; end if;
  if not public.calendar_connect(viewer,'google','sub','persona@example.com','renovado')
    then raise exception 'reconexión rechazada'; end if;
  perform public.calendar_recover();
end $$;

-- El alta automática es opcional: se puede conectar y no copiar «Voy».
do $$
declare
  viewer uuid := gen_random_uuid();
  author uuid := gen_random_uuid();
  agenda uuid := gen_random_uuid();
  event_id uuid := gen_random_uuid();
  day_id uuid := gen_random_uuid();
  conn uuid;
  lease uuid := gen_random_uuid();
  task jsonb;
  copy_id uuid;
begin
  insert into auth.users(id) values (viewer), (author);
  insert into public.profiles(id,slug,display_name) values
    (viewer,viewer::text,'Persona'), (author,author::text,'Autor');
  insert into public.agendas(id,owner_id,slug,title) values (agenda,author,'danza','Danza');
  insert into public.events(id,author_id,agenda_id,slug,title,visibility,editorial_status,starts_at,ends_at)
    values (event_id,author,agenda,'clase','Clase','public','published',now()+interval '1 day',now()+interval '2 days');
  insert into public.event_occurrences(id,event_id,starts_at,ends_at)
    values (day_id,event_id,now()+interval '1 day',now()+interval '2 days');
  insert into public.event_rsvps(user_id,occurrence_id,status,confirmed_privately)
    values (viewer,day_id,'going',true);
  if not public.calendar_connect(viewer,'google','sub','persona@example.com','simulado',false)
    then raise exception 'conexión sin alta rechazada'; end if;
  select id into strict conn from public.calendar_connections where user_id = viewer;
  if (select sync_going from public.calendar_connections where id = conn)
    then raise exception 'conectó con alta automática'; end if;
  if (public.calendar_status_for(viewer)->'connections'->0->>'syncGoing')::boolean
    then raise exception 'el estado ocultó la opción apagada'; end if;
  update public.calendar_connections set external_calendar_id='separado' where id=conn;
  perform public.calendar_claim(conn,lease);
  if public.calendar_next(conn,lease) is not null then raise exception 'copió un Voy con la opción apagada'; end if;
  update public.outbox_jobs set status='done' where payload->>'connectionId'=conn::text;
  update public.calendar_connections set sync_going=true, lease_id=null, lease_until=null where id=conn;
  if not exists (select from public.outbox_jobs where job_type='calendar_sync' and status='pending'
      and payload->>'connectionId'=conn::text)
    then raise exception 'activar el alta no encoló la copia'; end if;
  perform public.calendar_claim(conn,lease);
  task := public.calendar_next(conn,lease);
  copy_id := (task->>'sync_id')::uuid;
  if copy_id is null or task->'content'->>'title' <> 'Clase' then raise exception 'activar no dio de alta'; end if;
  perform public.calendar_record(conn,lease,copy_id,'remoto','v1',task->>'version',now()+interval '1 day');
  update public.calendar_connections set sync_going=false, lease_id=null, lease_until=null where id=conn;
  perform public.calendar_claim(conn,lease);
  task := public.calendar_next(conn,lease);
  if task->>'external_event_id' is distinct from 'remoto' or task->>'content' is not null
    then raise exception 'apagar el alta no retiró la copia'; end if;
end $$;
rollback;
