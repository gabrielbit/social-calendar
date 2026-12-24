# Eventos de Google Analytics

El seguimiento usa Google Tag Manager (`GTM-KRQC93CC`). Cada acción se publica en `dataLayer` con un nombre de tres partes:

`{origen}-{accion}-{objeto}`

- **origen**: desde dónde se hizo la acción (`muro`, `calendario`, `ficha`, `perfil`…).
- **accion**: qué se hizo (`ver`, `filtro`, `guardar`, `crear`…).
- **objeto**: sobre qué se aplicó, en camelCase si tiene más de una palabra (`miAgenda`, `evento`, `plan`).

Ejemplos: `muro-filtro-rango`, `calendario-crear-evento`, `ficha-guardar-plan`.

Cada evento también envía:

| Campo | Uso |
| --- | --- |
| `event` / `nombre_evento` | Nombre legible con guiones |
| `nombre_ga4` | El mismo nombre con guiones bajos, apto para GA4 |
| `origen`, `accion`, `objeto` | Partes del nombre, para filtrar y agrupar |
| `valor` | Variante de la acción (`hoy`, `activar`, `google`) |
| `ocurrencia` | Identificador de la fecha, sin título ni texto |
| `logueado` | Si había sesión |

No se envían correos, títulos, notas, búsquedas, nombres de grupos ni tokens.

En GTM, un disparador de evento personalizado puede escuchar `muro-guardar-plan`. Si la etiqueta va a GA4, usá `nombre_ga4` como nombre del evento: GA4 no acepta guiones.

## Vistas

| Evento | Cuándo |
| --- | --- |
| `inicio-ver-pagina` | Cómo funciona |
| `muro-ver-pagina` | Lo último |
| `calendario-ver-pagina` | Calendario |
| `ficha-ver-pagina` | Detalle de un plan |
| `perfil-ver-pagina` | Perfil |
| `lugar-ver-pagina` | Perfil de un lugar |
| `explorar-ver-pagina` | Búsqueda |
| `publicar-ver-pagina` | Publicar o editar |
| `acceso-ver-pagina` | Entrar o crear cuenta |
| `ajustes-ver-pagina` | Ajustes |
| `notificaciones-ver-pagina` | Notificaciones |
| `grupo-ver-pagina` | Grupo |
| `invitacion-ver-pagina` | Invitación |
| `onboarding-ver-pagina` | Alta de perfil |
| `agentes-ver-pagina` | Agentes |

La primera carga la registra GTM. Las navegaciones siguientes también envían `page_view`.

## Navegación y cuenta

| Evento | Acción |
| --- | --- |
| `nav-abrir-muro` | Lo último |
| `nav-abrir-calendario` | Calendario |
| `nav-abrir-perfil` | Perfil |
| `nav-abrir-notificaciones` | Campanita de notificaciones |
| `notificaciones-abrir-seccion` | Enlace del desplegable a la sección de notificaciones |
| `nav-crear-evento` | Publicar |
| `nav-abrir-acceso` | Entrar |
| `inicio-crear-cuenta` | Crear cuenta desde la portada |
| `inicio-abrir-acceso` | Entrar desde la portada |
| `inicio-abrir-muro` | Mirar lo último desde la portada |
| `cuenta-abrir-ajustes` | Ajustes |
| `cuenta-compartir-perfil` | Compartir mi perfil |
| `cuenta-cerrar-sesion` | Cerrar sesión |

## Muro y calendario

| Evento | Acción |
| --- | --- |
| `muro-filtro-rango` | Hoy, esta semana, este finde o próximos |
| `muro-filtro-zona` | Aplicar o limpiar zona |
| `muro-filtro-persona` | Ver solo una persona que seguís |
| `muro-filtro-lugar` | Ver solo un lugar que seguís |
| `muro-filtro-grupo` | Ver solo una agenda compartida |
| `muro-ver-calendario` | Ver en calendario |
| `muro-buscar-personas` | Abrir búsqueda |
| `muro-abrir-plan` | Abrir un plan |
| `muro-abrir-agenda` / `calendario-abrir-agenda` / `ficha-abrir-agenda` / `perfil-abrir-agenda` | Abrir la agenda de una persona |
| `muro-ver-mas` / `calendario-ver-mas` | Ver más planes |
| `calendario-filtro-rango` | Filtro de fechas |
| `calendario-filtro-miAgenda` | Solo mi agenda |
| `calendario-filtro-voy` | Solo Voy |
| `calendario-filtro-lugares` | Lugares que sigo |
| `calendario-filtro-agendas` | Combinar agendas |
| `calendario-filtro-persona` | Aislar o dejar la agenda de una persona |
| `calendario-filtro-fecha` | Un día |
| `calendario-filtro-zona` | Zona |
| `calendario-cambiar-vista` | Lista, semana o mes |
| `calendario-cambiar-periodo` | Semana o mes anterior o siguiente |
| `calendario-crear-evento` | Publicar desde un calendario vacío |
| `calendario-abrir-grupos` | Abrir grupos |
| `calendario-abrir-plan` | Abrir un plan |

