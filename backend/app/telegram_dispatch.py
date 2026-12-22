"""Telegram Bot API driver dispatch helper (zero per-message cost, no DLT required)."""
from __future__ import annotations

import json
import logging
import httpx

from app.config import settings
from app.pdf_export import build_driver_trip_pdf

logger = logging.getLogger(__name__)


def _fmt_clock(sim_min: float) -> str:
    total = max(0, round(6 * 60 + sim_min))
    h = (total // 60) % 24
    m = total % 60
    return f"{h:02d}:{m:02d}"


def send_driver_telegram(plan: dict, vehicle_code: str, chat_id: str | None = None) -> dict:
    """Send stop-by-stop route instructions and the Driver Trip Sheet PDF via Telegram."""
    token = settings.telegram_bot_token.strip()
    if not token:
        return {"error": "TELEGRAM_BOT_TOKEN is not configured in backend/.env."}

    try:
        chats = json.loads(settings.telegram_driver_chats_json or "{}")
    except Exception:
        chats = {}

    v_code = vehicle_code.upper()
    target_chat = str(chat_id or chats.get(v_code) or settings.telegram_default_chat_id).strip()
    if not target_chat:
        return {"error": f"No Telegram chat_id configured for {v_code}. Set TELEGRAM_DEFAULT_CHAT_ID in backend/.env."}

    stops = sorted(
        [s for s in plan.get("stops", []) if s["vehicle_code"] == v_code],
        key=lambda s: (s["trip_index"], s["stop_seq"]),
    )
    outcomes_by_batch = {o["batch_code"]: o for o in plan.get("outcomes", [])}

    lines = [
        f"🚛 *FreshRoute Dispatch — {v_code} (Plan v{plan.get('version', 1)})*",
        "कृपया नीचे दिए गए क्रम के अनुसार पिकअप और डिलीवरी करें:",
        "",
    ]
    for s in stops[:12]:
        loc = s["location_name"].replace(", Indore", "")
        act = s["action"].replace("_", " ").upper()
        b_code = s.get("batch_code")
        cargo = ""
        if b_code:
            o = outcomes_by_batch.get(b_code, {})
            crop = s.get("crop_name") or o.get("crop_name") or "Produce"
            kg = o.get("weight_kg", 0)
            cargo = f" | {b_code} {crop} ({kg:.0f}kg)" if kg else f" | {b_code} {crop}"
        lines.append(f"• T{s['trip_index'] + 1} #{s['stop_seq']} [{_fmt_clock(s['eta_min'])}] {act} @ {loc}{cargo}")

    if len(stops) > 12:
        lines.append(f"... (+{len(stops) - 12} more stops in attached PDF)")

    base = f"https://api.telegram.org/bot{token}"
    try:
        # Send 1 combined PDF + concise route caption (1 message per truck instead of 2)
        short_caption = "\n".join(lines[:10])[:1000]
        pdf_bytes = build_driver_trip_pdf(plan, vehicle_code=v_code)
        r = httpx.post(
            f"{base}/sendDocument",
            data={"chat_id": target_chat, "caption": short_caption, "parse_mode": "Markdown"},
            files={"document": (f"FreshRoute_{v_code}_Trip_Sheet.pdf", pdf_bytes, "application/pdf")},
            timeout=15.0,
        )
        r.raise_for_status()
        return {"sent": True, "vehicle_code": v_code, "chat_id": target_chat}
    except Exception as exc:
        logger.warning("Telegram dispatch failed for %s: %s", v_code, exc)
        return {"error": f"Telegram API error: {exc}"}
