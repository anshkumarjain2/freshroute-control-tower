"""FreshRoute FastAPI application.

REST API documented automatically at /docs.
Also serves the built Vite frontend from frontend/dist when present (single-port offline demo).
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from app.benchmark import run_benchmark, serialize_benchmark
from app.config import configure_logging
from app.database import SessionLocal, get_db, init_db
from app.models import Batch, BenchmarkRun, Crop, Event, Location, Vehicle
from app.schemas import (
    BenchmarkRequest,
    DelayTruck2Request,
    ResetRequest,
    TempSpikeRequest,
    TickRequest,
)
from app.shelf_life import remaining_hours, remaining_pct
from app.seed import _crop_to_params
from app.simulation import sim_manager

configure_logging()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        sim_manager.ensure_initialized(db)
        logger.info("FreshRoute API ready (SQLite/PostgreSQL initialized).")
    finally:
        db.close()
    yield


app = FastAPI(
    title="FreshRoute API",
    version="1.0.0",
    description=(
        "Perishable produce shelf-life prediction, OR-Tools delivery & rescue optimization, "
        "live simulation, and fair FIFO/FEFO/FreshRoute benchmarking."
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
    return {"status": "ok", "service": "freshroute", "version": "1.0.0"}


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


@app.post("/api/events/delay-truck2")
def delay_truck2(req: DelayTruck2Request = DelayTruck2Request(), db: Session = Depends(get_db)):
    try:
        return sim_manager.trigger_delay_truck2(db, delay_min=req.delay_min)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/events/temp-spike")
def temp_spike(req: TempSpikeRequest = TempSpikeRequest(), db: Session = Depends(get_db)):
    return sim_manager.trigger_temp_spike(db, delta_c=req.delta_c)


@app.post("/api/events/cold-room-failure")
def cold_room_failure(db: Session = Depends(get_db)):
    return sim_manager.trigger_cold_room_failure(db)


@app.post("/api/events/replan")
def manual_replan(db: Session = Depends(get_db)):
    return sim_manager.replan_fair(db, "Manual dispatcher re-plan")


@app.get("/api/plan")
def get_plan(db: Session = Depends(get_db)):
    return sim_manager.get_plan_view(db)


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
        return None
    return serialize_benchmark(run)


@app.get("/api/sms-preview/{batch_code}")
def farmer_sms_preview(batch_code: str, db: Session = Depends(get_db)):
    """Bonus feature: bilingual Hindi & English SMS preview for farmers."""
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
