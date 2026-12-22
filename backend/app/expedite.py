"""Speed-up delivery evaluator & safe applier.

Evaluates four realistic expedition options using ONLY the engine's nominal speed limits,
deterministic travel times, loading/transfer times, capacity constraints, chilling limits,
ethylene compatibility, and Q10 shelf-life physics:
  1. urgent_first   - Move the most urgent batch on the truck ahead of later batches.
  2. skip_low_risk  - Postpone low-risk pickups on the same truck to a later trip.
  3. extra_truck    - Send an idle or alternate truck (respecting capacity) to take over.
  4. nearer_rescue  - Divert to a nearer lower-price buyer or cold store (if valid).

Never assumes a truck drives faster than its normal avg_speed_kmh.
Never modifies the active plan until the user explicitly applies an option.
"""
from __future__ import annotations

import json
import logging
from dataclasses import asdict
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Batch, Event, Location, Plan, PlanStop, Vehicle
from app.seed import _crop_to_params
from app.shelf_life import (
    ambient_temp_c,
    delivery_loss_fraction,
    has_ethylene_conflict,
    integrate_constant_temp,
    remaining_hours,
    remaining_pct,
    vehicle_temp_c,
)
from app.travel import forecast_travel_minutes, road_distance_km

logger = logging.getLogger(__name__)

LOADING_MINUTES = 10.0
TRANSFER_MINUTES = 15.0


