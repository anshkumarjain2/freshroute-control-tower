"""Tests for CrewAI Flow, approval gate, guardrails, and 15 English/Hindi/Hinglish commands."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.agents.guardrails import validate_planner_numbers
from app.agents.router import match_command
from app.main import app


# 15 commands across English, Hindi, and Hinglish verifying exact tool routing
COMMAND_CASES = [
    # English (6)
    ("What is most at risk right now?", "get_risk_list"),
    ("Show fleet status", "get_fleet_status"),
    ("Delay Truck 2 by 2 hours", "delay_vehicle"),
    ("Why did you suggest that change?", "get_decision_reason"),
    ("Compare with FIFO", "get_comparison"),
    ("Pause simulation", "control_playback"),
    # Hinglish (5)
    ("Truck 2 do ghante late hai", "delay_vehicle"),
    ("Haan, plan apply karo", "approve_proposed_plan"),
    ("FIFO se compare karo", "get_comparison"),
    ("Sabse zyada khatre mein kaun hai?", "get_risk_list"),
    ("Plan screen dikhao", "open_screen"),
    # Hindi Devanagari (4)
    ("सबसे ज्यादा खतरे में कौन सा बैच है?", "get_risk_list"),
    ("ट्रक 2 दो घंटे लेट है", "delay_vehicle"),
    ("योजना लागू करो", "approve_proposed_plan"),
    ("कोल्ड रूम खराब हो गया", "trigger_cold_room_failure"),
]


@pytest.mark.parametrize("text,expected_tool", COMMAND_CASES)
def test_15_multilingual_commands_route_to_right_tool(text: str, expected_tool: str):
    m = match_command(text)
    assert m is not None, f"Failed to match: {text!r}"
    assert m.tool_name == expected_tool, f"{text!r} routed to {m.tool_name}, expected {expected_tool}"


def test_delay_duration_extraction_hinglish_and_hindi():
    m1 = match_command("Truck 2 do ghante late hai")
    assert m1 is not None and m1.arguments["vehicle_code"] == "TRK-2" and m1.arguments["delay_min"] == 120.0

    m2 = match_command("ट्रक 2 दो घंटे लेट है")
    assert m2 is not None and m2.arguments["vehicle_code"] == "TRK-2" and m2.arguments["delay_min"] == 120.0


def test_guardrail_catches_hallucinated_numbers():
    ok, _ = validate_planner_numbers(66036.0, 66.7, 66040.0, 66.7)
    assert ok is True
    bad, msg = validate_planner_numbers(12000.0, 99.0, 66040.0, 66.7)
    assert bad is False
    assert "does not match" in msg


def test_nothing_applies_without_approval_and_stub_crew_runs():
    with TestClient(app) as client:
        # Clean reset
        r = client.post("/api/reset", json={"seed": 42, "weather_mode": "may_heatwave"})
        assert r.status_code == 200
        initial_ver = r.json()["state"]["plan_version"]
        assert initial_ver == 1
        assert r.json()["state"]["proposed_plan"] is None

        # Demo Step 1: "What is most at risk right now?"
        c1 = client.post("/api/agent/command", json={"text": "What is most at risk right now?", "stub_llm": True, "run_async": False})
        assert c1.status_code == 200
        assert c1.json()["tool_name"] == "get_risk_list"
        assert "B-" in c1.json()["reply"]

        # Demo Step 2: "Truck 2 do ghante late hai" -> runs 5-agent stub crew & ONLY proposes!
        c2 = client.post("/api/agent/command", json={"text": "Truck 2 do ghante late hai", "stub_llm": True, "run_async": False})
        assert c2.status_code == 200
        data2 = c2.json()
        assert data2["route_taken"] == "sequential_crew"
        # Active plan MUST remain v1 until explicit approval!
        assert data2["state"]["plan_version"] == 1
        assert data2["state"]["active_plan"]["version"] == 1
        assert data2["state"]["proposed_plan"] is not None
        assert data2["state"]["proposed_plan"]["version"] == 2
        assert data2["state"]["proposed_plan"]["approval_status"] == "proposed"

        # Verify Agent Room logged all 3 agents + shared memory
        run_info = client.get(f"/api/agent/runs/{data2['agent_run_id']}").json()
        agent_names = {s["agent_name"] for s in run_info["steps"]}
        assert {
            "Orchestrator",
            "Inventory & Cold-Chain Manager",
            "Fleet & Route Manager",
        }.issubset(agent_names)

        # Demo Step 3: "Why did you suggest that change?"
        c3 = client.post("/api/agent/command", json={"text": "Why did you suggest that change?", "stub_llm": True, "run_async": False})
        assert c3.status_code == 200
        assert c3.json()["tool_name"] == "get_decision_reason"

        # Demo Step 4: "Haan, plan apply karo" -> NOW applies v2!
        c4 = client.post("/api/agent/command", json={"text": "Haan, plan apply karo", "stub_llm": True, "run_async": False})
        assert c4.status_code == 200
        assert c4.json()["state"]["plan_version"] == 2
        assert c4.json()["state"]["active_plan"]["version"] == 2
        assert c4.json()["state"]["proposed_plan"] is None

        # Demo Step 5: "FIFO se compare karo"
        c5 = client.post("/api/agent/command", json={"text": "FIFO se compare karo", "stub_llm": True, "run_async": False})
        assert c5.status_code == 200
        assert c5.json()["tool_name"] == "get_comparison"
        assert c5.json()["open_screen"] == "compare"


def test_inventory_edit_and_trip_reassignment_commands():
    with TestClient(app) as client:
        r = client.post("/api/reset", json={"seed": 42, "weather_mode": "may_heatwave"})
        assert r.status_code == 200
        initial_count = len(r.json()["state"]["batches"])

        # Add inventory batch
        add_res = client.post(
            "/api/agent/command",
            json={"text": "Add 300 kg spinach at Hatod", "stub_llm": True, "run_async": False},
        )
        assert add_res.status_code == 200
        assert add_res.json()["tool_name"] == "add_inventory_batch"
        assert len(add_res.json()["state"]["batches"]) == initial_count + 1
        new_code = add_res.json()["state"]["batches"][-1]["code"]

        # Reassign trip for the new batch
        trip_res = client.post(
            "/api/agent/command",
            json={"text": f"Move {new_code} to TRK-2 trip 2", "stub_llm": True, "run_async": False},
        )
        assert trip_res.status_code == 200
        assert trip_res.json()["tool_name"] == "reassign_batch_trip"
        assert trip_res.json()["state"]["proposed_plan"] is not None

        # Remove inventory batch
        rem_res = client.post(
            "/api/agent/command",
            json={"text": f"Remove {new_code}", "stub_llm": True, "run_async": False},
        )
        assert rem_res.status_code == 200
        assert rem_res.json()["tool_name"] == "remove_inventory_batch"
        assert len(rem_res.json()["state"]["batches"]) == initial_count
