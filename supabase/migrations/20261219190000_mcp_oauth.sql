-- OAuth 2.1 + tokens MCP. Solo la API (service_role) lee y escribe estas tablas.
-- Los access/refresh tokens se guardan hasheados.

create table public.mcp_oauth_clients (
  client_id text primary key,
  client_name text not null,
  redirect_uris text[] not null,
  grant_types text[] not null default array['authorization_code', 'refresh_token'],
  response_types text[] not null default array['code'],
  token_endpoint_auth_method text not null default 'none',
  created_at timestamptz not null default now()
);

create table public.mcp_authorization_requests (
  id uuid primary key default gen_random_uuid(),
  request_hash text not null unique,
  client_id text not null references public.mcp_oauth_clients(client_id) on delete cascade,
  redirect_uri text not null,
  state text,
  scopes text[] not null,
  code_challenge text not null,
  resource text,
  user_id uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.mcp_authorization_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  client_id text not null references public.mcp_oauth_clients(client_id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  redirect_uri text not null,
  scopes text[] not null,
  code_challenge text not null,
  resource text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.mcp_oauth_grants (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.mcp_oauth_clients(client_id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  scopes text[] not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, user_id)
);

create table public.mcp_oauth_tokens (
  id uuid primary key default gen_random_uuid(),
  grant_id uuid not null references public.mcp_oauth_grants(id) on delete cascade,
  access_token_hash text not null unique,
  refresh_token_hash text unique,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  resource text,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index mcp_authorization_requests_expires_idx
  on public.mcp_authorization_requests (expires_at);
create index mcp_oauth_tokens_grant_idx
  on public.mcp_oauth_tokens (grant_id);
create index mcp_oauth_grants_user_idx
  on public.mcp_oauth_grants (user_id)
  where revoked_at is null;

alter table public.mcp_oauth_clients enable row level security;
alter table public.mcp_authorization_requests enable row level security;
alter table public.mcp_authorization_codes enable row level security;
alter table public.mcp_oauth_grants enable row level security;
alter table public.mcp_oauth_tokens enable row level security;

revoke all on public.mcp_oauth_clients from public, anon, authenticated;
revoke all on public.mcp_authorization_requests from public, anon, authenticated;
revoke all on public.mcp_authorization_codes from public, anon, authenticated;
revoke all on public.mcp_oauth_grants from public, anon, authenticated;
revoke all on public.mcp_oauth_tokens from public, anon, authenticated;

grant all on public.mcp_oauth_clients to service_role;
grant all on public.mcp_authorization_requests to service_role;
grant all on public.mcp_authorization_codes to service_role;
grant all on public.mcp_oauth_grants to service_role;
grant all on public.mcp_oauth_tokens to service_role;

grant execute on function public.search_people(text) to service_role;
grant execute on function public.search_plans(text, timestamptz, timestamptz, text, text) to service_role;
