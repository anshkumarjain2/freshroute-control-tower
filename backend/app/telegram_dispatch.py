"""Telegram Bot API driver dispatch helper (zero per-message cost, no DLT required)."""
from __future__ import annotations

import hashlib
import json
import logging
import time
import httpx

from app.config import settings
from app.pdf_export import build_driver_trip_pdf

logger = logging.getLogger(__name__)

# Prevent sending the exact same (chat_id, vehicle_code, route) repeatedly within 2 minutes.
_RECENT_DISPATCHES: dict[tuple[str, str, str], float] = {}
_BLOCKED_CHATS: dict[str, float] = {}
_DEDUP_WINDOW_SECONDS = 120.0
_BLOCKED_TTL_SECONDS = 600.0


def _route_signature(plan: dict, v_code: str, stops: list[dict]) -> str:
    payload = [
        str(plan.get("strategy") or "freshroute"),
        str(plan.get("approval_status") or "applied"),
        round(float(plan.get("total_loss_inr") or 0.0), 0),
        round(float(plan.get("safe_delivery_pct") or 0.0), 1),
        [
            (
                s.get("vehicle_code"),
                s.get("trip_index"),
                s.get("stop_seq"),
                s.get("location_code") or s.get("location_name"),
                s.get("action"),
                s.get("batch_code"),
                round(float(s.get("eta_min") or 0.0), 0),
            )
            for s in stops
        ],
    ]
    raw = json.dumps(payload, sort_keys=True)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def _fmt_clock(sim_min: float) -> str:
    total = max(0, round(6 * 60 + sim_min))
    h = (total // 60) % 24
    m = total % 60
    return f"{h:02d}:{m:02d}"


def send_driver_telegram(
    plan: dict,
    vehicle_code: str,
    chat_id: str | None = None,
    force: bool = False,
    include_all_pdf: bool = False,
) -> dict:
    """Send stop-by-stop route instructions and the Driver Trip Sheet PDF via Telegram."""
    token = settings.telegram_bot_token.strip()
    if not token:
        return {"error": "TELEGRAM_BOT_TOKEN is not configured in backend/.env."}

    try:
        chats = json.loads(settings.telegram_driver_chats_json or "{}")
    except Exception:
        chats = {}

    v_code = vehicle_code.upper()
    is_all = v_code == "ALL"
    target_chat = str(chat_id or (settings.telegram_default_chat_id if is_all else (chats.get(v_code) or settings.telegram_default_chat_id))).strip()
    if not target_chat:
        return {"error": f"No Telegram chat_id configured for {v_code}. Set TELEGRAM_DEFAULT_CHAT_ID in backend/.env."}

    # Skip placeholder/non-numeric chat IDs (e.g., TRK-3/TRK-4 before real driver accounts are linked)
    normalized_id = target_chat.lstrip("-")
    if not normalized_id.isdigit() or normalized_id == "0":
        logger.info("Skipping Telegram dispatch for %s: placeholder chat_id=%s", v_code, target_chat)
        return {
            "sent": False,
            "skipped_placeholder": True,
            "vehicle_code": v_code,
            "chat_id": target_chat,
        }

    stops = sorted(
        [s for s in plan.get("stops", []) if is_all or s["vehicle_code"] == v_code],
        key=lambda s: (s["vehicle_code"], s["trip_index"], s["stop_seq"]),
    )

    sig = _route_signature(plan, v_code, stops)
    dedup_key = (target_chat, v_code, sig)
    now = time.monotonic()
    # Prune expired entries
    for k, ts in list(_RECENT_DISPATCHES.items()):
        if now - ts > _DEDUP_WINDOW_SECONDS:
            _RECENT_DISPATCHES.pop(k, None)
    if not force and target_chat in _BLOCKED_CHATS:
        if now - _BLOCKED_CHATS[target_chat] < _BLOCKED_TTL_SECONDS:
            return {
                "error": f"Telegram chat {target_chat} has not started the bot yet (403 Forbidden). Open the bot and press Start."
            }
        _BLOCKED_CHATS.pop(target_chat, None)
    if not force and dedup_key in _RECENT_DISPATCHES:
        logger.info("Skipping duplicate Telegram dispatch for %s -> %s (sig=%s)", v_code, target_chat, sig)
        return {
            "sent": False,
            "skipped_duplicate": True,
            "vehicle_code": v_code,
            "chat_id": target_chat,
        }

    outcomes_by_batch = {o["batch_code"]: o for o in plan.get("outcomes", [])}

    ver = plan.get("version", 1)
    status_tag = str(plan.get("approval_status") or "applied").upper()
    strat_tag = str(plan.get("strategy") or "freshroute").upper()
    loss_inr = float(plan.get("total_loss_inr") or 0.0)
    safe_pct = float(plan.get("safe_delivery_pct") or 0.0)
    header = f"FreshRoute {'ALL TRUCKS' if is_all else v_code} — Plan v{ver} [{status_tag}]"
    lines = [
        header,
        f"Strategy: {strat_tag} | Loss Rs.{loss_inr:,.0f} | {safe_pct:.1f}% safe",
        "कृपया नीचे दिए गए क्रम के अनुसार पिकअप और डिलीवरी करें:",
        "",
    ]
    if is_all:
        by_truck: dict[str, list[str]] = {}
        for s in stops:
            b_code = s.get("batch_code")
            if b_code and b_code not in by_truck.setdefault(s["vehicle_code"], []):
                by_truck[s["vehicle_code"]].append(b_code)
        for tc in sorted(by_truck.keys()):
            lines.append(f"• {tc}: {', '.join(by_truck[tc])}")
        lines.append("Full updated stop-by-stop routes are in the attached PDF.")
    else:
        for s in stops[:10]:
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
        if len(stops) > 10:
            lines.append(f"... (+{len(stops) - 10} more stops in attached PDF)")

    doc_name = (
        f"FreshRoute_All_Trucks_Trip_Sheet_v{ver}.pdf"
        if is_all
        else f"FreshRoute_{v_code}_Trip_Sheet_v{ver}.pdf"
    )
    base = f"https://api.telegram.org/bot{token}"
    try:
        # Send 1 combined PDF + concise strategy & route caption
        short_caption = "\n".join(lines)[:1000]
        pdf_bytes = build_driver_trip_pdf(plan, vehicle_code=v_code)
        r = httpx.post(
            f"{base}/sendDocument",
            data={"chat_id": target_chat, "caption": short_caption},
            files={"document": (doc_name, pdf_bytes, "application/pdf")},
            timeout=6.0,
        )
        if r.status_code == 403:
            _BLOCKED_CHATS[target_chat] = time.monotonic()
            logger.warning("Telegram chat %s returned 403 Forbidden (bot not started or blocked); caching for 10m.", target_chat)
            return {"error": f"Driver chat {target_chat} must open the bot and press /start first (403 Forbidden)."}
        r.raise_for_status()
        _RECENT_DISPATCHES[dedup_key] = now
        result: dict = {
            "sent": True,
            "skipped_duplicate": False,
            "vehicle_code": v_code,
            "chat_id": target_chat,
        }
        if include_all_pdf and not is_all:
            all_res = send_driver_telegram(
                plan,
                "ALL",
                chat_id=target_chat,
                force=force,
                include_all_pdf=False,
            )
            result["all_pdf_sent"] = bool(all_res.get("sent"))
        return result
    except Exception as exc:
        if "403" in str(exc):
            _BLOCKED_CHATS[target_chat] = time.monotonic()
        logger.warning("Telegram dispatch failed for %s: %s", v_code, exc)
        return {"error": f"Telegram API error: {exc}"}
