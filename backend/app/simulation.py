"""Live simulation engine, shock events, fair re-planning, and DB persistence."""
from __future__ import annotations

import json
import logging
import threading
from dataclasses import asdict
from sqlalchemy.orm import Session

from app.cli_compare import build_context_from_db
from app.config import settings
from app.models import (
    Batch,
    Event,
    Location,
    Plan,
    PlanStop,
    TemperatureReading,
    Vehicle,
)
from app.planner import (
    BatchData,
    BatchOutcome,
    PlanResult,
    PlannedStop,
    ScenarioContext,
    compare_all_strategies,
    compute_last_safe_action,
)
from app.seed import _crop_to_params, reset_and_seed_db
from app.shelf_life import (
    ambient_temp_c,
    delivery_loss_fraction,
    integrate_constant_temp,
    remaining_hours,
    remaining_pct,
    risk_tier,
    urgency_score,
    vehicle_temp_c,
    weather_profile_band,
)

logger = logging.getLogger(__name__)


def _persist_plan(
    db: Session,
    pr: PlanResult,
    version: int,
    is_baseline: bool,
    approval_status: str = "applied",
    parent_plan_id: int | None = None,
    priority_gain_inr: float = 0.0,
    rescue_gain_inr: float = 0.0,
) -> Plan:
    summary = {
        "cold_store_used_kg": pr.cold_store_used_kg,
        "cold_store_capacity_kg": pr.cold_store_capacity_kg,
        "cold_store_batches": pr.cold_store_batches,
        "secondary_rescued_batches": pr.secondary_rescued_batches,
        "later_trip_batches": pr.later_trip_batches,
        "total_gross_value_inr": pr.total_gross_value_inr,
        "vehicle_trip_loads": pr.vehicle_trip_loads,
        "outcomes": [asdict(o) for o in pr.outcomes],
        "decision_log": pr.decision_log,
    }
    plan = Plan(
        strategy=pr.strategy,
        version=version,
        is_baseline=is_baseline,
        approval_status=approval_status,
        parent_plan_id=parent_plan_id,
        scenario_seed=pr.seed,
        weather_mode=pr.weather_mode,
        sim_time_min=pr.sim_time_min,
        solver_used=pr.solver_used,
        total_distance_km=pr.total_distance_km,
        total_spoiled_kg=pr.total_spoiled_kg,
        total_loss_inr=pr.total_loss_inr,
        total_recovered_inr=pr.total_recovered_inr,
        avg_harvest_to_delivery_min=pr.avg_harvest_to_delivery_min,
        high_risk_harvest_to_delivery_min=pr.high_risk_harvest_to_delivery_min,
        safe_delivery_pct=pr.safe_delivery_pct,
        priority_gain_inr=priority_gain_inr,
        rescue_gain_inr=rescue_gain_inr,
        computation_ms=pr.computation_ms,
        summary_json=json.dumps(summary),
    )
    db.add(plan)
    db.flush()

    for s in pr.stops:
        db.add(
            PlanStop(
                plan_id=plan.id,
                vehicle_id=s.vehicle_id,
                trip_index=s.trip_index,
                stop_seq=s.stop_seq,
                location_id=s.location_id,
                batch_id=s.batch_id,
                action=s.action,
                eta_min=s.eta_min,
                actual_arrival_min=s.actual_arrival_min,
                load_after_kg=s.load_after_kg,
                is_completed=s.is_completed,
                decision_reason=s.decision_reason,
                predicted_remaining_pct=s.predicted_remaining_pct,
                actual_remaining_pct=s.actual_remaining_pct,
                loss_pct=s.loss_pct,
                spoiled_kg=s.spoiled_kg,
                loss_inr=s.loss_inr,
                recovered_inr=s.recovered_inr,
            )
        )
    db.commit()
    db.refresh(plan)
    return plan


