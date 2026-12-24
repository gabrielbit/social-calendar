# MCP remoto de Agenda Social

Agenda Social expone un servidor MCP remoto en:

```text
https://TU-DOMINIO/mcp
```

En local: `http://localhost:3000/mcp`.

El transporte es Streamable HTTP stateless. La autenticación usa OAuth 2.1
Authorization Code con PKCE S256 y registro dinámico de clientes públicos,
igual que managerApp. Claude, ChatGPT u otro cliente descubren solos el login.

## Conexión

Un cliente compatible descubre:

- Recurso protegido: `/.well-known/oauth-protected-resource`
- Authorization server: `/.well-known/oauth-authorization-server`
- Registro: `/oauth/register`
- Autorización: `/oauth/authorize`
- Token y refresh: `/oauth/token`
- Revocación: `/oauth/revoke`

Durante el consentimiento, Agenda pide login, muestra los permisos y deja
conectar. En Claude el alta está en **Plugins → Agregar → Agregar conector
personalizado**, con OAuth y registro automático (DCR). La guía para Claude y
ChatGPT está en `/agentes`. Las conexiones se pueden desconectar desde esa
página o desde **Ajustes**.

## Tools

| Tool | Qué hace |
|---|---|
| `get_my_profile` | Perfil autenticado |
| `list_events` / `get_event` | Leer planes |
| `create_event` / `update_event` | Crear y editar planes |
| `upload_event_image` | Subir imagen por URL o base64 |
| `search_people` / `list_following` | Buscar y ver seguidos |
| `follow_person` / `unfollow_person` | Seguir o dejar de seguir |

`create_event` y `update_event` también aceptan `imageUrl` o `imageBase64`. Si `create_event` encuentra un original vigente parecido, no publica ni repostea: devuelve las coincidencias. Solo crea otra ficha cuando la persona confirma que es otro evento (`independent: true`).

## Scopes

| Scope | Capacidad |
|---|---|
| `events:read` | Leer planes |
| `events:write` | Crear, editar y subir imágenes |
| `people:read` | Buscar personas |
| `people:write` | Seguir perfiles |

Los access tokens vencen en una hora. Los refresh tokens rotan y vencen a los
30 días. La base guarda únicamente hashes.

## Desarrollo local

`APP_URL` tiene que ser la URL pública de la web (`http://localhost:3000`).
Aplicá migraciones y levantá web + API. El cliente MCP se conecta a
`http://localhost:3000/mcp`.
