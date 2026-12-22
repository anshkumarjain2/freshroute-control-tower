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
from app.models import Batch, Crop, Location, Plan, PlanStop, TemperatureReading, Vehicle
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


def _next_batch_code(db: Session) -> str:
    existing_nums = []
    for (code,) in db.query(Batch.code).all():
        if code and code.startswith("B-") and code[2:].isdigit():
            existing_nums.append(int(code[2:]))
    nxt = max(existing_nums, default=0) + 1
    return f"B-{nxt:02d}"


def tool_add_inventory_batch(
    db: Session,
    crop_code: str,
    origin_code: str = "farm_hatod",
    weight_kg: float = 250.0,
    batch_code: str | None = None,
    harvest_age_hours: float = 0.5,
) -> dict:
    """Add a new produce batch to inventory (or add kg to an existing batch) and propose a refreshed plan."""
    crop = db.query(Crop).filter(Crop.code == crop_code).first()
    origin = db.query(Location).filter(Location.code == origin_code).first()
    if not crop:
        return {"error": f"Unknown crop '{crop_code}'."}
    if not origin:
        origin = db.query(Location).filter(Location.location_type == "farm").first()
    if not origin:
        return {"error": "No farm origin location found."}

    code = batch_code or _next_batch_code(db)
    existing = db.query(Batch).filter(Batch.code == code).first()
    if existing:
        existing.weight_kg = round(existing.weight_kg + max(1.0, weight_kg), 1)
        db.commit()
        plan_res = tool_propose_replan(db, reason=f"Inventory updated: +{weight_kg:.0f} kg on {code}")
        return {
            "inventory_action": "updated",
            "batch_code": code,
            "crop_name": existing.crop.name,
            "weight_kg": existing.weight_kg,
            "origin_name": existing.origin.name,
            "proposed_plan_id": plan_res.get("proposed_plan_id"),
            "proposed_loss_inr": plan_res.get("proposed_loss_inr"),
        }

    b = Batch(
        code=code,
        scenario_seed=sim_manager.seed,
        weather_mode=sim_manager.weather_mode,
        crop_id=crop.id,
        origin_location_id=origin.id,
        harvest_time_min=int(sim_manager.sim_time_min - harvest_age_hours * 60),
        weight_kg=round(max(1.0, weight_kg), 1),
        initial_temp_c=30.0,
        initial_life_used=0.05,
        current_life_used=0.05,
        current_temp_c=30.0,
        status="waiting",
        is_high_risk=crop.is_high_risk_default,
    )
    db.add(b)
    db.commit()
    plan_res = tool_propose_replan(db, reason=f"Inventory added: {code} ({weight_kg:.0f} kg {crop.name})")
    return {
        "inventory_action": "added",
        "batch_code": code,
        "crop_name": crop.name,
        "weight_kg": b.weight_kg,
        "origin_name": origin.name,
        "proposed_plan_id": plan_res.get("proposed_plan_id"),
        "proposed_loss_inr": plan_res.get("proposed_loss_inr"),
    }


def tool_update_inventory_batch(
    db: Session,
    batch_code: str,
    weight_kg: float | None = None,
    delta_kg: float | None = None,
) -> dict:
    """Adjust or set the weight (kg) of an existing inventory batch and propose a refreshed plan."""
    batch = db.query(Batch).filter(Batch.code == batch_code.upper()).first()
    if not batch:
        return {"error": f"Batch {batch_code} not found in inventory."}
    old_w = batch.weight_kg
    if weight_kg is not None:
        new_w = round(max(0.0, float(weight_kg)), 1)
    elif delta_kg is not None:
        new_w = round(max(0.0, old_w + float(delta_kg)), 1)
    else:
        return {"error": "Provide either weight_kg or delta_kg to update inventory."}

    if new_w <= 0.0:
        return tool_remove_inventory_batch(db, batch.code)

    batch.weight_kg = new_w
    db.commit()
    plan_res = tool_propose_replan(db, reason=f"Inventory edited: {batch.code} {old_w:.0f} -> {new_w:.0f} kg")
    return {
        "inventory_action": "updated",
        "batch_code": batch.code,
        "crop_name": batch.crop.name,
        "old_weight_kg": old_w,
        "weight_kg": new_w,
        "proposed_plan_id": plan_res.get("proposed_plan_id"),
        "proposed_loss_inr": plan_res.get("proposed_loss_inr"),
    }


def tool_remove_inventory_batch(db: Session, batch_code: str) -> dict:
    """Remove a batch from inventory and propose a refreshed delivery plan."""
    batch = db.query(Batch).filter(Batch.code == batch_code.upper()).first()
    if not batch:
        return {"error": f"Batch {batch_code} not found in inventory."}
    crop_name = batch.crop.name if batch.crop else "Produce"
    removed_kg = batch.weight_kg
    code = batch.code

    db.query(PlanStop).filter(PlanStop.batch_id == batch.id).update({"batch_id": None})
    db.query(TemperatureReading).filter(TemperatureReading.batch_id == batch.id).delete()
    db.delete(batch)
    db.commit()

    plan_res = tool_propose_replan(db, reason=f"Inventory removed: {code} ({removed_kg:.0f} kg {crop_name})")
    return {
        "inventory_action": "removed",
        "batch_code": code,
        "crop_name": crop_name,
        "weight_kg": removed_kg,
        "proposed_plan_id": plan_res.get("proposed_plan_id"),
        "proposed_loss_inr": plan_res.get("proposed_loss_inr"),
    }


