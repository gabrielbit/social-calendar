# Contrato REST — Agenda Social API

Base URL local: `http://localhost:3001`  
Autenticación: `Authorization: Bearer <supabase_jwt>` (excepto health y lecturas públicas).

Prefijo de negocio: `/api`

## Admin y catálogo

Todas las rutas `/api/admin/*` piden sesión y que el usuario esté en `admin_users`.

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/admin/overview` | Lugares, criterios, admins, revisiones y corridas |
| POST | `/api/admin/reassign` | Reasigna el catálogo público al perfil Agenda Social |
| PATCH | `/api/admin/places/:venueId` | Marca si el lugar se mantiene actualizado |
| POST | `/api/admin/places` | Alta de lugar |
| POST | `/api/admin/places/promote` | Convierte direcciones del catálogo en lugares con perfil (`venueIds`) |
| POST | `/api/admin/places/:venueId/merge` | Une una ficha repetida dentro de otra (`intoVenueId`) y borra la primera |
| POST | `/api/admin/claims/:claimId` | Aprueba o rechaza un reclamo (`action`: `approve` o `reject`, `note` opcional) |
| POST | `/api/admin/sync` | Corre la actualización ahora |
| POST | `/api/admin/reviews/:reviewId` | Resuelve un hallazgo (`action`: `publish`, `dismiss` o `link`; `eventId` si se elige el original) |
| PATCH | `/api/admin/criteria` | Edita criterios de revisión |
| POST | `/api/admin/users` | Suma un admin por slug |

## Health

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/health` | Estado del servicio |

## Perfiles y onboarding

| Método | Ruta | Descripción |
|--------|------|-------------|
| POST | `/api/profiles/onboarding` | Crear perfil + agenda primaria |
| GET | `/api/profiles/me` | Perfil del usuario (incluye año de cumpleaños solo para el dueño) |
| PATCH | `/api/profiles/me` | Actualizar perfil propio |
| GET | `/api/profiles/:slug` | Perfil público (sin `birthday_year`) |
| PATCH | `/api/preferences/me` | Actualizar preferencias privadas (zona, radio, notificaciones) |

## Eventos y agendas

| Método | Ruta | Descripción |
|--------|------|-------------|
| POST | `/api/events/repost-matches` | Coincidencias vigentes que se pueden difundir antes de crear |
| POST | `/api/events` | Crear evento + ocurrencias. Si hay originales para difundir y no llega `independent: true`, responde 409 con `matches` y no crea ni repostea |
| PATCH | `/api/events/:eventId` | Actualizar evento. El autor edita lo suyo; un admin también edita el catálogo de Agenda Social |
| POST | `/api/events/occurrences/:occurrenceId/cancel` | Cancelar una ocurrencia, con el mismo permiso que la edición |
| GET | `/api/agendas/:agendaId/occurrences` | Ocurrencias compuestas (`from`, `to`) |

## Búsqueda

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/search` | Busca fechas legibles por texto e, si el modelo local responde, por similitud. `q`, `when` (`upcoming` o `past`), `from`, `to`, `timezone`, `zone`, `tag` y `limit`. Interpreta expresiones como «el mes pasado» en `timezone` (por defecto `America/Argentina/Buenos_Aires`). Los filtros explícitos prevalecen. Con sesión, entre resultados relevantes prioriza «Marcaste Voy», «Lo guardaste» y «Lo reposteaste». Sin sesión no personaliza. Responde `Cache-Control: private, no-store`. Si el modelo no está, sigue la búsqueda textual. |

## Comunidad

| Método | Ruta | Descripción |
|--------|------|-------------|
| POST | `/api/community/follow` | Seguir perfil |
| DELETE | `/api/community/follow/:profileId` | Dejar de seguir |
| POST | `/api/community/sources` | Agregar fuente de agregación |
| POST | `/api/community/pins` | Incluir/excluir evento |
| POST | `/api/community/blocks` | Bloquear agregación |

## RSVP y calendario externo

| Método | Ruta | Descripción |
|--------|------|-------------|
| PUT | `/api/rsvp` | Marcar Voy / No voy + ticket status |
| GET | `/api/calendar/status` | Conexiones y si el alta automática de «Voy» está activa |
| POST | `/api/calendar/:provider/connect` | Inicia OAuth. El cuerpo incluye `syncGoing` |
| POST | `/api/calendar/:provider/callback` | Guarda tokens cifrados y la elección de alta |
| POST | `/api/calendar/:provider/going-sync` | Activa o apaga el alta automática de «Voy» |
| POST | `/api/calendar/:provider/disconnect` | Desconectar |

## Ingest (cold start)

| Método | Ruta | Descripción |
|--------|------|-------------|
| POST | `/api/ingest/ics` | Parsear ICS → drafts (no publica) |
| POST | `/api/ingest/flyer` | Parsear texto flyer → draft |

## Moderación y actividad

| Método | Ruta | Descripción |
|--------|------|-------------|
| POST | `/api/reports` | Reportar evento/perfil/ocurrencia |
| POST | `/api/activity` | Registrar evento de analítica |

## Outbox (worker)

- `regenerate_occurrences`
- `google_sync_create|update|delete`
- `send_reminder_email`
- `birthday_reminders_scan`
- `index_event_search`
- `search_index_backfill`

## Lugares

| Método | Ruta | Uso |
|--------|------|-----|
| POST | `/api/venues` | Alta de lugar. Con `googlePlaceId` repetido devuelve el existente |
| GET | `/api/venues/:venueRef` | Perfil por id o slug |
| PATCH | `/api/venues/:venueRef` | Edita el perfil: dueño vigente o admin |
| GET | `/api/venues/:venueRef/claim` | Último reclamo propio |
| POST | `/api/venues/:venueRef/claim` | Pide el lugar: `role`, `contact` y `message` opcional |
| DELETE | `/api/venues/:venueRef/claim` | Cancela el pedido en revisión |

`PATCH` acepta, además de los datos básicos, `coverUrl`, `slug`, `venueType`, `instagram`, `whatsapp` y `email`. Si cambia `address` sin un `googlePlaceId` nuevo, se borra la ficha de Google anterior.
