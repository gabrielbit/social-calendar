# Permisos de lectura y publicación

`public.can_read_profile(p_id uuid)` toma el lector de `auth.uid()`. Devuelve falso para perfiles inexistentes o eliminados. Un perfil público admite visitantes; uno privado, solo al titular y sus seguidores aceptados. Una solicitud, un guardado, una invitación, un enlace o la pertenencia a un grupo no dan acceso adicional.

## Perfil y seguimiento

- Los perfiles existentes quedan públicos y conservan sus seguidores. `PATCH /profiles/me` recibe `{"isPrivate": true}` o `false`. Hacer privado un perfil mantiene los seguidores actuales. Hacerlo público no acepta automáticamente solicitudes.
- `profiles_public` permite encontrar cualquier perfil activo por nombre o usuario. Sin permiso solo muestra ID, nombre, usuario, tipo, avatar y `is_private`. No muestra biografía, ubicación, portada, contacto, enlaces, fechas ni preferencias. La vista es de solo lectura y enmascara los campos antes de aplicar filtros del lector. `profiles` exige acceso al perfil por RLS. `birthday_year` permanece revocado para los clientes; el titular lo consulta por la API.
- `follows` contiene únicamente relaciones aceptadas. `follow_requests` contiene solicitudes pendientes. Solo los dos participantes pueden consultar la relación. No hay escrituras directas para los clientes. La API identifica al actor mediante su sesión y ejecuta `change_follow` con `service_role`. El cambio bloquea la fila del destinatario hasta terminar la operación.
- `POST /community/follow/:profileId` sigue o solicita según la privacidad vigente. Repetirlo conserva el estado (`following` o `pending`); `DELETE` en la misma ruta deja de seguir o cancela la solicitud (`none`).
- `GET /community/requests` y `GET /community/followers/:miId` son privados del titular. `POST /community/requests/:solicitanteId` admite `{"action":"accept"}` o `{"action":"reject"}`. `DELETE /community/followers/:seguidorId` retira a un seguidor. Al retirar el permiso de un perfil privado, las siguientes lecturas ya no devuelven contenido.

## Planes, redistribución y archivos

El autor administra sus fichas. Un admin también edita y cancela los planes publicados como el perfil **Agenda Social**. Para otros lectores se exige una publicación activa, no eliminada, y acceso al perfil de origen:

- `private`: solo el autor. Los borradores tampoco se publican.
- `shared`: visible para la audiencia del autor, sin repost, pin de inclusión ni redistribución grupal.
- `public`: visible para esa misma audiencia. Solo se puede redistribuir desde un perfil público. La identidad y la frase de un recomendador privado siguen sujetas a **su** audiencia. El cambio de privacidad se aplica también a recomendaciones antiguas.
- Las fechas, etiquetas asociadas y sedes se consultan a través de fichas legibles. Las agendas, fuentes y pines necesitan acceso a la agenda anfitriona. `agenda_occurrences` vuelve a comprobar la audiencia incluso cuando la llama la API; solo acepta `p_viewer` explícito del rol de servicio. Las escrituras de pines y fuentes usan el JWT del titular y RLS.
- `search_people`, `search_plans` y `search_events` aplican la audiencia antes del límite. `search_events` cruza «Voy», guardados y reposts propios por `occurrence_id` solo al consultar; no los indexa ni los registra. El sitemap y la descarga ICS del perfil se consultan sin sesión, incluso cuando navega el titular. Los perfiles privados no ofrecen ICS. Compartir el enlace no concede permisos.
- La foto de perfil se sube a `media`, igual que las imágenes de un evento. Si la cuenta entra con Google y todavía no tiene foto, se intenta copiar la del perfil de Google. Una foto ya guardada no se reemplaza sola.
- `media` es un bucket privado. Las URL históricas `/storage/v1/object/public/media/…` se conservan como identificadores. Para mostrar una imagen, usar `profileMediaUrl(url)` y `unoptimized` en `next/image`: `/media/…` descarga con la sesión actual y responde sin caché compartida. La lectura requiere ser propietario o que el archivo esté asociado a una ficha o imagen de perfil visible del mismo autor. Las imágenes externas, las copias descargadas y las cachés anteriores no se pueden revocar desde la aplicación.

