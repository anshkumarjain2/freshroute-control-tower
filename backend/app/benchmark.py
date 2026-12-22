"""50-scenario Monte Carlo benchmark comparing FIFO, FEFO, FreshRoute (priority-only), and FreshRoute (full).

Uses identical noisy actual travel times and temperatures across all strategies for each seed.
Explicitly counts and reports how often FreshRoute loses to FIFO or FEFO.
"""
from __future__ import annotations

import json
import random
from sqlalchemy.orm import Session

from app.config import settings
from app.models import BenchmarkRun, Crop, Location, Vehicle
from app.planner import BatchData, LocationData, ScenarioContext, VehicleData, compare_all_strategies
from app.seed import _crop_to_params, generate_batch_specs
from app.shelf_life import ambient_temp_c, integrate_life_used, risk_tier, remaining_hours


def _build_synthetic_context(
    seed: int,
    weather_mode: str,
    crops_by_code: dict[str, Crop],
    locs: dict[int, LocationData],
    locs_by_code: dict[str, LocationData],
    base_vehicles: list[VehicleData],
    delay_truck2_min: float = 0.0,
    ambient_spike_c: float = 0.0,
    cold_room_failed: bool = False,
) -> ScenarioContext:
    specs = generate_batch_specs(seed=seed, weather_mode=weather_mode)
    batches: list[BatchData] = []
    for idx, spec in enumerate(specs):
        crop = crops_by_code[spec["crop_code"]]
        origin = locs_by_code[spec["origin_code"]]
        cparams = _crop_to_params(crop)

        def _field_temp(t_min: float) -> float:
            return ambient_temp_c(t_min, weather_mode) - 2.0 + ambient_spike_c * 0.4

        life_used = integrate_life_used(
            cparams,
            initial_life_used=spec["field_exposure_extra"],
            start_min=spec["harvest_time_min"],
            end_min=0.0,
            temp_fn=_field_temp,
        )
        life_used = min(life_used, 0.80 if weather_mode == "may_heatwave" else 0.65)
        init_temp = _field_temp(0.0)
        rem_h = remaining_hours(cparams, life_used, init_temp)
        tier_col, _ = risk_tier(life_used, rem_h)
        batches.append(
            BatchData(
                id=idx + 1,
                code=spec["code"],
                crop=cparams,
                origin_id=origin.id,
                harvest_time_min=spec["harvest_time_min"],
                weight_kg=spec["weight_kg"],
                life_used_at_plan=round(life_used, 5),
                is_high_risk=crop.is_high_risk_default or tier_col in ("red", "amber"),
                current_temp_c=round(init_temp, 1),
            )
        )

    vehicles: list[VehicleData] = []
    for v in base_vehicles:
        extra = delay_truck2_min if v.code == "TRK-2" else 0.0
        vehicles.append(
            VehicleData(
                id=v.id,
                code=v.code,
                name=v.name,
                vehicle_type=v.vehicle_type,
                capacity_kg=v.capacity_kg,
                target_temp_c=v.target_temp_c,
                avg_speed_kmh=v.avg_speed_kmh,
                home_location_id=v.home_location_id,
                current_lat=v.current_lat,
                current_lon=v.current_lon,
                status="delayed" if extra > 0 else "idle",
                delay_minutes=extra,
                temp_spike_delta_c=(ambient_spike_c if v.vehicle_type == "open" else ambient_spike_c * 0.25),
                available_at_min=0.0,
                max_trips=v.max_trips,
            )
        )

    return ScenarioContext(
        seed=seed,
        weather_mode=weather_mode,
        sim_time_min=0.0,
        locations=locs,
        locations_by_code=locs_by_code,
        vehicles=vehicles,
        batches=batches,
        cold_room_failed=cold_room_failed,
        ambient_spike_delta_c=ambient_spike_c,
        safe_remaining_life_pct=settings.safe_remaining_life_pct,
    )


