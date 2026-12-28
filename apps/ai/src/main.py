from __future__ import annotations

from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .config import get_settings
from .embeddings import (
    DIMENSIONS,
    MAX_TEXT_CHARS,
    MAX_TEXTS,
    MODEL_NAME,
    EmbeddingKind,
    EmbeddingModelUnavailable,
    embed_texts,
    embedding_status,
)

app = FastAPI(title="Agenda AI", version="0.1.0")


class EmbeddingsRequest(BaseModel):
    kind: EmbeddingKind
    texts: list[str] = Field(min_length=1, max_length=MAX_TEXTS)


class EmbeddingChunk(BaseModel):
    index: int
    text: str
    embedding: list[float]


class EmbeddingItem(BaseModel):
    embedding: list[float]
    chunks: list[EmbeddingChunk]


class EmbeddingsResponse(BaseModel):
    model: str
    dimensions: int
    kind: EmbeddingKind
    items: list[EmbeddingItem]


def verify_internal_token(authorization: str | None = Header(default=None)) -> None:
    settings = get_settings()
    expected = f"Bearer {settings.ai_internal_token}"
    if authorization != expected:
        raise HTTPException(status_code=401, detail="Invalid internal token")


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "embeddings": embedding_status(),
    }


@app.post(
    "/v1/embeddings",
    response_model=EmbeddingsResponse,
    dependencies=[Depends(verify_internal_token)],
)
def embeddings(body: EmbeddingsRequest) -> EmbeddingsResponse:
    cleaned: list[str] = []
    for index, text in enumerate(body.texts):
        stripped = text.strip()
        if not stripped:
            raise HTTPException(status_code=400, detail=f"texts[{index}] is empty")
        if len(stripped) > MAX_TEXT_CHARS:
            raise HTTPException(
                status_code=400,
                detail=f"texts[{index}] exceeds {MAX_TEXT_CHARS} characters",
            )
        cleaned.append(stripped)

    try:
        items = embed_texts(body.kind, cleaned)
    except EmbeddingModelUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return EmbeddingsResponse(
        model=MODEL_NAME,
        dimensions=DIMENSIONS,
        kind=body.kind,
        items=[
            EmbeddingItem(
                embedding=item["embedding"],
                chunks=[EmbeddingChunk(**chunk) for chunk in item["chunks"]],
            )
            for item in items
        ],
    )


def main() -> None:
    import uvicorn

    settings = get_settings()
    uvicorn.run(
        "src.main:app",
        host=settings.host,
        port=settings.port,
        reload=False,
    )


if __name__ == "__main__":
    main()
