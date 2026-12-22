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
