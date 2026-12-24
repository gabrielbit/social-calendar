# Agenda Comunidad

**Descubrí planes que comparte la gente. Guardá los tuyos y armá agendas con tus grupos.**

Especificación objetivo del producto y del piloto, no inventario de funciones desplegadas.
El [prototipo de Danza](docs/prototipo-danza.html) es una simulación local con datos sintéticos.
El [protocolo de dos semanas](docs/piloto.md) separa el ensayo de usabilidad de las pruebas con cuentas reales.

## Primera visita

Se puede descubrir sin cuenta. Publicar, recomendar y organizar son actividades distintas, no tipos de persona que haya que elegir al registrarse.

- La entrada directa abre el Muro con propuestas públicas vigentes. La zona es opcional, privada y modificable, sin GPS. Si no hay oferta, ampliar fechas o zona, buscar personas o publicar; nunca inventar sugerencias.
- Un enlace abre directamente el perfil, la ficha o la invitación. Antes de pedir acceso, mostrar lo permitido: fecha, lugar y fuente de una ficha pública, el estado de una cancelación, o la audiencia de un grupo sin exponer sus aportes.
- Al guardar, seguir o solicitar, explicar el beneficio y ofrecer un único acceso para cuentas nuevas y existentes: Google, correo o contraseña. No pedir cumpleaños, contactos, notificaciones ni permisos de calendario. Generar identidad mínima; mostrar el nombre antes de actuar ante terceros.
- Conservar intención, destino interno, fecha, filtros, posición y borrador incluso al volver del correo. Revalidar acceso y vigencia, completar una sola vez el guardado, seguimiento o solicitud explícitos y mostrar el resultado con un atajo para verlo. Repost, publicación, «Voy» y aportes o invitaciones grupales requieren confirmación. Cancelar vuelve al origen sin simular éxito.

La activación es reencontrar sin ayuda el primer plan guardado, incluso tras cerrar y volver. Para quien quiere difundir, es publicar y encontrar su perfil listo para compartir.

## Un conjunto de fechas, dos órdenes

Navegación principal: **Lo último, Calendario y Perfil**. Buscar personas y planes desde Lo último. «+ Publicar» es una acción. Los grupos se gestionan desde Calendario.

- **Lo último:** qué se compartió últimamente. Mezclar seguidos y sugerencias públicas rotuladas «Sugerido · Seguir». En Próximos, ordenar por última publicación o repost visible, no por edición, guardado o aporte grupal. Si una misma fuente publica tres o más planes en media hora, ese lote se ordena por fecha y se intercala con otras fuentes del mismo rato. Hoy, Esta semana, Este finde y Próxima semana se ordenan por fecha y hora. Priorizar la atribución a seguidos cuando coincidan fuentes.
- **Calendario:** qué ocurre cada día. Lista móvil por fecha y hora. Inicialmente Mi agenda + Siguiendo + Sugeridos. «Agendas» permite combinarlas con cada grupo aceptado o aislar una capa. Recordar preferencias. Un salto desde el Muro conserva temporalmente rango y fuentes sociales, enfoca la fecha si corresponde y permite volver a la posición anterior.
- Mostrar la unión de fuentes activas, una fila por `occurrence_id` con procedencia visible y corazón independiente. Dos propuestas simultáneas conviven. Filtrar permisos antes de ordenar, agrupar, contar y paginar. «Solo mi agenda» nunca agrega sugerencias; si está vacía, explicar el corazón y ofrecer volver al Muro.
- Mantener identidad, autoría, URL canónica y referencias de cada fecha al editar, regenerar recurrencias, mover o cancelar. No convertir pines, corazones o RSVP históricos en compromisos ni ampliar su audiencia.

## Decisiones por fecha

- **Corazón:** guardar o quitar de Mi agenda en privado. No avisa, vota ni confirma asistencia. Si sigue visible, explicar por qué, por ejemplo «Sigue en Danza».
- **Voy:** desde la ficha o Mi agenda guarda y confirma en una operación privada. Mostrar el estado en todas las vistas propias, con filtro «Solo Voy». Advertir coincidencias entre confirmados sin bloquear. «Ya no voy» deja el corazón. Antes de quitar un corazón confirmado, permitir cancelar o quitar ambos. No es reserva, entrada, contador ni lista pública.
- **Repost:** mostrar audiencia, confirmar y permitir frase propia editable. Aparece en el perfil y para seguidores autorizados. Retirarlo no toca la ficha original, guardados ni grupos.
- **Sumar a grupo:** elegir uno o varios destinos privados, sin duplicados por grupo y fecha. No guarda ni repostea. **Enviar enlace** por WhatsApp o copiar la URL desde el detalle no cambia agendas ni concede acceso.

