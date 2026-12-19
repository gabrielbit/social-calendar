-- Publicar un plan lo deja en Mi agenda del autor, también en cada fecha nueva.
create function private.save_own_occurrence()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author uuid;
begin
  if new.cancelled then
    return new;
  end if;
  select e.author_id into author
  from public.events e
  where e.id = new.event_id and e.deleted_at is null;
  if author is null then
    return new;
  end if;
  insert into public.plan_saves(user_id, occurrence_id, reviewed)
  values (author, new.id, private.plan_snapshot(new.id))
  on conflict do nothing;
  return new;
end;
$$;

create trigger save_own_occurrence
after insert on public.event_occurrences
for each row execute function private.save_own_occurrence();

insert into public.plan_saves(user_id, occurrence_id, reviewed)
select e.author_id, o.id, private.plan_snapshot(o.id)
from public.event_occurrences o
join public.events e on e.id = o.event_id
where e.deleted_at is null and not o.cancelled
on conflict do nothing;
