from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from dotenv import dotenv_values
from pydantic_settings import BaseSettings, SettingsConfigDict


def _load_env_files() -> None:
    """Carga .env del monorepo. Valores vacíos no pisan claves ya seteadas con contenido."""
    import os

    here = Path(__file__).resolve().parent
    candidates = (
        here.parents[2] / ".env",  # social-calendar/.env
        here.parents[2] / "apps" / "api" / ".env",
        here.parents[1] / ".env",  # apps/ai/.env
        Path.cwd() / ".env",
    )
    for path in candidates:
        if not path.exists():
            continue
        for key, value in dotenv_values(path).items():
            if key is None or value is None:
                continue
            current = os.environ.get(key)
            if current is None or current.strip() == "":
                os.environ[key] = value


_load_env_files()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    ai_internal_token: str = "dev-ai-token"
    host: str = "0.0.0.0"
    port: int = 8000

    embedding_model_id: str = "intfloat/multilingual-e5-small"
    embedding_device: str = "cpu"


@lru_cache
def get_settings() -> Settings:
    return Settings()
