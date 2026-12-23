"""FreshRoute FastAPI application.

REST API documented automatically at /docs.
Integrates Q10 + OR-Tools engine, strict plan approval gate, CrewAI Flow orchestrator,
Agent Room event stream, and local faster-whisper speech transcription fallback.
"""
from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.agents.flow import handle_live_voice_query, orchestrator, serialize_agent_run
from app.agents.tools import (
    tool_remove_inventory_batch,
    tool_upsert_batch,
    tool_upsert_farm,
    tool_upsert_vehicle,
)
from app.benchmark import run_benchmark, serialize_benchmark
from app.config import configure_logging, settings
from app.database import SessionLocal, get_db, init_db
from app.models import AgentRun, Batch, BenchmarkRun, Crop, Event, Location, Vehicle
from app.pdf_export import build_driver_trip_pdf
from app.telegram_dispatch import send_driver_telegram
from app.schemas import (
    AgentCommandRequest,
    BenchmarkRequest,
    BreakdownVehicleRequest,
    DelayTruck2Request,
    DelayVehicleRequest,
    JudgeModeRequest,
    NoSensorRequest,
    PlanApprovalRequest,
    ResetRequest,
    TempSpikeRequest,
    TickRequest,
    UpsertBatchRequest,
    UpsertFarmRequest,
    UpsertVehicleRequest,
    VoiceSpeakRequest,
    WarehouseUpdateRequest,
)
from app.seed import _crop_to_params
from app.shelf_life import remaining_hours, remaining_pct
from app.simulation import sim_manager
from app.voice import transcribe_audio_bytes

configure_logging()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        sim_manager.ensure_initialized(db)
        logger.info(
            "FreshRoute API ready | LLM=%s configured=%s",
            settings.llm_model,
            settings.llm_configured,
        )
    finally:
        db.close()
    yield