def _serialize_plan_row(plan: Plan | None, locs_by_id: dict[int, Location], vehs_by_id: dict[int, Vehicle], batches_by_id: dict[int, Batch]) -> dict | None:
    if not plan:
        return None
    summary = json.loads(plan.summary_json or "{}")
    stops_out = []
    for st in plan.stops:
        loc = locs_by_id.get(st.location_id)
        veh = vehs_by_id.get(st.vehicle_id)
        bat = batches_by_id.get(st.batch_id) if st.batch_id else None
        stops_out.append(
            {
                "id": st.id,
                "vehicle_id": st.vehicle_id,
                "vehicle_code": veh.code if veh else "",
                "vehicle_name": veh.name if veh else "",
                "trip_index": st.trip_index,
                "stop_seq": st.stop_seq,
                "location_id": st.location_id,
                "location_code": loc.code if loc else "",
                "location_name": loc.name if loc else "",
                "lat": loc.lat if loc else 0.0,
                "lon": loc.lon if loc else 0.0,
                "batch_id": st.batch_id,
                "batch_code": bat.code if bat else None,
                "crop_name": bat.crop.name if bat else None,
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
    return {
        "id": plan.id,
        "strategy": plan.strategy,
        "version": plan.version,
        "is_baseline": plan.is_baseline,
        "approval_status": plan.approval_status,
        "parent_plan_id": plan.parent_plan_id,
        "scenario_seed": plan.scenario_seed,
        "weather_mode": plan.weather_mode,
        "sim_time_min": plan.sim_time_min,
        "solver_used": plan.solver_used,
        "total_distance_km": plan.total_distance_km,
        "total_spoiled_kg": plan.total_spoiled_kg,
        "total_loss_inr": plan.total_loss_inr,
        "total_recovered_inr": plan.total_recovered_inr,
        "avg_harvest_to_delivery_min": plan.avg_harvest_to_delivery_min,
        "high_risk_harvest_to_delivery_min": plan.high_risk_harvest_to_delivery_min,
        "safe_delivery_pct": plan.safe_delivery_pct,
        "priority_gain_inr": plan.priority_gain_inr,
        "rescue_gain_inr": plan.rescue_gain_inr,
        "computation_ms": plan.computation_ms,
        "cold_store_used_kg": summary.get("cold_store_used_kg", 0.0),
        "cold_store_capacity_kg": summary.get("cold_store_capacity_kg", 0.0),
        "cold_store_batches": summary.get("cold_store_batches", []),
        "secondary_rescued_batches": summary.get("secondary_rescued_batches", []),
        "later_trip_batches": summary.get("later_trip_batches", []),
        "total_gross_value_inr": summary.get("total_gross_value_inr", 0.0),
        "vehicle_trip_loads": summary.get("vehicle_trip_loads", []),
        "outcomes": summary.get("outcomes", []),
        "decision_log": summary.get("decision_log", []),
        "stops": stops_out,
        "created_at": plan.created_at.isoformat() if plan.created_at else None,
    }


class SimulationManager:
    """Maintains live demo simulation state backed by SQLite/PostgreSQL."""

    def __init__(self) -> None:
        self._init_lock = threading.Lock()
        self.seed: int = settings.default_seed
        self.weather_mode: str = settings.default_weather_mode
        self.sim_time_min: float = 0.0
        self.plan_version: int = 1
        self.cold_room_failed: bool = False
        self.ambient_spike_delta_c: float = 0.0
        self.truck2_delay_min: float = 0.0
        self.no_sensor_mode: bool = False
        self.last_temp_log_min: float = -10.0

    def ensure_initialized(self, db: Session) -> None:
        if db.query(Batch).count() > 0 and db.query(Plan).count() > 0:
            return
        with self._init_lock:
            if db.query(Batch).count() == 0 or db.query(Plan).count() == 0:
                self.reset(db, seed=self.seed, weather_mode=self.weather_mode)

    def reset(self, db: Session, seed: int | None = None, weather_mode: str | None = None) -> dict:
        self.seed = seed if seed is not None else settings.default_seed
        self.weather_mode = weather_mode if weather_mode is not None else settings.default_weather_mode
        self.sim_time_min = 0.0
        self.plan_version = 1
        self.cold_room_failed = False
        self.ambient_spike_delta_c = 0.0
        self.truck2_delay_min = 0.0
        self.no_sensor_mode = False
        self.last_temp_log_min = 0.0

        info = reset_and_seed_db(db, seed=self.seed, weather_mode=self.weather_mode, clear_benchmarks=False)
        ctx = build_context_from_db(db, seed=self.seed, weather_mode=self.weather_mode)
        comp = compare_all_strategies(ctx, use_ortools=True)
        attr = comp["attribution"]

        for strat in ("fifo", "fefo", "freshroute_priority", "freshroute"):
            _persist_plan(
                db=db,
                pr=comp[strat],
                version=1,
                is_baseline=True,
                priority_gain_inr=attr["priority_gain_inr"] if strat == "freshroute" else 0.0,
                rescue_gain_inr=attr["rescue_gain_inr"] if strat == "freshroute" else 0.0,
            )

        # Assign initial batch destination pointers from FreshRoute v1
        fr = comp["freshroute"]
        batches_by_id = {b.id: b for b in db.query(Batch).all()}
        for o in fr.outcomes:
            b = batches_by_id.get(o.batch_id)
            if b:
                b.assigned_destination_id = o.destination_id
                b.assigned_vehicle_id = o.vehicle_id
        db.commit()

        logger.info("Simulation reset complete: seed=%s weather=%s version=1", self.seed, self.weather_mode)
        return info

    def _get_latest_plan(
        self,
        db: Session,
        strategy: str,
        baseline_only: bool = False,
        approval_status: str | None = "applied",
    ) -> Plan | None:
        q = db.query(Plan).filter(Plan.strategy == strategy)
        if baseline_only:
            q = q.filter(Plan.is_baseline.is_(True))
        if approval_status is not None:
            q = q.filter(Plan.approval_status == approval_status)
        return q.order_by(Plan.version.desc(), Plan.id.desc()).first()

    def tick(self, db: Session, delta_minutes: float) -> dict:
        self.ensure_initialized(db)
        if delta_minutes <= 0:
            return self.get_state(db)

        old_t = self.sim_time_min
        new_t = min(old_t + delta_minutes, 16 * 60.0)
        self.sim_time_min = new_t
        amb = ambient_temp_c(new_t, self.weather_mode) + self.ambient_spike_delta_c

        active_plan = self._get_latest_plan(db, "freshroute")
        locs_by_id = {l.id: l for l in db.query(Location).all()}
        vehs_by_id = {v.id: v for v in db.query(Vehicle).all()}
        batches_by_id = {b.id: b for b in db.query(Batch).all()}
        mandi = next((l for l in locs_by_id.values() if l.code == "mandi_choithram"), None)

        # Advance vehicle positions and stop completions along FreshRoute plan
        if active_plan:
            stops_by_veh: dict[int, list[PlanStop]] = {}
            for st in active_plan.stops:
                stops_by_veh.setdefault(st.vehicle_id, []).append(st)

            for vid, vstops in stops_by_veh.items():
                veh = vehs_by_id.get(vid)
                if not veh:
                    continue
                vstops.sort(key=lambda s: s.stop_seq)
                # Mark completed stops
                for st in vstops:
                    arr_t = st.actual_arrival_min if st.actual_arrival_min is not None else st.eta_min
                    if arr_t <= new_t and not st.is_completed:
                        st.is_completed = True
                        if st.batch_id and st.batch_id in batches_by_id:
                            bat = batches_by_id[st.batch_id]
                            if st.action == "pickup":
                                bat.status = "loaded"
                                bat.assigned_vehicle_id = vid
                            elif st.action.startswith("dropoff"):
                                bat.delivered_at_min = arr_t
                                bat.loss_pct = st.loss_pct
                                bat.recovered_inr = st.recovered_inr
                                if st.action == "dropoff_cold_store":
                                    bat.status = "cold_stored"
                                elif st.action == "dropoff_secondary":
                                    bat.status = "rescued"
                                else:
                                    bat.status = "delivered"
                                if st.actual_remaining_pct is not None:
                                    bat.current_life_used = max(0.0, 1.0 - st.actual_remaining_pct / 100.0)

                # Interpolate live lat/lon between last completed stop and next pending stop
                completed = [s for s in vstops if s.is_completed]
                pending = [s for s in vstops if not s.is_completed]
                if completed and pending:
                    prev_s = completed[-1]
                    next_s = pending[0]
                    p_loc = locs_by_id.get(prev_s.location_id)
                    n_loc = locs_by_id.get(next_s.location_id)
                    t0 = prev_s.actual_arrival_min if prev_s.actual_arrival_min is not None else prev_s.eta_min
                    t1 = next_s.actual_arrival_min if next_s.actual_arrival_min is not None else next_s.eta_min
                    if p_loc and n_loc:
                        frac = 0.0 if t1 <= t0 else max(0.0, min(1.0, (new_t - t0) / (t1 - t0)))
                        veh.current_lat = p_loc.lat + (n_loc.lat - p_loc.lat) * frac
                        veh.current_lon = p_loc.lon + (n_loc.lon - p_loc.lon) * frac
                    veh.status = "delayed" if veh.delay_minutes > 0 else "en_route"
                elif pending and mandi:
                    next_s = pending[0]
                    n_loc = locs_by_id.get(next_s.location_id)
                    t0 = max(0.0, veh.delay_minutes)
                    t1 = next_s.actual_arrival_min if next_s.actual_arrival_min is not None else next_s.eta_min
                    if n_loc:
                        frac = 0.0 if t1 <= t0 else max(0.0, min(1.0, (new_t - t0) / (t1 - t0)))
                        veh.current_lat = mandi.lat + (n_loc.lat - mandi.lat) * frac
                        veh.current_lon = mandi.lon + (n_loc.lon - mandi.lon) * frac
                    veh.status = "delayed" if (veh.delay_minutes > 0 and new_t < t0 + 15) else "en_route"
                elif completed and not pending:
                    last_loc = locs_by_id.get(completed[-1].location_id) or mandi
                    if last_loc:
                        veh.current_lat = last_loc.lat
                        veh.current_lon = last_loc.lon
                    veh.status = "idle"

                veh.active_temp_c = round(
                    vehicle_temp_c(
                        veh.vehicle_type,
                        veh.target_temp_c,
                        amb,
                        self.ambient_spike_delta_c if veh.vehicle_type == "open" else self.ambient_spike_delta_c * 0.25,
                    ),
                    1,
                )

        # Advance shelf-life for batches still waiting or loaded or cold-stored
        cold_loc = next((l for l in locs_by_id.values() if l.code == "cold_rau"), None)
        cold_temp_now = (amb - 4.0) if self.cold_room_failed else (cold_loc.cold_temp_c if cold_loc and cold_loc.cold_temp_c is not None else 3.5)
        step_min = new_t - old_t
        for bat in batches_by_id.values():
            cparams = _crop_to_params(bat.crop)
            if bat.status == "waiting":
                bat.current_temp_c = round(amb - 2.0, 1)
                bat.current_life_used = round(
                    integrate_constant_temp(cparams, bat.current_life_used, step_min, bat.current_temp_c), 5
                )
            elif bat.status == "loaded" and bat.assigned_vehicle_id in vehs_by_id:
                veh = vehs_by_id[bat.assigned_vehicle_id]
                bat.current_temp_c = round(veh.active_temp_c if veh.active_temp_c is not None else amb, 1)
                bat.current_life_used = round(
                    integrate_constant_temp(cparams, bat.current_life_used, step_min, bat.current_temp_c), 5
                )
            elif bat.status == "cold_stored":
                bat.current_temp_c = round(cold_temp_now, 1)
                bat.current_life_used = round(
                    integrate_constant_temp(cparams, bat.current_life_used, step_min, bat.current_temp_c), 5
                )

        # Record temperature log periodically (every 10 sim minutes)
        if new_t - self.last_temp_log_min >= 10.0:
            self.last_temp_log_min = new_t
            if cold_loc:
                db.add(
                    TemperatureReading(
                        location_id=cold_loc.id,
                        sim_time_min=round(new_t, 1),
                        forecast_temp_c=round(cold_loc.cold_temp_c or 3.5, 1),
                        actual_temp_c=round(cold_temp_now, 1),
                        source="spike_event" if self.cold_room_failed else "cold_store",
                    )
                )
            for veh in vehs_by_id.values():
                t_val = veh.active_temp_c if veh.active_temp_c is not None else amb
                db.add(
                    TemperatureReading(
                        vehicle_id=veh.id,
                        sim_time_min=round(new_t, 1),
                        forecast_temp_c=round(t_val - (self.ambient_spike_delta_c if veh.vehicle_type == "open" else 0.0), 1),
                        actual_temp_c=round(t_val, 1),
                        source="spike_event" if self.ambient_spike_delta_c > 0 else "sensor_sim",
                    )
                )

        db.commit()
        return self.get_state(db)

    def replan_fair(
        self,
        db: Session,
        trigger_reason: str,
        auto_apply: bool = False,
        time_limit_seconds: int | None = None,
    ) -> dict:
        """Re-plan ALL strategies fairly at current sim_time_min.

        By default creates a PROPOSED plan (`approval_status='proposed'`) and does NOT
        overwrite the currently applied plan until the user explicitly approves it.
        Completed stops remain fixed; loaded produce stays on its assigned truck.
        """
        self.ensure_initialized(db)
        next_version = (
            (db.query(Plan).order_by(Plan.version.desc()).first().version if db.query(Plan).count() else 0)
            + 1
        )
        status_label = "applied" if auto_apply else "proposed"

        # Supersede any older pending proposal so only one proposal awaits approval at a time
        if not auto_apply:
            db.query(Plan).filter(Plan.approval_status == "proposed").update({"approval_status": "rejected"})
            db.flush()

        prev_fr = self._get_latest_plan(db, "freshroute", approval_status="applied")
        locs_by_id = {l.id: l for l in db.query(Location).all()}
        vehs_by_id = {v.id: v for v in db.query(Vehicle).all()}
        batches_by_id = {b.id: b for b in db.query(Batch).all()}

        fixed_stops: list[PlannedStop] = []
        fixed_outcomes: list[BatchOutcome] = []
        completed_batch_ids: set[int] = set()
        if prev_fr:
            prev_summary = json.loads(prev_fr.summary_json or "{}")
            prev_out_map = {o["batch_id"]: o for o in prev_summary.get("outcomes", [])}
            for st in prev_fr.stops:
                if st.is_completed:
                    loc = locs_by_id[st.location_id]
                    veh = vehs_by_id[st.vehicle_id]
                    bat = batches_by_id.get(st.batch_id) if st.batch_id else None
                    fixed_stops.append(
                        PlannedStop(
                            vehicle_id=st.vehicle_id,
                            vehicle_code=veh.code,
                            trip_index=st.trip_index,
                            stop_seq=st.stop_seq,
                            location_id=st.location_id,
                            location_code=loc.code,
                            location_name=loc.name,
                            batch_id=st.batch_id,
                            batch_code=bat.code if bat else None,
                            action=st.action,
                            eta_min=st.eta_min,
                            actual_arrival_min=st.actual_arrival_min or st.eta_min,
                            load_after_kg=st.load_after_kg,
                            is_completed=True,
                            decision_reason=st.decision_reason,
                            predicted_remaining_pct=st.predicted_remaining_pct,
                            actual_remaining_pct=st.actual_remaining_pct,
                            loss_pct=st.loss_pct,
                            spoiled_kg=st.spoiled_kg,
                            loss_inr=st.loss_inr,
                            recovered_inr=st.recovered_inr,
                        )
                    )
                    if st.batch_id and st.action.startswith("dropoff") and st.batch_id in prev_out_map:
                        fixed_outcomes.append(BatchOutcome(**prev_out_map[st.batch_id]))
                        completed_batch_ids.add(st.batch_id)

        base_ctx = build_context_from_db(
            db,
            seed=self.seed,
            weather_mode=self.weather_mode,
            sim_time_min=self.sim_time_min,
            cold_room_failed=self.cold_room_failed,
            ambient_spike_delta_c=self.ambient_spike_delta_c,
            truck2_delay_min=0.0,
        )

        remaining_batches: list[BatchData] = []
        for b in base_ctx.batches:
            if b.id in completed_batch_ids:
                continue
            orm_b = batches_by_id[b.id]
            locked_v = orm_b.assigned_vehicle_id if orm_b.status == "loaded" else None
            remaining_batches.append(
                BatchData(
                    id=b.id,
                    code=b.code,
                    crop=b.crop,
                    origin_id=b.origin_id,
                    harvest_time_min=b.harvest_time_min,
                    weight_kg=b.weight_kg,
                    life_used_at_plan=b.life_used_at_plan,
                    is_high_risk=b.is_high_risk,
                    current_temp_c=b.current_temp_c,
                    locked_vehicle_id=locked_v,
                )
            )

        replan_ctx = ScenarioContext(
            seed=self.seed,
            weather_mode=self.weather_mode,
            sim_time_min=self.sim_time_min,
            locations=base_ctx.locations,
            locations_by_code=base_ctx.locations_by_code,
            vehicles=base_ctx.vehicles,
            batches=remaining_batches,
            cold_room_failed=self.cold_room_failed,
            ambient_spike_delta_c=self.ambient_spike_delta_c,
            fixed_completed_stops=fixed_stops,
            fixed_completed_outcomes=fixed_outcomes,
            safe_remaining_life_pct=settings.safe_remaining_life_pct,
            no_sensor_mode=self.no_sensor_mode,
        )

        # Temporarily tighten OR-Tools cap when invoked by CrewAI agents (2 s limit)
        old_limit = settings.ortools_time_limit_seconds
        if time_limit_seconds is not None:
            object.__setattr__(settings, "ortools_time_limit_seconds", max(1, time_limit_seconds))
        try:
            comp = compare_all_strategies(replan_ctx, use_ortools=True)
        finally:
            if time_limit_seconds is not None:
                object.__setattr__(settings, "ortools_time_limit_seconds", old_limit)

        attr = comp["attribution"]
        for strat in ("fifo", "fefo", "freshroute_priority", "freshroute"):
            parent = self._get_latest_plan(db, strat, approval_status="applied")
            _persist_plan(
                db=db,
                pr=comp[strat],
                version=next_version,
                is_baseline=False,
                approval_status=status_label,
                parent_plan_id=parent.id if parent else None,
                priority_gain_inr=attr["priority_gain_inr"] if strat == "freshroute" else 0.0,
                rescue_gain_inr=attr["rescue_gain_inr"] if strat == "freshroute" else 0.0,
            )

        if auto_apply:
            self.plan_version = next_version
            fr = comp["freshroute"]
            for o in fr.outcomes:
                b = batches_by_id.get(o.batch_id)
                if b and b.status == "waiting":
                    b.assigned_destination_id = o.destination_id
                    b.assigned_vehicle_id = o.vehicle_id

        fr_new = comp["freshroute"]
        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="replan" if auto_apply else "proposal",
                title=(
                    f"{'Applied' if auto_apply else 'Proposed'} plan v{next_version}: {trigger_reason}"
                ),
                description=(
                    f"All 3 strategies updated simultaneously at t={self.sim_time_min:.0f} min. "
                    f"Kept {len(fixed_stops)} completed stops fixed. "
                    f"FreshRoute loss: ₹{fr_new.total_loss_inr:,.0f} vs FIFO ₹{comp['fifo'].total_loss_inr:,.0f} "
                    f"(saves ₹{attr['total_gain_vs_fifo_inr']:,.0f})."
                    + ("" if auto_apply else " Awaiting dispatcher approval before applying.")
                ),
                severity="info",
            )
        )
        db.commit()
        return self.get_state(db)

    def approve_proposed_plan(
        self,
        db: Session,
        plan_id: int | None = None,
        proposed_plan: dict | None = None,
    ) -> dict:
        """Promote the latest proposed plan (and its fair FIFO/FEFO companions) to applied."""
        self.ensure_initialized(db)
        target = None
        if plan_id is not None:
            target = db.query(Plan).filter(Plan.id == plan_id, Plan.approval_status == "proposed").first()
        if not target:
            target = self._get_latest_plan(db, "freshroute", approval_status="proposed")

        if not target and proposed_plan:
            # Stateless/multi-instance serverless fallback: materialize the submitted proposal as applied.
            target = self._materialize_external_plan(db, proposed_plan, approval_status="applied")

        if not target:
            raise ValueError("No proposed plan awaiting approval.")

        ver = target.version
        # Promote all 4 strategy plans sharing this proposal version together (fair testing!)
        db.query(Plan).filter(Plan.version == ver, Plan.approval_status == "proposed").update(
            {"approval_status": "applied"}
        )
        self.plan_version = max(self.plan_version, ver)

        # Update waiting batch assignments from newly applied FreshRoute plan
        summary = json.loads(target.summary_json or "{}")
        batches_by_id = {b.id: b for b in db.query(Batch).all()}
        batches_by_code = {b.code: b for b in batches_by_id.values()}
        locs_by_code = {l.code: l for l in db.query(Location).all()}
        vehs_by_code = {v.code: v for v in db.query(Vehicle).all()}
        for o in summary.get("outcomes", []):
            b = batches_by_id.get(o.get("batch_id")) or batches_by_code.get(o.get("batch_code"))
            if b and b.status == "waiting":
                dest_id = o.get("destination_id") or (
                    locs_by_code[o["destination_code"]].id if o.get("destination_code") in locs_by_code else None
                )
                veh_id = o.get("vehicle_id") or (
                    vehs_by_code[o["vehicle_code"]].id if o.get("vehicle_code") in vehs_by_code else None
                )
                if dest_id is not None:
                    b.assigned_destination_id = dest_id
                if veh_id is not None:
                    b.assigned_vehicle_id = veh_id

        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="plan_approved",
                title=f"Plan v{ver} approved & applied",
                description=(
                    f"Dispatcher approved FreshRoute v{ver} "
                    f"(expected loss ₹{target.total_loss_inr:,.0f}, {target.safe_delivery_pct:.1f}% safe)."
                ),
                severity="info",
            )
        )
        db.commit()
        return self.get_state(db)

    def _materialize_external_plan(self, db: Session, data: dict, approval_status: str = "applied") -> Plan:
        """Persist a serialized plan snapshot sent by the UI when a serverless instance lacks /tmp state."""
        vehs_by_code = {v.code: v for v in db.query(Vehicle).all()}
        locs_by_code = {l.code: l for l in db.query(Location).all()}
        batches_by_code = {b.code: b for b in db.query(Batch).all()}

        max_ver = db.query(Plan.version).order_by(Plan.version.desc()).first()
        ver = max(int(data.get("version") or 1), ((max_ver[0] if max_ver else 0) + 1))
        summary = {
            "outcomes": data.get("outcomes", []),
            "decision_log": data.get("decision_log", []),
            "vehicle_trip_loads": data.get("vehicle_trip_loads", []),
            "cold_store_batches": data.get("cold_store_batches", []),
            "rejected_cold_store": data.get("rejected_cold_store", []),
            "unassigned_batches": data.get("unassigned_batches", []),
            "in_transit_preserved": data.get("in_transit_preserved", []),
        }
        plan_row = Plan(
            strategy=data.get("strategy") or "freshroute",
            version=ver,
            is_baseline=False,
            approval_status=approval_status,
            scenario_seed=int(data.get("scenario_seed") or self.seed),
            weather_mode=data.get("weather_mode") or self.weather_mode,
            sim_time_min=float(data.get("sim_time_min") or self.sim_time_min),
            solver_used=data.get("solver_used") or "ortools",
            total_distance_km=float(data.get("total_distance_km") or 0.0),
            total_spoiled_kg=float(data.get("total_spoiled_kg") or 0.0),
            total_loss_inr=float(data.get("total_loss_inr") or 0.0),
            total_recovered_inr=float(data.get("total_recovered_inr") or 0.0),
            avg_harvest_to_delivery_min=float(data.get("avg_harvest_to_delivery_min") or 0.0),
            high_risk_harvest_to_delivery_min=float(data.get("high_risk_harvest_to_delivery_min") or 0.0),
            safe_delivery_pct=float(data.get("safe_delivery_pct") or 0.0),
            priority_gain_inr=float(data.get("priority_gain_inr") or 0.0),
            rescue_gain_inr=float(data.get("rescue_gain_inr") or 0.0),
            computation_ms=float(data.get("computation_ms") or 0.0),
            summary_json=json.dumps(summary),
        )
        db.add(plan_row)
        db.flush()

        for s in data.get("stops", []):
            veh = vehs_by_code.get(s.get("vehicle_code"))
            loc = locs_by_code.get(s.get("location_code"))
            if not veh or not loc:
                continue
            batch = batches_by_code.get(s.get("batch_code")) if s.get("batch_code") else None
            db.add(
                PlanStop(
                    plan_id=plan_row.id,
                    vehicle_id=veh.id,
                    trip_index=int(s.get("trip_index") or 0),
                    stop_seq=int(s.get("stop_seq") or 0),
                    location_id=loc.id,
                    batch_id=batch.id if batch else None,
                    action=s.get("action") or "pickup",
                    eta_min=float(s.get("eta_min") or 0.0),
                    actual_arrival_min=s.get("actual_arrival_min"),
                    load_after_kg=float(s.get("load_after_kg") or 0.0),
                    is_completed=bool(s.get("is_completed", False)),
                    decision_reason=s.get("decision_reason") or "",
                    predicted_remaining_pct=s.get("predicted_remaining_pct"),
                    actual_remaining_pct=s.get("actual_remaining_pct"),
                    loss_pct=s.get("loss_pct"),
                    spoiled_kg=s.get("spoiled_kg"),
                    loss_inr=s.get("loss_inr"),
                    recovered_inr=s.get("recovered_inr"),
                )
            )
        db.flush()
        return plan_row

    def reject_proposed_plan(self, db: Session, plan_id: int | None = None) -> dict:
        self.ensure_initialized(db)
        count = 0
        if plan_id is not None:
            count = db.query(Plan).filter(Plan.id == plan_id, Plan.approval_status == "proposed").update(
                {"approval_status": "rejected"}
            )
        if count == 0:
            count = db.query(Plan).filter(Plan.approval_status == "proposed").update(
                {"approval_status": "rejected"}
            )
        if count == 0:
            # Stateless/multi-instance serverless: already absent on this container — succeed gracefully.
            return self.get_state(db)
        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="plan_rejected",
                title="Proposed plan rejected",
                description="Dispatcher rejected the proposed re-plan; keeping previous active schedule.",
                severity="warning",
            )
        )
        db.commit()
        return self.get_state(db)

    def delay_vehicle(self, db: Session, vehicle_code: str = "TRK-2", delay_min: float = 65.0) -> dict:
        self.ensure_initialized(db)
        veh = db.query(Vehicle).filter(Vehicle.code == vehicle_code).first()
        if not veh:
            raise ValueError(f"Vehicle {vehicle_code} not found")
        veh.delay_minutes += delay_min
        veh.status = "delayed"
        if veh.code == "TRK-2":
            self.truck2_delay_min = veh.delay_minutes
        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="delay",
                title=f"{veh.name} delayed +{delay_min:.0f} min",
                description=(
                    f"{veh.code} reported delay on corridor (total delay {veh.delay_minutes:.0f} min). "
                    f"All strategies alerted simultaneously; new plan proposed for approval."
                ),
                target_vehicle_id=veh.id,
                severity="critical",
            )
        )
        db.commit()
        return self.replan_fair(db, f"{veh.name} delayed +{delay_min:.0f} min", auto_apply=False)

    def breakdown_vehicle(self, db: Session, vehicle_code: str = "TRK-2") -> dict:
        self.ensure_initialized(db)
        veh = db.query(Vehicle).filter(Vehicle.code == vehicle_code).first()
        if not veh:
            raise ValueError(f"Vehicle {vehicle_code} not found")
        veh.status = "breakdown"
        veh.delay_minutes += 240.0
        if veh.code == "TRK-2":
            self.truck2_delay_min = veh.delay_minutes
        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="breakdown",
                title=f"{veh.name} breakdown!",
                description=(
                    f"{veh.code} is immobilized. FreshRoute proposes reallocating remaining batches "
                    f"to active vehicles for approval."
                ),
                target_vehicle_id=veh.id,
                severity="critical",
            )
        )
        db.commit()
        return self.replan_fair(db, f"{veh.name} breakdown", auto_apply=False)

    def trigger_delay_truck2(self, db: Session, delay_min: float = 65.0) -> dict:
        return self.delay_vehicle(db, vehicle_code="TRK-2", delay_min=delay_min)

    def trigger_temp_spike(self, db: Session, delta_c: float = 7.0) -> dict:
        self.ensure_initialized(db)
        self.ambient_spike_delta_c += delta_c
        amb_now = ambient_temp_c(self.sim_time_min, self.weather_mode) + self.ambient_spike_delta_c
        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="temp_spike",
                title=f"Temperature spike +{delta_c:.0f}°C",
                description=(
                    f"Heatwave surge pushed ambient temperature to {amb_now:.1f}°C "
                    f"(+{self.ambient_spike_delta_c:.0f}°C above forecast). Q10 decay accelerated; new plan proposed."
                ),
                severity="warning",
            )
        )
        db.commit()
        return self.replan_fair(db, f"Ambient temperature spike +{delta_c:.0f}°C", auto_apply=False)

    def trigger_cold_room_failure(self, db: Session) -> dict:
        self.ensure_initialized(db)
        self.cold_room_failed = True
        cold = db.query(Location).filter(Location.code == "cold_rau").first()
        amb_now = ambient_temp_c(self.sim_time_min, self.weather_mode) + self.ambient_spike_delta_c
        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="cold_room_failure",
                title="Rau Cold Store failure!",
                description=(
                    f"Compressor outage at Rau Cold Store — chamber rising toward {amb_now - 4.0:.1f}°C. "
                    f"New plan proposed blocking cold-store diversions."
                ),
                target_location_id=cold.id if cold else None,
                severity="critical",
            )
        )
        db.commit()
        return self.replan_fair(db, "Rau Cold Store failure", auto_apply=False)

    def apply_judge_scenario(
        self,
        db: Session,
        vehicle_code: str = "TRK-2",
        delay_min: float = 90.0,
        target_ambient_c: float = 42.0,
    ) -> dict:
        """Judge Mode: apply custom truck, delay, and ambient temperature, then re-plan live."""
        self.ensure_initialized(db)
        veh = db.query(Vehicle).filter(Vehicle.code == vehicle_code).first()
        if not veh:
            raise ValueError(f"Vehicle {vehicle_code} not found")
        veh.delay_minutes = round(delay_min, 1)
        veh.status = "delayed" if delay_min > 0 else "idle"
        if veh.code == "TRK-2":
            self.truck2_delay_min = veh.delay_minutes

        base_amb = ambient_temp_c(self.sim_time_min, self.weather_mode)
        self.ambient_spike_delta_c = round(target_ambient_c - base_amb, 1)

        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="judge_mode",
                title=f"Judge scenario: {veh.code} +{delay_min:.0f}m @ {target_ambient_c:.1f}°C",
                description=(
                    f"Custom scenario applied: {veh.name} delayed {delay_min:.0f} min, "
                    f"ambient set to {target_ambient_c:.1f}°C (delta {self.ambient_spike_delta_c:+.1f}°C). "
                    f"Re-planned all strategies fairly for approval."
                ),
                target_vehicle_id=veh.id,
                severity="warning",
            )
        )
        db.commit()
        return self.replan_fair(
            db,
            f"Judge mode ({veh.code} +{delay_min:.0f}m, {target_ambient_c:.1f}°C)",
            auto_apply=False,
        )

    def set_no_sensor_mode(self, db: Session, enabled: bool) -> dict:
        """Toggle No-Sensor Mode (estimates temperature from bundled weather profile & plans for worst case)."""
        self.ensure_initialized(db)
        self.no_sensor_mode = bool(enabled)
        best_t, exp_t, worst_t = weather_profile_band(self.sim_time_min, self.weather_mode)
        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="no_sensor_mode",
                title=f"No-Sensor Mode {'ENABLED' if enabled else 'DISABLED'}",
                description=(
                    f"Using bundled {self.weather_mode} weather profile ({best_t:.0f}–{worst_t:.0f}°C, nominal {exp_t:.0f}°C). "
                    f"Planner plans conservatively on worst case ({worst_t:.0f}°C)."
                    if enabled
                    else "Switched back to live sensor temperature estimates."
                ),
                severity="warning" if enabled else "info",
            )
        )
        db.commit()
        return self.replan_fair(
            db,
            f"No-Sensor Mode {'ON (worst-case weather)' if enabled else 'OFF'}",
            auto_apply=False,
        )

    def get_state(self, db: Session) -> dict:
        self.ensure_initialized(db)
        best_amb, _exp_amb, worst_amb = weather_profile_band(self.sim_time_min, self.weather_mode)
        amb_now = ambient_temp_c(self.sim_time_min, self.weather_mode) + self.ambient_spike_delta_c
        locs = db.query(Location).all()
        locs_by_id = {l.id: l for l in locs}
        vehs = db.query(Vehicle).order_by(Vehicle.code).all()
        vehs_by_id = {v.id: v for v in vehs}
        batches = db.query(Batch).all()
        batches_by_id = {b.id: b for b in batches}

        # Build lightweight context for computing Last Safe Action deadlines
        lsa_ctx = build_context_from_db(
            db,
            seed=self.seed,
            weather_mode=self.weather_mode,
            sim_time_min=self.sim_time_min,
            cold_room_failed=self.cold_room_failed,
            ambient_spike_delta_c=self.ambient_spike_delta_c,
        )
        lsa_batch_map = {bd.id: bd for bd in lsa_ctx.batches}

        # Risk-ranked batches with live countdowns + Last Safe Action deadlines
        batch_cards = []
        for b in batches:
            cparams = _crop_to_params(b.crop)
            rem_h = remaining_hours(cparams, b.current_life_used, b.current_temp_c)
            rem_h_best = remaining_hours(cparams, b.current_life_used, max(0.0, best_amb + self.ambient_spike_delta_c))
            rem_h_worst = remaining_hours(cparams, b.current_life_used, worst_amb + self.ambient_spike_delta_c)
            rem_p = remaining_pct(b.current_life_used)
            tier_col, tier_lbl = risk_tier(b.current_life_used, rem_h_worst if self.no_sensor_mode else rem_h)
            urg = urgency_score(cparams, b.weight_kg, b.current_life_used, amb_now)
            dest = locs_by_id.get(b.assigned_destination_id) if b.assigned_destination_id else None
            veh = vehs_by_id.get(b.assigned_vehicle_id) if b.assigned_vehicle_id else None
            lsa = (
                compute_last_safe_action(lsa_batch_map[b.id], lsa_ctx, step_min=20, max_lookahead_min=480)
                if b.status == "waiting" and b.id in lsa_batch_map
                else None
            )
            batch_cards.append(
                {
                    "id": b.id,
                    "code": b.code,
                    "crop_name": b.crop.name,
                    "crop_code": b.crop.code,
                    "origin_name": b.origin_location.name,
                    "origin_code": b.origin_location.code,
                    "weight_kg": b.weight_kg,
                    "value_inr": round(b.weight_kg * b.crop.price_per_kg_inr, 0),
                    "price_per_kg_inr": b.crop.price_per_kg_inr,
                    "harvest_age_hours": round((self.sim_time_min - b.harvest_time_min) / 60.0, 1),
                    "current_temp_c": round(b.current_temp_c, 1),
                    "life_used": round(b.current_life_used, 4),
                    "remaining_pct": rem_p,
                    "remaining_hours": round(rem_h, 2),
                    "remaining_hours_best": round(rem_h_best, 2),
                    "remaining_hours_worst": round(rem_h_worst, 2),
                    "urgency_score": round(urg, 1),
                    "risk_color": tier_col,
                    "risk_label": tier_lbl,
                    "status": b.status,
                    "is_high_risk": b.is_high_risk,
                    "assigned_vehicle_code": veh.code if veh else None,
                    "assigned_destination_name": dest.name if dest else None,
                    "chilling_limit_c": b.crop.chilling_limit_c,
                    "ethylene_producer": b.crop.ethylene_producer,
                    "ethylene_sensitive": b.crop.ethylene_sensitive,
                    "farmer_name": b.farmer_name,
                    "farmer_phone": b.farmer_phone,
                    "loss_pct": b.loss_pct,
                    "recovered_inr": b.recovered_inr,
                    "last_safe_action": lsa,
                }
            )
        batch_cards.sort(key=lambda x: (-x["urgency_score"], x["remaining_hours"]))

        active_fr = self._get_latest_plan(db, "freshroute", approval_status="applied")
        proposed_fr = self._get_latest_plan(db, "freshroute", approval_status="proposed")
        active_fifo = self._get_latest_plan(db, "fifo", approval_status="applied")
        active_fefo = self._get_latest_plan(db, "fefo", approval_status="applied")
        active_fr_p = self._get_latest_plan(db, "freshroute_priority", approval_status="applied")

        fr_ser = _serialize_plan_row(active_fr, locs_by_id, vehs_by_id, batches_by_id)
        prop_ser = _serialize_plan_row(proposed_fr, locs_by_id, vehs_by_id, batches_by_id)
        events = [
            {
                "id": e.id,
                "sim_time_min": e.sim_time_min,
                "event_type": e.event_type,
                "title": e.title,
                "description": e.description,
                "severity": e.severity,
            }
            for e in db.query(Event).order_by(Event.id.desc()).limit(25).all()
        ]
        temps = [
            {
                "sim_time_min": t.sim_time_min,
                "forecast_temp_c": t.forecast_temp_c,
                "actual_temp_c": t.actual_temp_c,
                "source": t.source,
                "vehicle_code": vehs_by_id[t.vehicle_id].code if t.vehicle_id in vehs_by_id else None,
                "location_name": locs_by_id[t.location_id].name if t.location_id in locs_by_id else None,
            }
            for t in db.query(TemperatureReading).order_by(TemperatureReading.id.desc()).limit(60).all()
        ]
        temps.reverse()

        cold_loc = next((l for l in locs if l.code == "cold_rau"), None)
        cold_temp_now = (amb_now - 4.0) if self.cold_room_failed else (cold_loc.cold_temp_c if cold_loc and cold_loc.cold_temp_c is not None else 3.5)

        return {
            "seed": self.seed,
            "weather_mode": self.weather_mode,
            "sim_time_min": round(self.sim_time_min, 1),
            "clock_label": f"{int((6 + self.sim_time_min // 60) % 24):02d}:{int(self.sim_time_min % 60):02d}",
            "plan_version": self.plan_version,
            "ambient_temp_c": round(amb_now, 1),
            "ambient_spike_delta_c": self.ambient_spike_delta_c,
            "no_sensor_mode": self.no_sensor_mode,
            "weather_band": {
                "best_c": round(best_amb + self.ambient_spike_delta_c, 1),
                "expected_c": round(amb_now, 1),
                "worst_c": round(worst_amb + self.ambient_spike_delta_c, 1),
            },
            "cold_room_failed": self.cold_room_failed,
            "cold_room_temp_c": round(cold_temp_now, 1),
            "truck2_delay_min": self.truck2_delay_min,
            "locations": [
                {
                    "id": l.id,
                    "code": l.code,
                    "name": l.name,
                    "location_type": l.location_type,
                    "lat": l.lat,
                    "lon": l.lon,
                    "cold_capacity_kg": l.cold_capacity_kg,
                    "cold_temp_c": round(cold_temp_now, 1) if l.location_type == "cold_store" else l.cold_temp_c,
                    "price_multiplier": l.price_multiplier,
                    "notes": l.notes,
                }
                for l in locs
            ],
            "vehicles": [
                {
                    "id": v.id,
                    "code": v.code,
                    "name": v.name,
                    "vehicle_type": v.vehicle_type,
                    "capacity_kg": v.capacity_kg,
                    "target_temp_c": v.target_temp_c,
                    "avg_speed_kmh": v.avg_speed_kmh,
                    "current_lat": round(v.current_lat, 5),
                    "current_lon": round(v.current_lon, 5),
                    "status": v.status,
                    "delay_minutes": v.delay_minutes,
                    "active_temp_c": round(v.active_temp_c if v.active_temp_c is not None else amb_now, 1),
                }
                for v in vehs
            ],
            "batches": batch_cards,
            "events": events,
            "temperature_readings": temps,
            "active_plan": fr_ser,
            "proposed_plan": prop_ser,
            "llm_configured": settings.llm_configured,
            "llm_model": settings.llm_model,
            "kpi_summary": {
                "fifo_loss_inr": active_fifo.total_loss_inr if active_fifo else 0.0,
                "fefo_loss_inr": active_fefo.total_loss_inr if active_fefo else 0.0,
                "fr_priority_loss_inr": active_fr_p.total_loss_inr if active_fr_p else 0.0,
                "freshroute_loss_inr": active_fr.total_loss_inr if active_fr else 0.0,
                "saved_vs_fifo_inr": round((active_fifo.total_loss_inr - active_fr.total_loss_inr), 2) if (active_fifo and active_fr) else 0.0,
                "saved_vs_fefo_inr": round((active_fefo.total_loss_inr - active_fr.total_loss_inr), 2) if (active_fefo and active_fr) else 0.0,
                "freshroute_safe_pct": active_fr.safe_delivery_pct if active_fr else 0.0,
                "freshroute_spoiled_kg": active_fr.total_spoiled_kg if active_fr else 0.0,
            },
        }

    def get_plan_view(self, db: Session) -> dict:
        self.ensure_initialized(db)
        locs_by_id = {l.id: l for l in db.query(Location).all()}
        vehs_by_id = {v.id: v for v in db.query(Vehicle).all()}
        batches_by_id = {b.id: b for b in db.query(Batch).all()}
        baseline = self._get_latest_plan(db, "freshroute", baseline_only=True, approval_status="applied")
        current = self._get_latest_plan(db, "freshroute", baseline_only=False, approval_status="applied")
        proposed = self._get_latest_plan(db, "freshroute", baseline_only=False, approval_status="proposed")
        return {
            "baseline": _serialize_plan_row(baseline, locs_by_id, vehs_by_id, batches_by_id),
            "current": _serialize_plan_row(current, locs_by_id, vehs_by_id, batches_by_id),
            "proposed": _serialize_plan_row(proposed, locs_by_id, vehs_by_id, batches_by_id),
            "has_replanned": (current.id != baseline.id) if (current and baseline) else False,
            "has_proposal": proposed is not None,
        }

    def get_warehouses_view(self, db: Session) -> dict:
        """Detailed warehouse / cold-storage view with chilling & ethylene compatibility matrix."""
        self.ensure_initialized(db)
        amb_now = ambient_temp_c(self.sim_time_min, self.weather_mode) + self.ambient_spike_delta_c
        cold_locs = db.query(Location).filter(Location.location_type == "cold_store").all()
        active_fr = self._get_latest_plan(db, "freshroute", approval_status="applied")
        proposed_fr = self._get_latest_plan(db, "freshroute", approval_status="proposed")
        plan_row = proposed_fr or active_fr
        summary = json.loads(plan_row.summary_json or "{}") if plan_row else {}
        stored_codes = set(summary.get("cold_store_batches", []))
        batches = db.query(Batch).order_by(Batch.code).all()

        from app.shelf_life import has_ethylene_conflict

        stored_crops = [_crop_to_params(b.crop) for b in batches if b.code in stored_codes]
        warehouses_out = []
        for loc in cold_locs:
            eff_temp = (amb_now - 4.0) if self.cold_room_failed else (loc.cold_temp_c if loc.cold_temp_c is not None else 3.5)
            used_kg = sum(b.weight_kg for b in batches if b.code in stored_codes)
            compatibility = []
            for b in batches:
                cp = _crop_to_params(b.crop)
                is_stored = b.code in stored_codes
                chill_violation = eff_temp < cp.chilling_limit_c
                eth_conflict = (not is_stored) and any(has_ethylene_conflict(cp, sc) for sc in stored_crops)
                fits_cap = is_stored or (used_kg + b.weight_kg <= loc.cold_capacity_kg + 1e-6)
                if is_stored:
                    status = "stored"
                    reason = f"Assigned to {loc.name} ({eff_temp:.1f}°C)."
                elif self.cold_room_failed:
                    status = "blocked_outage"
                    reason = f"Cold room failed (chamber at {eff_temp:.1f}°C)."
                elif chill_violation:
                    status = "blocked_chilling"
                    reason = f"Chilling injury risk: {cp.name} limit is {cp.chilling_limit_c:.0f}°C > {eff_temp:.1f}°C chamber."
                elif eth_conflict:
                    status = "blocked_ethylene"
                    reason = f"Ethylene conflict with stored produce ({'producer' if cp.ethylene_producer else 'sensitive'})."
                elif not fits_cap:
                    status = "blocked_capacity"
                    reason = f"Exceeds remaining capacity ({loc.cold_capacity_kg - used_kg:.0f} kg free < {b.weight_kg:.0f} kg)."
                else:
                    status = "eligible"
                    reason = f"Safe to store ({eff_temp:.1f}°C ≥ {cp.chilling_limit_c:.0f}°C chilling limit)."
                compatibility.append(
                    {
                        "batch_code": b.code,
                        "crop_name": b.crop.name,
                        "origin_name": b.origin_location.name,
                        "weight_kg": b.weight_kg,
                        "chilling_limit_c": cp.chilling_limit_c,
                        "ethylene_producer": cp.ethylene_producer,
                        "ethylene_sensitive": cp.ethylene_sensitive,
                        "remaining_pct": remaining_pct(b.current_life_used),
                        "status": status,
                        "reason": reason,
                    }
                )
            warehouses_out.append(
                {
                    "id": loc.id,
                    "code": loc.code,
                    "name": loc.name,
                    "lat": loc.lat,
                    "lon": loc.lon,
                    "set_temp_c": loc.cold_temp_c if loc.cold_temp_c is not None else 3.5,
                    "effective_temp_c": round(eff_temp, 1),
                    "capacity_kg": loc.cold_capacity_kg,
                    "used_kg": round(used_kg, 1),
                    "available_kg": round(max(0.0, loc.cold_capacity_kg - used_kg), 1),
                    "utilization_pct": round((used_kg / max(1.0, loc.cold_capacity_kg)) * 100.0, 1),
                    "price_multiplier": loc.price_multiplier,
                    "failed": self.cold_room_failed,
                    "stored_batches": sorted(stored_codes),
                    "plan_version": plan_row.version if plan_row else 1,
                    "plan_approval_status": plan_row.approval_status if plan_row else "applied",
                    "notes": loc.notes,
                    "compatibility": compatibility,
                }
            )
        return {
            "ambient_temp_c": round(amb_now, 1),
            "cold_room_failed": self.cold_room_failed,
            "warehouses": warehouses_out,
        }

    def update_warehouse(
        self,
        db: Session,
        location_code: str = "cold_rau",
        cold_temp_c: float | None = None,
        cold_capacity_kg: float | None = None,
        restore: bool = False,
    ) -> dict:
        self.ensure_initialized(db)
        loc = db.query(Location).filter(Location.code == location_code, Location.location_type == "cold_store").first()
        if not loc:
            raise ValueError(f"Cold-store warehouse '{location_code}' not found")
        if cold_temp_c is not None:
            loc.cold_temp_c = round(cold_temp_c, 1)
        if cold_capacity_kg is not None:
            loc.cold_capacity_kg = round(cold_capacity_kg, 0)
        if restore:
            self.cold_room_failed = False
        db.add(
            Event(
                sim_time_min=round(self.sim_time_min, 1),
                event_type="warehouse_update",
                title=f"Updated {loc.name}",
                description=(
                    f"Set temp {loc.cold_temp_c:.1f}°C, capacity {loc.cold_capacity_kg:.0f} kg"
                    f"{' (compressor restored)' if restore else ''}. Proposed new plan for approval."
                ),
                target_location_id=loc.id,
                severity="info",
            )
        )
        db.commit()
        self.replan_fair(db, f"{loc.name} settings updated", auto_apply=False)
        return self.get_warehouses_view(db)

    def get_compare_view(self, db: Session) -> dict:
        self.ensure_initialized(db)
        locs_by_id = {l.id: l for l in db.query(Location).all()}
        vehs_by_id = {v.id: v for v in db.query(Vehicle).all()}
        batches_by_id = {b.id: b for b in db.query(Batch).all()}
        strategies = {}
        for s in ("fifo", "fefo", "freshroute_priority", "freshroute"):
            p = self._get_latest_plan(db, s)
            strategies[s] = _serialize_plan_row(p, locs_by_id, vehs_by_id, batches_by_id)

        fifo = strategies["fifo"]
        fefo = strategies["fefo"]
        fr_p = strategies["freshroute_priority"]
        fr = strategies["freshroute"]
        priority_gain = round((fifo["total_loss_inr"] - fr_p["total_loss_inr"]), 2) if (fifo and fr_p) else 0.0
        rescue_gain = round((fr_p["total_loss_inr"] - fr["total_loss_inr"]), 2) if (fr_p and fr) else 0.0
        return {
            "seed": self.seed,
            "weather_mode": self.weather_mode,
            "plan_version": self.plan_version,
            "sim_time_min": round(self.sim_time_min, 1),
            "fair_testing_note": (
                "All strategies share identical fleet, capacity, cold store, forecast inputs, and "
                "seeded noisy actual travel times & temperatures. All learn of delays simultaneously."
            ),
            "strategies": strategies,
            "attribution": {
                "total_gain_vs_fifo_inr": round(priority_gain + rescue_gain, 2),
                "priority_gain_inr": priority_gain,
                "rescue_gain_inr": rescue_gain,
                "gain_vs_fefo_inr": round((fefo["total_loss_inr"] - fr["total_loss_inr"]), 2) if (fefo and fr) else 0.0,
            },
        }


sim_manager = SimulationManager()
