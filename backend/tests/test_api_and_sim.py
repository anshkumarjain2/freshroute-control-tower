"""Tests for FastAPI REST endpoints, shocks, approval gate, live simulation, and benchmark."""
from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_api_full_lifecycle():
    with TestClient(app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200
        assert r.json()["status"] == "ok"

        r = client.post("/api/reset", json={"seed": 42, "weather_mode": "may_heatwave"})
        assert r.status_code == 200
        state0 = r.json()["state"]
        assert len(state0["batches"]) == 18
        assert len(state0["vehicles"]) == 4
        assert state0["plan_version"] == 1

        crops = client.get("/api/crops").json()
        assert len(crops) == 7
        assert all(c["is_approximate"] for c in crops)

        comp = client.get("/api/compare").json()
        assert comp["attribution"]["total_gain_vs_fifo_inr"] == round(
            comp["attribution"]["priority_gain_inr"] + comp["attribution"]["rescue_gain_inr"], 2
        )

        # Tick forward simulation
        s_tick = client.post("/api/sim/tick", json={"minutes": 25}).json()
        assert s_tick["sim_time_min"] == 25.0

        # Delay Truck 2 -> PROPOSES v2 (active stays v1 until approval!)
        s_delay = client.post("/api/events/delay-truck2", json={"delay_min": 65}).json()
        assert s_delay["plan_version"] == 1
        assert s_delay["proposed_plan"]["version"] == 2
        assert s_delay["truck2_delay_min"] >= 65.0

        # Explicitly approve v2
        s_app = client.post("/api/plan/approve", json={}).json()
        assert s_app["plan_version"] == 2
        assert s_app["proposed_plan"] is None

        # Temperature spike -> proposes v3
        s_spike = client.post("/api/events/temp-spike", json={"delta_c": 7}).json()
        assert s_spike["plan_version"] == 2
        assert s_spike["proposed_plan"]["version"] == 3
        assert s_spike["ambient_spike_delta_c"] >= 7.0

        # Cold room failure -> supersedes proposal with v4
        s_cold = client.post("/api/events/cold-room-failure").json()
        assert s_cold["cold_room_failed"] is True
        assert s_cold["proposed_plan"]["version"] == 4

        # Plan view shows baseline v1, current applied v2, AND proposed v4
        plan_view = client.get("/api/plan").json()
        assert plan_view["has_replanned"] is True
        assert plan_view["has_proposal"] is True
        assert plan_view["baseline"]["version"] == 1
        assert plan_view["current"]["version"] == 2
        assert plan_view["proposed"]["version"] == 4

        # Approve v4
        s_app4 = client.post("/api/plan/approve", json={}).json()
        assert s_app4["plan_version"] == 4

        # SMS preview (English + Hindi)
        sms = client.get("/api/sms-preview/B-01").json()
        assert "FreshRoute Alert" in sms["english"]
        assert "फ्रेशरूट सूचना" in sms["hindi"]

        # Fast 10-scenario smoke benchmark
        bm = client.post("/api/benchmark/run", json={"num_scenarios": 10, "base_seed": 100, "weather_mode": "mixed"})
        assert bm.status_code == 200
        assert bm.json()["num_scenarios"] == 10
