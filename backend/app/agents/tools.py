"""Unified FreshRoute Tool Layer — Read, Act, and Control.

Every UI button, typed command, voice command, and CrewAI agent calls these exact
same Python functions backed by SQLAlchemy and SimulationManager.
DB text fields are tagged as data (never executable instructions).
"""
from __future__ import annotations

import json
from typing import Any
from sqlalchemy.orm import Session

from app.agents.guardrails import audit_plan_in_code
from app.benchmark import run_benchmark
from app.models import Batch, Crop, Location, Plan, Vehicle
from app.simulation import sim_manager


def _safe_data(payload: Any) -> str:
    """Wrap serialized DB output so LLM prompts treat it strictly as data."""
    return f"<db_data>\n{json.dumps(payload, ensure_ascii=False)}\n</db_data>"


# ----------------------- READ TOOLS -----------------------

def tool_get_fleet_status(db: Session) -> dict:
    st = sim_manager.get_state(db)
    return {
        "clock_label": st["clock_label"],
        "ambient_temp_c": st["ambient_temp_c"],
        "cold_room_failed": st["cold_room_failed"],
        "cold_room_temp_c": st["cold_room_temp_c"],
        "vehicles": st["vehicles"],
    }


def tool_get_risk_list(db: Session, top_n: int = 8) -> dict:
    st = sim_manager.get_state(db)
    ranked = st["batches"][: max(1, min(18, top_n))]
    return {
        "clock_label": st["clock_label"],
        "ambient_temp_c": st["ambient_temp_c"],
        "cold_room_failed": st["cold_room_failed"],
        "top_batches": [
            {
                "code": b["code"],
                "crop_name": b["crop_name"],
                "origin_name": b["origin_name"],
                "weight_kg": b["weight_kg"],
                "value_inr": b["value_inr"],
                "remaining_hours": b["remaining_hours"],
                "remaining_pct": b["remaining_pct"],
                "risk_label": b["risk_label"],
                "status": b["status"],
                "assigned_vehicle_code": b["assigned_vehicle_code"],
                "assigned_destination_name": b["assigned_destination_name"],
                "chilling_limit_c": b["chilling_limit_c"],
            }
            for b in ranked
        ],
    }


def tool_get_batch_details(db: Session, batch_code: str) -> dict:
    st = sim_manager.get_state(db)
    code_norm = batch_code.upper().strip()
    found = next((b for b in st["batches"] if b["code"].upper() == code_norm), None)
    if not found:
        return {"error": f"Batch {batch_code} not found."}
    return {"batch": found}


def tool_get_plan_summary(db: Session) -> dict:
    pv = sim_manager.get_plan_view(db)
    target = pv["proposed"] or pv["current"]
    if not target:
        return {"error": "No plan available."}
    return {
        "is_proposed": bool(pv["proposed"]),
        "approval_status": target["approval_status"],
        "version": target["version"],
        "solver_used": target["solver_used"],
        "total_loss_inr": target["total_loss_inr"],
        "total_spoiled_kg": target["total_spoiled_kg"],
        "safe_delivery_pct": target["safe_delivery_pct"],
        "total_distance_km": target["total_distance_km"],
        "cold_store_used_kg": target["cold_store_used_kg"],
        "cold_store_capacity_kg": target["cold_store_capacity_kg"],
        "cold_store_batches": target["cold_store_batches"],
        "secondary_rescued_batches": target["secondary_rescued_batches"],
        "vehicle_trip_loads": target["vehicle_trip_loads"],
    }


def tool_get_decision_reason(db: Session, batch_code: str | None = None) -> dict:
    pv = sim_manager.get_plan_view(db)
    target = pv["proposed"] or pv["current"]
    if not target:
        return {"reason": "No plan exists yet."}
    if batch_code:
        code_norm = batch_code.upper().strip()
        match = next(
            (o for o in target["outcomes"] if o["batch_code"].upper() == code_norm), None
        )
        if match:
            return {"batch_code": code_norm, "reason": match["decision_reason"]}
    # Highlight most informative rescue / top-risk decision
    rescued = [
        o for o in target["outcomes"] if o["destination_type"] != "main_market"
    ]
    if rescued:
        return {
            "version": target["version"],
            "approval_status": target["approval_status"],
            "top_reasons": [r["decision_reason"] for r in rescued[:3]],
            "summary": rescued[0]["decision_reason"],
        }
    logs = target["decision_log"][:3]
    return {
        "version": target["version"],
        "approval_status": target["approval_status"],
        "top_reasons": logs,
        "summary": logs[0] if logs else "Optimized using shelf-life urgency and capacity.",
    }


