from __future__ import annotations

import math
from collections.abc import Iterator
from typing import Any
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from src.config import get_settings
from src.embeddings import (
    DIMENSIONS,
    MAX_SEQUENCE_LENGTH,
    embed_texts,
    prefixed,
    set_backend,
    split_long_text,
)
from src.main import app
from tests.fakes import RecordingBackend, WhitespaceTokenizer

AUTH = {"Authorization": "Bearer dev-ai-token"}


def _cosine(left: list[float], right: list[float]) -> float:
    return sum(a * b for a, b in zip(left, right, strict=True))


def _norm(vector: list[float]) -> float:
    return math.sqrt(sum(value * value for value in vector))


@pytest.fixture
def fake_backend() -> Iterator[RecordingBackend]:
    backend = RecordingBackend()
    set_backend(backend)
    get_settings.cache_clear()
    try:
        yield backend
    finally:
        set_backend(None)
        get_settings.cache_clear()


@pytest.fixture
def client(fake_backend: RecordingBackend) -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client


def test_embeddings_require_internal_token(client: TestClient) -> None:
    response = client.post("/v1/embeddings", json={"kind": "query", "texts": ["milonga"]})
    assert response.status_code == 401


def test_query_and_document_use_distinct_prefixes(
    client: TestClient, fake_backend: RecordingBackend
) -> None:
    query = client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={"kind": "query", "texts": ["clase de tango en Almagro"]},
    )
    document = client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={"kind": "document", "texts": ["clase de tango en Almagro"]},
    )
    assert query.status_code == 200
    assert document.status_code == 200
    assert fake_backend.seen[0] == "query: clase de tango en Almagro"
    assert fake_backend.seen[1] == "passage: clase de tango en Almagro"
    assert query.json()["items"][0]["embedding"] != document.json()["items"][0]["embedding"]
    assert query.json()["model"] == "multilingual-e5-small"
    assert query.json()["dimensions"] == DIMENSIONS


def test_long_description_is_split_into_chunks(fake_backend: RecordingBackend) -> None:
    words = [f"palabra{index}" for index in range(600)]
    text = " ".join(words)
    chunks = split_long_text(text, fake_backend.tokenizer, "document")
    assert len(chunks) > 1
    assert all(chunk.strip() for chunk in chunks)
    rejoined = " ".join(chunks)
    for word in words:
        assert word in rejoined

    items = embed_texts("document", [text], backend=fake_backend)
    assert len(items[0]["chunks"]) == len(chunks)
    assert len(items[0]["embedding"]) == DIMENSIONS
    assert abs(_norm(items[0]["embedding"]) - 1.0) < 1e-6
    assert all(len(chunk["embedding"]) == DIMENSIONS for chunk in items[0]["chunks"])
    assert all(seen.startswith("passage: ") for seen in fake_backend.seen)


def test_short_text_stays_in_one_chunk() -> None:
    tokenizer = WhitespaceTokenizer()
    assert split_long_text("milonga en San Telmo", tokenizer, "query") == ["milonga en San Telmo"]


def test_empty_text_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={"kind": "document", "texts": ["   "]},
    )
    assert response.status_code == 400


def test_embeddings_do_not_call_external_providers(
    client: TestClient, fake_backend: RecordingBackend
) -> None:
    with (
        patch("src.providers.get_chat_model") as chat_model,
        patch("src.graph.run_agent_turn") as agent_turn,
        patch("httpx.Client.request") as http_request,
        patch("httpx.AsyncClient.request") as async_request,
    ):
        response = client.post(
            "/v1/embeddings",
            headers=AUTH,
            json={"kind": "query", "texts": ["recuerdo de la clase en Almagro"]},
        )
    assert response.status_code == 200
    chat_model.assert_not_called()
    agent_turn.assert_not_called()
    http_request.assert_not_called()
    async_request.assert_not_called()
    assert fake_backend.seen == ["query: recuerdo de la clase en Almagro"]


def test_health_reports_local_embeddings(client: TestClient) -> None:
    payload = client.get("/health").json()
    assert payload["embeddings"]["model"] == "multilingual-e5-small"
    assert payload["embeddings"]["dimensions"] == DIMENSIONS
    assert payload["embeddings"]["local"] is True


