"""SQLAlchemy ORM schema for FreshRoute (9 normalized tables with foreign keys)."""
from __future__ import annotations

from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Crop(Base):
    __tablename__ = "crops"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    l_ref_hours: Mapped[float] = mapped_column(Float, nullable=False)
    t_ref_c: Mapped[float] = mapped_column(Float, nullable=False, default=20.0)
    q10: Mapped[float] = mapped_column(Float, nullable=False)
    chilling_limit_c: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    chilling_sensitivity: Mapped[float] = mapped_column(Float, nullable=False, default=0.25)
    optimal_temp_min_c: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    optimal_temp_max_c: Mapped[float] = mapped_column(Float, nullable=False, default=8.0)
    ethylene_producer: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    ethylene_sensitive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    price_per_kg_inr: Mapped[float] = mapped_column(Float, nullable=False)
    is_high_risk_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_approximate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    source: Mapped[str] = mapped_column(String(256), nullable=False)

    batches: Mapped[list["Batch"]] = relationship(back_populates="crop")


class Location(Base):
    __tablename__ = "locations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    location_type: Mapped[str] = mapped_column(
        String(32), nullable=False
    )  # farm | main_market | cold_store | secondary_buyer
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)
    cold_capacity_kg: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    cold_temp_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    price_multiplier: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    notes: Mapped[str] = mapped_column(String(256), nullable=False, default="")

    batches: Mapped[list["Batch"]] = relationship(
        back_populates="origin_location", foreign_keys="Batch.origin_location_id"
    )
    vehicles: Mapped[list["Vehicle"]] = relationship(back_populates="home_location")


class Vehicle(Base):
    __tablename__ = "vehicles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    vehicle_type: Mapped[str] = mapped_column(String(24), nullable=False)  # refrigerated | open
    capacity_kg: Mapped[float] = mapped_column(Float, nullable=False)
    target_temp_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    avg_speed_kmh: Mapped[float] = mapped_column(Float, nullable=False)
    home_location_id: Mapped[int] = mapped_column(ForeignKey("locations.id"), nullable=False)
    current_lat: Mapped[float] = mapped_column(Float, nullable=False)
    current_lon: Mapped[float] = mapped_column(Float, nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="idle")
    delay_minutes: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    active_temp_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_trips: Mapped[int] = mapped_column(Integer, nullable=False, default=4)

    home_location: Mapped["Location"] = relationship(back_populates="vehicles")


class Batch(Base):
    __tablename__ = "batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    scenario_seed: Mapped[int] = mapped_column(Integer, nullable=False, default=42)
    weather_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="may_heatwave")
    crop_id: Mapped[int] = mapped_column(ForeignKey("crops.id"), nullable=False)
    origin_location_id: Mapped[int] = mapped_column(ForeignKey("locations.id"), nullable=False)
    harvest_time_min: Mapped[int] = mapped_column(Integer, nullable=False)
    weight_kg: Mapped[float] = mapped_column(Float, nullable=False)
    initial_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    initial_life_used: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    current_life_used: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    current_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    assigned_destination_id: Mapped[int | None] = mapped_column(
        ForeignKey("locations.id"), nullable=True
    )
    assigned_vehicle_id: Mapped[int | None] = mapped_column(
        ForeignKey("vehicles.id"), nullable=True
    )
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="waiting"
    )  # waiting | loaded | delivered | cold_stored | rescued | spoiled
    delivered_at_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    loss_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    recovered_inr: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_high_risk: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    farmer_name: Mapped[str] = mapped_column(String(64), nullable=False, default="FPO Member")
    farmer_phone: Mapped[str] = mapped_column(String(24), nullable=False, default="+91-98260-00000")

    crop: Mapped["Crop"] = relationship(back_populates="batches")
    origin_location: Mapped["Location"] = relationship(
        back_populates="batches", foreign_keys=[origin_location_id]
    )
    assigned_destination: Mapped["Location | None"] = relationship(
        foreign_keys=[assigned_destination_id]
    )
    assigned_vehicle: Mapped["Vehicle | None"] = relationship(foreign_keys=[assigned_vehicle_id])


class TemperatureReading(Base):
    __tablename__ = "temperature_readings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("batches.id"), nullable=True)
    vehicle_id: Mapped[int | None] = mapped_column(ForeignKey("vehicles.id"), nullable=True)
    location_id: Mapped[int | None] = mapped_column(ForeignKey("locations.id"), nullable=True)
    sim_time_min: Mapped[float] = mapped_column(Float, nullable=False, index=True)
    forecast_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    actual_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="sensor_sim")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class Event(Base):
    __tablename__ = "events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    sim_time_min: Mapped[float] = mapped_column(Float, nullable=False, index=True)
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    target_vehicle_id: Mapped[int | None] = mapped_column(ForeignKey("vehicles.id"), nullable=True)
    target_location_id: Mapped[int | None] = mapped_column(ForeignKey("locations.id"), nullable=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    severity: Mapped[str] = mapped_column(String(16), nullable=False, default="info")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class Plan(Base):
    __tablename__ = "plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    strategy: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_baseline: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    approval_status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="applied"
    )  # applied | proposed | rejected
    parent_plan_id: Mapped[int | None] = mapped_column(ForeignKey("plans.id"), nullable=True)
    scenario_seed: Mapped[int] = mapped_column(Integer, nullable=False, default=42)
    weather_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="may_heatwave")
    sim_time_min: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    solver_used: Mapped[str] = mapped_column(String(32), nullable=False, default="ortools")
    total_distance_km: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_spoiled_kg: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_loss_inr: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_recovered_inr: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    avg_harvest_to_delivery_min: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    high_risk_harvest_to_delivery_min: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0
    )
    safe_delivery_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    priority_gain_inr: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    rescue_gain_inr: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    computation_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    summary_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    stops: Mapped[list["PlanStop"]] = relationship(
        back_populates="plan", cascade="all, delete-orphan", order_by="PlanStop.stop_seq"
    )