## Lugares y direcciones

- `venues.kind = 'place'` es un lugar público con perfil: tiene `slug`, foto y portada opcionales, biografía y URL. Cualquier visitante puede leerlo, buscarlo y ver sus fechas (`venue_occurrences` vuelve a comprobar la audiencia de cada evento: un evento privado de otro autor no aparece por estar en el lugar). Lo editan su dueño vigente (`owner_id`, o quien lo cargó mientras no haya otro) y los admins, siempre por `PATCH /venues/:venueRef`: `authenticated` no tiene escritura directa sobre `venues`. La foto es opcional: si el lugar no tiene, el evento sin foto usa la del lugar.
- `venues.kind = 'address'` es una dirección suelta y privada, como las sedes históricas: sin slug ni perfil, visible solo para quien la creó (o el dueño si se reclama) y a través de sus propios eventos. Solo puede asignarse a eventos del dueño o del perfil en cuyo nombre publica; un lugar público puede asignarse a cualquier evento.
- Cualquier usuario puede reclamar un lugar (`POST /venues/:venueRef/claim`). Al aprobarlo un admin, cambia el dueño, el lugar queda verificado (`verified_at`), se rechazan los demás pedidos y quien lo había cargado pierde la edición. Un lugar verificado no admite más reclamos. `venue_claims` guarda datos de contacto: solo lo leen la API y los admins.
- La dirección de un evento del catálogo pasa a ser también del publicador cuando se reasigna el evento, así sigue visible para todos. Un admin puede convertirla en lugar o unir fichas repetidas, solo dentro del catálogo.
- La cantidad de seguidores de un lugar es pública (`venue_followers_count`); quiénes son lo ve solo el dueño vigente.
- Al dar de alta un lugar con `googlePlaceId`, si ese lugar de Google ya existe en la app se devuelve el existente en vez de duplicarlo. El slug público es único entre lugares.
- Seguir un lugar (`venue_follows`) es solo para lugares públicos y solo el propio usuario puede crear o borrar su fila. El dueño ve quién sigue su lugar; no hace falta seguir el propio. Los eventos publicados en un lugar seguido se clasifican como `following` (no `suggested`) en Lo último y el calendario, y tienen su propia capa «Lugares que sigo».
- `GET /venues/search` mezcla lugares públicos con las direcciones propias de quien busca. `GET /venues/:venueRef` y sus ocurrencias son públicos para lugares, con el estado de seguimiento según la sesión.

## Información personal y operativa

- Guardados, «Voy», avisos, visitas, preferencias y zona personal son privados. No hay listas de asistentes ni contadores públicos. Solo miembros aceptados pueden leer los aportes de una agenda grupal. Al sumar o quitar un plan repetitivo, se elige esta fecha o toda la serie. La serie cubre las fechas vigentes y las que se generen después; quitar una sola fecha no corta esa continuidad.
- El asistente edita y borra solo eventos propios, también si la persona es admin. Busca con la sesión de la persona, así que ve lo mismo que ella. Borrar siempre pide un toque de la persona: el modelo solo lo propone. `agent_usage` y `agent_pending_actions` los lee y escribe solo la API.
- El cliente solo consulta el estado de sus propias conexiones de calendario. Tokens, tareas de salida y moderación corresponden al servicio. Los usuarios crean y leen sus propios reportes.
- `service_role` evita RLS: no usarlo para consultas sociales del navegador. Las operaciones privilegiadas deben comprobar explícitamente actor y audiencia.

Pruebas de regresión: ejecutar `supabase/tests/profile_privacy.sql` y `supabase/tests/venues.sql` como `postgres` en una base local migrada, con errores fatales (`psql -v ON_ERROR_STOP=1`). Usa una transacción con `rollback` y cambia entre visitante, titular, solicitante, seguidor aceptado y servicio.
