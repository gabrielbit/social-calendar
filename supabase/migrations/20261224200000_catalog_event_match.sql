-- Comparación de catálogo por fecha: vínculos de fuentes con fichas públicas
-- y candidatos dudosos en la cola de revisión.

alter table public.catalog_reviews
  add column if not exists match_candidates jsonb not null default '[]'::jsonb;

alter table public.catalog_reviews drop constraint if exists catalog_reviews_status_check;
alter table public.catalog_reviews
  add constraint catalog_reviews_status_check
  check (status in ('pending', 'published', 'dismissed', 'linked'));

create table if not exists public.catalog_event_links (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  occurrence_id uuid references public.event_occurrences(id) on delete set null,
  venue_id uuid references public.venues(id) on delete set null,
  source_url text not null check (source_url ~ '^https?://'),
  occurrence_starts_at timestamptz not null,
  candidate_title text,
  created_at timestamptz not null default now(),
  unique (event_id, source_url, occurrence_starts_at)
);

create index if not exists catalog_event_links_source_idx
  on public.catalog_event_links (source_url, occurrence_starts_at);
create index if not exists catalog_event_links_event_idx
  on public.catalog_event_links (event_id);

alter table public.catalog_event_links enable row level security;
revoke all on public.catalog_event_links from public, anon, authenticated;
grant all on public.catalog_event_links to service_role;

create or replace function public.merge_venues(p_from uuid, p_into uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  source public.venues;
  target public.venues;
  moved integer;
begin
  if p_from = p_into then
    raise exception 'Elegí dos lugares distintos' using errcode = '22023';
  end if;
  perform from public.venues where id in (p_from, p_into) order by id for update;
  select * into source from public.venues where id = p_from;
  select * into target from public.venues where id = p_into;
  if source.id is null or target.id is null then
    raise exception 'Lugar no encontrado' using errcode = 'P0002';
  end if;
  if target.kind <> 'place' then
    raise exception 'El lugar que queda tiene que ser público' using errcode = '22023';
  end if;
  if source.verified_at is not null then
    raise exception 'No se puede unir un lugar verificado dentro de otro' using errcode = '22023';
  end if;

  update public.events set venue_id = p_into, updated_at = now() where venue_id = p_from;
  get diagnostics moved = row_count;
  insert into public.venue_follows (follower_id, venue_id, created_at)
    select follower_id, p_into, created_at from public.venue_follows
    where venue_id = p_from and follower_id is distinct from coalesce(target.owner_id, target.created_by)
    on conflict do nothing;
  insert into public.catalog_sources (venue_id, kind, url, enabled)
    select p_into, kind, url, enabled from public.catalog_sources where venue_id = p_from
    on conflict do nothing;
  update public.catalog_reviews set venue_id = p_into where venue_id = p_from;
  update public.catalog_event_links set venue_id = p_into where venue_id = p_from;

  delete from public.venues where id = p_from;
  update public.venues set
    address = coalesce(target.address, source.address),
    city = coalesce(target.city, source.city),
    zone = coalesce(target.zone, source.zone),
    location = coalesce(target.location, source.location),
    google_place_id = coalesce(target.google_place_id, source.google_place_id),
    updated_at = now()
  where id = p_into;
  return moved;
end;
$$;