class PlanStop(Base):
    __tablename__ = "plan_stops"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("plans.id"), nullable=False, index=True)
    vehicle_id: Mapped[int] = mapped_column(ForeignKey("vehicles.id"), nullable=False)
    trip_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    stop_seq: Mapped[int] = mapped_column(Integer, nullable=False)
    location_id: Mapped[int] = mapped_column(ForeignKey("locations.id"), nullable=False)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("batches.id"), nullable=True)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    eta_min: Mapped[float] = mapped_column(Float, nullable=False)
    actual_arrival_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    load_after_kg: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    decision_reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    predicted_remaining_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    actual_remaining_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    loss_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    spoiled_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    loss_inr: Mapped[float | None] = mapped_column(Float, nullable=True)
    recovered_inr: Mapped[float | None] = mapped_column(Float, nullable=True)

    plan: Mapped["Plan"] = relationship(back_populates="stops")


class BenchmarkRun(Base):
    __tablename__ = "benchmark_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    scenario_seed: Mapped[int] = mapped_column(Integer, nullable=False, default=42)
    weather_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="mixed")
    num_scenarios: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    fifo_avg_loss_inr: Mapped[float] = mapped_column(Float, nullable=False)
    fefo_avg_loss_inr: Mapped[float] = mapped_column(Float, nullable=False)
    freshroute_avg_loss_inr: Mapped[float] = mapped_column(Float, nullable=False)
    freshroute_priority_only_avg_loss_inr: Mapped[float] = mapped_column(Float, nullable=False)
    freshroute_loss_count_vs_fifo: Mapped[int] = mapped_column(Integer, nullable=False)
    freshroute_loss_count_vs_fefo: Mapped[int] = mapped_column(Integer, nullable=False)
    fifo_avg_spoiled_kg: Mapped[float] = mapped_column(Float, nullable=False)
    fefo_avg_spoiled_kg: Mapped[float] = mapped_column(Float, nullable=False)
    freshroute_avg_spoiled_kg: Mapped[float] = mapped_column(Float, nullable=False)
    fifo_avg_safe_pct: Mapped[float] = mapped_column(Float, nullable=False)
    fefo_avg_safe_pct: Mapped[float] = mapped_column(Float, nullable=False)
    freshroute_avg_safe_pct: Mapped[float] = mapped_column(Float, nullable=False)
    results_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class AgentRun(Base):
    __tablename__ = "agent_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    trigger_type: Mapped[str] = mapped_column(
        String(32), nullable=False
    )  # command | voice | disruption | system
    user_input: Mapped[str] = mapped_column(Text, nullable=False, default="")
    language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    route_taken: Mapped[str] = mapped_column(
        String(32), nullable=False, default="rule_direct"
    )  # rule_direct | llm_classify | single_agent | sequential_crew | offline_fallback
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="running"
    )  # running | completed | failed | timeout | offline
    model_used: Mapped[str] = mapped_column(String(64), nullable=False, default="none")
    summary_en: Mapped[str] = mapped_column(Text, nullable=False, default="")
    summary_hi: Mapped[str] = mapped_column(Text, nullable=False, default="")
    reply_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    proposed_plan_id: Mapped[int | None] = mapped_column(ForeignKey("plans.id"), nullable=True)
    driver_msg_en: Mapped[str] = mapped_column(Text, nullable=False, default="")
    driver_msg_hi: Mapped[str] = mapped_column(Text, nullable=False, default="")
    farmer_msg_en: Mapped[str] = mapped_column(Text, nullable=False, default="")
    farmer_msg_hi: Mapped[str] = mapped_column(Text, nullable=False, default="")
    output_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    duration_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    steps: Mapped[list["AgentStep"]] = relationship(
        back_populates="agent_run", cascade="all, delete-orphan", order_by="AgentStep.step_seq"
    )


class AgentStep(Base):
    __tablename__ = "agent_steps"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    agent_run_id: Mapped[int] = mapped_column(ForeignKey("agent_runs.id"), nullable=False, index=True)
    step_seq: Mapped[int] = mapped_column(Integer, nullable=False)
    agent_name: Mapped[str] = mapped_column(String(64), nullable=False)
    event_type: Mapped[str] = mapped_column(
        String(32), nullable=False
    )  # agent_started | tool_call | tool_result | guardrail | task_completed | error
    tool_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    input_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    output_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    guardrail_passed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    agent_run: Mapped["AgentRun"] = relationship(back_populates="steps")
