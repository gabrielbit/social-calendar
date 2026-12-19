-- Una agenda grupal no es una agenda pública ni una relación de seguimiento.
create table public.plan_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80 and name ~ '[^[:space:]]'),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.plan_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id, group_id);

-- Un solo enlace reutilizable por grupo. El token solo se entrega al emitirlo.
create table public.group_invitations (
  group_id uuid primary key references public.plan_groups(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null
);

create table public.group_plans (
  group_id uuid not null references public.plan_groups(id) on delete cascade,
  occurrence_id uuid not null references public.event_occurrences(id) on delete cascade,
  added_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, occurrence_id)
);
create index group_plans_occurrence_idx on public.group_plans (occurrence_id);

alter table public.plan_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invitations enable row level security;
alter table public.group_plans enable row level security;

-- No heredar permisos de escritura de los permisos por defecto de la Data API.
revoke all on public.plan_groups, public.group_members, public.group_invitations,
  public.group_plans from public, anon, authenticated;
grant select on public.plan_groups, public.group_members, public.group_plans to authenticated;
grant select (group_id, expires_at) on public.group_invitations to authenticated;

-- Sin parámetro de usuario: tampoco permite consultar la membresía de terceros.
create function private.my_plan_groups() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.group_id from public.group_members m
    join public.profiles p on p.id = m.user_id
    join public.plan_groups g on g.id = m.group_id
    join public.profiles owner on owner.id = g.owner_id
  where m.user_id = auth.uid() and p.deleted_at is null and owner.deleted_at is null;
$$;

-- Aplicar la misma regla al incorporar y al leer, incluso para el autor y seguidores.
create function private.group_plan_available(p_occurrence_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.event_occurrences o
      join public.events e on e.id = o.event_id
      join public.profiles p on p.id = e.author_id
    where o.id = p_occurrence_id and not o.cancelled and o.ends_at > now()
      and e.visibility = 'public' and e.editorial_status = 'published' and e.deleted_at is null
      and not e.linked_birthday and p.is_private is false and p.deleted_at is null
  );
$$;

revoke all on function private.my_plan_groups(), private.group_plan_available(uuid)
  from public, anon, authenticated;
grant execute on function private.my_plan_groups(), private.group_plan_available(uuid)
  to authenticated;

create policy plan_groups_members on public.plan_groups for select to authenticated
  using (id in (select private.my_plan_groups()));
create policy group_members_members on public.group_members for select to authenticated
  using (group_id in (select private.my_plan_groups()));
create policy group_plans_members on public.group_plans for select to authenticated
  using (group_id in (select private.my_plan_groups())
    and private.group_plan_available(occurrence_id));
create policy group_invitations_owner on public.group_invitations for select to authenticated
  using (expires_at > now() and exists (
    select 1 from public.plan_groups g where g.id = group_id and g.owner_id = (select auth.uid())
  ));

-- La identidad básica también está disponible para integrantes de perfil privado.
create view public.group_roster with (security_invoker = true) as
  select m.group_id, m.user_id, m.joined_at, m.user_id = auth.uid() as is_me,
    p.display_name, p.slug
  from public.group_members m left join public.profiles_public p on p.id = m.user_id;
revoke all on public.group_roster from public, anon, authenticated;
grant select on public.group_roster to authenticated;

