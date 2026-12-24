from __future__ import annotations

import math
import threading
from collections.abc import Sequence
from typing import Any, Literal, Protocol

from .config import get_settings

EmbeddingKind = Literal["query", "document"]

MODEL_NAME = "multilingual-e5-small"
MODEL_ID = "intfloat/multilingual-e5-small"
DIMENSIONS = 384
MAX_SEQUENCE_LENGTH = 512
CHUNK_OVERLAP_TOKENS = 32
MAX_TEXTS = 32
MAX_TEXT_CHARS = 50_000
ENCODE_BATCH_SIZE = 16

_PREFIX: dict[EmbeddingKind, str] = {
    "query": "query: ",
    "document": "passage: ",
}

_lock = threading.Lock()
_backend: EmbeddingBackend | None = None


class EmbeddingModelUnavailable(RuntimeError):
    """El modelo local no se pudo cargar."""


class Tokenizer(Protocol):
    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]: ...

    def decode(self, ids: list[int], skip_special_tokens: bool = True) -> str: ...

    def num_special_tokens_to_add(self, pair: bool = False) -> int: ...


class EmbeddingBackend(Protocol):
    tokenizer: Tokenizer

    def encode(self, texts: Sequence[str]) -> list[list[float]]: ...


class SentenceTransformerBackend:
    """Codifica con `intfloat/multilingual-e5-small` en el proceso local."""

    def __init__(self, model: Any):
        self._model = model
        self.tokenizer = model.tokenizer

    def encode(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        vectors = self._model.encode(
            list(texts),
            batch_size=ENCODE_BATCH_SIZE,
            normalize_embeddings=True,
            convert_to_numpy=True,
            show_progress_bar=False,
        )
        return [vector.astype(float).tolist() for vector in vectors]


def prefix_for(kind: EmbeddingKind) -> str:
    return _PREFIX[kind]


def prefixed(kind: EmbeddingKind, text: str) -> str:
    return f"{prefix_for(kind)}{text}"


def l2_normalize(values: Sequence[float]) -> list[float]:
    norm = math.sqrt(sum(value * value for value in values))
    if norm == 0.0:
        return [float(value) for value in values]
    return [float(value) / norm for value in values]


def mean_pool(vectors: Sequence[Sequence[float]]) -> list[float]:
    if not vectors:
        raise ValueError("cannot pool an empty set of vectors")
    if len(vectors) == 1:
        return l2_normalize(vectors[0])
    dims = len(vectors[0])
    acc = [0.0] * dims
    for vector in vectors:
        if len(vector) != dims:
            raise ValueError("embedding dimension mismatch while pooling")
        for index, value in enumerate(vector):
            acc[index] += float(value)
    count = float(len(vectors))
    return l2_normalize([value / count for value in acc])


def _body_token_budget(tokenizer: Tokenizer, kind: EmbeddingKind) -> int:
    prefix_tokens = tokenizer.encode(prefix_for(kind), add_special_tokens=False)
    special = tokenizer.num_special_tokens_to_add(pair=False)
    budget = MAX_SEQUENCE_LENGTH - len(prefix_tokens) - special
    if budget < 8:
        raise RuntimeError("tokenizer prefix leaves no room for content tokens")
    return budget


def split_long_text(text: str, tokenizer: Tokenizer, kind: EmbeddingKind) -> list[str]:
    """Divide un texto para que cada fragmento entre en la ventana del modelo."""
    budget = _body_token_budget(tokenizer, kind)
    token_ids = tokenizer.encode(text, add_special_tokens=False)
    if len(token_ids) <= budget:
        return [text]

    overlap = min(CHUNK_OVERLAP_TOKENS, max(budget // 8, 1))
    step = max(budget - overlap, 1)
    chunks: list[str] = []
    start = 0
    while start < len(token_ids):
        end = min(start + budget, len(token_ids))
        decoded = tokenizer.decode(token_ids[start:end], skip_special_tokens=True).strip()
        if decoded:
            chunks.append(decoded)
        if end >= len(token_ids):
            break
        start += step
    return chunks or [text]


def _assert_dimensions(vectors: Sequence[Sequence[float]]) -> None:
    for vector in vectors:
        if len(vector) != DIMENSIONS:
            raise EmbeddingModelUnavailable(
                f"El modelo local devolvió {len(vector)} dimensiones; se esperaban {DIMENSIONS}"
            )


def embed_texts(
    kind: EmbeddingKind,
    texts: Sequence[str],
    backend: EmbeddingBackend | None = None,
) -> list[dict[str, Any]]:
    encoder = backend or get_backend()
    prepared: list[tuple[str, list[str]]] = []
    prefixed_chunks: list[str] = []

    for raw in texts:
        text = raw.strip()
        chunks = split_long_text(text, encoder.tokenizer, kind)
        prepared.append((text, chunks))
        prefixed_chunks.extend(prefixed(kind, chunk) for chunk in chunks)

    vectors = encoder.encode(prefixed_chunks)
    if len(vectors) != len(prefixed_chunks):
        raise EmbeddingModelUnavailable("El modelo local devolvió un lote incompleto")
    _assert_dimensions(vectors)

    items: list[dict[str, Any]] = []
    cursor = 0
    for _text, chunks in prepared:
        chunk_vectors = vectors[cursor : cursor + len(chunks)]
        cursor += len(chunks)
        items.append(
            {
                "embedding": mean_pool(chunk_vectors),
                "chunks": [
                    {
                        "index": index,
                        "text": chunk,
                        "embedding": l2_normalize(vector),
                    }
                    for index, (chunk, vector) in enumerate(zip(chunks, chunk_vectors, strict=True))
                ],
            }
        )
    return items


def _load_sentence_transformer() -> SentenceTransformerBackend:
    settings = get_settings()
    try:
        from sentence_transformers import SentenceTransformer
    except ImportError as exc:
        raise EmbeddingModelUnavailable(
            "sentence-transformers no está instalado en el servicio de IA"
        ) from exc

    try:
        model = SentenceTransformer(settings.embedding_model_id, device=settings.embedding_device)
        model.max_seq_length = MAX_SEQUENCE_LENGTH
    except Exception as exc:  # noqa: BLE001 — cualquier fallo de carga debe quedar local
        raise EmbeddingModelUnavailable(
            f"No se pudo cargar el modelo local {settings.embedding_model_id}"
        ) from exc
    return SentenceTransformerBackend(model)


def get_backend() -> EmbeddingBackend:
    global _backend
    if _backend is None:
        with _lock:
            if _backend is None:
                _backend = _load_sentence_transformer()
    return _backend


def set_backend(backend: EmbeddingBackend | None) -> None:
    """Inyecta un backend en tests. `None` vuelve a la carga perezosa del modelo local."""
    global _backend
    with _lock:
        _backend = backend


def embedding_status() -> dict[str, Any]:
    settings = get_settings()
    return {
        "model": MODEL_NAME,
        "modelId": settings.embedding_model_id,
        "dimensions": DIMENSIONS,
        "local": True,
        "loaded": _backend is not None,
    }
