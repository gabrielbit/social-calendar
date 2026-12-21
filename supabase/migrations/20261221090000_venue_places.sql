-- Lugares públicos con perfil propio, además de las direcciones privadas de siempre.
-- kind = 'place'   -> entidad pública (Bebop Club, Konex): slug, foto, URL y seguidores.
-- kind = 'address' -> dirección suelta de quien la creó; sin perfil ni visibilidad pública.

do $$ begin
  create type public.venue_kind as enum ('place', 'address');
exception when duplicate_object then null; end $$;

alter table public.venues
  add column if not exists kind public.venue_kind not null default 'address',
  add column if not exists slug text,
  add column if not exists avatar_url text,
  add column if not exists cover_url text,
  add column if not exists bio text,
  add column if not exists website_url text,
  add column if not exists google_place_id text,
  add column if not exists owner_id uuid references public.profiles(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

-- Las fichas existentes son direcciones personales creadas por su autor.
update public.venues
set owner_id = created_by, updated_at = created_at
where owner_id is null and created_by is not null;

alter table public.venues
  add constraint venues_slug_format check (
    slug is null or slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
  ),
  add constraint venues_place_slug check (
    kind <> 'place' or slug is not null
  ),
  add constraint venues_address_slug check (
    kind <> 'address' or slug is null
  ),
  add constraint venues_bio_length check (
    bio is null or char_length(bio) <= 2000
  ),
  add constraint venues_website_url check (
    website_url is null or website_url ~ '^https?://'
  );

-- Un enlace público por lugar y un lugar de Google por ficha: así dos eventos
-- en el mismo Bebop Club terminan en el mismo lugar, no en copias por autor.
create unique index venues_place_slug_idx
  on public.venues (slug) where kind = 'place' and slug is not null;
create unique index venues_google_place_idx
  on public.venues (google_place_id) where kind = 'place' and google_place_id is not null;
create index venues_owner_idx on public.venues (owner_id) where owner_id is not null;

create table public.venue_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  venue_id uuid not null references public.venues(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, venue_id)
);
create index venue_follows_venue_idx on public.venue_follows (venue_id, created_at desc);

alter table public.venue_follows enable row level security;
revoke all on public.venue_follows from public, anon, authenticated;
grant select, insert, delete on public.venue_follows to authenticated;
grant all on public.venue_follows to service_role;

create policy venue_follows_select on public.venue_follows for select to authenticated
  using (
    follower_id = auth.uid()
    or exists (
      select from public.venues v
      where v.id = venue_id and (v.owner_id = auth.uid() or v.created_by = auth.uid())
    )
 );
create policy venue_follows_insert on public.venue_follows for insert to authenticated
  with check (
    follower_id = auth.uid()
    and exists (select from public.venues v where v.id = venue_id and v.kind = 'place')
  );
create policy venue_follows_delete on public.venue_follows for delete to authenticated
  using (follower_id = auth.uid());

-- Las sedes públicas se leen siempre; las direcciones siguen atadas a su creador
-- y a los eventos visibles de ese mismo autor, como hasta ahora.
drop policy venues_select on public.venues;
create policy venues_select on public.venues for select using (
  kind = 'place'
  or created_by = auth.uid()
  or owner_id = auth.uid()
  or exists (
    select from public.events e where e.venue_id = venues.id
      and (venues.created_by is null or venues.created_by = e.author_id)
  )
);

drop policy venues_insert on public.venues;
create policy venues_insert on public.venues for insert to authenticated
  with check (
    auth.uid() = created_by
    and (owner_id is null or owner_id = auth.uid())
  );
create policy venues_update on public.venues for update to authenticated
  using (owner_id = auth.uid() or created_by = auth.uid())
  with check (owner_id = auth.uid() or created_by = auth.uid());

-- La foto de un lugar público también se puede mostrar en sus eventos. La
-- lectura del bucket sigue exigiendo dueño, ficha visible, perfil visible o
-- que el archivo sea la foto/portada de un lugar público.
drop policy media_audience_read on storage.objects;
create policy media_audience_read on storage.objects for select using (
  bucket_id = 'media' and (
    (storage.foldername(name))[1] = auth.uid()::text or exists (
      select from public.events e
      where e.author_id::text = (storage.foldername(objects.name))[1]
        and exists (
          select from unnest(array_prepend(e.cover_image_url, e.gallery_urls)) as images(url)
          where split_part(images.url, '/storage/v1/object/public/media/', 2) = objects.name
        )
    ) or exists (
      select from public.profiles_public p
      where p.id::text = (storage.foldername(objects.name))[1] and (
        split_part(p.avatar_url, '/storage/v1/object/public/media/', 2) = objects.name
        or split_part(p.cover_url, '/storage/v1/object/public/media/', 2) = objects.name
      )
    ) or exists (
      select from public.venues v
      where v.kind = 'place' and (
        split_part(v.avatar_url, '/storage/v1/object/public/media/', 2) = objects.name
        or split_part(v.cover_url, '/storage/v1/object/public/media/', 2) = objects.name
      )
    )
  )
);

-- Ocurrencias de un lugar público con la misma audiencia que el resto de la
-- agenda: un evento privado de otro autor no aparece por estar en este lugar.
create function public.venue_occurrences(
  p_venue_id uuid, p_from timestamptz, p_to timestamptz, p_viewer uuid default auth.uid()
)
returns table (
  occurrence_id uuid, event_id uuid, starts_at timestamptz, ends_at timestamptz,
  all_day boolean, timezone text, title text, cover_image_url text,
  visibility public.event_visibility,
  author_id uuid, author_slug text, author_name text
)
language sql stable security definer set search_path = '' as $$
  with viewer as (
    select case when current_setting('role', true) = 'service_role' then p_viewer else auth.uid() end as id
  ), place as (
    select v.id from public.venues v where v.id = p_venue_id and v.kind = 'place'
  )
  select o.id, e.id, o.starts_at, o.ends_at, o.all_day, o.timezone,
    e.title, e.cover_image_url, e.visibility, p.id, p.slug, p.display_name
  from place
  join public.events e on e.venue_id = place.id
  join public.event_occurrences o on o.event_id = e.id
  join public.profiles p on p.id = e.author_id
  cross join viewer v
  where not o.cancelled and o.starts_at < p_to and o.ends_at > p_from
    and private.can_view_event(e, v.id)
  order by o.starts_at, o.id;
$$;
revoke all on function public.venue_occurrences(uuid, timestamptz, timestamptz, uuid)
  from public;
grant execute on function public.venue_occurrences(uuid, timestamptz, timestamptz, uuid)
  to anon, authenticated, service_role;
