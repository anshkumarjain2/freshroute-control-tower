"""Phase 2 tests: capacity invariants, no duplicate batch assignment, determinism, re-planning."""
from __future__ import annotations

from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.cli_compare import build_context_from_db
from app.database import Base
from app.models import Vehicle
from app.planner import compare_all_strategies, run_strategy
from app.seed import reset_and_seed_db


def _make_seeded_session(seed: int = 42, weather_mode: str = "may_heatwave"):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn, _rec):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    reset_and_seed_db(db, seed=seed, weather_mode=weather_mode)
    return db


def test_capacity_never_exceeded_and_no_duplicate_batches():
    db = _make_seeded_session()
    ctx = build_context_from_db(db, seed=42, weather_mode="may_heatwave")
    veh_caps = {v.code: v.capacity_kg for v in db.query(Vehicle).all()}
    res = compare_all_strategies(ctx, use_ortools=True)

    expected_batch_ids = {b.id for b in ctx.batches}
    for name in ("fifo", "fefo", "freshroute_priority", "freshroute"):
        plan = res[name]
        # No batch assigned twice, every batch assigned once
        assigned_ids = [o.batch_id for o in plan.outcomes]
        assert len(assigned_ids) == len(expected_batch_ids), f"{name}: wrong batch count"
        assert set(assigned_ids) == expected_batch_ids, f"{name}: duplicate/missing batch"
        # Capacity never exceeded on any trip or stop
        for trip in plan.vehicle_trip_loads:
            assert trip["load_kg"] <= veh_caps[trip["vehicle_code"]] + 1e-6, (
                f"{name}: {trip['vehicle_code']} exceeded capacity"
            )
        for s in plan.stops:
            assert s.load_after_kg <= veh_caps[s.vehicle_code] + 1e-6


def test_same_seed_gives_identical_results():
    db1 = _make_seeded_session(seed=42)
    db2 = _make_seeded_session(seed=42)
    ctx1 = build_context_from_db(db1, seed=42)
    ctx2 = build_context_from_db(db2, seed=42)

    p1 = run_strategy(ctx1, "freshroute", use_ortools=True)
    p2 = run_strategy(ctx2, "freshroute", use_ortools=True)

    assert p1.total_loss_inr == p2.total_loss_inr
    assert p1.total_spoiled_kg == p2.total_spoiled_kg
    assert p1.total_distance_km == p2.total_distance_km
    assert [(o.batch_code, o.vehicle_code, o.destination_code) for o in p1.outcomes] == [
        (o.batch_code, o.vehicle_code, o.destination_code) for o in p2.outcomes
    ]


def test_attribution_adds_up_exactly():
    db = _make_seeded_session(seed=42)
    ctx = build_context_from_db(db, seed=42)
    res = compare_all_strategies(ctx, use_ortools=True)
    attr = res["attribution"]
    assert abs((attr["priority_gain_inr"] + attr["rescue_gain_inr"]) - attr["total_gain_vs_fifo_inr"]) < 0.05


def test_replanning_keeps_completed_stops_and_loaded_produce():
    db = _make_seeded_session(seed=42)
    ctx = build_context_from_db(db, seed=42)
    base_plan = run_strategy(ctx, "freshroute", use_ortools=True)

    # Freeze first 2 outcomes as completed and pick one remaining batch as already loaded on TRK-1
    completed_outcomes = base_plan.outcomes[:2]
    completed_ids = {o.batch_id for o in completed_outcomes}
    completed_stops = [
        s for s in base_plan.stops if s.batch_id in completed_ids
    ]
    for s in completed_stops:
        s.is_completed = True

    remaining_batches = [b for b in ctx.batches if b.id not in completed_ids]
    locked_batch = remaining_batches[0]
    trk1 = next(v for v in ctx.vehicles if v.code == "TRK-1")
    from dataclasses import replace
    updated_batches = [
        replace(b, locked_vehicle_id=trk1.id) if b.id == locked_batch.id else b
        for b in remaining_batches
    ]
    replan_ctx = replace(
        ctx,
        sim_time_min=45.0,
        batches=updated_batches,
        fixed_completed_stops=completed_stops,
        fixed_completed_outcomes=completed_outcomes,
        vehicles=[replace(v, delay_minutes=60.0, status="delayed") if v.code == "TRK-2" else v for v in ctx.vehicles],
    )
    replanned = run_strategy(replan_ctx, "freshroute", use_ortools=True)

    # All completed stops remain present and marked completed
    for cs in completed_stops:
        assert any(s.batch_id == cs.batch_id and s.action == cs.action and s.is_completed for s in replanned.stops)
    # Locked batch stayed on TRK-1
    locked_out = next(o for o in replanned.outcomes if o.batch_id == locked_batch.id)
    assert locked_out.vehicle_id == trk1.id
    # Every batch appears once
    assert len(replanned.outcomes) == len(ctx.batches)
