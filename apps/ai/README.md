# Fase 3 — Agente de promotor (LangGraph)

## Qué hace hoy
Asistente por licencia: convierte texto e imágenes pegadas en un borrador de evento.
Puede buscar en internet con Tavily (`web_search`) al crear eventos o responder consultas.
El router elige skills registradas: `create_event`, `web_lookup`.

## Stack
- FastAPI + LangGraph
- Proveedores: OpenAI, Anthropic, DeepSeek (vía API compatible OpenAI)
- Tools: Tavily Search

## Arranque local
```bash
pnpm dev:ai
# o
cd apps/ai && python -m venv .venv && source .venv/bin/activate
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
uvicorn src.main:app --reload --port 8000
```

Requiere `AI_INTERNAL_TOKEN` y al menos una API key de proveedor en el `.env` raíz o `apps/api/.env`.
Para búsqueda web: `TAVILY_API_KEY`.

## Contrato
`POST /v1/turns` con header `Authorization: Bearer $AI_INTERNAL_TOKEN`.
Body: `{ userId, provider, text, imageUrls, history }`.
Respuesta: `{ skillId, message, draft }`.

`POST /v1/embeddings` con el mismo token interno.
Body: `{ kind: "query" | "document", texts: string[] }`.
Respuesta: `{ model: "multilingual-e5-small", dimensions: 384, kind, items }`.
Cada ítem trae un vector agrupado y los fragmentos (`chunks`) si la descripción es larga.
Las consultas usan el prefijo `query:`; los documentos, `passage:`. El modelo corre en este proceso: no se envía texto a OpenAI, Anthropic ni DeepSeek.

En CPU conviene instalar PyTorch CPU antes del resto:

```bash
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
```

Pruebas del modelo local:

```bash
pip install -r requirements-dev.txt
pytest
```

## Seguridad
- Solo Fastify llama a este servicio (token interno).
- El agente no escribe en la base; la creación del evento la confirma el usuario en el panel.
- Los vectores se calculan con `multilingual-e5-small` local (384 dimensiones).
