-- Asistente conversacional: tope mensual por persona, consumo real y borrados por confirmar.

alter table public.agent_entitlements
  add column if not exists monthly_limit_micro_usd bigint not null default 5000000
    check (monthly_limit_micro_usd >= 0),
  add column if not exists added_by uuid references public.profiles(id) on delete set null;

-- actions: tarjetas que ve la persona. tool_log: ids y resultados que lee el modelo en el turno siguiente.
alter table public.agent_messages
  add column if not exists actions jsonb not null default '[]'::jsonb,
  add column if not exists tool_log text;

create table if not exists public.agent_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  thread_id uuid references public.agent_threads(id) on delete set null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cost_micro_usd bigint not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists agent_usage_user_idx on public.agent_usage (user_id, created_at desc);

-- El modelo solo propone borrar. El borrado lo ejecuta la API cuando la persona toca el botón.
create table if not exists public.agent_pending_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  thread_id uuid not null references public.agent_threads(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  occurrence_id uuid not null references public.event_occurrences(id) on delete cascade,
  scope text not null check (scope in ('this', 'following', 'all')),
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'dismissed')),
  outcome text check (outcome in ('deleted', 'cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);

create index if not exists agent_pending_actions_thread_idx
  on public.agent_pending_actions (thread_id, created_at desc);

alter table public.agent_usage enable row level security;
alter table public.agent_pending_actions enable row level security;

-- Sin políticas: solo la API, con service role.
revoke all on table public.agent_usage from public, anon, authenticated;
revoke all on table public.agent_pending_actions from public, anon, authenticated;
grant all on table public.agent_usage to service_role;
grant all on table public.agent_pending_actions to service_role;

-- Suma en la base para no depender del máximo de filas de PostgREST.
create or replace function public.agent_month_usage(p_user_ids uuid[])
returns table (user_id uuid, cost_micro_usd bigint, calls bigint)
language sql
stable
set search_path = ''
as $$
  select u.user_id, sum(u.cost_micro_usd)::bigint, count(*)
  from public.agent_usage u
  where u.user_id = any(p_user_ids)
    and u.created_at >= date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')
      at time zone 'America/Argentina/Buenos_Aires'
  group by u.user_id
$$;

revoke all on function public.agent_month_usage(uuid[]) from public, anon, authenticated;
grant execute on function public.agent_month_usage(uuid[]) to service_role;
