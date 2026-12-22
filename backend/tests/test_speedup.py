"""Tests for realistic Speed-up delivery evaluator, apply flow, and EN/Hinglish routing."""
from __future__ import annotations

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.agents.flow import orchestrator
from app.agents.router import match_command
from app.database import Base
from app.models import Batch, Plan, Vehicle
from app.simulation import SimulationManager


@pytest.fixture()
def db_and_sim(tmp_path):
    db_file = tmp_path / "test_speedup.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    db = TestingSession()
    sim = SimulationManager()
    sim.reset(db, seed=42, weather_mode="may_heatwave")
    yield db, sim
    db.close()
    engine.dispose()


def test_delayed_truck_can_be_expedited_without_auto_apply(db_and_sim):
    db, sim = db_and_sim
    # Simulate a severe delay on TRK-2
    veh = db.query(Vehicle).filter(Vehicle.code == "TRK-2").first()
    veh.delay_minutes = 120.0
    veh.status = "delayed"
    db.commit()

    before_ver = sim.plan_version
    res = sim.evaluate_speedup(db, vehicle_code="TRK-2")

    assert res["has_faster_option"] is True
    assert len(res["options"]) >= 1
    # Ensure evaluating never mutated the active plan
    assert sim.plan_version == before_ver

    best = res["options"][0]
    assert best["minutes_saved"] > 0
    assert best["new_eta_min"] < best["current_eta_min"]
    assert best["capacity_ok"] is True
    assert "limit" in best["extra_time_note"].lower()

    # Apply the chosen option explicitly
    applied = sim.apply_speedup(
        db,
        option_id=best["option_id"],
        vehicle_code="TRK-2",
        batch_code=best["target_batch_code"],
    )
    assert applied["state"]["plan_version"] == before_ver + 1

    # Verify capacity is never exceeded in the newly applied plan
    new_plan = applied["state"]["active_plan"]
    for trip in new_plan["vehicle_trip_loads"]:
        assert trip["load_kg"] <= trip["capacity_kg"] + 1e-6


def test_completed_stops_never_change_on_speedup(db_and_sim):
    db, sim = db_and_sim
    # Advance simulation past the first scheduled FreshRoute stop so at least one stop completes
    active_init = (
        db.query(Plan)
        .filter(Plan.strategy == "freshroute", Plan.approval_status == "applied")
        .order_by(Plan.version.desc())
        .first()
    )
    first_arr = min(
        (s.actual_arrival_min if s.actual_arrival_min is not None else s.eta_min)
        for s in active_init.stops
    )
    sim.tick(db, max(60.0, first_arr + 10.0))
    active_before = (
        db.query(Plan)
        .filter(Plan.strategy == "freshroute", Plan.approval_status == "applied")
        .order_by(Plan.version.desc())
        .first()
    )
    frozen_before = [
        (s.location_id, s.action, s.eta_min, s.batch_id)
        for s in active_before.stops
        if s.is_completed
    ]
    assert len(frozen_before) > 0

    # Delay TRK-2 so speedup has clear faster options
    veh = db.query(Vehicle).filter(Vehicle.code == "TRK-2").first()
    veh.delay_minutes = 120.0
    veh.status = "delayed"
    db.commit()

    eval_res = sim.evaluate_speedup(db, vehicle_code="TRK-2")
    if eval_res["has_faster_option"]:
        best = eval_res["options"][0]
        sim.apply_speedup(
            db,
            option_id=best["option_id"],
            vehicle_code="TRK-2",
            batch_code=best["target_batch_code"],
        )
        active_after = (
            db.query(Plan)
            .filter(Plan.strategy == "freshroute", Plan.approval_status == "applied")
            .order_by(Plan.version.desc())
            .first()
        )
        frozen_after = [
            (s.location_id, s.action, s.eta_min, s.batch_id)
            for s in active_after.stops
            if s.is_completed
        ]
        assert frozen_after == frozen_before


def test_delivered_batch_returns_no_faster_option(db_and_sim):
    db, sim = db_and_sim
    b = db.query(Batch).first()
    b.status = "delivered"
    db.commit()

    res = sim.evaluate_speedup(db, batch_code=b.code)
    assert res["has_faster_option"] is False
    assert res["message"] == "No faster option"
    assert "already been delivered" in res["reason"].lower()


def test_speedup_voice_and_agent_routing():
    for phrase in [
        "speed up Truck 2",
        "Truck 2 jaldi pahunchao",
        "expedite truck 3",
        "B-03 jaldi bhejo",
        "ट्रक 2 जल्दी पहुंचाओ",
    ]:
        m = match_command(phrase)
        assert m is not None, f"Failed to match: {phrase}"
        assert m.tool_name == "evaluate_speedup", f"Wrong tool for '{phrase}': {m.tool_name}"


def test_orchestrator_speedup_never_auto_applies(db_and_sim):
    db, sim = db_and_sim
    ver_before = sim.plan_version
    out = orchestrator.handle_command(db, "speed up Truck 2", trigger_type="voice", stub_llm=True, run_async=False)
    assert out["tool_name"] == "evaluate_speedup"
    assert out["ui_control"] == "open_speedup"
    assert sim.plan_version == ver_before