def tool_get_comparison(db: Session) -> dict:
    return sim_manager.get_compare_view(db)


def tool_evaluate_speedup(
    db: Session,
    vehicle_code: str | None = None,
    batch_code: str | None = None,
) -> dict:
    return sim_manager.evaluate_speedup(
        db, vehicle_code=vehicle_code, batch_code=batch_code
    )


def tool_audit_plan(db: Session, plan_id: int | None = None) -> dict:
    if plan_id is None:
        pv = sim_manager.get_plan_view(db)
        target = pv["proposed"] or pv["current"]
        plan_id = target["id"] if target else None
    return audit_plan_in_code(db, plan_id)


# ----------------------- ACT TOOLS -----------------------

def tool_delay_vehicle(db: Session, vehicle_code: str = "TRK-2", delay_min: float = 65.0) -> dict:
    state = sim_manager.delay_vehicle(db, vehicle_code=vehicle_code, delay_min=delay_min)
    return {
        "event": f"{vehicle_code} delayed +{delay_min:.0f} min",
        "proposed_plan_id": state["proposed_plan"]["id"] if state.get("proposed_plan") else None,
        "proposed_version": state["proposed_plan"]["version"] if state.get("proposed_plan") else None,
        "proposed_loss_inr": state["proposed_plan"]["total_loss_inr"] if state.get("proposed_plan") else None,
        "active_loss_inr": state["active_plan"]["total_loss_inr"] if state.get("active_plan") else None,
        "safe_pct": state["proposed_plan"]["safe_delivery_pct"] if state.get("proposed_plan") else None,
        "state": state,
    }


def tool_breakdown_vehicle(db: Session, vehicle_code: str = "TRK-2") -> dict:
    state = sim_manager.breakdown_vehicle(db, vehicle_code=vehicle_code)
    return {
        "event": f"{vehicle_code} breakdown",
        "proposed_plan_id": state["proposed_plan"]["id"] if state.get("proposed_plan") else None,
        "proposed_loss_inr": state["proposed_plan"]["total_loss_inr"] if state.get("proposed_plan") else None,
        "state": state,
    }


def tool_trigger_temp_spike(db: Session, delta_c: float = 7.0) -> dict:
    state = sim_manager.trigger_temp_spike(db, delta_c=delta_c)
    return {
        "event": f"Temperature spike +{delta_c:.0f}°C",
        "ambient_temp_c": state["ambient_temp_c"],
        "proposed_plan_id": state["proposed_plan"]["id"] if state.get("proposed_plan") else None,
        "state": state,
    }


def tool_trigger_cold_room_failure(db: Session) -> dict:
    state = sim_manager.trigger_cold_room_failure(db)
    return {
        "event": "Cold room failure",
        "cold_room_temp_c": state["cold_room_temp_c"],
        "proposed_plan_id": state["proposed_plan"]["id"] if state.get("proposed_plan") else None,
        "state": state,
    }


def tool_propose_replan(db: Session, reason: str = "Agent optimization request", time_limit_seconds: int | None = 2) -> dict:
    state = sim_manager.replan_fair(
        db, trigger_reason=reason, auto_apply=False, time_limit_seconds=time_limit_seconds
    )
    prop = state.get("proposed_plan")
    return {
        "proposed_plan_id": prop["id"] if prop else None,
        "version": prop["version"] if prop else None,
        "expected_loss_inr": prop["total_loss_inr"] if prop else 0.0,
        "safe_delivery_pct": prop["safe_delivery_pct"] if prop else 0.0,
        "fifo_loss_inr": state["kpi_summary"]["fifo_loss_inr"],
        "saved_vs_fifo_inr": round(state["kpi_summary"]["fifo_loss_inr"] - (prop["total_loss_inr"] if prop else 0.0), 2),
        "state": state,
    }