def tool_reassign_batch_trip(
    db: Session,
    batch_code: str,
    vehicle_code: str,
    trip_index: int = 0,
    destination_code: str | None = None,
) -> dict:
    """Assign a batch to a specific truck & trip (and optional destination) and propose an updated plan."""
    batch = db.query(Batch).filter(Batch.code == batch_code.upper()).first()
    veh = db.query(Vehicle).filter(Vehicle.code == vehicle_code.upper()).first()
    if not batch:
        return {"error": f"Batch {batch_code} not found."}
    if not veh:
        return {"error": f"Truck {vehicle_code} not found."}

    dest = None
    if destination_code:
        dest = db.query(Location).filter(Location.code == destination_code).first()
        if not dest:
            return {"error": f"Destination '{destination_code}' not found."}
    else:
        dest = (
            db.query(Location).filter(Location.id == batch.assigned_destination_id).first()
            if batch.assigned_destination_id
            else db.query(Location).filter(Location.code == "mandi_choithram").first()
        )

    batch.assigned_vehicle_id = veh.id
    if dest:
        batch.assigned_destination_id = dest.id
    db.commit()

    plan_res = tool_propose_replan(
        db,
        reason=f"Dispatcher trip edit: {batch.code} assigned to {veh.code} Trip {trip_index + 1}"
        + (f" -> {dest.name}" if dest else ""),
    )
    prop_id = plan_res.get("proposed_plan_id")
    if prop_id:
        b_stops = db.query(PlanStop).filter(PlanStop.plan_id == prop_id, PlanStop.batch_id == batch.id).all()
        for st in b_stops:
            st.vehicle_id = veh.id
            st.trip_index = max(0, min(veh.max_trips - 1, int(trip_index)))
            if dest and "dropoff" in st.action:
                st.location_id = dest.id
        db.commit()

    return {
        "trip_action": "reassigned",
        "batch_code": batch.code,
        "vehicle_code": veh.code,
        "trip_index": int(trip_index),
        "destination_name": dest.name if dest else "Choithram Mandi, Indore",
        "proposed_plan_id": prop_id,
        "proposed_loss_inr": plan_res.get("proposed_loss_inr"),
    }


def tool_update_truck_trips(
    db: Session,
    vehicle_code: str,
    max_trips: int | None = None,
    capacity_kg: float | None = None,
) -> dict:
    """Update a truck's trip allowance or capacity and propose a refreshed plan."""
    veh = db.query(Vehicle).filter(Vehicle.code == vehicle_code.upper()).first()
    if not veh:
        return {"error": f"Truck {vehicle_code} not found."}
    if max_trips is not None:
        veh.max_trips = max(1, min(4, int(max_trips)))
    if capacity_kg is not None:
        veh.capacity_kg = max(200.0, float(capacity_kg))
    db.commit()
    plan_res = tool_propose_replan(
        db,
        reason=f"Truck {veh.code} updated (max_trips={veh.max_trips}, capacity={veh.capacity_kg:.0f} kg)",
    )
    return {
        "trip_action": "truck_updated",
        "vehicle_code": veh.code,
        "max_trips": veh.max_trips,
        "capacity_kg": veh.capacity_kg,
        "proposed_plan_id": plan_res.get("proposed_plan_id"),
        "proposed_loss_inr": plan_res.get("proposed_loss_inr"),
    }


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
    if tool_name == "add_inventory_batch":
        return tool_add_inventory_batch(
            db,
            crop_code=str(args.get("crop_code", "spinach")),
            origin_code=str(args.get("origin_code", "farm_hatod")),
            weight_kg=float(args.get("weight_kg", 250.0)),
            batch_code=args.get("batch_code"),
            harvest_age_hours=float(args.get("harvest_age_hours", 0.5)),
        )
    if tool_name == "update_inventory_batch":
        return tool_update_inventory_batch(
            db,
            batch_code=str(args.get("batch_code", "B-01")),
            weight_kg=args.get("weight_kg"),
            delta_kg=args.get("delta_kg"),
        )
    if tool_name == "remove_inventory_batch":
        return tool_remove_inventory_batch(db, batch_code=str(args.get("batch_code", "B-01")))
    if tool_name == "reassign_batch_trip":
        return tool_reassign_batch_trip(
            db,
            batch_code=str(args.get("batch_code", "B-01")),
            vehicle_code=str(args.get("vehicle_code", "TRK-1")),
            trip_index=int(args.get("trip_index", 0)),
            destination_code=args.get("destination_code"),
        )
    if tool_name == "update_truck_trips":
        return tool_update_truck_trips(
            db,
            vehicle_code=str(args.get("vehicle_code", "TRK-1")),
            max_trips=args.get("max_trips"),
            capacity_kg=args.get("capacity_kg"),
        )
    if tool_name == "reset_demo":
        return tool_reset_demo(db, seed=int(args.get("seed", 42)), weather_mode=str(args.get("weather_mode", "may_heatwave")))
    if tool_name in ("control_playback", "open_screen", "highlight_vehicle"):
        # UI control instructions returned cleanly to frontend
        return {"ui_control": tool_name, "arguments": args}
    return {"error": f"Unknown tool: {tool_name}"}
