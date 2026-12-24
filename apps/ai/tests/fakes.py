from __future__ import annotations

from collections.abc import Sequence


class WhitespaceTokenizer:
    """Tokenizador mínimo para probar prefijos y cortes sin el modelo real."""

    def __init__(self) -> None:
        self._vocab: dict[str, int] = {}
        self._inverse: dict[int, str] = {}

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        ids = [self._id_for(token) for token in text.split()]
        if add_special_tokens:
            return [0, *ids, 1]
        return ids

    def decode(self, ids: list[int], skip_special_tokens: bool = True) -> str:
        tokens = []
        for token_id in ids:
            if skip_special_tokens and token_id in (0, 1):
                continue
            tokens.append(self._inverse[token_id])
        return " ".join(tokens)

    def num_special_tokens_to_add(self, pair: bool = False) -> int:
        return 3 if pair else 2

    def _id_for(self, token: str) -> int:
        existing = self._vocab.get(token)
        if existing is not None:
            return existing
        token_id = len(self._vocab) + 2
        self._vocab[token] = token_id
        self._inverse[token_id] = token
        return token_id


class RecordingBackend:
    def __init__(self, dimensions: int = 384) -> None:
        self.tokenizer = WhitespaceTokenizer()
        self.dimensions = dimensions
        self.seen: list[str] = []

    def encode(self, texts: Sequence[str]) -> list[list[float]]:
        self.seen.extend(texts)
        vectors: list[list[float]] = []
        for text in texts:
            seed = sum(ord(char) for char in text) or 1
            vector = [0.0] * self.dimensions
            vector[0] = float(seed)
            vector[1] = float(len(text))
            vector[2] = 1.0 if text.startswith("query: ") else 0.0
            vector[3] = 1.0 if text.startswith("passage: ") else 0.0
            vectors.append(vector)
        return vectors
