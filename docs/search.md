# Búsqueda híbrida e índice de eventos

La búsqueda comparte un índice privado por evento: texto en español sin tildes y, cuando el modelo local responde, vectores de `multilingual-e5-small` (384 dimensiones). Las fechas se vinculan al consultar; no hay un documento por cada recurrencia. La actividad personal (Voy, guardados, reposts) no entra al índice, a los registros ni a la analítica.

## Configuración

| Variable | Quién la usa | Uso |
|----------|--------------|-----|
| `AI_SERVICE_URL` | API y worker | Servicio local de vectores. Por defecto `http://localhost:8000` |
| `AI_INTERNAL_TOKEN` | API, worker y `apps/ai` | Bearer de `POST /v1/embeddings`. Tiene que coincidir en los tres procesos |
| `SEARCH_INDEX_BATCH_SIZE` | worker | Eventos por lote de embeddings. Por defecto 8, máximo 32 |
| `DATABASE_URL` | API | Postgres de Supabase. En local, después de `supabase start`, es `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |

Arranque del modelo:

```bash
pnpm dev:ai
```

Eso instala PyTorch CPU y `sentence-transformers`, y levanta FastAPI en el puerto 8000. El primer pedido de vectores descarga `intfloat/multilingual-e5-small`. Las consultas usan el prefijo `query:`; los documentos, `passage:`. El texto no sale de ese proceso.

La API consulta el modelo al buscar. El worker lo usa para indexar. Si `/v1/embeddings` no responde, la búsqueda sigue por texto y el índice textual se actualiza igual.

Pruebas del modelo local:

```bash
pnpm test:ai
```

## Índice y reindexación

Al aplicar `supabase/migrations/20261224200000_event_search_index.sql`:

1. Se arma un documento de texto por evento publicado.
2. Si hay eventos, se encola `search_index_backfill`.

Después, los cambios de evento, lugar, perfil o etiquetas encolan `index_event_search`. El worker:

- escribe el texto enseguida;
- pide el vector al modelo local;
- aplica el vector solo si el `content_hash` sigue vigente;
- si el modelo falla, deja el texto buscable, guarda el error y reintenta;
- cada minuto revisa documentos sin vector de la versión actual y vuelve a encolar la carga histórica.

La versión de modelo vigente es `multilingual-e5-small`. Un cambio de versión deja los vectores anteriores fuera de la búsqueda semántica hasta reindexar.

Para forzar una reindexación:

```sql
-- Quita los vectores. El texto sigue disponible.
update private.event_search_documents
set embedding = null,
    embedding_model = null,
    embedding_hash = null,
    embedding_error = null;

select public.search_index_enqueue_backfill();
```

O, con el worker en marcha, un pase:

```bash
pnpm --filter @agenda/worker start -- --once
```

La búsqueda de consulta es `GET /api/search`. Aplica permisos antes de ordenar o limitar, responde `Cache-Control: private, no-store` y, con sesión, prioriza entre resultados relevantes «Marcaste Voy», «Lo guardaste» y «Lo reposteaste». La similitud semántica solo entra si el vector está cerca del mejor resultado; un plan guardado pero lejano no desplaza una coincidencia más clara.

## Pruebas SQL

Sobre una base local migrada, como `postgres`:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/event_search_index.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/event_search_query.sql
```

Cubren privacidad del índice, DJs y docentes mencionados, un documento por evento, hash obsoleto, recuerdos personales y revocación inmediata de acceso.