def tool_approve_proposed_plan(db: Session, plan_id: int | None = None) -> dict:
    state = sim_manager.approve_proposed_plan(db, plan_id=plan_id)
    return {
        "approved": True,
        "plan_version": state["plan_version"],
        "active_loss_inr": state["active_plan"]["total_loss_inr"] if state.get("active_plan") else 0.0,
        "safe_delivery_pct": state["active_plan"]["safe_delivery_pct"] if state.get("active_plan") else 0.0,
        "state": state,
    }


def tool_reject_proposed_plan(db: Session, plan_id: int | None = None) -> dict:
    state = sim_manager.reject_proposed_plan(db, plan_id=plan_id)
    return {"rejected": True, "plan_version": state["plan_version"], "state": state}


def tool_set_weather_mode(db: Session, weather_mode: str) -> dict:
    if weather_mode not in ("may_heatwave", "december"):
        return {"error": f"Unsupported weather_mode: {weather_mode}"}
    sim_manager.reset(db, seed=sim_manager.seed, weather_mode=weather_mode)
    return {"weather_mode": weather_mode, "state": sim_manager.get_state(db)}


def tool_run_benchmark(db: Session, num_scenarios: int = 50, base_seed: int = 100, weather_mode: str = "mixed") -> dict:
    return run_benchmark(db, num_scenarios=num_scenarios, base_seed=base_seed, weather_mode=weather_mode)


def tool_upsert_batch(
    db: Session,
    code: str,
    crop_code: str,
    origin_code: str,
    weight_kg: float,
    harvest_age_hours: float = 4.0,
) -> dict:
    crop = db.query(Crop).filter(Crop.code == crop_code).first()
    origin = db.query(Location).filter(Location.code == origin_code).first()
    if not crop or not origin:
        return {"error": "Invalid crop_code or origin_code."}
    existing = db.query(Batch).filter(Batch.code == code).first()
    if existing:
        existing.crop_id = crop.id
        existing.origin_location_id = origin.id
        existing.weight_kg = weight_kg
        existing.harvest_time_min = int(sim_manager.sim_time_min - harvest_age_hours * 60)
        db.commit()
        return {"updated": code, "state": sim_manager.get_state(db)}
    b = Batch(
        code=code,
        scenario_seed=sim_manager.seed,
        weather_mode=sim_manager.weather_mode,
        crop_id=crop.id,
        origin_location_id=origin.id,
        harvest_time_min=int(sim_manager.sim_time_min - harvest_age_hours * 60),
        weight_kg=weight_kg,
        initial_temp_c=30.0,
        initial_life_used=0.1,
        current_life_used=0.1,
        current_temp_c=30.0,
        status="waiting",
        is_high_risk=crop.is_high_risk_default,
    )
    db.add(b)
    db.commit()
    return {"created": code, "state": sim_manager.get_state(db)}


def tool_upsert_vehicle(
    db: Session,
    code: str,
    name: str,
    vehicle_type: str,
    capacity_kg: float,
    avg_speed_kmh: float = 30.0,
) -> dict:
    mandi = db.query(Location).filter(Location.code == "mandi_choithram").first()
    existing = db.query(Vehicle).filter(Vehicle.code == code).first()
    if existing:
        existing.name = name
        existing.vehicle_type = vehicle_type
        existing.capacity_kg = capacity_kg
        existing.avg_speed_kmh = avg_speed_kmh
        db.commit()
        return {"updated": code, "state": sim_manager.get_state(db)}
    if not mandi:
        return {"error": "Main market depot not seeded."}
    v = Vehicle(
        code=code,
        name=name,
        vehicle_type=vehicle_type,
        capacity_kg=capacity_kg,
        target_temp_c=4.0 if vehicle_type == "refrigerated" else None,
        avg_speed_kmh=avg_speed_kmh,
        home_location_id=mandi.id,
        current_lat=mandi.lat,
        current_lon=mandi.lon,
        status="idle",
        delay_minutes=0.0,
        active_temp_c=4.0 if vehicle_type == "refrigerated" else 34.0,
    )
    db.add(v)
    db.commit()
    return {"created": code, "state": sim_manager.get_state(db)}


