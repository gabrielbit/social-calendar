# Vectores para la búsqueda

Calcula embeddings en este proceso con `multilingual-e5-small` (384 dimensiones). No manda texto a ningún proveedor.
El asistente conversacional vive en `apps/api/src/agent`.

## Arranque local

```bash
pnpm dev:ai
# o
cd apps/ai && python -m venv .venv && source .venv/bin/activate
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
uvicorn src.main:app --reload --port 8000
```

Requiere `AI_INTERNAL_TOKEN` en el `.env` raíz o `apps/api/.env`. En CPU conviene instalar PyTorch CPU antes del resto.

## Contrato

`POST /v1/embeddings` con header `Authorization: Bearer $AI_INTERNAL_TOKEN`.
Body: `{ kind: "query" | "document", texts: string[] }`.
Respuesta: `{ model: "multilingual-e5-small", dimensions: 384, kind, items }`.
Cada ítem trae un vector agrupado y los fragmentos (`chunks`) si la descripción es larga.
Las consultas usan el prefijo `query:`; los documentos, `passage:`.

## Pruebas

```bash
pip install -r requirements-dev.txt
pytest
```

Solo la API y el worker llaman a este servicio, con el token interno.
