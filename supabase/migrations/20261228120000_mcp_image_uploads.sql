-- Tickets de un solo uso para subir la imagen de un plan sin pasar los bytes por el modelo.
-- Solo la API (service_role) lee y escribe esta tabla. El token se guarda hasheado.

create table public.mcp_image_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending', 'uploaded')),
  cover_image_url text,
  expires_at timestamptz not null,
  uploaded_at timestamptz,
  created_at timestamptz not null default now()
);

create index mcp_image_uploads_user_idx
  on public.mcp_image_uploads (user_id, created_at desc);

create index mcp_image_uploads_expires_idx
  on public.mcp_image_uploads (expires_at);

alter table public.mcp_image_uploads enable row level security;

revoke all on public.mcp_image_uploads from public, anon, authenticated;
grant all on public.mcp_image_uploads to service_role;