def tool_upsert_farm(
    db: Session,
    code: str,
    name: str,
    lat: float,
    lon: float,
) -> dict:
    existing = db.query(Location).filter(Location.code == code).first()
    if existing:
        existing.name = name
        existing.lat = lat
        existing.lon = lon
        db.commit()
        return {"updated": code, "state": sim_manager.get_state(db)}
    loc = Location(
        code=code,
        name=name,
        location_type="farm",
        lat=lat,
        lon=lon,
        cold_capacity_kg=0.0,
        price_multiplier=1.0,
        notes="Custom FPO farm location",
    )
    db.add(loc)
    db.commit()
    return {"created": code, "state": sim_manager.get_state(db)}


def tool_reset_demo(db: Session, seed: int = 42, weather_mode: str = "may_heatwave") -> dict:
    info = sim_manager.reset(db, seed=seed, weather_mode=weather_mode)
    return {"reset": info, "state": sim_manager.get_state(db)}


def execute_direct_tool(db: Session, tool_name: str, arguments: dict | None = None) -> dict:
    """Dispatch a rule-matched or UI-requested tool call safely."""
    args = arguments or {}
    if tool_name == "get_fleet_status":
        return tool_get_fleet_status(db)
    if tool_name == "get_risk_list":
        return tool_get_risk_list(db, top_n=int(args.get("top_n", 6)))
    if tool_name == "get_batch_details":
        return tool_get_batch_details(db, str(args.get("batch_code", "B-01")))
    if tool_name == "get_plan_summary":
        return tool_get_plan_summary(db)
    if tool_name == "get_decision_reason":
        return tool_get_decision_reason(db, args.get("batch_code"))
    if tool_name == "get_comparison":
        return tool_get_comparison(db)
    if tool_name == "audit_plan":
        return tool_audit_plan(db, args.get("plan_id"))
    if tool_name == "evaluate_speedup":
        res = tool_evaluate_speedup(
            db,
            vehicle_code=args.get("vehicle_code"),
            batch_code=args.get("batch_code"),
        )
        return {
            **res,
            "ui_control": "open_speedup",
            "arguments": {
                "vehicle_code": args.get("vehicle_code"),
                "batch_code": args.get("batch_code"),
            },
        }
    if tool_name == "delay_vehicle":
        return tool_delay_vehicle(
            db,
            vehicle_code=str(args.get("vehicle_code", "TRK-2")),
            delay_min=float(args.get("delay_min", 65.0)),
        )
    if tool_name == "breakdown_vehicle":
        return tool_breakdown_vehicle(db, vehicle_code=str(args.get("vehicle_code", "TRK-2")))
    if tool_name == "trigger_temp_spike":
        return tool_trigger_temp_spike(db, delta_c=float(args.get("delta_c", 7.0)))
    if tool_name == "trigger_cold_room_failure":
        return tool_trigger_cold_room_failure(db)
    if tool_name == "propose_replan_tool":
        return tool_propose_replan(db, reason=str(args.get("reason", "Dispatcher re-plan request")))
    if tool_name == "approve_proposed_plan":
        return tool_approve_proposed_plan(db, plan_id=args.get("plan_id"))
    if tool_name == "reject_proposed_plan":
        return tool_reject_proposed_plan(db, plan_id=args.get("plan_id"))
    if tool_name == "set_weather_mode":
        return tool_set_weather_mode(db, str(args.get("weather_mode", "may_heatwave")))
    if tool_name == "run_benchmark_tool":
        return tool_run_benchmark(db, num_scenarios=int(args.get("num_scenarios", 50)))
    if tool_name == "reset_demo":
        return tool_reset_demo(db, seed=int(args.get("seed", 42)), weather_mode=str(args.get("weather_mode", "may_heatwave")))
    if tool_name in ("control_playback", "open_screen", "highlight_vehicle"):
        # UI control instructions returned cleanly to frontend
        return {"ui_control": tool_name, "arguments": args}
    return {"error": f"Unknown tool: {tool_name}"}