create function public.create_plan_group(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  new_id uuid;
begin
  if not exists (select 1 from public.profiles where id = actor and deleted_at is null) then
    raise exception 'group_profile_required' using errcode = '42501';
  end if;
  insert into public.plan_groups (name, owner_id) values (btrim(p_name), actor)
    returning id into new_id;
  insert into public.group_members (group_id, user_id) values (new_id, actor);
  return new_id;
end;
$$;

-- Todas las escrituras en un grupo se serializan sobre la misma fila, incluidas
-- las aceptaciones concurrentes con una revocación, expulsión o rotación.
create function private.lock_plan_group(p_group_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  admin_id uuid;
begin
  select g.owner_id into admin_id from public.plan_groups g
    where g.id = p_group_id for update;
  if admin_id is null or not exists (
    select 1 from private.my_plan_groups() as mine(id) where mine.id = p_group_id
  ) then
    raise exception 'group_access_denied' using errcode = '42501';
  end if;
  return admin_id;
end;
$$;
revoke all on function private.lock_plan_group(uuid) from public, anon, authenticated;

-- Revocar o reemplazar invalida también cualquier copia previa del enlace.
create function public.manage_group_invitation(p_group_id uuid, p_issue boolean)
returns table (token uuid, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if private.lock_plan_group(p_group_id) is distinct from auth.uid() then
    raise exception 'group_access_denied' using errcode = '42501';
  end if;
  delete from public.group_invitations where group_id = p_group_id;
  if p_issue then
    token := gen_random_uuid();
    expires_at := clock_timestamp() + interval '7 days';
    insert into public.group_invitations (group_id, token_hash, expires_at)
      values (p_group_id, sha256(uuid_send(token)), expires_at);
    return next;
  end if;
end;
$$;

-- Antes de identificarse, solo se revela si el enlace está vigente. No se
-- devuelve el identificador del grupo, su lista de integrantes ni sus planes.
create function public.preview_group_invitation(p_token uuid) returns table (name text)
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is not null then g.name end
    from public.group_invitations i
    join public.plan_groups g on g.id = i.group_id
    join public.profiles p on p.id = g.owner_id
  where i.token_hash = sha256(uuid_send(p_token)) and i.expires_at > now()
    and p.deleted_at is null;
$$;

create function public.accept_group_invitation(p_token uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target uuid;
begin
  if not exists (select 1 from public.profiles where id = actor and deleted_at is null) then
    raise exception 'group_profile_required' using errcode = '42501';
  end if;
  select g.id into target from public.plan_groups g
    join public.group_invitations i on i.group_id = g.id
    where i.token_hash = sha256(uuid_send(p_token)) for update of g;
  -- Volver a leer el enlace después de obtener el bloqueo.
  if not exists (
    select 1 from public.group_invitations i
      join public.plan_groups g on g.id = i.group_id
      join public.profiles p on p.id = g.owner_id
    where i.group_id = target and i.token_hash = sha256(uuid_send(p_token))
      and i.expires_at > clock_timestamp() and p.deleted_at is null
  ) then
    raise exception 'group_invitation_invalid' using errcode = '42501';
  end if;
  insert into public.group_members (group_id, user_id) values (target, actor)
    on conflict do nothing;
  return target;
end;
$$;

create function public.remove_group_member(p_group_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  admin_id uuid := private.lock_plan_group(p_group_id);
begin
  if p_user_id is null or p_user_id = admin_id or (actor <> p_user_id and actor <> admin_id) then
    raise exception 'group_access_denied' using errcode = '42501';
  end if;
  -- Los aportes quedan en el grupo; salir no toca guardados ni fichas.
  delete from public.group_members where group_id = p_group_id and user_id = p_user_id;
  if found and actor <> p_user_id then
    -- Evitar que la persona expulsada vuelva con el enlace que ya conoce.
    delete from public.group_invitations where group_id = p_group_id;
  end if;
end;
$$;

-- Solo se envían cambios, no la lista completa: no pisar otros grupos al
-- guardar un selector desactualizado. El lote se confirma o revierte entero.
create function public.edit_group_plans(p_occurrence_id uuid, p_add uuid[], p_remove uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target uuid;
  admin_id uuid;
begin
  if actor is null or p_add is null or p_remove is null or p_add && p_remove then
    raise exception 'group_access_denied' using errcode = '42501';
  end if;
  -- Tampoco distinguir aportes ocultos de aportes ausentes al intentar quitarlos.
  if not private.group_plan_available(p_occurrence_id) then
    raise exception 'group_plan_unavailable' using errcode = '42501';
  end if;
  -- Orden fijo para evitar interbloqueos entre selecciones múltiples.
  for target in select distinct id from unnest(p_add || p_remove) as changes(id) order by id loop
    admin_id := private.lock_plan_group(target);
    if target = any(p_add) then
      insert into public.group_plans (group_id, occurrence_id, added_by)
        values (target, p_occurrence_id, actor) on conflict do nothing;
    else
      if actor <> admin_id and exists (
        select 1 from public.group_plans
        where group_id = target and occurrence_id = p_occurrence_id and added_by <> actor
      ) then
        raise exception 'group_access_denied' using errcode = '42501';
      end if;
      delete from public.group_plans where group_id = target and occurrence_id = p_occurrence_id;
    end if;
  end loop;
end;
$$;

revoke all on function public.create_plan_group(text), public.manage_group_invitation(uuid, boolean),
  public.preview_group_invitation(uuid), public.accept_group_invitation(uuid),
  public.remove_group_member(uuid, uuid), public.edit_group_plans(uuid, uuid[], uuid[])
  from public, anon, authenticated;
grant execute on function public.create_plan_group(text), public.manage_group_invitation(uuid, boolean),
  public.preview_group_invitation(uuid), public.accept_group_invitation(uuid),
  public.remove_group_member(uuid, uuid), public.edit_group_plans(uuid, uuid[], uuid[])
  to authenticated;
grant execute on function public.preview_group_invitation(uuid) to anon;
