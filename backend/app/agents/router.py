"""Rule-based English, Hindi, and Hinglish command matcher (zero LLM calls).

Handles direct commands, control actions, delays, breakdowns, temperature spikes,
cold room failure, plan approval/rejection, comparisons, and the 5 hackathon demo prompts.
If unmatched, returns None so the CrewAI Flow can run a single LLM classifier call.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field


@dataclass
class MatchedCommand:
    tool_name: str
    arguments: dict = field(default_factory=dict)
    language: str = "en"  # en | hi | hinglish
    needs_confirmation: bool = False
    is_disruption: bool = False
    is_question: bool = False
    agent_hint: str | None = None  # risk | planner | rescue | compare


def detect_language(text: str) -> str:
    # Devanagari Unicode range -> Hindi
    if re.search(r"[\u0900-\u097F]", text):
        return "hi"
    lower = text.lower()
    hinglish_markers = (
        "karo", "kar", "kya", "hai", "hain", "batao", "dikhao", "dikha",
        "kitna", "kitne", "kaun", "kyu", "kyun", "kahan", "kab",
        "haan", "ha ", "nahi", "nahin", "mat", "ghante", "ghanta",
        "se ", "ko ", "ka ", "ki ", "ke ", "abhi", "zyada", "sabse",
        "khatre", "bhej", "rok", "chalu", "band", "ruko", "phir",
        "taza", "kharaab", "kharab", "thanda", "garmi", "truck",
    )
    # Require Hindi-specific words (avoid triggering on plain English "truck")
    strong_hinglish = (
        "karo", "kya", "hai", "hain", "batao", "dikhao", "dikha", "kitna", "kitne",
        "kaun", "kyun", "kyu", "haan", "nahi", "nahin", "ghante", "ghanta",
        "sabse", "khatre", "khatra", "chalu", "band", "ruko", "kharab", "kharaab",
        "garmi", "thanda", "se compare", "apply karo", "bhejo", "late hai",
    )
    if any(m in lower for m in strong_hinglish) or re.search(r"\b(se|ko|ka|ki|ke|abhi|phir|mat)\b", lower):
        if any(w in lower for w in hinglish_markers):
            return "hinglish"
    return "en"


def _extract_minutes(text: str, default: float = 65.0) -> float:
    lower = text.lower()
    # Hindi word numbers
    word_nums = {
        "ek": 1, "one": 1, "do": 2, "two": 2, "teen": 3, "three": 3,
        "char": 4, "four": 4, "paanch": 5, "five": 5, "aadha": 0.5, "half": 0.5,
        "डेढ़": 1.5, "एक": 1, "दो": 2, "तीन": 3, "आधा": 0.5,
    }
    m_num_hr = re.search(r"(\d+(?:\.\d+)?)\s*(hour|hours|hr|hrs|ghanta|ghante|घंटे|घंटा)", lower)
    if m_num_hr:
        return round(float(m_num_hr.group(1)) * 60.0, 1)
    m_num_min = re.search(r"(\d+(?:\.\d+)?)\s*(min|mins|minute|minutes|मिनट)", lower)
    if m_num_min:
        return round(float(m_num_min.group(1)), 1)
    for word, val in word_nums.items():
        if re.search(rf"(?<!\w){re.escape(word)}(?!\w)\s*(hour|hours|hr|hrs|ghanta|ghante|घंटे|घंटा)", lower):
            return round(val * 60.0, 1)
    # Fallback: bare number if > 10 assume minutes, else hours
    m_bare = re.search(r"\b(\d+(?:\.\d+)?)\b", lower)
    if m_bare:
        val = float(m_bare.group(1))
        # ignore truck numbers 1..4 if followed/preceded by truck
        if not re.search(rf"(truck|trk|गाड़ी|ट्रक)\s*{re.escape(m_bare.group(1))}", lower):
            return val if val >= 10 else val * 60.0
    return default


def _extract_truck_code(text: str) -> str:
    lower = text.lower()
    m = re.search(r"(?:truck|trk|van|gaadi|gadi|ट्रक)\s*[#-]?\s*([1-4])", lower)
    if m:
        return f"TRK-{m.group(1)}"
    return "TRK-2"


def _extract_crop_code(text: str) -> str | None:
    lower = text.lower()
    mapping = {
        "spinach": "spinach", "palak": "spinach",
        "coriander": "coriander", "dhaniya": "coriander",
        "green pea": "green_peas", "peas": "green_peas", "matar": "green_peas",
        "cauliflower": "cauliflower", "gobhi": "cauliflower",
        "tomato": "tomato", "tamatar": "tomato",
        "banana": "banana", "kela": "banana",
        "potato": "potato", "aloo": "potato",
    }
    for key, code in mapping.items():
        if key in lower:
            return code
    return None


def _extract_farm_code(text: str) -> str:
    lower = text.lower()
    for code, kw in [
        ("farm_sanwer", "sanwer"),
        ("farm_depalpur", "depalpur"),
        ("farm_hatod", "hatod"),
        ("farm_betma", "betma"),
        ("farm_mhow", "mhow"),
        ("farm_dewas", "dewas"),
    ]:
        if kw in lower:
            return code
    return "farm_hatod"


def _extract_dest_code(text: str) -> str | None:
    lower = text.lower()
    if "cold" in lower or "rau" in lower:
        return "cold_rau"
    if "vijay" in lower:
        return "buyer_vijaynagar"
    if "pithampur" in lower:
        return "buyer_pithampur"
    if "mandi" in lower or "choithram" in lower:
        return "mandi_choithram"
    return None


def _extract_batch_code(text: str) -> str | None:
    m = re.search(r"\b[Bb][-_ ]?(\d{1,2})\b", text)
    if m:
        return f"B-{int(m.group(1)):02d}"
    return None


def match_command(text: str) -> MatchedCommand | None:
    """Match English, Hindi, or Hinglish direct commands with zero LLM overhead."""
    raw = text.strip()
    if not raw:
        return None
    lower = raw.lower()
    lang = detect_language(raw)

    # 1. Explicit approval / rejection of proposed plan
    if re.search(r"(apply\s+(the\s+)?plan|approve(\s+plan)?|plan\s+apply|haan.*apply|ha.*apply|योजना\s+लागू|प्लान\s+लागू|लागू\s+करो|स्वीकार)", lower):
        return MatchedCommand(tool_name="approve_proposed_plan", language=lang)
    if re.search(r"(reject(\s+plan)?|cancel\s+plan|nahi.*apply|mat\s+apply|रद्द\s+करो)", lower):
        return MatchedCommand(tool_name="reject_proposed_plan", language=lang)

    # 2. Reset demo (always asks confirmation!)
    if re.search(r"\b(reset(\s+demo)?|restart(\s+demo)?|fresh\s+start|रीसेट|दोबारा\s+शुरू)\b", lower):
        return MatchedCommand(tool_name="reset_demo", language=lang, needs_confirmation=True)

    # 3. Playback controls: play / pause / speed
    if re.search(r"\b(pause|stop\s+sim|ruko|rok\s+do|roko|रोको|पॉज़|ठहरो)\b", lower):
        return MatchedCommand(tool_name="control_playback", arguments={"action": "pause"}, language=lang)
    if re.search(r"\b(play|resume|start\s+sim|chalu\s+karo|chalao|शुरू\s+करो|चलाओ)\b", lower):
        return MatchedCommand(tool_name="control_playback", arguments={"action": "play"}, language=lang)
    m_speed = re.search(r"(speed|raftar|रफ्तार)\s*(?:to\s*)?(\d+)", lower)
    if m_speed:
        return MatchedCommand(
            tool_name="control_playback",
            arguments={"action": "speed", "speed": max(5, min(60, int(m_speed.group(2))))},
            language=lang,
        )

    # 4. Screen navigation (supports both English SVO and Hindi/Hinglish SOV word order)
    if (
        re.search(r"(open|show|go\s+to|dikhao|kholo|खोलो|दिखाओ).*(compare|fifo|fefo|benchmark|तुलना)", lower)
        or re.search(r"(compare|fifo|fefo|benchmark|तुलना).*(dikhao|kholo|खोलो|दिखाओ)", lower)
        or re.search(r"\b(fifo|fefo)\s+(se\s+)?compare", lower)
        or re.search(r"compare\s+(with\s+)?(fifo|fefo)", lower)
        or ("तुलना" in lower and ("fifo" in lower or "fefo" in lower or "फीफो" in lower))
    ):
        return MatchedCommand(tool_name="get_comparison", arguments={"open_screen": "compare"}, language=lang, is_question=True, agent_hint="compare")
    if (
        re.search(r"(open|show|go\s+to|dikhao|kholo|खोलो|दिखाओ).*(warehouse|cold\s*store|cold\s*room|storage|गोदाम)", lower)
        or re.search(r"(warehouse|cold\s*store|cold\s*room|storage|गोदाम).*(screen|tab|dikhao|kholo|खोलो|दिखाओ)", lower)
    ):
        return MatchedCommand(tool_name="open_screen", arguments={"screen": "warehouses"}, language=lang)
    if (
        re.search(r"(open|show|go\s+to|dikhao|kholo|खोलो|दिखाओ).*(plan|timeline|schedule|योजना|टाइमलाइन)", lower)
        or re.search(r"(plan|timeline|schedule|योजना|टाइमलाइन).*(screen|tab|dikhao|kholo|खोलो|दिखाओ)", lower)
    ):
        return MatchedCommand(tool_name="open_screen", arguments={"screen": "plan"}, language=lang)
    if (
        re.search(r"(open|show|go\s+to|dikhao|kholo|खोलो|दिखाओ).*(control\s+tower|map|tower|कंट्रोल|नक्शा)", lower)
        or re.search(r"(control\s+tower|map|tower|कंट्रोल|नक्शा).*(dikhao|kholo|खोलो|दिखाओ)", lower)
    ):
        return MatchedCommand(tool_name="open_screen", arguments={"screen": "tower"}, language=lang)
    if re.search(r"(run|start|chalao).*(benchmark|50\s+scenario|बेंचमार्क)", lower):
        return MatchedCommand(tool_name="run_benchmark_tool", arguments={"num_scenarios": 50}, language=lang)

    # 5. Weather mode switches
    if re.search(r"(december|winter|sardi|ठंड|दिसंबर)", lower):
        return MatchedCommand(tool_name="set_weather_mode", arguments={"weather_mode": "december"}, language=lang)
    if re.search(r"(may\s+heat|heatwave|summer|garmi|गर्मी|लू|मई)", lower):
        return MatchedCommand(tool_name="set_weather_mode", arguments={"weather_mode": "may_heatwave"}, language=lang)

    # 6. Disruptions (trigger planner immediately + CrewAI sequential crew in background!)
    if re.search(r"(cold\s*room|cold\s*store|chiller|कोल्ड\s*रूम|कोल्ड\s*स्टोर).*(fail|down|band|kharab|outage|खराब|बंद|फेल)", lower):
        return MatchedCommand(tool_name="trigger_cold_room_failure", language=lang, is_disruption=True)
    if re.search(r"(temp(erature)?\s*spike|heat\s*spike|temp.*badh|garmi\s*badh|तापमान.*बढ़|गर्मी\s*बढ़)", lower):
        m_deg = re.search(r"(\d+)\s*(?:°|deg|degree|c\b)?", lower)
        delta = float(m_deg.group(1)) if m_deg and 1 <= float(m_deg.group(1)) <= 20 else 7.0
        return MatchedCommand(tool_name="trigger_temp_spike", arguments={"delta_c": delta}, language=lang, is_disruption=True)
    if re.search(r"(break\s*down|broken|puncher|puncture|खराब\s*हो\s*ग|ब्रेकडाउन|रुका)", lower) and re.search(r"(truck|trk|van|gaadi|gadi|ट्रक)", lower):
        veh = _extract_truck_code(raw)
        return MatchedCommand(tool_name="breakdown_vehicle", arguments={"vehicle_code": veh}, language=lang, is_disruption=True)
    if re.search(r"(delay|late|deri|लेट|देरी)", lower) and re.search(r"(truck|trk|van|gaadi|gadi|ट्रक)", lower):
        veh = _extract_truck_code(raw)
        delay_m = _extract_minutes(raw, default=65.0)
        return MatchedCommand(
            tool_name="delay_vehicle",
            arguments={"vehicle_code": veh, "delay_min": delay_m},
            language=lang,
            is_disruption=True,
        )

    # 7. Inventory stock editing (Inventory & Cold-Chain Manager)
    b_code = _extract_batch_code(raw)
    m_kg = re.search(r"(\d+(?:\.\d+)?)\s*(?:kg|kilo|kilogram)\b", lower)
    kg_val = float(m_kg.group(1)) if m_kg else None

    if b_code and re.search(r"\b(remove|delete|drop|hatao|nikalo)\b", lower) and not kg_val:
        return MatchedCommand(
            tool_name="remove_inventory_batch",
            arguments={"batch_code": b_code},
            language=lang,
            agent_hint="rescue",
        )
    if b_code and kg_val and re.search(r"\b(remove|reduce|subtract|kam|ghatao)\b", lower):
        return MatchedCommand(
            tool_name="update_inventory_batch",
            arguments={"batch_code": b_code, "delta_kg": -kg_val},
            language=lang,
            agent_hint="rescue",
        )
    if b_code and kg_val and re.search(r"\b(add|increase|badhao|jodo)\b", lower):
        return MatchedCommand(
            tool_name="update_inventory_batch",
            arguments={"batch_code": b_code, "delta_kg": kg_val},
            language=lang,
            agent_hint="rescue",
        )
    if b_code and kg_val and re.search(r"\b(set|update|change|edit|make)\b", lower):
        return MatchedCommand(
            tool_name="update_inventory_batch",
            arguments={"batch_code": b_code, "weight_kg": kg_val},
            language=lang,
            agent_hint="rescue",
        )
    crop_code = _extract_crop_code(raw)
    if crop_code and re.search(r"\b(add|new|create|jodo|daalo)\b", lower):
        return MatchedCommand(
            tool_name="add_inventory_batch",
            arguments={
                "crop_code": crop_code,
                "origin_code": _extract_farm_code(raw),
                "weight_kg": kg_val or 250.0,
            },
            language=lang,
            agent_hint="rescue",
        )

    # 8. Trip planning & trip editing (Fleet & Route Manager)
    if b_code and re.search(r"\b(move|assign|put|send|shift|reassign|bhejo|daalo)\b", lower) and (
        re.search(r"(truck|trk|van|gaadi|ट्रक)", lower) or _extract_dest_code(raw) is not None
    ):
        m_trip = re.search(r"trip\s*(\d+)", lower)
        trip_idx = max(0, int(m_trip.group(1)) - 1) if m_trip else 0
        return MatchedCommand(
            tool_name="reassign_batch_trip",
            arguments={
                "batch_code": b_code,
                "vehicle_code": _extract_truck_code(raw),
                "trip_index": trip_idx,
                "destination_code": _extract_dest_code(raw),
            },
            language=lang,
            agent_hint="planner",
        )
    if re.search(r"(truck|trk|ट्रक)\s*[#-]?\s*([1-4])", lower) and re.search(r"(max\s*trips?|trips?|capacity)", lower):
        m_trips = re.search(r"(\d+)\s*trips?", lower)
        m_cap = re.search(r"(\d+)\s*(?:kg|capacity)", lower)
        if m_trips or m_cap:
            return MatchedCommand(
                tool_name="update_truck_trips",
                arguments={
                    "vehicle_code": _extract_truck_code(raw),
                    "max_trips": int(m_trips.group(1)) if m_trips else None,
                    "capacity_kg": float(m_cap.group(1)) if m_cap else None,
                },
                language=lang,
                agent_hint="planner",
            )

    # 9. Highlight / inspect specific batch or truck
    if b_code and re.search(r"(detail|status|show|check|about|info|highlight|batao|dikhao|बताओ|दिखाओ|कैसा|हाल)", lower):
        return MatchedCommand(tool_name="get_batch_details", arguments={"batch_code": b_code}, language=lang, is_question=True, agent_hint="risk")
    if re.search(r"(highlight|focus|dikhao|दिखाओ)", lower) and re.search(r"(truck|trk|ट्रक)", lower):
        return MatchedCommand(tool_name="highlight_vehicle", arguments={"vehicle_code": _extract_truck_code(raw)}, language=lang)

    # 8. Core Questions (route to tool / relevant agent)
    if re.search(r"(most\s+at\s+risk|high\s*risk|risk\s*list|urgent|expir|spoil\s+first|sabse.*khatre|zyada.*khatre|kaun.*kharab|सबसे.*खतर|जोखिम|खराब\s+हो)", lower):
        return MatchedCommand(tool_name="get_risk_list", language=lang, is_question=True, agent_hint="risk")
    if re.search(r"(why\s+did\s+you|why\s+that|why\s+suggest|why\s+change|reason|explain|kyun|kyu|वजह|कारण|क्यों)", lower):
        return MatchedCommand(tool_name="get_decision_reason", arguments={"batch_code": b_code}, language=lang, is_question=True, agent_hint="planner")
    if re.search(r"(fleet\s+status|truck\s+status|status|all\s+trucks|gaadi.*haal|ट्रक.*हाल|स्थिति)", lower):
        return MatchedCommand(tool_name="get_fleet_status", language=lang)
    if re.search(r"(re-?plan|optimiz|new\s+plan|दोबारा\s+योजना|नया\s+प्लान)", lower):
        return MatchedCommand(tool_name="propose_replan_tool", language=lang, is_disruption=True)
    if re.search(r"(show\s+plan|current\s+plan|route|schedule|योजना\s+दिखाओ)", lower):
        return MatchedCommand(tool_name="get_plan_summary", language=lang, is_question=True, agent_hint="planner")

    return None