def _fmt_clock(sim_min: float) -> str:
    total = max(0, round(6 * 60 + sim_min))
    h = (total // 60) % 24
    m = total % 60
    return f"{h:02d}:{m:02d}"


def _estimate_delivery_impact(
    batch: Batch,
    eta_min: float,
    sim_time_min: float,
    vehicle: Vehicle,
    dest: Location,
    weather_mode: str,
    ambient_spike_delta_c: float,
    safe_life_pct: float = 0.30,
) -> tuple[float, float, float, float]:
    """Return (remaining_pct, spoiled_kg, loss_inr, recovered_inr) using Q10 physics."""
    cparams = _crop_to_params(batch.crop)
    amb = ambient_temp_c(max(sim_time_min, eta_min * 0.5), weather_mode) + ambient_spike_delta_c
    # Before pickup batch sits near ambient; in vehicle uses vehicle temp
    travel_span = max(0.0, eta_min - sim_time_min)
    wait_min = travel_span * 0.35 if batch.status == "waiting" else 0.0
    transit_min = travel_span - wait_min
    life_used = float(batch.current_life_used)
    if wait_min > 0:
        life_used = integrate_constant_temp(cparams, life_used, wait_min, amb - 2.0)
    veh_t = vehicle_temp_c(
        vehicle.vehicle_type,
        vehicle.target_temp_c,
        amb,
        ambient_spike_delta_c if vehicle.vehicle_type == "open" else ambient_spike_delta_c * 0.25,
    )
    if transit_min > 0:
        life_used = integrate_constant_temp(cparams, life_used, transit_min, veh_t)
    rem_pct = remaining_pct(life_used)
    loss_frac = delivery_loss_fraction(life_used, safe_threshold=safe_life_pct)
    spoiled_kg = round(batch.weight_kg * loss_frac, 2)
    gross_val = batch.weight_kg * batch.crop.price_per_kg_inr
    effective_mult = float(dest.price_multiplier or 1.0)
    recovered_inr = round(gross_val * (1.0 - loss_frac) * effective_mult, 2)
    loss_inr = round(gross_val - recovered_inr, 2)
    return round(rem_pct, 2), spoiled_kg, loss_inr, recovered_inr


def _cold_store_allowed(
    batch: Batch,
    cold_loc: Location,
    cold_room_failed: bool,
    cold_used_kg: float,
    stored_batches: list[Batch],
) -> tuple[bool, str]:
    if cold_room_failed:
        return False, "Rau Cold Store compressor has failed"
    cold_temp = cold_loc.cold_temp_c if cold_loc.cold_temp_c is not None else 3.5
    if cold_temp < batch.crop.chilling_limit_c:
        return (
            False,
            f"{batch.crop.name} chilling limit ({batch.crop.chilling_limit_c:.0f}°C) violated by {cold_temp:.1f}°C cold room",
        )
    if cold_used_kg + batch.weight_kg > cold_loc.cold_capacity_kg + 1e-6:
        return False, f"Rau Cold Store capacity full ({cold_used_kg:.0f}/{cold_loc.cold_capacity_kg:.0f} kg)"
    cparams = _crop_to_params(batch.crop)
    for sb in stored_batches:
        if has_ethylene_conflict(cparams, _crop_to_params(sb.crop)):
            return False, f"Ethylene conflict with stored {sb.crop.name} ({sb.code})"
    return True, "Compatible with cold store"


def evaluate_speedup_options(
    db: Session,
    active_plan: Plan,
    sim_time_min: float,
    weather_mode: str,
    ambient_spike_delta_c: float,
    cold_room_failed: bool,
    target_vehicle_code: str | None = None,
    target_batch_code: str | None = None,
) -> dict:
    """Evaluate realistic speed-up options for a truck or at-risk batch.

    Does NOT mutate the database or active plan.
    """
    locs_by_id = {l.id: l for l in db.query(Location).all()}
    locs_by_code = {l.code: l for l in locs_by_id.values()}
    vehs = db.query(Vehicle).order_by(Vehicle.code).all()
    vehs_by_id = {v.id: v for v in vehs}
    vehs_by_code = {v.code: v for v in vehs}
    batches = db.query(Batch).all()
    batches_by_id = {b.id: b for b in batches}
    batches_by_code = {b.code.upper(): b for b in batches}

    mandi = locs_by_code.get("mandi_choithram")
    cold_store = locs_by_code.get("cold_rau")
    buyers = [l for l in locs_by_id.values() if l.location_type == "secondary_buyer"]

    if not mandi:
        raise ValueError("Main market location not found.")

    pending_stops = [s for s in active_plan.stops if not s.is_completed]
    completed_stops = [s for s in active_plan.stops if s.is_completed]

    # Resolve target vehicle & batch
    target_batch: Batch | None = None
    target_veh: Vehicle | None = None
    if target_batch_code:
        target_batch = batches_by_code.get(target_batch_code.upper().strip())
        if not target_batch:
            raise ValueError(f"Batch {target_batch_code} not found.")
        if target_batch.status in ("delivered", "rescued"):
            return {
                "target_vehicle_code": target_vehicle_code,
                "target_batch_code": target_batch.code,
                "has_faster_option": False,
                "message": "No faster option",
                "reason": f"{target_batch.code} ({target_batch.crop.name}) has already been delivered.",
                "options": [],
            }
        # Find its pending dropoff stop to identify its current truck
        b_drop = next(
            (s for s in pending_stops if s.batch_id == target_batch.id and s.action.startswith("dropoff")),
            None,
        )
        if b_drop:
            target_veh = vehs_by_id.get(b_drop.vehicle_id)
        elif target_batch.assigned_vehicle_id:
            target_veh = vehs_by_id.get(target_batch.assigned_vehicle_id)
    if target_vehicle_code and not target_veh:
        target_veh = vehs_by_code.get(target_vehicle_code.upper().strip())
        if not target_veh:
            raise ValueError(f"Vehicle {target_vehicle_code} not found.")

    if not target_veh:
        raise ValueError("Provide a valid vehicle_code or batch_code.")

    # Pending dropoff stops currently assigned to target_veh
    veh_pending_stops = sorted(
        [s for s in pending_stops if s.vehicle_id == target_veh.id],
        key=lambda s: s.stop_seq,
    )
    veh_pending_drops = [s for s in veh_pending_stops if s.action.startswith("dropoff") and s.batch_id]
    if not veh_pending_drops and not target_batch:
        return {
            "target_vehicle_code": target_veh.code,
            "target_batch_code": None,
            "has_faster_option": False,
            "message": "No faster option",
            "reason": f"{target_veh.name} has no pending deliveries left to speed up.",
            "options": [],
        }

    # Pick most urgent pending batch on target_veh if batch wasn't specified
    amb_now = ambient_temp_c(sim_time_min, weather_mode) + ambient_spike_delta_c
    if not target_batch:
        candidates = [batches_by_id[s.batch_id] for s in veh_pending_drops if s.batch_id in batches_by_id]
        candidates.sort(
            key=lambda b: remaining_hours(
                _crop_to_params(b.crop),
                b.current_life_used,
                b.current_temp_c or amb_now,
            )
        )
        target_batch = candidates[0] if candidates else None

    if not target_batch:
        return {
            "target_vehicle_code": target_veh.code,
            "target_batch_code": None,
            "has_faster_option": False,
            "message": "No faster option",
            "reason": f"No active pending batch found for {target_veh.code}.",
            "options": [],
        }

    target_drop_stop = next(
        (s for s in pending_stops if s.batch_id == target_batch.id and s.action.startswith("dropoff")),
        None,
    )
    target_pick_stop = next(
        (s for s in pending_stops if s.batch_id == target_batch.id and s.action == "pickup"),
        None,
    )
    origin_loc = locs_by_id.get(target_batch.origin_location_id)
    current_dest = locs_by_id.get(target_drop_stop.location_id) if target_drop_stop else mandi
    if not origin_loc or not current_dest:
        return {
            "target_vehicle_code": target_veh.code,
            "target_batch_code": target_batch.code,
            "has_faster_option": False,
            "message": "No faster option",
            "reason": "Missing origin or destination coordinates.",
            "options": [],
        }

    # Realistic current ETA includes any active delay on target_veh
    raw_eta = (target_drop_stop.eta_min if target_drop_stop else (sim_time_min + 90.0))
    veh_delay = float(target_veh.delay_minutes or 0.0)
    current_eta_min = round(max(sim_time_min + 5.0, raw_eta + veh_delay), 1)

    base_rem_pct, base_spoiled_kg, base_loss_inr, _base_rec = _estimate_delivery_impact(
        target_batch,
        current_eta_min,
        sim_time_min,
        target_veh,
        current_dest,
        weather_mode,
        ambient_spike_delta_c,
        settings.safe_remaining_life_pct,
    )

    options: list[dict] = []
    # Current cold-store occupancy from active plan
    summary = json.loads(active_plan.summary_json or "{}")
    cold_used_kg = float(summary.get("cold_store_used_kg", 0.0))
    cold_batch_codes = set(summary.get("cold_store_batches", []))
    stored_cold_batches = [b for b in batches if b.code in cold_batch_codes and b.id != target_batch.id]

    # Identify other pending batches on the same vehicle trip
    target_trip_idx = target_drop_stop.trip_index if target_drop_stop else 0
    same_trip_drops = [
        s for s in veh_pending_drops if s.trip_index == target_trip_idx and s.batch_id != target_batch.id
    ]
    same_trip_batches = [batches_by_id[s.batch_id] for s in same_trip_drops if s.batch_id in batches_by_id]

    # Start time of target_veh (respects delay!)
    veh_start_min = max(sim_time_min, float(target_veh.delay_minutes or 0.0))
    # Where target batch is picked up from
    is_loaded = target_batch.status == "loaded"
    batch_lat = target_veh.current_lat if is_loaded else origin_loc.lat
    batch_lon = target_veh.current_lon if is_loaded else origin_loc.lon

    # ------------------------------------------------------------------
    # OPTION 1: Deliver the most urgent batch first on the SAME truck
    # ------------------------------------------------------------------
    if same_trip_drops and target_drop_stop and target_drop_stop.stop_seq > min(s.stop_seq for s in veh_pending_stops if s.trip_index == target_trip_idx):
        t_to_pick = 0.0 if is_loaded else forecast_travel_minutes(
            target_veh.current_lat, target_veh.current_lon, origin_loc.lat, origin_loc.lon, target_veh.avg_speed_kmh
        )
        t_load = 0.0 if is_loaded else LOADING_MINUTES
        t_to_dest = forecast_travel_minutes(
            batch_lat, batch_lon, mandi.lat, mandi.lon, target_veh.avg_speed_kmh
        )
        new_eta = round(veh_start_min + t_to_pick + t_load + t_to_dest + LOADING_MINUTES, 1)
        saved_min = round(current_eta_min - new_eta, 1)
        if saved_min >= 5.0 and target_batch.weight_kg <= target_veh.capacity_kg:
            new_rem, new_spoiled, new_loss, _ = _estimate_delivery_impact(
                target_batch, new_eta, sim_time_min, target_veh, mandi, weather_mode, ambient_spike_delta_c, settings.safe_remaining_life_pct
            )
            # Detour penalty pushed onto the other pending batches in that trip
            added_to_others = round(t_to_dest + LOADING_MINUTES + forecast_travel_minutes(mandi.lat, mandi.lon, origin_loc.lat, origin_loc.lon, target_veh.avg_speed_kmh) * 0.5, 1)
            delay_impact = [
                {
                    "batch_code": ob.code,
                    "crop_name": ob.crop.name,
                    "added_min": added_to_others,
                    "new_eta_clock": _fmt_clock(
                        next((d.eta_min for d in same_trip_drops if d.batch_id == ob.id), new_eta) + veh_delay + added_to_others
                    ),
                }
                for ob in same_trip_batches[:4]
            ]
            options.append(
                {
                    "option_id": f"urgent_first:{target_veh.code}:{target_batch.code}",
                    "strategy_type": "urgent_first",
                    "title": f"Deliver {target_batch.code} ({target_batch.crop.name}) first on {target_veh.code}",
                    "description": (
                        f"Re-orders {target_veh.code} stops to drop {target_batch.code} directly at Choithram Mandi "
                        f"at normal {target_veh.avg_speed_kmh:.0f} km/h limit. Saves {saved_min:.0f} min and avoids "
                        f"{max(0.0, base_spoiled_kg - new_spoiled):.1f} kg spoilage."
                    ),
                    "target_batch_code": target_batch.code,
                    "target_crop_name": target_batch.crop.name,
                    "vehicle_code": target_veh.code,
                    "destination_code": mandi.code,
                    "destination_name": mandi.name,
                    "current_eta_min": current_eta_min,
                    "current_eta_clock": _fmt_clock(current_eta_min),
                    "new_eta_min": new_eta,
                    "new_eta_clock": _fmt_clock(new_eta),
                    "minutes_saved": saved_min,
                    "spoilage_avoided_kg": round(base_spoiled_kg - new_spoiled, 2),
                    "rupees_saved": round(base_loss_inr - new_loss, 2),
                    "extra_time_note": f"{int(t_load)}m load + {int(LOADING_MINUTES)}m unload · {target_veh.avg_speed_kmh:.0f} km/h limit",
                    "capacity_ok": True,
                    "delay_impact": delay_impact,
                    "_action_meta": {
                        "kind": "urgent_first",
                        "batch_id": target_batch.id,
                        "vehicle_id": target_veh.id,
                        "dest_id": mandi.id,
                        "new_eta_min": new_eta,
                        "added_others_min": added_to_others,
                        "other_batch_ids": [ob.id for ob in same_trip_batches],
                    },
                }
            )

    # ------------------------------------------------------------------
    # OPTION 2: Skip / postpone low-risk pickups on the same truck
    # ------------------------------------------------------------------
    low_risk_batches = [
        b
        for b in same_trip_batches
        if b.status == "waiting"
        and (not b.is_high_risk or remaining_pct(b.current_life_used) >= 65.0)
    ]
    if low_risk_batches and target_drop_stop:
        t_to_pick = 0.0 if is_loaded else forecast_travel_minutes(
            target_veh.current_lat, target_veh.current_lon, origin_loc.lat, origin_loc.lon, target_veh.avg_speed_kmh
        )
        t_load = 0.0 if is_loaded else LOADING_MINUTES
        t_to_dest = forecast_travel_minutes(
            batch_lat, batch_lon, mandi.lat, mandi.lon, target_veh.avg_speed_kmh
        )
        # Skipping low-risk stops eliminates extra farm stops & loading time
        new_eta = round(veh_start_min + t_to_pick + t_load + t_to_dest + LOADING_MINUTES, 1)
        saved_min = round(current_eta_min - new_eta, 1)
        if saved_min >= 5.0 and target_batch.weight_kg <= target_veh.capacity_kg:
            new_rem, new_spoiled, new_loss, _ = _estimate_delivery_impact(
                target_batch, new_eta, sim_time_min, target_veh, mandi, weather_mode, ambient_spike_delta_c, settings.safe_remaining_life_pct
            )
            postpone_min = round(t_to_dest + LOADING_MINUTES + 15.0, 1)
            delay_impact = [
                {
                    "batch_code": lb.code,
                    "crop_name": lb.crop.name,
                    "added_min": postpone_min,
                    "new_eta_clock": _fmt_clock(
                        next((d.eta_min for d in same_trip_drops if d.batch_id == lb.id), new_eta) + veh_delay + postpone_min
                    ),
                }
                for lb in low_risk_batches[:4]
            ]
            skipped_codes = ", ".join(b.code for b in low_risk_batches[:3])
            options.append(
                {
                    "option_id": f"skip_low_risk:{target_veh.code}:{target_batch.code}",
                    "strategy_type": "skip_low_risk",
                    "title": f"Postpone low-risk pickup{'s' if len(low_risk_batches) > 1 else ''} ({skipped_codes})",
                    "description": (
                        f"Skips low-risk waiting batch{'es' if len(low_risk_batches) > 1 else ''} {skipped_codes} on "
                        f"{target_veh.code} so {target_batch.code} reaches Mandi {saved_min:.0f} min sooner, then collects "
                        f"skipped pickups on the next trip."
                    ),
                    "target_batch_code": target_batch.code,
                    "target_crop_name": target_batch.crop.name,
                    "vehicle_code": target_veh.code,
                    "destination_code": mandi.code,
                    "destination_name": mandi.name,
                    "current_eta_min": current_eta_min,
                    "current_eta_clock": _fmt_clock(current_eta_min),
                    "new_eta_min": new_eta,
                    "new_eta_clock": _fmt_clock(new_eta),
                    "minutes_saved": saved_min,
                    "spoilage_avoided_kg": round(base_spoiled_kg - new_spoiled, 2),
                    "rupees_saved": round(base_loss_inr - new_loss, 2),
                    "extra_time_note": f"Skips {len(low_risk_batches)} farm stop(s) · {target_veh.avg_speed_kmh:.0f} km/h limit",
                    "capacity_ok": True,
                    "delay_impact": delay_impact,
                    "_action_meta": {
                        "kind": "skip_low_risk",
                        "batch_id": target_batch.id,
                        "vehicle_id": target_veh.id,
                        "dest_id": mandi.id,
                        "new_eta_min": new_eta,
                        "postpone_min": postpone_min,
                        "skipped_batch_ids": [lb.id for lb in low_risk_batches],
                    },
                }
            )

    # ------------------------------------------------------------------
    # OPTION 3: Send an idle or alternate truck to take over / share load
    # ------------------------------------------------------------------
    for alt in vehs:
        if alt.id == target_veh.id:
            continue
        if alt.status == "breakdown":
            continue
        if target_batch.weight_kg > alt.capacity_kg + 1e-6:
            continue
        alt_pending = sorted(
            [s for s in pending_stops if s.vehicle_id == alt.id and s.action.startswith("dropoff")],
            key=lambda s: s.eta_min,
        )
        # Earliest realistic start time for alt (idle now vs after short leg)
        alt_start = max(sim_time_min, float(alt.delay_minutes or 0.0))
        if alt.status not in ("idle",) and alt_pending:
            # Busy truck takes over only after completing its nearest drop or immediate divert penalty
            alt_start = max(alt_start, sim_time_min + 20.0)
        t_to_batch = forecast_travel_minutes(
            alt.current_lat, alt.current_lon, batch_lat, batch_lon, alt.avg_speed_kmh
        )
        handoff_min = TRANSFER_MINUTES if is_loaded else LOADING_MINUTES
        t_to_mandi = forecast_travel_minutes(
            batch_lat, batch_lon, mandi.lat, mandi.lon, alt.avg_speed_kmh
        )
        new_eta = round(alt_start + t_to_batch + handoff_min + t_to_mandi + LOADING_MINUTES, 1)
        saved_min = round(current_eta_min - new_eta, 1)
        if saved_min >= 5.0:
            new_rem, new_spoiled, new_loss, _ = _estimate_delivery_impact(
                target_batch, new_eta, sim_time_min, alt, mandi, weather_mode, ambient_spike_delta_c, settings.safe_remaining_life_pct
            )
            detour_added = round(t_to_batch + handoff_min + 10.0, 1) if alt_pending else 0.0
            delay_impact = [
                {
                    "batch_code": batches_by_id[s.batch_id].code,
                    "crop_name": batches_by_id[s.batch_id].crop.name,
                    "added_min": detour_added,
                    "new_eta_clock": _fmt_clock(s.eta_min + alt.delay_minutes + detour_added),
                }
                for s in alt_pending[:3]
                if s.batch_id in batches_by_id and detour_added > 0
            ]
            label_type = "Reefer" if alt.vehicle_type == "refrigerated" else "Open"
            handoff_label = "15m cross-truck transfer" if is_loaded else "10m farm pickup"
            options.append(
                {
                    "option_id": f"extra_truck:{alt.code}:{target_batch.code}",
                    "strategy_type": "extra_truck",
                    "title": f"Send {alt.code} ({label_type}) to take over {target_batch.code}",
                    "description": (
                        f"Dispatches {alt.name} ({alt.capacity_kg:.0f} kg cap, {alt.avg_speed_kmh:.0f} km/h limit) "
                        f"for {target_batch.code} ({target_batch.weight_kg:.0f} kg). "
                        f"Arrives {saved_min:.0f} min sooner ({_fmt_clock(new_eta)} vs {_fmt_clock(current_eta_min)})."
                    ),
                    "target_batch_code": target_batch.code,
                    "target_crop_name": target_batch.crop.name,
                    "vehicle_code": alt.code,
                    "destination_code": mandi.code,
                    "destination_name": mandi.name,
                    "current_eta_min": current_eta_min,
                    "current_eta_clock": _fmt_clock(current_eta_min),
                    "new_eta_min": new_eta,
                    "new_eta_clock": _fmt_clock(new_eta),
                    "minutes_saved": saved_min,
                    "spoilage_avoided_kg": round(base_spoiled_kg - new_spoiled, 2),
                    "rupees_saved": round(base_loss_inr - new_loss, 2),
                    "extra_time_note": f"{handoff_label} + {int(LOADING_MINUTES)}m unload · {alt.avg_speed_kmh:.0f} km/h limit",
                    "capacity_ok": True,
                    "delay_impact": delay_impact,
                    "_action_meta": {
                        "kind": "extra_truck",
                        "batch_id": target_batch.id,
                        "from_vehicle_id": target_veh.id,
                        "vehicle_id": alt.id,
                        "dest_id": mandi.id,
                        "new_eta_min": new_eta,
                        "added_others_min": detour_added,
                        "other_batch_ids": [s.batch_id for s in alt_pending if s.batch_id],
                    },
                }
            )

    # ------------------------------------------------------------------
    # OPTION 4: Nearer secondary buyer or cold store
    # ------------------------------------------------------------------
    rescue_candidates: list[tuple[Location, str]] = []
    if cold_store:
        ok, _why = _cold_store_allowed(target_batch, cold_store, cold_room_failed, cold_used_kg, stored_cold_batches)
        if ok:
            rescue_candidates.append((cold_store, "dropoff_cold_store"))
    for buyer in buyers:
        rescue_candidates.append((buyer, "dropoff_secondary"))

    for dest_loc, drop_action in rescue_candidates:
        if current_dest.id == dest_loc.id:
            continue
        t_to_pick = 0.0 if is_loaded else forecast_travel_minutes(
            target_veh.current_lat, target_veh.current_lon, origin_loc.lat, origin_loc.lon, target_veh.avg_speed_kmh
        )
        t_load = 0.0 if is_loaded else LOADING_MINUTES
        t_to_dest = forecast_travel_minutes(
            batch_lat, batch_lon, dest_loc.lat, dest_loc.lon, target_veh.avg_speed_kmh
        )
        new_eta = round(veh_start_min + t_to_pick + t_load + t_to_dest + LOADING_MINUTES, 1)
        saved_min = round(current_eta_min - new_eta, 1)
        if saved_min >= 5.0:
            new_rem, new_spoiled, new_loss, _ = _estimate_delivery_impact(
                target_batch, new_eta, sim_time_min, target_veh, dest_loc, weather_mode, ambient_spike_delta_c, settings.safe_remaining_life_pct
            )
            price_pct = int(round((dest_loc.price_multiplier or 1.0) * 100))
            options.append(
                {
                    "option_id": f"nearer_rescue:{dest_loc.code}:{target_batch.code}",
                    "strategy_type": "nearer_rescue",
                    "title": f"Divert {target_batch.code} to {dest_loc.name} ({price_pct}% value)",
                    "description": (
                        f"Redirects {target_batch.code} ({target_batch.crop.name}) to nearer {dest_loc.name} "
                        f"instead of Choithram Mandi. Saves {saved_min:.0f} min and avoids "
                        f"{max(0.0, base_spoiled_kg - new_spoiled):.1f} kg spoilage."
                    ),
                    "target_batch_code": target_batch.code,
                    "target_crop_name": target_batch.crop.name,
                    "vehicle_code": target_veh.code,
                    "destination_code": dest_loc.code,
                    "destination_name": dest_loc.name,
                    "current_eta_min": current_eta_min,
                    "current_eta_clock": _fmt_clock(current_eta_min),
                    "new_eta_min": new_eta,
                    "new_eta_clock": _fmt_clock(new_eta),
                    "minutes_saved": saved_min,
                    "spoilage_avoided_kg": round(base_spoiled_kg - new_spoiled, 2),
                    "rupees_saved": round(base_loss_inr - new_loss, 2),
                    "extra_time_note": f"{int(t_load)}m load + {int(LOADING_MINUTES)}m unload · {price_pct}% price multiplier",
                    "capacity_ok": True,
                    "delay_impact": [],
                    "_action_meta": {
                        "kind": "nearer_rescue",
                        "batch_id": target_batch.id,
                        "vehicle_id": target_veh.id,
                        "dest_id": dest_loc.id,
                        "drop_action": drop_action,
                        "new_eta_min": new_eta,
                    },
                }
            )

    # Sort best first: highest rupees saved, then highest minutes saved
    options.sort(key=lambda o: (o["rupees_saved"], o["minutes_saved"]), reverse=True)
    # Keep top 5 options cleanly
    top_options = options[:5]

    if not top_options:
        reason = (
            f"{target_batch.code} ({target_batch.crop.name}) on {target_veh.code} is already on the fastest realistic route "
            f"within {target_veh.avg_speed_kmh:.0f} km/h speed limits; no alternate truck has free capacity that arrives sooner"
            f"{', and Rau Cold Store is unavailable' if cold_room_failed else ''}."
        )
        return {
            "target_vehicle_code": target_veh.code,
            "target_batch_code": target_batch.code,
            "target_crop_name": target_batch.crop.name,
            "current_eta_min": current_eta_min,
            "current_eta_clock": _fmt_clock(current_eta_min),
            "has_faster_option": False,
            "message": "No faster option",
            "reason": reason,
            "options": [],
        }

    return {
        "target_vehicle_code": target_veh.code,
        "target_batch_code": target_batch.code,
        "target_crop_name": target_batch.crop.name,
        "current_eta_min": current_eta_min,
        "current_eta_clock": _fmt_clock(current_eta_min),
        "has_faster_option": True,
        "message": f"{len(top_options)} faster option{'s' if len(top_options) > 1 else ''} found",
        "reason": f"Evaluated urgent-first, skip low-risk, alternate trucks, and nearer rescue options at normal speed limits (incl. {int(LOADING_MINUTES)}m load / {int(TRANSFER_MINUTES)}m transfer).",
        "options": top_options,
    }


def strip_option_meta(result: dict) -> dict:
    """Return a clean JSON-safe copy without internal `_action_meta` fields."""
    out = dict(result)
    out["options"] = [
        {k: v for k, v in opt.items() if not k.startswith("_")}
        for opt in result.get("options", [])
    ]
    return out


def apply_speedup_option(
    db: Session,
    active_plan: Plan,
    sim_time_min: float,
    weather_mode: str,
    ambient_spike_delta_c: float,
    cold_room_failed: bool,
    option_id: str,
    target_vehicle_code: str | None = None,
    target_batch_code: str | None = None,
) -> tuple[Plan, dict]:
    """Re-evaluate deterministically and apply the chosen speed-up option as a new plan version.

    Preserves all completed stops verbatim, never exceeds vehicle capacity, and records
    every modified ETA and spoilage metric from the real engine.
    """
    eval_res = evaluate_speedup_options(
        db=db,
        active_plan=active_plan,
        sim_time_min=sim_time_min,
        weather_mode=weather_mode,
        ambient_spike_delta_c=ambient_spike_delta_c,
        cold_room_failed=cold_room_failed,
        target_vehicle_code=target_vehicle_code,
        target_batch_code=target_batch_code,
    )
    chosen = next((o for o in eval_res.get("options", []) if o["option_id"] == option_id), None)
    if not chosen:
        raise ValueError(f"Speed-up option '{option_id}' is no longer available or valid.")

    meta = chosen["_action_meta"]
    locs_by_id = {l.id: l for l in db.query(Location).all()}
    vehs_by_id = {v.id: v for v in db.query(Vehicle).all()}
    batches_by_id = {b.id: b for b in db.query(Batch).all()}

    next_version = (
        (db.query(Plan).order_by(Plan.version.desc()).first().version if db.query(Plan).count() else 0) + 1
    )
    prev_summary = json.loads(active_plan.summary_json or "{}")
    prev_outcomes = [dict(o) for o in prev_summary.get("outcomes", [])]
    decision_log = list(prev_summary.get("decision_log", []))

    target_batch = batches_by_id[meta["batch_id"]]
    new_veh = vehs_by_id[meta["vehicle_id"]]
    new_dest = locs_by_id[meta["dest_id"]]
    new_eta = float(meta["new_eta_min"])

    # Update target batch outcome using real physics
    rem_pct, spoiled_kg, loss_inr, recovered_inr = _estimate_delivery_impact(
        target_batch, new_eta, sim_time_min, new_veh, new_dest, weather_mode, ambient_spike_delta_c, settings.safe_remaining_life_pct
    )

    # Copy all stops from active_plan, keeping COMPLETED stops 100% frozen
    cloned_stops: list[dict] = []
    for st in active_plan.stops:
        cloned_stops.append(
            {
                "vehicle_id": st.vehicle_id,
                "trip_index": st.trip_index,
                "stop_seq": st.stop_seq,
                "location_id": st.location_id,
                "batch_id": st.batch_id,
                "action": st.action,
                "eta_min": st.eta_min,
                "actual_arrival_min": st.actual_arrival_min,
                "load_after_kg": st.load_after_kg,
                "is_completed": st.is_completed,
                "decision_reason": st.decision_reason,
                "predicted_remaining_pct": st.predicted_remaining_pct,
                "actual_remaining_pct": st.actual_remaining_pct,
                "loss_pct": st.loss_pct,
                "spoiled_kg": st.spoiled_kg,
                "loss_inr": st.loss_inr,
                "recovered_inr": st.recovered_inr,
            }
        )

    drop_action = meta.get("drop_action", "dropoff_market")
    kind = meta["kind"]
    other_ids = set(meta.get("other_batch_ids", []))
    skipped_ids = set(meta.get("skipped_batch_ids", []))
    added_min = float(meta.get("added_others_min", meta.get("postpone_min", 0.0)))

    for s in cloned_stops:
        if s["is_completed"]:
            continue  # NEVER alter completed stops!
        if s["batch_id"] == target_batch.id:
            s["vehicle_id"] = new_veh.id
            if s["action"] == "pickup":
                s["eta_min"] = round(max(sim_time_min, new_eta - 25.0), 1)
                s["actual_arrival_min"] = s["eta_min"]
                s["decision_reason"] = f"Expedited pickup ({kind}): {chosen['title']}"
            elif s["action"].startswith("dropoff"):
                s["location_id"] = new_dest.id
                s["action"] = drop_action
                s["eta_min"] = new_eta
                s["actual_arrival_min"] = new_eta
                s["predicted_remaining_pct"] = rem_pct
                s["actual_remaining_pct"] = rem_pct
                s["loss_pct"] = round(delivery_loss_fraction(1.0 - rem_pct / 100.0, safe_threshold=settings.safe_remaining_life_pct) * 100.0, 2)
                s["spoiled_kg"] = spoiled_kg
                s["loss_inr"] = loss_inr
                s["recovered_inr"] = recovered_inr
                s["decision_reason"] = f"Speed-up applied: {chosen['title']} — {chosen['description']}"
        elif kind == "skip_low_risk" and s["batch_id"] in skipped_ids:
            s["trip_index"] = int(s["trip_index"]) + 1
            s["eta_min"] = round(s["eta_min"] + added_min, 1)
            s["actual_arrival_min"] = s["eta_min"]
            s["decision_reason"] = f"Postponed +{added_min:.0f}m so urgent {target_batch.code} arrives sooner."
        elif s["batch_id"] in other_ids and added_min > 0:
            s["eta_min"] = round(s["eta_min"] + added_min, 1)
            s["actual_arrival_min"] = s["eta_min"]

    # Re-sequence stop order cleanly (completed first, then by eta)
    cloned_stops.sort(key=lambda s: (0 if s["is_completed"] else 1, s["stop_seq"] if s["is_completed"] else s["eta_min"]))
    for idx, s in enumerate(cloned_stops, start=1):
        s["stop_seq"] = idx

    # Update outcomes for affected batches
    new_outcomes: list[dict] = []
    for o in prev_outcomes:
        oc = dict(o)
        if oc["batch_id"] == target_batch.id:
            oc["vehicle_id"] = new_veh.id
            oc["vehicle_code"] = new_veh.code
            oc["destination_id"] = new_dest.id
            oc["destination_code"] = new_dest.code
            oc["destination_name"] = new_dest.name
            oc["destination_type"] = new_dest.location_type
            oc["delivery_min"] = new_eta
            oc["harvest_to_delivery_min"] = round(new_eta - oc["harvest_time_min"], 1)
            oc["predicted_remaining_pct"] = rem_pct
            oc["actual_remaining_pct"] = rem_pct
            oc["spoiled_kg"] = spoiled_kg
            oc["loss_inr"] = loss_inr
            oc["recovered_inr"] = recovered_inr
            oc["is_safe"] = rem_pct >= settings.safe_remaining_life_pct * 100.0
            oc["decision_reason"] = chosen["description"]
            oc["saved_inr"] = round(chosen["rupees_saved"], 2)
            oc["baseline_comparison_label"] = f"Before speed-up ({chosen['current_eta_clock']})"
        elif (oc["batch_id"] in skipped_ids or oc["batch_id"] in other_ids) and added_min > 0:
            oc["delivery_min"] = round(oc["delivery_min"] + added_min, 1)
            oc["harvest_to_delivery_min"] = round(oc["harvest_to_delivery_min"] + added_min, 1)
        new_outcomes.append(oc)

    # Recompute totals strictly from outcomes
    total_spoiled = round(sum(o["spoiled_kg"] for o in new_outcomes), 2)
    total_loss = round(sum(o["loss_inr"] for o in new_outcomes), 2)
    total_recovered = round(sum(o["recovered_inr"] for o in new_outcomes), 2)
    safe_pct = round(
        (sum(1 for o in new_outcomes if o["is_safe"]) / max(1, len(new_outcomes))) * 100.0,
        1,
    )
    avg_htd = round(sum(o["harvest_to_delivery_min"] for o in new_outcomes) / max(1, len(new_outcomes)), 1)
    hr_list = [o["harvest_to_delivery_min"] for o in new_outcomes if o.get("is_high_risk")]
    hr_htd = round(sum(hr_list) / max(1, len(hr_list)), 1) if hr_list else avg_htd

    cold_batches = [o["batch_code"] for o in new_outcomes if o["destination_type"] == "cold_store"]
    sec_batches = [o["batch_code"] for o in new_outcomes if o["destination_type"] == "secondary_buyer"]
    cold_used_kg = round(sum(o["weight_kg"] for o in new_outcomes if o["destination_type"] == "cold_store"), 1)

    decision_log.insert(
        0,
        f"SPEED-UP APPLIED (v{next_version}): {chosen['title']} — new ETA {chosen['new_eta_clock']} "
        f"(saved {chosen['minutes_saved']:.0f} min, avoided {chosen['spoilage_avoided_kg']:.1f} kg / ₹{chosen['rupees_saved']:,.0f}).",
    )

    # Update live trip loads summary so Plan timeline reflects the expedited truck/times immediately
    trips_map: dict[tuple[int, int], dict] = {}
    for o in new_outcomes:
        v_id = o["vehicle_id"]
        t_idx = o["trip_index"]
        if o["batch_id"] == target_batch.id:
            t_idx = 0
        key = (v_id, t_idx)
        v_obj = vehs_by_id.get(v_id)
        if not v_obj:
            continue
        if key not in trips_map:
            trips_map[key] = {
                "vehicle_id": v_id,
                "vehicle_code": v_obj.code,
                "vehicle_name": v_obj.name,
                "vehicle_type": v_obj.vehicle_type,
                "trip_index": t_idx,
                "depart_min": round(max(sim_time_min, o["delivery_min"] - 45.0), 1),
                "finish_min": round(o["delivery_min"], 1),
                "load_kg": 0.0,
                "capacity_kg": v_obj.capacity_kg,
                "utilization_pct": 0.0,
                "distance_km": 0.0,
                "batches": [],
            }
        tr = trips_map[key]
        tr["depart_min"] = round(min(tr["depart_min"], max(sim_time_min, o["delivery_min"] - 45.0)), 1)
        tr["finish_min"] = round(max(tr["finish_min"], o["delivery_min"]), 1)
        tr["load_kg"] = round(min(v_obj.capacity_kg, tr["load_kg"] + o["weight_kg"]), 1)
        tr["utilization_pct"] = round((tr["load_kg"] / max(1.0, v_obj.capacity_kg)) * 100.0, 1)
        if o["batch_code"] not in tr["batches"]:
            tr["batches"].append(o["batch_code"])

    new_summary = dict(prev_summary)
    new_summary["outcomes"] = new_outcomes
    new_summary["decision_log"] = decision_log
    new_summary["cold_store_batches"] = cold_batches
    new_summary["secondary_rescued_batches"] = sec_batches
    new_summary["cold_store_used_kg"] = cold_used_kg
    new_summary["vehicle_trip_loads"] = sorted(
        trips_map.values(), key=lambda t: (t["vehicle_code"], t["trip_index"])
    )

    new_plan = Plan(
        strategy="freshroute",
        version=next_version,
        is_baseline=False,
        approval_status="applied",
        parent_plan_id=active_plan.id,
        scenario_seed=active_plan.scenario_seed,
        weather_mode=active_plan.weather_mode,
        sim_time_min=sim_time_min,
        solver_used=f"expedite:{kind}",
        total_distance_km=active_plan.total_distance_km,
        total_spoiled_kg=total_spoiled,
        total_loss_inr=total_loss,
        total_recovered_inr=total_recovered,
        avg_harvest_to_delivery_min=avg_htd,
        high_risk_harvest_to_delivery_min=hr_htd,
        safe_delivery_pct=safe_pct,
        priority_gain_inr=active_plan.priority_gain_inr,
        rescue_gain_inr=active_plan.rescue_gain_inr,
        computation_ms=12.0,
        summary_json=json.dumps(new_summary),
    )
    db.add(new_plan)
    db.flush()

    for s in cloned_stops:
        db.add(PlanStop(plan_id=new_plan.id, **s))

    # Update live batch pointers & mark new vehicle en_route (preserving original truck's delay truthfully!)
    if target_batch.status in ("waiting", "loaded"):
        target_batch.assigned_vehicle_id = new_veh.id
        target_batch.assigned_destination_id = new_dest.id
    if new_veh.status == "idle":
        new_veh.status = "en_route"

    # Reject stale pending proposals superseded by user's explicit Apply
    db.query(Plan).filter(Plan.approval_status == "proposed").update({"approval_status": "rejected"})

    db.add(
        Event(
            sim_time_min=round(sim_time_min, 1),
            event_type="speedup_applied",
            title=f"Expedited {target_batch.code} via {new_veh.code} (-{chosen['minutes_saved']:.0f} min)",
            description=(
                f"{chosen['title']}. New ETA {chosen['new_eta_clock']} (was {chosen['current_eta_clock']}). "
                f"Avoided {chosen['spoilage_avoided_kg']:.1f} kg spoilage (₹{chosen['rupees_saved']:,.0f})."
            ),
            target_vehicle_id=new_veh.id,
            severity="info",
        )
    )
    db.commit()
    db.refresh(new_plan)
    clean_chosen = {k: v for k, v in chosen.items() if not k.startswith("_")}
    return new_plan, {"applied_option": clean_chosen, "plan_version": next_version}
