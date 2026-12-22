"""Strict Pydantic outputs for CrewAI tasks and Flow routing."""
from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class CommandClassificationOutput(BaseModel):
    intent: Literal[
        "direct_tool",
        "question_risk",
        "question_plan",
        "question_compare",
        "disruption_plan",
        "clarify",
    ]
    tool_name: str | None = None
    arguments: dict = Field(default_factory=dict)
    language: Literal["en", "hi", "hinglish"] = "en"
    clarifying_question: str | None = None


class RiskItem(BaseModel):
    batch_code: str
    crop_name: str
    remaining_hours: float
    remaining_pct: float
    risk_label: str
    value_inr: float
    reason: str


class RiskListOutput(BaseModel):
    ambient_temp_c: float
    cold_room_failed: bool
    ranked_batches: list[RiskItem] = Field(default_factory=list)
    top_risk_summary: str


class PlannerProposalOutput(BaseModel):
    strategy_recommended: str
    proposed_plan_id: int | None = None
    expected_loss_inr: float
    fifo_loss_inr: float
    saved_vs_fifo_inr: float
    safe_delivery_pct: float
    option_compared: str
    recommendation_reason: str


class RescueActionItem(BaseModel):
    batch_code: str
    crop_name: str
    destination_name: str
    reason: str
    recovered_inr: float | None = None


class RescueBrokerOutput(BaseModel):
    cold_store_used_kg: float
    cold_store_capacity_kg: float
    rescues: list[RescueActionItem] = Field(default_factory=list)
    constraints_respected: str


class SafetyAuditOutput(BaseModel):
    passed: bool
    capacity_ok: bool
    chilling_ok: bool
    ethylene_ok: bool
    numbers_match_tools: bool
    issues: list[str] = Field(default_factory=list)
    audit_note: str


class CommunicatorOutput(BaseModel):
    language: Literal["en", "hi", "hinglish"] = "en"
    summary_en: str
    summary_hi: str
    driver_msg_en: str
    driver_msg_hi: str
    farmer_msg_en: str
    farmer_msg_hi: str
    ask_approval_text: str


class OrchestratorTaskPlanOutput(BaseModel):
    trigger_summary: str
    inventory_task: str
    fleet_task: str
    shared_memory_keys: list[str] = Field(default_factory=list)


class InventoryTempOutput(BaseModel):
    ambient_temp_c: float
    cold_room_failed: bool
    cold_store_used_kg: float
    cold_store_capacity_kg: float
    ranked_batches: list[RiskItem] = Field(default_factory=list)
    safety_passed: bool
    issues: list[str] = Field(default_factory=list)
    inventory_summary: str


class FleetRouteOutput(BaseModel):
    strategy_recommended: str
    proposed_plan_id: int | None = None
    expected_loss_inr: float
    fifo_loss_inr: float
    saved_vs_fifo_inr: float
    safe_delivery_pct: float
    active_trucks: int
    delayed_trucks: list[str] = Field(default_factory=list)
    route_summary: str
