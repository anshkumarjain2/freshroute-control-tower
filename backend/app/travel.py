"""Distance and travel-time model.

Formula: road_distance_km = haversine_km * 1.3 (tortuosity factor).
Forecast travel time uses nominal speed.
Actual travel time adds deterministic seeded traffic noise identical across all strategies.
"""
from __future__ import annotations

import hashlib
import math

from app.config import settings


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def road_distance_km(
    lat1: float, lon1: float, lat2: float, lon2: float, tortuosity: float | None = None
) -> float:
    factor = tortuosity if tortuosity is not None else settings.road_tortuosity_factor
    return haversine_km(lat1, lon1, lat2, lon2) * factor


def forecast_travel_minutes(
    lat1: float, lon1: float, lat2: float, lon2: float, speed_kmh: float
) -> float:
    if speed_kmh <= 0:
        raise ValueError("speed_kmh must be positive")
    dist = road_distance_km(lat1, lon1, lat2, lon2)
    if dist < 1e-6:
        return 0.0
    return (dist / speed_kmh) * 60.0


def _deterministic_unit(seed: int, key: str) -> float:
    """Stable hash in [0, 1) independent of Python hash randomization."""
    digest = hashlib.sha256(f"{seed}:{key}".encode("utf-8")).digest()
    val = int.from_bytes(digest[:8], "big")
    return val / float(1 << 64)


def actual_travel_minutes(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
    speed_kmh: float,
    seed: int,
    origin_code: str,
    dest_code: str,
    departure_bucket: int = 0,
) -> float:
    """Noisy 'actual' travel time identical across FIFO/FEFO/FreshRoute for a given edge."""
    base = forecast_travel_minutes(lat1, lon1, lat2, lon2, speed_kmh)
    if base <= 0.0:
        return 0.0
    u = _deterministic_unit(seed, f"traffic:{origin_code}->{dest_code}:{departure_bucket}")
    # Skewed traffic multiplier: -5% (clear) to +32% (congestion around Indore ring road)
    multiplier = 0.95 + 0.37 * u
    return base * multiplier


def actual_temp_noise_c(seed: int, key: str, amplitude_c: float = 2.0) -> float:
    """Deterministic zero-mean-ish temperature noise biased slightly warm on heat spikes."""
    u = _deterministic_unit(seed, f"temp:{key}")
    return (u - 0.4) * 2.0 * amplitude_c