def test_prefixed_helpers() -> None:
    assert prefixed("query", "hola") == "query: hola"
    assert prefixed("document", "hola") == "passage: hola"
    assert MAX_SEQUENCE_LENGTH == 512


@pytest.fixture(scope="module")
def local_model_client() -> Iterator[TestClient]:
    pytest.importorskip("sentence_transformers")
    set_backend(None)
    get_settings.cache_clear()
    with TestClient(app) as test_client:
        probe = test_client.post(
            "/v1/embeddings",
            headers=AUTH,
            json={"kind": "query", "texts": ["prueba de carga"]},
        )
        if probe.status_code == 503:
            pytest.fail(f"el modelo local no cargó: {probe.json()}")
        assert probe.status_code == 200
        yield test_client
    set_backend(None)


def test_local_model_returns_384d_normalized_vectors(local_model_client: TestClient) -> None:
    response = local_model_client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={"kind": "query", "texts": ["clase de tango en Almagro"]},
    )
    assert response.status_code == 200
    body = response.json()
    vector = body["items"][0]["embedding"]
    assert body["dimensions"] == 384
    assert len(vector) == 384
    assert abs(_norm(vector) - 1.0) < 1e-4
    assert len(body["items"][0]["chunks"]) == 1


def test_local_model_query_and_document_differ(local_model_client: TestClient) -> None:
    text = "milonga en Villa Crespo"
    query = local_model_client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={"kind": "query", "texts": [text]},
    ).json()["items"][0]["embedding"]
    document = local_model_client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={"kind": "document", "texts": [text]},
    ).json()["items"][0]["embedding"]
    assert query != document
    assert _cosine(query, document) < 0.999


def test_local_model_ranks_related_spanish_passage_higher(local_model_client: TestClient) -> None:
    query = local_model_client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={"kind": "query", "texts": ["la clase a la que fui en Almagro"]},
    ).json()["items"][0]["embedding"]
    related = local_model_client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={
            "kind": "document",
            "texts": ["Taller de tango para principiantes en Almagro, sábados a las 19"],
        },
    ).json()["items"][0]["embedding"]
    unrelated = local_model_client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={"kind": "document", "texts": ["Receta de tarta de manzana con canela y nueces"]},
    ).json()["items"][0]["embedding"]
    assert _cosine(query, related) > _cosine(query, unrelated)


def test_local_model_splits_long_spanish_description(local_model_client: TestClient) -> None:
    sentence = (
        "La milonga abre a las nueve y la clase de tango empieza un rato antes en el patio. "
    )
    description = sentence * 80
    response = local_model_client.post(
        "/v1/embeddings",
        headers=AUTH,
        json={"kind": "document", "texts": [description]},
    )
    assert response.status_code == 200
    item = response.json()["items"][0]
    assert len(item["chunks"]) > 1
    assert len(item["embedding"]) == 384
    assert all(len(chunk["embedding"]) == 384 for chunk in item["chunks"])
    assert all(chunk["text"].strip() for chunk in item["chunks"])


def test_local_model_does_not_send_text_to_external_hosts(local_model_client: TestClient) -> None:
    secret = "texto-privado-del-evento-xyz-987"
    captured: list[Any] = []

    original_request = __import__("httpx").Client.request

    def spy(self: Any, method: str, url: Any, *args: Any, **kwargs: Any) -> Any:
        captured.append({"method": method, "url": str(url), "kwargs": kwargs})
        return original_request(self, method, url, *args, **kwargs)

    with patch("httpx.Client.request", spy):
        response = local_model_client.post(
            "/v1/embeddings",
            headers=AUTH,
            json={"kind": "document", "texts": [secret]},
        )
    assert response.status_code == 200
    dumped = str(captured)
    assert secret not in dumped
    for call in captured:
        host = call["url"]
        assert "openai.com" not in host
        assert "anthropic.com" not in host
        assert "deepseek.com" not in host
        assert "huggingface.co" not in host
