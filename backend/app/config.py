"""Application configuration loaded from environment variables or .env."""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    database_url: str = os.getenv("DATABASE_URL", "sqlite:///./freshroute.db")
    default_seed: int = int(os.getenv("DEFAULT_SEED", "42"))
    default_weather_mode: str = os.getenv("DEFAULT_WEATHER_MODE", "may_heatwave")
    shelf_life_step_minutes: int = int(os.getenv("SHELF_LIFE_STEP_MINUTES", "5"))
    safe_remaining_life_pct: float = float(os.getenv("SAFE_REMAINING_LIFE_PCT", "0.30"))
    road_tortuosity_factor: float = float(os.getenv("ROAD_TORTUOSITY_FACTOR", "1.3"))
    ortools_time_limit_seconds: int = int(os.getenv("ORTOOLS_TIME_LIMIT_SECONDS", "5"))
    api_host: str = os.getenv("API_HOST", "127.0.0.1")
    api_port: int = int(os.getenv("API_PORT", "8000"))
    log_level: str = os.getenv("LOG_LEVEL", "INFO")


settings = Settings()


def configure_logging() -> None:
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    )
