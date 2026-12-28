/** Cada migración se reconoce por un objeto que deja en la base. Sirve para el primer arranque, cuando el historial todavía está vacío. */
export const MIGRATION_SENTINELS: Record<string, string> = {
  "20260919120000": "select to_regclass('public.profiles') is not null",
  "20260919120100": "select exists(select 1 from storage.buckets where id = 'media')",
  "20260919170223": "select has_table_privilege('authenticated', 'public.profiles', 'select')",
  "20260920231336":
    "select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'contact_instagram')",
  "20260921180000": "select to_regclass('public.agent_threads') is not null",
  "20260922000000":
    "select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_private')",
  "20260922010000":
    "select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'event_occurrences' and column_name = 'series_starts_at')",
  "20260922020000": "select to_regclass('public.plan_saves') is not null",
  "20260922030000": "select to_regclass('public.plan_groups') is not null",
  "20260922040000": "select to_regclass('public.social_dates') is not null",
  "20260922050000": "select to_regclass('public.calendar_authorizations') is not null",
  "20260922060000":
    "select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'social_dates' and column_name = 'price_label')",
  "20261219173000":
    "select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'social_dates' and column_name = 'rrule')",
  "20261219190000": "select to_regclass('public.mcp_oauth_clients') is not null",
  "20261219200000":
    "select exists(select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'save_own_occurrence')",
  "20261220001500": "select to_regclass('public.group_series') is not null",
  "20261221090000":
    "select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'venues' and column_name = 'kind')",
  "20261221093000":
    "select exists(select 1 from pg_views where schemaname = 'public' and viewname = 'social_dates' and definition ilike '%avatar_url%')",
  "20261221103000":
    "select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'social_dates' and column_name = 'venue_slug')",
  "20261224120000": "select to_regclass('public.admin_users') is not null",
  "20261224140000":
    "select exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'calendar_connections' and column_name = 'sync_going')",
  "20261224180000": "select to_regclass('public.venue_claims') is not null",
  "20261224200000": "select to_regclass('private.event_search_documents') is not null",
  "20261224210000":
    "select exists(select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'search_events')",
  "20261224220000": "select to_regclass('public.catalog_event_links') is not null",
  "20261224230000":
    "select position('semantic_distance_limit' in pg_get_functiondef(p.oid)) > 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'search_events'",
  "20261228120000": "select to_regclass('public.mcp_image_uploads') is not null",
  "20261228130000": "select to_regclass('public.agent_pending_actions') is not null",
  "20261228140000":
    "select exists(select 1 from pg_views where schemaname = 'public' and viewname = 'social_dates' and definition ilike '%offset 0%')",
};
