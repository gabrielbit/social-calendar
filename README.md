# Agenda Social

Agenda pública composable para promotores, artistas y organizadores. Cada perfil publica eventos propios y puede curar eventos de otras agendas manteniendo la atribución al autor original.

## Stack

| Capa | Tecnología |
|------|------------|
| Frontend | Next.js App Router (Vercel) — lecturas públicas con RLS |
| App móvil | React Native + Expo (`apps/mobile`) para iOS y Android |
| API escrituras | Fastify + TypeScript (Railway) |
| Worker / cron | Node + TypeScript (Railway) |
| Base de datos | Supabase (Postgres + PostGIS + RLS) |
| Dominio compartido | `packages/domain` (Zod, recurrencia, ingest) |

## Estructura

```
agenda-comunidad/
  apps/web/          # Next.js
  apps/mobile/       # React Native (iOS y Android)
  apps/api/          # Fastify REST
  apps/worker/       # Outbox + cron
  packages/domain/   # Lógica compartida
  supabase/          # Migraciones y config local
  docs/              # ADRs y contratos
```

## Requisitos

- Node.js ≥ 20
- pnpm 9
- [Supabase CLI](https://supabase.com/docs/guides/cli)

## Desarrollo local

### 1. Base de datos

```bash
supabase start
```

Anotá `API URL`, `anon key` y `service_role key` del output.

### 2. Dependencias

```bash
pnpm install
```

### 3. Variables de entorno

Copiá `.env.example` a `.env` en la raíz y completá las claves. Cada app tiene su `.env.example` con variables específicas.

Generá una clave de cifrado para tokens OAuth (32 bytes hex):

```bash
openssl rand -hex 32
```

### 4. Servicios

En terminales separadas:

```bash
pnpm dev:web      # http://localhost:3000
pnpm dev:api      # http://localhost:3001
pnpm dev:worker   # loop outbox cada 15s
pnpm dev:ai       # vectores locales en http://localhost:8000
pnpm dev:mobile   # Expo: iOS y Android
```

La búsqueda semántica necesita el servicio de IA. Si el modelo no está, Explorar sigue encontrando planes por texto. Configuración y reindexación: [docs/search.md](./docs/search.md).

Modo cron (un pase y salir, útil en Railway):

```bash
pnpm --filter @agenda/worker start -- --once
```

### 5. Tests y typecheck

```bash
pnpm typecheck
pnpm test:unit    # domain + api + worker
pnpm test:ai      # modelo local de embeddings
```

## Variables de entorno

| Variable | App | Descripción |
|----------|-----|-------------|
| `SUPABASE_URL` | todas | URL del proyecto Supabase |
| `SUPABASE_ANON_KEY` | web | Clave pública |
| `SUPABASE_SERVICE_ROLE_KEY` | api, worker | Clave service role (solo backend) |
| `DATABASE_URL` | api | URI de Postgres. Railway la usa para correr las migraciones en cada deploy |
| `TOKEN_ENCRYPTION_KEY` | api, worker | AES-256-GCM, 64 chars hex. También vale `GOOGLE_TOKEN_ENCRYPTION_KEY` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | api, worker | OAuth de Google Calendar |
| `CALENDAR_SYNC_ENABLED` | api, worker | `false` apaga la conexión. Si falta, se activa cuando hay credenciales y clave |
| `NEXT_PUBLIC_*` | web | URLs y anon key expuestas al cliente |
| `API_PORT` | api | Puerto Fastify (default 3001) |
| `WORKER_POLL_INTERVAL_MS` | worker | Intervalo del loop (default 15000) |
| `WORKER_BATCH_SIZE` | worker | Jobs por pase (default 10) |
| `AI_SERVICE_URL` | api, worker | Servicio local de embeddings (default `http://localhost:8000`) |
| `AI_INTERNAL_TOKEN` | api, worker, ai | Token interno para `/v1/embeddings` |
| `ANTHROPIC_API_KEY` | api | Clave de Claude para el asistente. Sin ella el chat no responde |
| `SEARCH_INDEX_BATCH_SIZE` | worker | Eventos por lote de embeddings (default 8, máximo 32) |

## Migraciones

Las migraciones viven en `supabase/migrations`. En producción las corre el servicio API de Railway antes de cada deploy. Vercel solo publica la web.

Hace falta `DATABASE_URL` en Railway. En local: `pnpm --filter @agenda/api build && pnpm migrate`.

## Admin y catálogo

`/admin` deja configurar lugares, fuentes, criterios de revisión y usuarios admin y quién usa el asistente, con su tope mensual.
Al arrancar, la API crea el perfil publicador **Agenda Social** y reasigna los eventos públicos de los perfiles de origen (por defecto `@gabimarin`).
Los admins editan esos planes desde la ficha, con el mismo formulario de siempre. El plan sigue publicado como Agenda Social.
El worker pide una sincronización diaria a la API.

## Worker (`@agenda/worker`)

Procesa la tabla `outbox_jobs`:

- **`regenerate_occurrences`** — borra ocurrencias futuras no-excepción y las regenera con `expandRrule` (horizonte 365 días)
- **`google_sync_create|update|delete`** — stub de sync Google Calendar (tokens cifrados AES-256-GCM)
- **`send_reminder_email`** — stub que loguea el envío
- **`birthday_reminders_scan`** — consulta cumpleaños de la red y encola recordatorios agrupados
- **`index_event_search`** — actualiza el índice híbrido de un evento (texto ahora, vector con el modelo local)
- **`search_index_backfill`** — recorre por lotes el histórico o los documentos sin vector vigente

Despliegue Railway: ver `apps/worker/railway.toml`. Para cron, programar `node dist/index.js --once`.

## Fases del producto

Ver `SPEC.md` para el detalle completo.

| Fase | Alcance |
|------|---------|
| **1A** | Auth, perfiles, eventos, ocurrencias, tags, import ICS |
| **1B** | Agenda composable, explorar básico, RSVP, sync Google, SEO |
| **2** | Explorar adaptativo, recordatorios email/push, constelación home |
| **3** | pgvector, asistente con IA, MCP |

## Documentación

- [SPEC.md](./SPEC.md) — visión y features
- [docs/analytics-eventos.md](./docs/analytics-eventos.md) — nombres de eventos de Google Analytics
- [docs/asistente.md](./docs/asistente.md) — chat con IA: herramientas, permisos y costos
- [docs/MCP.md](./docs/MCP.md) — agentes vía MCP y OAuth
- [docs/adr/](./docs/adr/) — decisiones de arquitectura
- [docs/contracts/api.md](./docs/contracts/api.md) — contrato REST
- [docs/search.md](./docs/search.md) — configuración y reindexación de la búsqueda
- [docs/permissions.md](./docs/permissions.md) — permisos de lectura, incluida `search_events`

## CI

GitHub Actions (`.github/workflows/ci.yml`): en push/PR instala pnpm, corre typecheck y tests de `@agenda/domain`, `@agenda/api` y `@agenda/worker`.
