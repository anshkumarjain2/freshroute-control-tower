"""Terminal comparison script for Phase 2."""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.config import configure_logging, settings
from app.database import SessionLocal, init_db
from app.models import Batch, Location, Vehicle
from app.planner import BatchData, LocationData, ScenarioContext, VehicleData, compare_all_strategies
from app.seed import _crop_to_params, reset_and_seed_db


def build_context_from_db(
    db: Session,
    seed: int = 42,
    weather_mode: str = "may_heatwave",
    sim_time_min: float = 0.0,
    cold_room_failed: bool = False,
    ambient_spike_delta_c: float = 0.0,
    truck2_delay_min: float = 0.0,
) -> ScenarioContext:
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

    vehicles: list[VehicleData] = []
    for v in db.query(Vehicle).order_by(Vehicle.code).all():
        extra_delay = truck2_delay_min if v.code == "TRK-2" else 0.0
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
                status="delayed" if (v.delay_minutes + extra_delay) > 0 else v.status,
                delay_minutes=v.delay_minutes + extra_delay,
                temp_spike_delta_c=(ambient_spike_delta_c if v.vehicle_type == "open" else ambient_spike_delta_c * 0.25),
                available_at_min=sim_time_min,
                max_trips=v.max_trips,
            )
        )

    batches: list[BatchData] = []
    for b in db.query(Batch).order_by(Batch.code).all():
        batches.append(
            BatchData(
                id=b.id,
                code=b.code,
                crop=_crop_to_params(b.crop),
                origin_id=b.origin_location_id,
                harvest_time_min=b.harvest_time_min,
                weight_kg=b.weight_kg,
                life_used_at_plan=b.current_life_used,
                is_high_risk=b.is_high_risk,
                current_temp_c=b.current_temp_c,
            )
        )

    return ScenarioContext(
        seed=seed,
        weather_mode=weather_mode,
        sim_time_min=sim_time_min,
        locations=locs,
        locations_by_code=locs_by_code,
        vehicles=vehicles,
        batches=batches,
        cold_room_failed=cold_room_failed,
        ambient_spike_delta_c=ambient_spike_delta_c,
        safe_remaining_life_pct=settings.safe_remaining_life_pct,
    )


def main() -> None:
    configure_logging()
    init_db()
    db = SessionLocal()
    try:
        info = reset_and_seed_db(db, seed=42, weather_mode="may_heatwave")
        print(f"\n=== FreshRoute Terminal Comparison | Seed {info['seed']} | {info['weather_mode']} ===")
        print(f"Batches: {info['batches']} | Load: {info['total_kg']:.0f} kg / {info['fleet_capacity_kg']:.0f} kg fleet ({info['load_ratio']}x)")

        ctx = build_context_from_db(db, seed=42, weather_mode="may_heatwave")
        res = compare_all_strategies(ctx, use_ortools=True)

        header = f"{'Strategy':<22} {'Loss (INR)':>12} {'Spoiled kg':>12} {'Safe %':>8} {'HR HTD(h)':>10} {'Dist km':>9} {'Solver':<16}"
        print("\n" + header)
        print("-" * len(header))
        for key in ("fifo", "fefo", "freshroute_priority", "freshroute"):
            p = res[key]
            print(
                f"{p.strategy:<22} {p.total_loss_inr:>12,.0f} {p.total_spoiled_kg:>12.1f} "
                f"{p.safe_delivery_pct:>7.1f}% {p.high_risk_harvest_to_delivery_min/60:>10.2f} "
                f"{p.total_distance_km:>9.1f} {p.solver_used:<16}"
            )
        attr = res["attribution"]
        print(f"\nAttribution vs FIFO: Total gain = INR {attr['total_gain_vs_fifo_inr']:,.0f} "
              f"(Priority order: INR {attr['priority_gain_inr']:,.0f} + Rescue options: INR {attr['rescue_gain_inr']:,.0f})")
        print(f"Cold store used: {res['freshroute'].cold_store_used_kg:.0f} / {res['freshroute'].cold_store_capacity_kg:.0f} kg "
              f"| Batches: {res['freshroute'].cold_store_batches}")
        print(f"Secondary buyer rescues: {res['freshroute'].secondary_rescued_batches}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
