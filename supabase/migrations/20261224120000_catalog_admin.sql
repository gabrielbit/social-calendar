-- Catálogo de la app: publicador Agenda Social, admin configurable,
-- lugares a mantener al día y cola de revisión.

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_users (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.catalog_places (
  venue_id uuid primary key references public.venues(id) on delete cascade,
  watch boolean not null default false,
  last_synced_at timestamptz,
  last_status text,
  last_error text,
  updated_at timestamptz not null default now()
);

create table if not exists public.catalog_sources (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete cascade,
  kind text not null check (kind in ('website', 'agenda', 'instagram', 'tickets', 'ics')),
  url text not null check (url ~ '^https?://'),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (venue_id, url)
);

create table if not exists public.catalog_review_criteria (
  key text primary key,
  label text not null,
  description text not null,
  enabled boolean not null default true,
  sort_order integer not null default 0
);

create table if not exists public.catalog_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  triggered_by uuid references public.profiles(id) on delete set null,
  summary jsonb not null default '{}'::jsonb
);

create table if not exists public.catalog_reviews (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.catalog_runs(id) on delete set null,
  venue_id uuid references public.venues(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'published', 'dismissed')),
  reasons text[] not null default '{}',
  candidate jsonb not null,
  existing_event_id uuid references public.events(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null
);

create index if not exists catalog_reviews_pending_idx
  on public.catalog_reviews (created_at desc) where status = 'pending';
create index if not exists catalog_sources_venue_idx on public.catalog_sources (venue_id);

alter table public.app_settings enable row level security;
alter table public.admin_users enable row level security;
alter table public.catalog_places enable row level security;
alter table public.catalog_sources enable row level security;
alter table public.catalog_review_criteria enable row level security;
alter table public.catalog_runs enable row level security;
alter table public.catalog_reviews enable row level security;

revoke all on public.app_settings from public, anon, authenticated;
revoke all on public.catalog_places from public, anon, authenticated;
revoke all on public.catalog_sources from public, anon, authenticated;
revoke all on public.catalog_review_criteria from public, anon, authenticated;
revoke all on public.catalog_runs from public, anon, authenticated;
revoke all on public.catalog_reviews from public, anon, authenticated;
revoke all on public.admin_users from public, anon, authenticated;

grant all on public.app_settings to service_role;
grant all on public.catalog_places to service_role;
grant all on public.catalog_sources to service_role;
grant all on public.catalog_review_criteria to service_role;
grant all on public.catalog_runs to service_role;
grant all on public.catalog_reviews to service_role;
grant all on public.admin_users to service_role;
grant select on public.admin_users to authenticated;

create policy admin_users_self on public.admin_users
  for select to authenticated
  using (user_id = auth.uid());

insert into public.catalog_review_criteria (key, label, description, enabled, sort_order) values
  ('missing_title', 'Falta el título', 'Sin un título claro no se publica ni se modifica el evento.', true, 10),
  ('missing_starts_at', 'Falta la fecha de inicio', 'Sin fecha u hora de inicio verificable el hallazgo queda en revisión.', true, 20),
  ('missing_source', 'Falta la fuente', 'Cada alta o cambio tiene que apuntar a la URL de donde salió el dato.', true, 30),
  ('ambiguous_match', 'Coincidencia ambigua', 'Hay más de un evento existente que podría ser el mismo plan.', true, 40),
  ('low_confidence', 'Extracción poco clara', 'El agente no pudo leer el dato con suficiente certeza.', true, 50),
  ('past_event', 'El evento ya terminó', 'No se publican altas de planes cuya fecha ya pasó.', true, 60),
  ('duplicate_candidate', 'Hallazgo duplicado', 'La misma corrida encontró dos veces el mismo plan.', true, 70),
  ('missing_cover', 'Falta el flyer', 'Si está activo, un evento sin gráfica oficial pasa a revisión.', false, 80),
  ('missing_tickets', 'Falta el link de entradas', 'Si está activo, un evento sin enlace de entradas pasa a revisión.', false, 90)
on conflict (key) do nothing;

insert into public.app_settings (key, value) values
  ('catalog_source_slugs', '["gabimarin"]'::jsonb),
  ('catalog_min_confidence', '0.7'::jsonb),
  ('catalog_reassigned_at', 'null'::jsonb)
on conflict (key) do nothing;

insert into public.admin_users (user_id)
select id from public.profiles where slug = 'gabimarin' and deleted_at is null
on conflict (user_id) do nothing;

-- Pasa los eventos públicos de un perfil al publicador de la app.
-- Limpia el contacto personal para que el preview no muestre a quien cargó el catálogo.
create or replace function public.reassign_catalog_events(p_from_slug text, p_publisher_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  source_id uuid;
  target_agenda uuid;
  moved integer := 0;
  row record;
  new_slug text;
begin
  select id into source_id
  from public.profiles
  where slug = p_from_slug and deleted_at is null;
  if source_id is null or source_id = p_publisher_id then
    return 0;
  end if;

  select id into target_agenda
  from public.agendas
  where owner_id = p_publisher_id and is_primary
  limit 1;
  if target_agenda is null then
    raise exception 'El publicador no tiene agenda';
  end if;

  for row in
    select id, slug
    from public.events
    where author_id = source_id
      and deleted_at is null
      and visibility = 'public'
      and linked_birthday = false
  loop
    new_slug := row.slug;
    if exists (
      select 1 from public.events
      where agenda_id = target_agenda and slug = new_slug and id <> row.id
    ) then
      new_slug := left(row.slug, 50) || '-' || substr(row.id::text, 1, 8);
    end if;

    update public.events set
      author_id = p_publisher_id,
      agenda_id = target_agenda,
      slug = new_slug,
      allow_contact = false,
      contact_type = null,
      contact_value = null,
      contact_instagram = null,
      contact_whatsapp = null,
      contact_email = null,
      updated_at = now()
    where id = row.id;
    moved := moved + 1;
  end loop;

  return moved;
end;
$$;

revoke all on function public.reassign_catalog_events(text, uuid) from public, anon, authenticated;
grant execute on function public.reassign_catalog_events(text, uuid) to service_role;

-- Un flyer sigue siendo visible aunque el evento haya cambiado de autor.
drop policy if exists media_audience_read on storage.objects;
create policy media_audience_read on storage.objects for select using (
  bucket_id = 'media' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (
      select from public.events e
      where e.deleted_at is null
        and e.editorial_status = 'published'
        and e.visibility in ('shared', 'public')
        and exists (
          select from unnest(array_prepend(e.cover_image_url, e.gallery_urls)) as images(url)
          where split_part(images.url, '/storage/v1/object/public/media/', 2) = objects.name
        )
    )
    or exists (
      select from public.profiles_public p
      where p.id::text = (storage.foldername(objects.name))[1] and (
        split_part(p.avatar_url, '/storage/v1/object/public/media/', 2) = objects.name
        or split_part(p.cover_url, '/storage/v1/object/public/media/', 2) = objects.name
      )
    )
    or exists (
      select from public.venues v
      where v.kind = 'place' and (
        split_part(v.avatar_url, '/storage/v1/object/public/media/', 2) = objects.name
        or split_part(v.cover_url, '/storage/v1/object/public/media/', 2) = objects.name
      )
    )
  )
);
