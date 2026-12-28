# Deploy Railway (API / Worker) — monorepo pnpm

## Causa del error `workspace:*` / `npm i`

Si el **Root Directory** es `apps/api`, Railway no ve `pnpm-lock.yaml` / `pnpm-workspace.yaml`
y Nixpacks ejecuta `npm i` → falla con `EUNSUPPORTEDPROTOCOL workspace:*`.

Además: los cambios tienen que estar en **GitHub**. Si no hiciste push, Railway sigue
buildando el commit viejo.

## Configuración correcta (API) — Dockerfile (recomendado)

Railway → servicio API → **Settings**:

1. **Root Directory**: vacío (borrá `apps/api`).
2. **Builder**: **Dockerfile**.
3. **Dockerfile path**: `Dockerfile.api`
4. Opcional — **Config-as-code path**: `railway.api.toml`
5. Build Command / Install Command: **vacíos**
6. Healthcheck path: `/health`
7. Redeploy (o push a `main`)

## Worker

1. Root Directory: vacío
2. Builder: Dockerfile
3. Dockerfile path: `Dockerfile.worker`
4. Config-as-code path (opcional): `railway.worker.toml`

## Variables mínimas (API)

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `DATABASE_URL` — URI de Postgres de Supabase (Project Settings → Database). Usá modo sesión o conexión directa, no el pooler en modo transacción. El pre-deploy de Railway corre `supabase/migrations` con esta URI. La service role no alcanza para crear tablas.
- `APP_URL` (URL Vercel)
- `CORS_ORIGIN` (URL Vercel)
- `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` de la conexión con Google Calendar
- `TOKEN_ENCRYPTION_KEY` (`openssl rand -hex 32`). Si el servicio ya tiene `GOOGLE_TOKEN_ENCRYPTION_KEY` con ese mismo formato, también sirve
- `CALENDAR_SYNC_ENABLED=false` solo si hay que apagar la conexión. Si la variable no está, la API la activa cuando las credenciales y la clave están cargadas
- `ANTHROPIC_API_KEY` — clave de [Claude Console](https://platform.claude.com) para el asistente. Sin ella el chat avisa que no está configurado; el resto funciona igual
- Las mismas variables de calendario tienen que estar en el worker, que es quien copia los «Voy»

## Migraciones

Vercel publica la web y no toca la base. Las migraciones corren en el servicio API de Railway: primero en el pre-deploy, y otra vez al arrancar el proceso por si el servicio no lee `railway.api.toml`.

Si `DATABASE_URL` está y una migración falla, el deploy de la API se detiene. Si `DATABASE_URL` falta, la API arranca igual y el admin sigue sin las tablas nuevas.

La primera vez, si la base ya tenía esquema pero no historial, el migrador marca como aplicadas las migraciones que ya están y corre solo las pendientes.

## Checklist si sigue fallando

- [ ] `git push` hecho (en el build log, el commit SHA es el nuevo)
- [ ] Root Directory vacío
- [ ] Builder = Dockerfile (el log debe decir `Dockerfile` / `docker build`, no `RUN npm i`)
- [ ] Dockerfile path = `Dockerfile.api`