def run_benchmark(
    db: Session,
    num_scenarios: int = 50,
    base_seed: int = 100,
    weather_mode: str = "mixed",
) -> dict:
    """Run num_scenarios fair comparisons and persist summary in benchmark_runs."""
    crops_by_code = {c.code: c for c in db.query(Crop).all()}
    locs: dict[int, LocationData] = {}
    locs_by_code: dict[str, LocationData] = {}
    for l in db.query(Location).all():
        ld = LocationData(
            id=l.id,
            code=l.code,
            name=l.name,
            location_type=l.location_type,
            lat=l.lat,
            lon=l.lon,
            cold_capacity_kg=l.cold_capacity_kg,
            cold_temp_c=l.cold_temp_c,
            price_multiplier=l.price_multiplier,
        )
        locs[l.id] = ld
        locs_by_code[l.code] = ld

    mandi = locs_by_code["mandi_choithram"]
    base_vehicles = [
        VehicleData(
            id=v.id,
            code=v.code,
            name=v.name,
            vehicle_type=v.vehicle_type,
            capacity_kg=v.capacity_kg,
            target_temp_c=v.target_temp_c,
            avg_speed_kmh=v.avg_speed_kmh,
            home_location_id=v.home_location_id,
            current_lat=mandi.lat,
            current_lon=mandi.lon,
            max_trips=v.max_trips,
        )
        for v in db.query(Vehicle).order_by(Vehicle.code).all()
    ]

    rng = random.Random(base_seed)
    per_scenario: list[dict] = []
    loses_vs_fifo = 0
    loses_vs_fefo = 0

    for i in range(num_scenarios):
        sc_seed = base_seed + i
        if weather_mode == "mixed":
            wm = "may_heatwave" if i % 2 == 0 else "december"
        else:
            wm = weather_mode
        delay_t2 = rng.choice([0.0, 0.0, 35.0, 60.0, 90.0])
        spike = rng.choice([0.0, 0.0, 0.0, 5.0, 8.0]) if wm == "may_heatwave" else rng.choice([0.0, 0.0, 3.0])
        cold_fail = rng.random() < 0.12

        ctx = _build_synthetic_context(
            seed=sc_seed,
            weather_mode=wm,
            crops_by_code=crops_by_code,
            locs=locs,
            locs_by_code=locs_by_code,
            base_vehicles=base_vehicles,
            delay_truck2_min=delay_t2,
            ambient_spike_c=spike,
            cold_room_failed=cold_fail,
        )
        # Use greedy fast ordering inside large 50-scenario batch so benchmark runs in ~1-2 seconds!
        res = compare_all_strategies(ctx, use_ortools=(num_scenarios <= 10))
        fifo = res["fifo"]
        fefo = res["fefo"]
        fr_p = res["freshroute_priority"]
        fr = res["freshroute"]

        if fr.total_loss_inr > fifo.total_loss_inr + 0.01:
            loses_vs_fifo += 1
        if fr.total_loss_inr > fefo.total_loss_inr + 0.01:
            loses_vs_fefo += 1

        per_scenario.append(
            {
                "scenario": i + 1,
                "seed": sc_seed,
                "weather_mode": wm,
                "delay_truck2_min": delay_t2,
                "ambient_spike_c": spike,
                "cold_room_failed": cold_fail,
                "fifo_loss_inr": fifo.total_loss_inr,
                "fefo_loss_inr": fefo.total_loss_inr,
                "fr_priority_loss_inr": fr_p.total_loss_inr,
                "freshroute_loss_inr": fr.total_loss_inr,
                "fifo_spoiled_kg": fifo.total_spoiled_kg,
                "fefo_spoiled_kg": fefo.total_spoiled_kg,
                "freshroute_spoiled_kg": fr.total_spoiled_kg,
                "fifo_safe_pct": fifo.safe_delivery_pct,
                "fefo_safe_pct": fefo.safe_delivery_pct,
                "freshroute_safe_pct": fr.safe_delivery_pct,
                "gain_vs_fifo_inr": round(fifo.total_loss_inr - fr.total_loss_inr, 2),
                "gain_vs_fefo_inr": round(fefo.total_loss_inr - fr.total_loss_inr, 2),
                "lost_vs_fifo": fr.total_loss_inr > fifo.total_loss_inr + 0.01,
                "lost_vs_fefo": fr.total_loss_inr > fefo.total_loss_inr + 0.01,
            }
        )

    def _avg(key: str) -> float:
        return round(sum(s[key] for s in per_scenario) / max(1, len(per_scenario)), 2)

    run = BenchmarkRun(
        scenario_seed=base_seed,
        weather_mode=weather_mode,
        num_scenarios=num_scenarios,
        fifo_avg_loss_inr=_avg("fifo_loss_inr"),
        fefo_avg_loss_inr=_avg("fefo_loss_inr"),
        freshroute_avg_loss_inr=_avg("freshroute_loss_inr"),
        freshroute_priority_only_avg_loss_inr=_avg("fr_priority_loss_inr"),
        freshroute_loss_count_vs_fifo=loses_vs_fifo,
        freshroute_loss_count_vs_fefo=loses_vs_fefo,
        fifo_avg_spoiled_kg=_avg("fifo_spoiled_kg"),
        fefo_avg_spoiled_kg=_avg("fefo_spoiled_kg"),
        freshroute_avg_spoiled_kg=_avg("freshroute_spoiled_kg"),
        fifo_avg_safe_pct=_avg("fifo_safe_pct"),
        fefo_avg_safe_pct=_avg("fefo_safe_pct"),
        freshroute_avg_safe_pct=_avg("freshroute_safe_pct"),
        results_json=json.dumps(per_scenario),
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return serialize_benchmark(run)


def serialize_benchmark(run: BenchmarkRun) -> dict:
    return {
        "id": run.id,
        "scenario_seed": run.scenario_seed,
        "weather_mode": run.weather_mode,
        "num_scenarios": run.num_scenarios,
        "fifo_avg_loss_inr": run.fifo_avg_loss_inr,
        "fefo_avg_loss_inr": run.fefo_avg_loss_inr,
        "freshroute_avg_loss_inr": run.freshroute_avg_loss_inr,
        "freshroute_priority_only_avg_loss_inr": run.freshroute_priority_only_avg_loss_inr,
        "freshroute_loss_count_vs_fifo": run.freshroute_loss_count_vs_fifo,
        "freshroute_loss_count_vs_fefo": run.freshroute_loss_count_vs_fefo,
        "fifo_avg_spoiled_kg": run.fifo_avg_spoiled_kg,
        "fefo_avg_spoiled_kg": run.fefo_avg_spoiled_kg,
        "freshroute_avg_spoiled_kg": run.freshroute_avg_spoiled_kg,
        "fifo_avg_safe_pct": run.fifo_avg_safe_pct,
        "fefo_avg_safe_pct": run.fefo_avg_safe_pct,
        "freshroute_avg_safe_pct": run.freshroute_avg_safe_pct,
        "priority_avg_gain_inr": round(run.fifo_avg_loss_inr - run.freshroute_priority_only_avg_loss_inr, 2),
        "rescue_avg_gain_inr": round(run.freshroute_priority_only_avg_loss_inr - run.freshroute_avg_loss_inr, 2),
        "scenarios": json.loads(run.results_json or "[]"),
        "created_at": run.created_at.isoformat() if run.created_at else None,
    }
