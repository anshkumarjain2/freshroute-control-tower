"""Application configuration loaded from environment variables or .env."""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

_BACKEND_ENV = Path(__file__).resolve().parents[1] / ".env"
if _BACKEND_ENV.exists():
    load_dotenv(_BACKEND_ENV)
else:
    load_dotenv()

# Enforce CrewAI privacy / zero-telemetry defaults BEFORE any crewai import
os.environ.setdefault("CREWAI_TRACING_ENABLED", "false")
os.environ.setdefault("CREWAI_DISABLE_TELEMETRY", "true")


def _default_database_url() -> str:
    env_url = os.getenv("DATABASE_URL", "").strip()
    is_vercel = bool(os.getenv("VERCEL") or os.getenv("VERCEL_ENV"))
    if env_url and not (is_vercel and env_url.startswith("sqlite:///./")):
        return env_url
    # On Vercel serverless, the project directory is read-only; /tmp is writable.
    if is_vercel:
        return "sqlite:////tmp/freshroute.db"
    return "sqlite:///./freshroute.db"


@dataclass(frozen=True)
class Settings:
    database_url: str = _default_database_url()
    default_seed: int = int(os.getenv("DEFAULT_SEED", "42"))
    default_weather_mode: str = os.getenv("DEFAULT_WEATHER_MODE", "may_heatwave")
    shelf_life_step_minutes: int = int(os.getenv("SHELF_LIFE_STEP_MINUTES", "5"))
    safe_remaining_life_pct: float = float(os.getenv("SAFE_REMAINING_LIFE_PCT", "0.30"))
    road_tortuosity_factor: float = float(os.getenv("ROAD_TORTUOSITY_FACTOR", "1.3"))
    ortools_time_limit_seconds: int = int(os.getenv("ORTOOLS_TIME_LIMIT_SECONDS", "5"))
    agent_ortools_time_limit_seconds: int = int(os.getenv("AGENT_ORTOOLS_TIME_LIMIT_SECONDS", "2"))

    # Supabase Auth / project metadata
    supabase_url: str = os.getenv("SUPABASE_URL", "")
    supabase_publishable_key: str = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")

    # LLM & CrewAI config (Gemini 3 Flash default; keys strictly on backend)
    llm_model: str = os.getenv("FRESHROUTE_LLM_MODEL", "gemini/gemini-3-flash-preview")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "") or os.getenv("GOOGLE_API_KEY", "")
    gemini_4_api_key: str = os.getenv("GEMINI_4_API_KEY", "")
    gemini_4_model: str = os.getenv("GEMINI_4_MODEL", "gemini-4-hydrogen")
    agent_crew_timeout_seconds: int = int(os.getenv("AGENT_CREW_TIMEOUT_SECONDS", "60"))

    # Local offline voice fallback (faster-whisper)
    whisper_model_size: str = os.getenv("WHISPER_MODEL_SIZE", "base")
    whisper_device: str = os.getenv("WHISPER_DEVICE", "cpu")
    whisper_compute_type: str = os.getenv("WHISPER_COMPUTE_TYPE", "int8")

    # Telegram Bot API driver dispatch
    telegram_bot_token: str = os.getenv("TELEGRAM_BOT_TOKEN", "")
    telegram_default_chat_id: str = os.getenv("TELEGRAM_DEFAULT_CHAT_ID", "")
    telegram_driver_chats_json: str = os.getenv("TELEGRAM_DRIVER_CHATS", "{}")

    # Server
    api_host: str = os.getenv("API_HOST", "127.0.0.1")
    api_port: int = int(os.getenv("API_PORT", "8000"))
    log_level: str = os.getenv("LOG_LEVEL", "INFO")

    @property
    def llm_configured(self) -> bool:
        return bool(self.gemini_api_key.strip())


settings = Settings()


def configure_logging() -> None:
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    )
    # Prevent httpx/httpcore from logging full URLs containing API keys or bot tokens
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
