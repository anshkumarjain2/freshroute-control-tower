"""Pydantic request validation schemas for FreshRoute REST API."""
from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class ResetRequest(BaseModel):
    seed: int = Field(default=42, ge=1, le=999999)
    weather_mode: Literal["may_heatwave", "december"] = "may_heatwave"


class TickRequest(BaseModel):
    minutes: float = Field(default=10.0, gt=0.0, le=240.0)


class DelayTruck2Request(BaseModel):
    delay_min: float = Field(default=65.0, ge=5.0, le=360.0)


class TempSpikeRequest(BaseModel):
    delta_c: float = Field(default=7.0, ge=1.0, le=20.0)


class BenchmarkRequest(BaseModel):
    num_scenarios: int = Field(default=50, ge=5, le=100)
    base_seed: int = Field(default=100, ge=1, le=999999)
    weather_mode: Literal["mixed", "may_heatwave", "december"] = "mixed"
