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


class DelayVehicleRequest(BaseModel):
    vehicle_code: str = Field(default="TRK-2")
    delay_min: float = Field(default=65.0, ge=5.0, le=360.0)


class BreakdownVehicleRequest(BaseModel):
    vehicle_code: str = Field(default="TRK-2")


class TempSpikeRequest(BaseModel):
    delta_c: float = Field(default=7.0, ge=1.0, le=20.0)


class PlanApprovalRequest(BaseModel):
    plan_id: int | None = None


class BenchmarkRequest(BaseModel):
    num_scenarios: int = Field(default=50, ge=5, le=100)
    base_seed: int = Field(default=100, ge=1, le=999999)
    weather_mode: Literal["mixed", "may_heatwave", "december"] = "mixed"


class AgentCommandRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    trigger_type: Literal["command", "voice", "system"] = "command"
    stub_llm: bool = False
    run_async: bool = True


class UpsertBatchRequest(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    crop_code: str
    origin_code: str
    weight_kg: float = Field(gt=0.0, le=5000.0)
    harvest_age_hours: float = Field(default=4.0, ge=0.0, le=168.0)


class UpsertVehicleRequest(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    name: str
    vehicle_type: Literal["refrigerated", "open"] = "refrigerated"
    capacity_kg: float = Field(gt=50.0, le=10000.0)
    avg_speed_kmh: float = Field(default=30.0, gt=5.0, le=100.0)


class UpsertFarmRequest(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    name: str
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)


class WarehouseUpdateRequest(BaseModel):
    location_code: str = Field(default="cold_rau")
    cold_temp_c: float | None = Field(default=None, ge=-2.0, le=25.0)
    cold_capacity_kg: float | None = Field(default=None, ge=100.0, le=20000.0)
    restore: bool = False


class JudgeModeRequest(BaseModel):
    vehicle_code: str = Field(default="TRK-2")
    delay_min: float = Field(default=90.0, ge=0.0, le=360.0)
    ambient_temp_c: float = Field(default=42.0, ge=5.0, le=55.0)


class NoSensorRequest(BaseModel):
    enabled: bool = True


class SpeedupEvaluateRequest(BaseModel):
    vehicle_code: str | None = None
    batch_code: str | None = None


class SpeedupApplyRequest(BaseModel):
    option_id: str = Field(min_length=2, max_length=120)
    vehicle_code: str | None = None
    batch_code: str | None = None