## Planes

Desde `muro`, `calendario`, `perfil` o `ficha`:

| Evento | Acción |
| --- | --- |
| `{origen}-guardar-plan` | Corazón: guardar en Mi agenda |
| `{origen}-quitar-plan` | Quitar de Mi agenda |
| `{origen}-marcar-voy` | Confirmar que va |
| `{origen}-quitar-voy` | Ya no voy |
| `{origen}-repostear-plan` | Repost |
| `{origen}-quitar-repost` | Quitar repost |
| `{origen}-comentar-repost` | Guardar comentario del repost |
| `{origen}-compartir-plan` | Compartir enlace |
| `{origen}-abrir-grupo` | Abrir el selector de grupos |
| `{origen}-sumar-grupo` | Aplicar aportes a grupos |
| `{origen}-pedir-acceso` | La acción pidió entrar |

En la ficha también: `ficha-editar-evento`, `ficha-suspender-fecha`, `ficha-abrir-entradas`, `ficha-abrir-online`, `ficha-compartir-whatsapp`, `ficha-agregar-google`, `ficha-descargar-ics`, `ficha-ver-calendario`.

## Perfiles, búsqueda y grupos

| Evento | Acción |
| --- | --- |
| `{origen}-seguir-perfil` | Seguir o solicitar |
| `{origen}-dejar-perfil` | Dejar de seguir o cancelar solicitud |
| `perfil-compartir-perfil` | Compartir perfil |
| `{origen}-abrir-lugar` | Abrir el perfil de un lugar |
| `{origen}-abrir-mapa` | Cómo llegar. `valor`: `google`, `waze`, `apple` u `otra` |
| `{origen}-copiar-direccion` | Copiar la dirección desde el menú de mapas |
| `lugar-guardar-perfil` | Guardar cambios del perfil del lugar |
| `lugar-enviar-reclamo` | Pedir administrar o verificar un lugar |
| `lugar-cancelar-reclamo` | Cancelar ese pedido |
| `lugar-seguir-lugar` | Seguir un lugar |
| `lugar-dejar-lugar` | Dejar de seguir un lugar |
| `lugar-abrir-plan` | Abrir un plan desde el lugar |
| `explorar-buscar-planes` | Buscar |
| `explorar-filtro-tema` | Tema |
| `explorar-filtro-zona` | Zona |
| `explorar-filtro-fecha` | Desde o hasta |
| `explorar-abrir-plan` | Abrir resultado |
| `grupo-crear-grupo` | Crear grupo |
| `grupo-copiar-invitacion` | Copiar enlace |
| `grupo-crear-invitacion` | Crear o reemplazar enlace |
| `grupo-revocar-invitacion` | Revocar enlace |
| `invitacion-aceptar-grupo` | Aceptar invitación |

## Acceso, publicación y ajustes

| Evento | Acción |
| --- | --- |
| `acceso-entrar-google` | Continuar con Google |
| `acceso-entrar-correo` | Pedir enlace por correo |
| `acceso-entrar-contrasena` | Entrar con contraseña |
| `acceso-crear-cuenta` | Crear cuenta con contraseña |
| `acceso-cancelar-acceso` | Volver sin entrar |
| `acceso-completar-guardado` | Guardado pendiente al volver del acceso |
| `acceso-completar-seguimiento` | Seguimiento confirmado al volver del acceso |
| `publicar-crear-evento` | Publicar un plan |
| `publicar-editar-evento` | Guardar cambios |
| `publicar-pedir-acceso` | Publicar sin sesión |
| `onboarding-guardar-perfil` | Elegir usuario |
| `ajustes-guardar-perfil` | Guardar ajustes |
| `ajustes-conectar-calendario` | Conectar Google u Outlook |
| `ajustes-cambiar-calendario` | Activar o apagar el alta automática de «Voy» |
| `ajustes-desconectar-calendario` | Desconectar calendario |
| `notificaciones-revisar-cambio` | Marcar un cambio como revisado |
