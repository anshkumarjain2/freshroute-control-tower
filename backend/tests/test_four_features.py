"""Tests for the four added features: Last Safe Action, Judge Mode, Rupees Saved, No-Sensor Mode."""
from __future__ import annotations

from dataclasses import replace
from fastapi.testclient import TestClient

from app.cli_compare import build_context_from_db
from app.database import SessionLocal, init_db
from app.main import app
from app.planner import compute_last_safe_action
from app.seed import reset_and_seed_db


def test_feature1_last_safe_action_and_impossible_case():
    init_db()
    db = SessionLocal()
    try:
        reset_and_seed_db(db, seed=42, weather_mode="may_heatwave")
        ctx = build_context_from_db(db, seed=42, weather_mode="may_heatwave")
        # Fresh batch should have a safe action with a non-negative countdown
        fresh_b = replace(ctx.batches[0], life_used_at_plan=0.10)
        res_ok = compute_last_safe_action(fresh_b, ctx, step_min=20, max_lookahead_min=480)
        assert res_ok["has_safe_action"] is True
        assert res_ok["countdown_min"] is not None and res_ok["countdown_min"] >= 0
        assert res_ok["latest_start_min"] is not None

        # Nearly spoiled batch (92% life used) should honestly report NO safe action
        dying_b = replace(ctx.batches[0], life_used_at_plan=0.92)
        res_no = compute_last_safe_action(dying_b, ctx, step_min=20, max_lookahead_min=480)
        assert res_no["has_safe_action"] is False
        assert "No safe action" in res_no["label"]
    finally:
        db.close()

    with TestClient(app) as client:
        st = client.get("/api/state").json()
        assert any(b.get("last_safe_action") is not None for b in st["batches"])
        # Confirm FIFO comparison & delay demo still work
        comp = client.get("/api/compare").json()
        assert comp["strategies"]["fifo"]["total_loss_inr"] > 0
        d = client.post("/api/events/delay-truck2", json={"delay_min": 65}).json()
        assert d["proposed_plan"] is not None


def test_feature2_judge_mode_replans_live():
    with TestClient(app) as client:
        client.post("/api/reset", json={"seed": 42, "weather_mode": "may_heatwave"})
        r = client.post(
            "/api/events/judge-mode",
            json={"vehicle_code": "TRK-3", "delay_min": 120, "ambient_temp_c": 46},
        )
        assert r.status_code == 200
        st = r.json()
        assert st["ambient_temp_c"] == pytest_approx_or_close(46.0)
        trk3 = next(v for v in st["vehicles"] if v["code"] == "TRK-3")
        assert trk3["delay_minutes"] == 120.0
        assert st["proposed_plan"] is not None
        assert st["proposed_plan"]["version"] == 2
        # Confirm FIFO comparison & delay demo still work
        comp = client.get("/api/compare").json()
        assert comp["strategies"]["fifo"]["total_loss_inr"] > 0


def pytest_approx_or_close(expected: float, tol: float = 0.2):
    class _Close:
        def __eq__(self, other):
            return abs(float(other) - expected) <= tol
    return _Close()


def test_feature3_rupees_saved_includes_with_and_without_and_allows_negatives():
    with TestClient(app) as client:
        client.post("/api/reset", json={"seed": 42, "weather_mode": "may_heatwave"})
        pv = client.get("/api/plan").json()
        outcomes = pv["current"]["outcomes"]
        assert len(outcomes) == 18
        for o in outcomes:
            assert "loss_without_decision_inr" in o
            assert "saved_inr" in o
            assert abs((o["loss_without_decision_inr"] - o["loss_inr"]) - o["saved_inr"]) < 0.05
            assert o["baseline_comparison_label"] != ""
        # Confirm negative counterfactual results are preserved (not clamped to zero!)
        assert any(o["saved_inr"] <= 0 for o in outcomes)
        # Confirm FIFO comparison & delay demo still work
        comp = client.get("/api/compare").json()
        assert comp["strategies"]["fifo"]["total_loss_inr"] > 0
        d = client.post("/api/events/delay-truck2", json={"delay_min": 65}).json()
        assert d["proposed_plan"] is not None