## Perfil, publicación y grupos

Mi perfil muestra publicaciones y reposts con su atribución; Mi agenda y mis decisiones son privadas. Un perfil público se puede consultar sin seguirlo. Uno privado solo muestra identidad básica y «Solicitar seguir» hasta la aceptación. El titular puede rechazar o retirar seguidores. Mostrar audiencia al cambiar privacidad y antes de publicar.

Publicación breve: título, fecha y hora o día completo, lugar u online y enlace opcional. Sugerir repost ante una ficha similar. Confirmar identidad, dirección de perfil y audiencia. Distinguir autor, recomendador y organizador también en metadatos, vistas previas y datos estructurados.

Los grupos son privados, por invitación revocable y aceptación explícita. Ser miembro no sigue personas ni guarda fechas. Mostrar quién sumó cada plan. Un miembro retira sus aportes; quien administra gestiona invitaciones, miembros y cualquier aporte. Ocultar una capa conserva los datos. Salir o perder acceso elimina la capa y sus datos privados, no los guardados públicos propios.

Un origen privado no se redistribuye por enlace, grupo ni repost. Si la ficha es pública pero la recomendación privada, solo se puede difundir el original sin identificar a quien recomendó ni su frase. Aplicar la misma política en base de datos, API, búsquedas, fichas, enlaces antiguos, exportaciones, cachés e índices públicos. Revalidar ante revocaciones.

## Regreso semanal

«Hoy», «Esta semana» y «Este finde» filtran por realización. Esta semana abarca desde ahora hasta el lunes siguiente a las 00:00 locales, incluyendo actividades en curso y de día completo, no las terminadas. Mostrar el rango y ofrecer la semana siguiente.

1. Primero, cambios de fecha, hora, lugar, modalidad, acceso o cancelación de planes elegidos, priorizando «Voy». Agrupar por fecha, comparar antes y ahora y conservar hasta revisión aunque salgan del rango o se oculten capas. Sin permiso, solo avisar indisponibilidad.
2. Marcar como nueva una fecha accesible publicada por primera vez desde la última consulta semanal exitosa de la cuenta. Fijar el corte durante la visita, incluso al recargar. No avanzar por vistas previas, errores ni primer acceso. Un repost actualiza atribución y orden, no el recuento. Seguir, filtrar o sumar a un grupo no vuelve nuevo el historial.
3. Sin novedades, mantener los planes y mostrar «Estás al día». La revisión de cambios personales es independiente del corte de novedades.

## Alcance y validación

Caso de aceptación: seguir a Ana, guardar su clase del sábado, sumar un taller simultáneo a Danza sin guardarlo, alternar «Solo mi agenda» y Danza y distinguir qué ve cada persona. Un repost de Nico conserva una sola fecha y su «Voy». Al regresar, diferenciar un alta de un cambio de horario persistente. Ver criterios de salida y controles de acceso en el [piloto](docs/piloto.md).

El piloto funciona sin calendario externo. Quedan fuera asistencia pública, cumpleaños, importaciones, IA, promoción y gestión comercial. Pagos, entradas e inscripciones son externos.

**Fase posterior:** sincronización opcional y unidireccional de «Voy» futuros con Google Calendar y después Microsoft Outlook. Consentimiento separado tras confirmar o en Ajustes. Al conectar, preguntar si al marcar «Voy» el plan se agrega automáticamente; se puede quedar conectado con esa alta apagada y cambiarla después en Ajustes. Una copia por conexión y fecha en calendario separado; actualizarla al reprogramar y retirarla al cancelar, dejar de ir, apagar el alta o perder permiso. Reconciliar reintentos y desconexiones sin duplicados. No leer reuniones personales ni exportar simples guardados, notas o procedencia grupal. Informar estado real, visibilidad externa y opciones de limpieza antes de desconectar. ICS o enlaces puntuales no equivalen a sincronización.

## Stack decidido
- Frontend: Next.js App Router (Vercel) — lecturas públicas directas a Postgres con RLS
- App móvil: React Native con Expo (`apps/mobile`) para iOS y Android, sobre el mismo Supabase y la misma API
- Backend escrituras: Fastify (Railway)
- Worker/cron: Node (Railway)
- DB/Auth/Storage: Supabase (Postgres + PostGIS + RLS)
- Dominio compartido: `packages/domain` (Zod schemas)

## Estructura de carpetas
```
agenda-comunidad/
  SPEC.md
  docs/adr/
  apps/web/
  apps/mobile/
  apps/api/
  apps/worker/
  packages/domain/
  supabase/migrations/
  .github/workflows/
```

## Decisiones de arquitectura
Ver `docs/adr/`.
