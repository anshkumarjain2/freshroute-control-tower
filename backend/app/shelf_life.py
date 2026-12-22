"""FreshRoute Q10 shelf-life & chilling-injury physics engine.

Core equations (exact 5-minute step integration):
    L(T) = L_ref * Q10 ^ ((T_ref - T) / 10)          [when T >= chilling_limit]
    L_eff(T) = L(chilling_limit) / (1 + k * (chilling_limit - T))
                                                     [when T < chilling_limit: faster decay!]
    life_used += step_hours / L_eff(T)               [step_hours = 5 / 60]
    remaining_hours = max(0, 1 - life_used) * L_eff(T_now)

Loss at delivery (configurable threshold, default 30% remaining):
    if remaining_fraction >= safe_threshold: 0%
    elif remaining_fraction <= 0.0:          100%
    else: (safe_threshold - remaining_fraction) / safe_threshold
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable

from app.config import settings


@dataclass(frozen=True)
class CropParams:
    code: str
    name: str
    l_ref_hours: float
    t_ref_c: float
    q10: float
    chilling_limit_c: float
    chilling_sensitivity: float = 0.25
    ethylene_producer: bool = False
    ethylene_sensitive: bool = False
    price_per_kg_inr: float = 30.0


def effective_shelf_life_hours(crop: CropParams, temp_c: float) -> float:
    """Compute effective total shelf life L(T) in hours at temperature temp_c.

    Below the crop's chilling limit, biological slowdown stops and chilling injury
    accelerates deterioration so life is used up FASTER, not slower.
    """
    if crop.l_ref_hours <= 0:
        raise ValueError("l_ref_hours must be positive")
    if crop.q10 <= 1.0:
        raise ValueError("q10 must be greater than 1.0")

    if temp_c >= crop.chilling_limit_c:
        return crop.l_ref_hours * (crop.q10 ** ((crop.t_ref_c - temp_c) / 10.0))

    # At or below chilling limit: anchor at chilling_limit_c, then accelerate decay
    l_at_limit = crop.l_ref_hours * (
        crop.q10 ** ((crop.t_ref_c - crop.chilling_limit_c) / 10.0)
    )
    below_deg = crop.chilling_limit_c - temp_c
    chilling_multiplier = 1.0 + max(0.0, crop.chilling_sensitivity) * below_deg
    return l_at_limit / chilling_multiplier


def step_life_used(
    crop: CropParams,
    life_used: float,
    temp_c: float,
    step_minutes: float | None = None,
) -> float:
    """Advance life_used by one discrete time step (default 5 minutes)."""
    dt_min = step_minutes if step_minutes is not None else settings.shelf_life_step_minutes
    step_hours = dt_min / 60.0
    l_t = effective_shelf_life_hours(crop, temp_c)
    updated = life_used + (step_hours / l_t)
    return min(1.0, max(0.0, updated))


def integrate_life_used(
    crop: CropParams,
    initial_life_used: float,
    start_min: float,
    end_min: float,
    temp_fn: Callable[[float], float],
    step_minutes: float | None = None,
) -> float:
    """Integrate life_used from start_min to end_min in 5-minute steps."""
    if end_min <= start_min:
        return min(1.0, max(0.0, initial_life_used))

    dt = float(step_minutes if step_minutes is not None else settings.shelf_life_step_minutes)
    life = min(1.0, max(0.0, initial_life_used))
    t = float(start_min)
    while t < end_min - 1e-9:
        chunk = min(dt, end_min - t)
        mid_t = t + 0.5 * chunk
        temp_c = temp_fn(mid_t)
        life = step_life_used(crop, life, temp_c, step_minutes=chunk)
        t += chunk
        if life >= 1.0:
            return 1.0
    return life


def integrate_constant_temp(
    crop: CropParams,
    initial_life_used: float,
    duration_minutes: float,
    temp_c: float,
    step_minutes: float | None = None,
) -> float:
    """Convenience integrator for constant temperature exposure."""
    return integrate_life_used(
        crop=crop,
        initial_life_used=initial_life_used,
        start_min=0.0,
        end_min=duration_minutes,
        temp_fn=lambda _t: temp_c,
        step_minutes=step_minutes,
    )


def remaining_hours(crop: CropParams, life_used: float, temp_now_c: float) -> float:
    """Remaining shelf life in hours at current temperature."""
    rem_frac = max(0.0, 1.0 - min(1.0, max(0.0, life_used)))
    return rem_frac * effective_shelf_life_hours(crop, temp_now_c)


def remaining_pct(life_used: float) -> float:
    """Remaining shelf life as percentage 0..100."""
    return round(max(0.0, 1.0 - min(1.0, max(0.0, life_used))) * 100.0, 2)


def delivery_loss_fraction(
    life_used: float, safe_threshold: float | None = None
) -> float:
    """Piecewise-linear loss curve at delivery.

    0% loss if remaining life >= safe_threshold (default 0.30).
    Linearly increases to 100% loss at 0% remaining life.
    """
    threshold = (
        safe_threshold if safe_threshold is not None else settings.safe_remaining_life_pct
    )
    if threshold <= 0.0:
        return 0.0 if life_used < 1.0 else 1.0
    rem = max(0.0, 1.0 - min(1.0, max(0.0, life_used)))
    if rem >= threshold:
        return 0.0
    if rem <= 0.0:
        return 1.0
    return (threshold - rem) / threshold


def risk_tier(life_used: float, rem_hours_at_ambient: float, safe_threshold: float | None = None) -> tuple[str, str]:
    """Return (color_key, label) for projector-friendly status badges."""
    threshold = (
        safe_threshold if safe_threshold is not None else settings.safe_remaining_life_pct
    )
    rem = max(0.0, 1.0 - life_used)
    if rem <= threshold * 0.75 or rem_hours_at_ambient <= 3.0:
        return "red", "CRITICAL"
    if rem <= threshold * 1.45 or rem_hours_at_ambient <= 8.0:
        return "amber", "AT RISK"
    return "green", "SAFE"


def ambient_temp_c(sim_time_min: float, weather_mode: str) -> float:
    """Diurnal ambient temperature curve for Indore region.

    sim_time_min = 0 corresponds to 06:00 AM dispatch start.
    - december: ~14°C at 06:00 peaking ~26°C at 14:30
    - may_heatwave: ~32°C at 06:00 peaking ~44°C at 14:30
    """
    hour_of_day = (6.0 + sim_time_min / 60.0) % 24.0
    # Cosine curve peaking near 14:30
    phase = math.cos(2.0 * math.pi * (hour_of_day - 14.5) / 24.0)
    if weather_mode == "december":
        return 20.0 + 6.0 * phase
    # Default: may_heatwave
    return 38.0 + 6.0 * phase


def weather_profile_band(
    sim_time_min: float, weather_mode: str, uncertainty_c: float = 4.0
) -> tuple[float, float, float]:
    """Bundled weather-profile temperature band for No-Sensor Mode.

    Returns (best_temp_c, expected_temp_c, worst_temp_c).
    Without live crate/truck sensors, real produce temperatures can sit anywhere
    in this ±4°C band (shaded cool vs solar heat gain).
    """
    expected = ambient_temp_c(sim_time_min, weather_mode)
    return (expected - uncertainty_c, expected, expected + uncertainty_c)


def vehicle_temp_c(
    vehicle_type: str,
    target_temp_c: float | None,
    ambient_c: float,
    temp_spike_delta_c: float = 0.0,
) -> float:
    """Estimate cargo-bay temperature for a vehicle type."""
    if vehicle_type == "refrigerated":
        base = target_temp_c if target_temp_c is not None else 4.0
        # Slight thermal leakage on extreme heatwave days
        heat_leak = max(0.0, ambient_c - 32.0) * 0.08
        return base + heat_leak + temp_spike_delta_c
    # Open truck experiences ambient + solar/respiration heat gain
    solar_gain = 2.0 if ambient_c >= 30.0 else 1.0
    return ambient_c + solar_gain + temp_spike_delta_c


def has_ethylene_conflict(crop_a: CropParams, crop_b: CropParams) -> bool:
    """True when one batch emits ethylene and the other is sensitive to it."""
    return (crop_a.ethylene_producer and crop_b.ethylene_sensitive) or (
        crop_b.ethylene_producer and crop_a.ethylene_sensitive
    )


def urgency_score(
    crop: CropParams,
    weight_kg: float,
    life_used: float,
    ambient_c: float,
) -> float:
    """Value-weighted urgency for ranking batches (INR at risk per remaining hour)."""
    rem_h = max(0.25, remaining_hours(crop, life_used, ambient_c))
    value_inr = weight_kg * crop.price_per_kg_inr
    life_after_2h = integrate_constant_temp(crop, life_used, 120.0, ambient_c)
    loss_risk = max(0.05, delivery_loss_fraction(life_after_2h) + (1.0 - max(0.0, 1.0 - life_used)) * 0.35)
    return value_inr * loss_risk / rem_h