app = FastAPI(
    title="FreshRoute API",
    version="2.0.0",
    description=(
        "Perishable produce shelf-life prediction, OR-Tools optimization with rescue options, "
        "CrewAI Flow multi-agent orchestration (Gemini 3.6 Flash), approval-gated re-planning, "
        "and bilingual voice/text command routing."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "freshroute",
        "version": "2.0.0",
        "llm_model": settings.llm_model,
        "llm_configured": settings.llm_configured,
        "supabase_configured": bool(settings.supabase_url),
    }


@app.get("/api/auth/me")
def auth_me(authorization: str | None = Header(default=None)):
    """Verify Supabase access token via Supabase Auth API when configured."""
    if not authorization or not authorization.lower().startswith("bearer "):
        return {"authenticated": False, "mode": "guest"}
    if not settings.supabase_url or not settings.supabase_publishable_key:
        return {"authenticated": False, "mode": "offline_or_unconfigured"}
    import httpx

    token = authorization.split(" ", 1)[1].strip()
    try:
        resp = httpx.get(
            f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
            headers={
                "Authorization": f"Bearer {token}",
                "apikey": settings.supabase_publishable_key,
            },
            timeout=5.0,
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid or expired Supabase token")
        user = resp.json()
        return {
            "authenticated": True,
            "id": user.get("id"),
            "email": user.get("email"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Supabase token verification failed: %s", exc)
        return {"authenticated": False, "mode": "unreachable"}


@app.get("/api/state")
def get_state(db: Session = Depends(get_db)):
    return sim_manager.get_state(db)


@app.post("/api/reset")
def reset_demo(req: ResetRequest, db: Session = Depends(get_db)):
    try:
        info = sim_manager.reset(db, seed=req.seed, weather_mode=req.weather_mode)
        return {"reset": info, "state": sim_manager.get_state(db)}
    except Exception as exc:
        logger.exception("Reset failed")
        raise HTTPException(status_code=500, detail=f"Reset failed: {exc}") from exc


@app.post("/api/sim/tick")
def sim_tick(req: TickRequest, db: Session = Depends(get_db)):
    return sim_manager.tick(db, delta_minutes=req.minutes)


# ----------------------- DISRUPTION & APPROVAL GATE -----------------------

@app.post("/api/events/delay-truck2")
def delay_truck2(req: DelayTruck2Request = DelayTruck2Request(), db: Session = Depends(get_db)):
    try:
        return sim_manager.trigger_delay_truck2(db, delay_min=req.delay_min)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/events/delay-vehicle")
def delay_vehicle(req: DelayVehicleRequest, db: Session = Depends(get_db)):
    try:
        return sim_manager.delay_vehicle(db, vehicle_code=req.vehicle_code, delay_min=req.delay_min)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/events/breakdown-vehicle")
def breakdown_vehicle(req: BreakdownVehicleRequest, db: Session = Depends(get_db)):
    try:
        return sim_manager.breakdown_vehicle(db, vehicle_code=req.vehicle_code)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/events/temp-spike")
def temp_spike(req: TempSpikeRequest = TempSpikeRequest(), db: Session = Depends(get_db)):
    return sim_manager.trigger_temp_spike(db, delta_c=req.delta_c)


@app.post("/api/events/cold-room-failure")
def cold_room_failure(db: Session = Depends(get_db)):
    return sim_manager.trigger_cold_room_failure(db)


@app.post("/api/events/judge-mode")
def judge_mode(req: JudgeModeRequest, db: Session = Depends(get_db)):
    try:
        return sim_manager.apply_judge_scenario(
            db,
            vehicle_code=req.vehicle_code,
            delay_min=req.delay_min,
            target_ambient_c=req.ambient_temp_c,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/settings/no-sensor")
def toggle_no_sensor(req: NoSensorRequest, db: Session = Depends(get_db)):
    return sim_manager.set_no_sensor_mode(db, enabled=req.enabled)


@app.post("/api/events/replan")
def manual_replan(db: Session = Depends(get_db)):
    return sim_manager.replan_fair(db, "Manual dispatcher re-plan", auto_apply=False)


@app.post("/api/plan/approve")
def approve_plan(req: PlanApprovalRequest = PlanApprovalRequest(), db: Session = Depends(get_db)):
    try:
        state = sim_manager.approve_proposed_plan(
            db,
            plan_id=req.plan_id,
            proposed_plan=req.proposed_plan,
        )
        if not os.getenv("PYTEST_CURRENT_TEST") and settings.telegram_bot_token.strip() and state.get("active_plan"):
            import json as _json
            active_plan = state["active_plan"]
            try:
                configured_chats = _json.loads(settings.telegram_driver_chats_json or "{}")
            except Exception:
                configured_chats = {}
            # For EVERY truck in the approved plan, send:
            #  1) that driver's specific PDF + stop-by-stop text
            #  2) the All-Trucks overview PDF + fleet summary text (at most once per distinct chat_id)
            all_active_trucks = sorted({s["vehicle_code"] for s in active_plan.get("stops", [])})
            default_chat = settings.telegram_default_chat_id.strip()
            sent_all_chats: set[str] = set()

            for v_code in all_active_trucks:
                target_chat = str(configured_chats.get(v_code) or default_chat).strip()
                if not target_chat:
                    continue
                include_all = target_chat not in sent_all_chats
                try:
                    send_driver_telegram(
                        active_plan,
                        v_code,
                        chat_id=target_chat,
                        include_all_pdf=include_all,
                    )
                    if include_all:
                        sent_all_chats.add(target_chat)
                except Exception as tg_exc:
                    logger.warning("Auto Telegram dispatch skipped for %s: %s", v_code, tg_exc)
        return state
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/plan/reject")
def reject_plan(req: PlanApprovalRequest = PlanApprovalRequest(), db: Session = Depends(get_db)):
    try:
        return sim_manager.reject_proposed_plan(db, plan_id=req.plan_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# ----------------------- DATA CRUD (ACT TOOLS) -----------------------

@app.post("/api/batches")
def upsert_batch(req: UpsertBatchRequest, db: Session = Depends(get_db)):
    res = tool_upsert_batch(db, req.code, req.crop_code, req.origin_code, req.weight_kg, req.harvest_age_hours)
    if "error" in res:
        raise HTTPException(status_code=400, detail=res["error"])
    return res


@app.delete("/api/batches/{batch_code}")
def delete_batch(batch_code: str, db: Session = Depends(get_db)):
    res = tool_remove_inventory_batch(db, batch_code)
    if "error" in res:
        raise HTTPException(status_code=404, detail=res["error"])
    return {"deleted": batch_code, "state": sim_manager.get_state(db)}


@app.post("/api/vehicles")
def upsert_vehicle(req: UpsertVehicleRequest, db: Session = Depends(get_db)):
    res = tool_upsert_vehicle(db, req.code, req.name, req.vehicle_type, req.capacity_kg, req.avg_speed_kmh)
    if "error" in res:
        raise HTTPException(status_code=400, detail=res["error"])
    return res


@app.post("/api/farms")
def upsert_farm(req: UpsertFarmRequest, db: Session = Depends(get_db)):
    res = tool_upsert_farm(db, req.code, req.name, req.lat, req.lon)
    if "error" in res:
        raise HTTPException(status_code=400, detail=res["error"])
    return res


# ----------------------- PLAN, COMPARE, CROPS, BENCHMARK -----------------------

@app.get("/api/plan")
def get_plan(db: Session = Depends(get_db)):
    return sim_manager.get_plan_view(db)


_PDF_NO_CACHE_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Pragma": "no-cache",
    "Expires": "0",
}


class DriverPdfRequest(BaseModel):
    plan: dict
    vehicle_code: str | None = None


def _pdf_response(plan: dict, vehicle_code: str | None = None) -> Response:
    pdf_bytes = build_driver_trip_pdf(plan, vehicle_code=vehicle_code)
    fname = (
        f"FreshRoute_{vehicle_code.upper()}_Trip_Sheet_v{plan.get('version', 1)}.pdf"
        if vehicle_code and vehicle_code.upper() != "ALL"
        else f"FreshRoute_All_Trucks_Trip_Sheet_v{plan.get('version', 1)}.pdf"
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{fname}"',
            **_PDF_NO_CACHE_HEADERS,
        },
    )


@app.get("/api/plan/driver-pdf")
def download_driver_pdf(vehicle_code: str | None = None, db: Session = Depends(get_db)):
    pv = sim_manager.get_plan_view(db)
    plan = pv.get("proposed") or pv.get("current")
    if not plan:
        raise HTTPException(status_code=404, detail="No plan available")
    return _pdf_response(plan, vehicle_code=vehicle_code)


@app.post("/api/plan/driver-pdf")
def render_driver_pdf(req: DriverPdfRequest):
    if not req.plan:
        raise HTTPException(status_code=400, detail="Plan payload is required")
    return _pdf_response(req.plan, vehicle_code=req.vehicle_code)


@app.get("/api/warehouses")
def get_warehouses(db: Session = Depends(get_db)):
    return sim_manager.get_warehouses_view(db)


@app.post("/api/warehouses/update")
def update_warehouse(req: WarehouseUpdateRequest, db: Session = Depends(get_db)):
    try:
        return sim_manager.update_warehouse(
            db,
            location_code=req.location_code,
            cold_temp_c=req.cold_temp_c,
            cold_capacity_kg=req.cold_capacity_kg,
            restore=req.restore,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/compare")
def get_compare(db: Session = Depends(get_db)):
    return sim_manager.get_compare_view(db)


@app.get("/api/crops")
def list_crops(db: Session = Depends(get_db)):
    crops = db.query(Crop).order_by(Crop.l_ref_hours).all()
    return [
        {
            "code": c.code,
            "name": c.name,
            "l_ref_hours": c.l_ref_hours,
            "t_ref_c": c.t_ref_c,
            "q10": c.q10,
            "chilling_limit_c": c.chilling_limit_c,
            "chilling_sensitivity": c.chilling_sensitivity,
            "ethylene_producer": c.ethylene_producer,
            "ethylene_sensitive": c.ethylene_sensitive,
            "price_per_kg_inr": c.price_per_kg_inr,
            "is_approximate": c.is_approximate,
            "source": c.source,
        }
        for c in crops
    ]


@app.get("/api/events")
def list_events(db: Session = Depends(get_db)):
    return [
        {
            "id": e.id,
            "sim_time_min": e.sim_time_min,
            "event_type": e.event_type,
            "title": e.title,
            "description": e.description,
            "severity": e.severity,
        }
        for e in db.query(Event).order_by(Event.id.desc()).limit(50).all()
    ]


@app.post("/api/benchmark/run")
def execute_benchmark(req: BenchmarkRequest = BenchmarkRequest(), db: Session = Depends(get_db)):
    try:
        return run_benchmark(
            db,
            num_scenarios=req.num_scenarios,
            base_seed=req.base_seed,
            weather_mode=req.weather_mode,
        )
    except Exception as exc:
        logger.exception("Benchmark failed")
        raise HTTPException(status_code=500, detail=f"Benchmark failed: {exc}") from exc


@app.get("/api/benchmark/latest")
def get_latest_benchmark(db: Session = Depends(get_db)):
    run = db.query(BenchmarkRun).order_by(BenchmarkRun.id.desc()).first()
    if not run:
        return run_benchmark(db, num_scenarios=50, base_seed=100, weather_mode="mixed")
    return serialize_benchmark(run)


# ----------------------- AI AGENTS & AGENT ROOM -----------------------

@app.post("/api/agent/command")
def agent_command(req: AgentCommandRequest, db: Session = Depends(get_db)):
    res = orchestrator.handle_command(
        db=db,
        text=req.text,
        trigger_type=req.trigger_type,
        stub_llm=req.stub_llm,
        run_async=req.run_async,
        preferred_language=req.preferred_language,
    )
    res["state"] = sim_manager.get_state(db)
    return res


@app.post("/api/agent/live")
def agent_live(req: AgentCommandRequest, db: Session = Depends(get_db)):
    res = handle_live_voice_query(db=db, text=req.text, preferred_language=req.preferred_language)
    res["state"] = sim_manager.get_state(db)
    return res


@app.get("/api/agent/runs")
def list_agent_runs(limit: int = 12, db: Session = Depends(get_db)):
    runs = db.query(AgentRun).order_by(AgentRun.id.desc()).limit(max(1, min(50, limit))).all()
    return [serialize_agent_run(r) for r in runs]


@app.get("/api/agent/runs/{run_id}")
def get_agent_run(run_id: int, db: Session = Depends(get_db)):
    run = db.query(AgentRun).filter(AgentRun.id == run_id).first()
    if not run:
        raise HTTPException(status_code=404, detail=f"Agent run {run_id} not found")
    return serialize_agent_run(run)


# ----------------------- LOCAL OFFLINE VOICE (FASTER-WHISPER) -----------------------

@app.post("/api/voice/transcribe")
async def voice_transcribe(
    audio: UploadFile = File(...),
    language: str = Form(default="en-IN"),
):
    try:
        data = await audio.read()
        suffix = Path(audio.filename or "clip.webm").suffix or ".webm"
        return transcribe_audio_bytes(data, suffix=suffix, language=language)
    except Exception as exc:
        logger.warning("Local Whisper transcription failed: %s", exc)
        raise HTTPException(
            status_code=503,
            detail=f"Offline voice transcription unavailable ({exc}). Run setup.bat to pre-download faster-whisper model, or use Chrome/Edge Web Speech.",
        ) from exc


@app.post("/api/voice/speak")
def voice_speak(req: VoiceSpeakRequest):
    """Synthesize warm, realistic female speech via Gemini 2.5 Flash Preview TTS."""
    if not settings.llm_configured:
        raise HTTPException(status_code=503, detail="Gemini API key not configured for TTS")
    import base64
    import io
    import wave
    import httpx

    want_hi = req.language.lower().startswith("hi")
    style = (
        "Read this in a very sweet, warm, gentle, friendly Indian female voice in natural Hindi: "
        if want_hi
        else "Read this in a very sweet, warm, gentle, friendly Indian female voice: "
    )
    try:
        resp = httpx.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key={settings.gemini_api_key}",
            json={
                "contents": [{"parts": [{"text": f"{style}{req.text}"}]}],
                "generationConfig": {
                    "responseModalities": ["AUDIO"],
                    "speechConfig": {
                        "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": "Aoede"}}
                    },
                },
            },
            timeout=15.0,
        )
        resp.raise_for_status()
        inline = resp.json()["candidates"][0]["content"]["parts"][0]["inlineData"]
        pcm_bytes = base64.b64decode(inline["data"])
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(24000)
            wf.writeframes(pcm_bytes)
        return Response(content=buf.getvalue(), media_type="audio/wav")
    except Exception as exc:
        logger.warning("Gemini TTS failed: %s", exc)
        raise HTTPException(status_code=502, detail=f"TTS unavailable: {exc}") from exc


# ----------------------- FARMER SMS PREVIEW -----------------------

class TelegramDispatchRequest(BaseModel):
    chat_id: str | None = None
    plan: dict | None = None
    force: bool = False


@app.post("/api/dispatch/telegram/{vehicle_code}")
def dispatch_telegram(
    vehicle_code: str,
    chat_id: str | None = None,
    req: TelegramDispatchRequest | None = None,
    db: Session = Depends(get_db),
):
    plan = req.plan if (req and req.plan) else None
    if not plan:
        pv = sim_manager.get_plan_view(db)
        plan = pv.get("proposed") or pv.get("current")
    if not plan:
        raise HTTPException(status_code=404, detail="No plan available")
    target_chat = (req.chat_id if req and req.chat_id else None) or chat_id
    force = bool(req.force) if req else False
    res = send_driver_telegram(
        plan,
        vehicle_code.upper(),
        chat_id=target_chat,
        force=force,
        include_all_pdf=(vehicle_code.upper() != "ALL"),
    )
    if "error" in res:
        raise HTTPException(status_code=400, detail=res["error"])
    return res


@app.get("/api/sms-preview/{batch_code}")
def farmer_sms_preview(batch_code: str, db: Session = Depends(get_db)):
    batch = db.query(Batch).filter(Batch.code == batch_code).first()
    if not batch:
        raise HTTPException(status_code=404, detail=f"Batch {batch_code} not found")
    veh = db.query(Vehicle).filter(Vehicle.id == batch.assigned_vehicle_id).first() if batch.assigned_vehicle_id else None
    dest = db.query(Location).filter(Location.id == batch.assigned_destination_id).first() if batch.assigned_destination_id else None
    rem_h = remaining_hours(_crop_to_params(batch.crop), batch.current_life_used, batch.current_temp_c)
    rem_p = remaining_pct(batch.current_life_used)
    veh_txt = veh.name if veh else "assigned truck"
    dest_txt = dest.name if dest else "Choithram Mandi"
    return {
        "batch_code": batch.code,
        "farmer_name": batch.farmer_name,
        "farmer_phone": batch.farmer_phone,
        "english": (
            f"FreshRoute Alert: Namaste {batch.farmer_name}, your {batch.weight_kg:.0f} kg {batch.crop.name} "
            f"({batch.code}) has ~{rem_h:.1f} h ({rem_p:.0f}%) shelf life left. "
            f"Pickup by {veh_txt} -> {dest_txt} to protect value."
        ),
        "hindi": (
            f"फ्रेशरूट सूचना: नमस्ते {batch.farmer_name}, आपकी {batch.weight_kg:.0f} किग्रा {batch.crop.name} "
            f"({batch.code}) की अनुमानित ताज़गी ~{rem_h:.1f} घंटे ({rem_p:.0f}%) शेष है। "
            f"नुकसान बचाने के लिए {veh_txt} इसे {dest_txt} पहुँचाएगा।"
        ),
    }


# Serve built frontend for single-port offline demo
FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.exists() and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
