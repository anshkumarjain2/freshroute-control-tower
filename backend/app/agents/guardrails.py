"""Deterministic code guardrails for CrewAI tasks (code always has the final say).

Validates SafetyAuditor & Planner outputs against real engine constraints:
- capacity never exceeded
- chilling limits never violated in cold store
- ethylene conflicts blocked in cold store
- numeric claims match tool results within rounding tolerance
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import Batch, Location, Plan, Vehicle
from app.shelf_life import has_ethylene_conflict
from app.seed import _crop_to_params


def audit_plan_in_code(db: Session, plan_id: int | None) -> dict:
    """Authoritative Python check on a proposed or applied plan."""
    if plan_id is None:
        return {
            "passed": False,
            "capacity_ok": False,
            "chilling_ok": False,
            "ethylene_ok": False,
            "issues": ["No plan ID provided for audit."],
        }
    plan = db.query(Plan).filter(Plan.id == plan_id).first()
    if not plan:
        return {
            "passed": False,
            "capacity_ok": False,
            "chilling_ok": False,
            "ethylene_ok": False,
            "issues": [f"Plan {plan_id} not found in database."],
        }

    vehs = {v.id: v for v in db.query(Vehicle).all()}
    locs = {l.id: l for l in db.query(Location).all()}
    batches = {b.id: b for b in db.query(Batch).all()}

    issues: list[str] = []
    capacity_ok = True
    chilling_ok = True
    ethylene_ok = True

    cold_crops = []
    cold_used = 0.0
    for st in plan.stops:
        veh = vehs.get(st.vehicle_id)
        if veh and st.load_after_kg > veh.capacity_kg + 1e-3:
            capacity_ok = False
            issues.append(
                f"Capacity exceeded on {veh.code} stop {st.stop_seq}: {st.load_after_kg:.0f} > {veh.capacity_kg:.0f} kg"
            )
        if st.action == "dropoff_cold_store" and st.batch_id in batches:
            bat = batches[st.batch_id]
            loc = locs.get(st.location_id)
            cp = _crop_to_params(bat.crop)
            cold_used += bat.weight_kg
            if loc and cold_used > loc.cold_capacity_kg + 1e-3:
                capacity_ok = False
                issues.append(
                    f"Cold store capacity exceeded: {cold_used:.0f} > {loc.cold_capacity_kg:.0f} kg"
                )
            if loc and loc.cold_temp_c is not None and loc.cold_temp_c < cp.chilling_limit_c:
                chilling_ok = False
                issues.append(
                    f"Chilling violation: {bat.code} {cp.name} (limit {cp.chilling_limit_c}°C) sent to {loc.cold_temp_c}°C cold store"
                )
            if any(has_ethylene_conflict(cp, prev) for prev in cold_crops):
                ethylene_ok = False
                issues.append(f"Ethylene conflict in cold store involving {bat.code} {cp.name}")
            cold_crops.append(cp)

    return {
        "passed": capacity_ok and chilling_ok and ethylene_ok,
        "capacity_ok": capacity_ok,
        "chilling_ok": chilling_ok,
        "ethylene_ok": ethylene_ok,
        "plan_id": plan.id,
        "total_loss_inr": plan.total_loss_inr,
        "total_spoiled_kg": plan.total_spoiled_kg,
        "safe_delivery_pct": plan.safe_delivery_pct,
        "issues": issues,
    }


def validate_planner_numbers(
    claimed_loss_inr: float,
    claimed_safe_pct: float,
    actual_plan_loss_inr: float,
    actual_plan_safe_pct: float,
    tolerance_inr: float = 50.0,
    tolerance_pct: float = 1.0,
) -> tuple[bool, str]:
    """Guardrail validator verifying LLM agent did not hallucinate numbers."""
    if abs(claimed_loss_inr - actual_plan_loss_inr) > tolerance_inr:
        return False, (
            f"Claimed loss ₹{claimed_loss_inr:,.0f} does not match tool result ₹{actual_plan_loss_inr:,.0f}. "
            f"Copy the exact value returned by the tool."
        )
    if abs(claimed_safe_pct - actual_plan_safe_pct) > tolerance_pct:
        return False, (
            f"Claimed safe % {claimed_safe_pct:.1f}% does not match tool result {actual_plan_safe_pct:.1f}%. "
            f"Copy the exact value returned by the tool."
        )
    return True, "Numbers verified against tool output."
