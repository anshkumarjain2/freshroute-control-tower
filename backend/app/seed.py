"""Deterministic seed data for Indore region demo scenario.

Locations: Sanwer, Depalpur, Hatod, Betma, Mhow, Dewas (farms),
Choithram Mandi Indore (main market), Rau Cold Store (cold store),
Vijay Nagar Local Mart & Pithampur Institutional Kitchen (secondary buyers).
"""
from __future__ import annotations

import logging
import random
from sqlalchemy.orm import Session

from app.models import (
    AgentRun,
    AgentStep,
    Batch,
    BenchmarkRun,
    Crop,
    Event,
    Location,
    Plan,
    PlanStop,
    TemperatureReading,
    Vehicle,
)
from app.shelf_life import (
    CropParams,
    ambient_temp_c,
    integrate_life_used,
    remaining_hours,
    risk_tier,
    vehicle_temp_c,
)

logger = logging.getLogger(__name__)

# Approximate post-harvest shelf-life table (ALL marked is_approximate=True)
CROPS_DATA = [
    {
        "code": "spinach",
        "name": "Spinach",
        "l_ref_hours": 34.0,
        "t_ref_c": 20.0,
        "q10": 2.5,
        "chilling_limit_c": 0.0,
        "chilling_sensitivity": 0.15,
        "optimal_temp_min_c": 0.5,
        "optimal_temp_max_c": 3.0,
        "ethylene_producer": False,
        "ethylene_sensitive": True,
        "price_per_kg_inr": 48.0,
        "is_high_risk_default": True,
        "is_approximate": True,
        "source": "Approx: USDA Handbook 66 & ICAR leafy-green respiration ranges",
    },
    {
        "code": "coriander",
        "name": "Coriander",
        "l_ref_hours": 38.0,
        "t_ref_c": 20.0,
        "q10": 2.5,
        "chilling_limit_c": 0.0,
        "chilling_sensitivity": 0.15,
        "optimal_temp_min_c": 0.5,
        "optimal_temp_max_c": 4.0,
        "ethylene_producer": False,
        "ethylene_sensitive": True,
        "price_per_kg_inr": 65.0,
        "is_high_risk_default": True,
        "is_approximate": True,
        "source": "Approx: FAO Fresh Herb Handling & ICAR-IIHR guidelines",
    },
    {
        "code": "green_peas",
        "name": "Green Peas",
        "l_ref_hours": 52.0,
        "t_ref_c": 20.0,
        "q10": 2.3,
        "chilling_limit_c": 0.0,
        "chilling_sensitivity": 0.15,
        "optimal_temp_min_c": 0.5,
        "optimal_temp_max_c": 4.0,
        "ethylene_producer": False,
        "ethylene_sensitive": True,
        "price_per_kg_inr": 72.0,
        "is_high_risk_default": True,
        "is_approximate": True,
        "source": "Approx: USDA Handbook 66 (sweet pea sugar loss kinetics)",
    },
    {
        "code": "cauliflower",
        "name": "Cauliflower",
        "l_ref_hours": 60.0,
        "t_ref_c": 20.0,
        "q10": 2.2,
        "chilling_limit_c": 0.0,
        "chilling_sensitivity": 0.15,
        "optimal_temp_min_c": 1.0,
        "optimal_temp_max_c": 4.0,
        "ethylene_producer": False,
        "ethylene_sensitive": True,
        "price_per_kg_inr": 38.0,
        "is_high_risk_default": False,
        "is_approximate": True,
        "source": "Approx: FAO Post-Harvest Compendium (Brassicas)",
    },
    {
        "code": "tomato",
        "name": "Tomato",
        "l_ref_hours": 96.0,
        "t_ref_c": 20.0,
        "q10": 2.0,
        "chilling_limit_c": 10.0,
        "chilling_sensitivity": 0.22,
        "optimal_temp_min_c": 11.0,
        "optimal_temp_max_c": 15.0,
        "ethylene_producer": True,
        "ethylene_sensitive": False,
        "price_per_kg_inr": 34.0,
        "is_high_risk_default": False,
        "is_approximate": True,
        "source": "Approx: UC Davis Postharvest Center (chilling <10°C)",
    },
    {
        "code": "banana",
        "name": "Banana",
        "l_ref_hours": 108.0,
        "t_ref_c": 20.0,
        "q10": 2.1,
        "chilling_limit_c": 13.0,
        "chilling_sensitivity": 0.28,
        "optimal_temp_min_c": 13.0,
        "optimal_temp_max_c": 16.0,
        "ethylene_producer": True,
        "ethylene_sensitive": True,
        "price_per_kg_inr": 42.0,
        "is_high_risk_default": False,
        "is_approximate": True,
        "source": "Approx: FAO Banana Ripening Guide (chilling <13°C)",
    },
    {
        "code": "potato",
        "name": "Potato",
        "l_ref_hours": 720.0,
        "t_ref_c": 20.0,
        "q10": 1.8,
        "chilling_limit_c": 7.0,
        "chilling_sensitivity": 0.20,
        "optimal_temp_min_c": 7.0,
        "optimal_temp_max_c": 12.0,
        "ethylene_producer": False,
        "ethylene_sensitive": False,
        "price_per_kg_inr": 24.0,
        "is_high_risk_default": False,
        "is_approximate": True,
        "source": "Approx: ICAR-CPRI Indore/MP potato storage manual",
    },
]

LOCATIONS_DATA = [
    {
        "code": "mandi_choithram",
        "name": "Choithram Mandi, Indore",
        "location_type": "main_market",
        "lat": 22.6838,
        "lon": 75.8569,
        "cold_capacity_kg": 0.0,
        "cold_temp_c": None,
        "price_multiplier": 1.0,
        "notes": "Main wholesale market & fleet depot",
    },
    {
        "code": "farm_sanwer",
        "name": "Sanwer FPO Collection",
        "location_type": "farm",
        "lat": 22.9718,
        "lon": 75.8295,
        "cold_capacity_kg": 0.0,
        "cold_temp_c": None,
        "price_multiplier": 1.0,
        "notes": "Northern cluster (~32 km)",
    },
    {
        "code": "farm_depalpur",
        "name": "Depalpur FPO Collection",
        "location_type": "farm",
        "lat": 22.8490,
        "lon": 75.5446,
        "cold_capacity_kg": 0.0,
        "cold_temp_c": None,
        "price_multiplier": 1.0,
        "notes": "North-west cluster (~37 km)",
    },
    {
        "code": "farm_hatod",
        "name": "Hatod FPO Collection",
        "location_type": "farm",
        "lat": 22.8012,
        "lon": 75.7366,
        "cold_capacity_kg": 0.0,
        "cold_temp_c": None,
        "price_multiplier": 1.0,
        "notes": "Near-west vegetable belt (~18 km)",
    },
    {
        "code": "farm_betma",
        "name": "Betma FPO Collection",
        "location_type": "farm",
        "lat": 22.6889,
        "lon": 75.6119,
        "cold_capacity_kg": 0.0,
        "cold_temp_c": None,
        "price_multiplier": 1.0,
        "notes": "Western Dhar-road cluster (~25 km)",
    },
    {
        "code": "farm_mhow",
        "name": "Mhow FPO Collection",
        "location_type": "farm",
        "lat": 22.5524,
        "lon": 75.7565,
        "cold_capacity_kg": 0.0,
        "cold_temp_c": None,
        "price_multiplier": 1.0,
        "notes": "Southern highland belt (~18 km)",
    },
    {
        "code": "farm_dewas",
        "name": "Dewas FPO Collection",
        "location_type": "farm",
        "lat": 22.9676,
        "lon": 76.0534,
        "cold_capacity_kg": 0.0,
        "cold_temp_c": None,
        "price_multiplier": 1.0,
        "notes": "North-east highway cluster (~38 km)",
    },
    {
        "code": "cold_rau",
        "name": "Rau Cold Store",
        "location_type": "cold_store",
        "lat": 22.6345,
        "lon": 75.8150,
        "cold_capacity_kg": 2200.0,
        "cold_temp_c": 3.5,
        "price_multiplier": 0.90,
        "notes": "3.5°C chamber; 2200 kg cap; unsuitable for chilling-sensitive crops",
    },
    {
        "code": "buyer_vijaynagar",
        "name": "Vijay Nagar Local Mart",
        "location_type": "secondary_buyer",
        "lat": 22.7533,
        "lon": 75.8937,
        "cold_capacity_kg": 0.0,
        "cold_temp_c": None,
        "price_multiplier": 0.72,
        "notes": "Fast retail rescue buyer (72% mandi price)",
    },
    {
        "code": "buyer_pithampur",
        "name": "Pithampur Kitchens",
        "location_type": "secondary_buyer",
        "lat": 22.6013,
        "lon": 75.6845,
        "cold_capacity_kg": 0.0,
        "cold_temp_c": None,
        "price_multiplier": 0.64,
        "notes": "Institutional canteen near Betma/Mhow (64% mandi price)",
    },
]

# Total single-round fleet capacity = 4,200 kg (2 refrigerated + 2 open)
VEHICLES_DATA = [
    {
        "code": "TRK-1",
        "name": "Truck 1 (Reefer)",
        "vehicle_type": "refrigerated",
        "capacity_kg": 1200.0,
        "target_temp_c": 4.0,
        "avg_speed_kmh": 34.0,
        "max_trips": 4,
    },
    {
        "code": "TRK-2",
        "name": "Truck 2 (Reefer)",
        "vehicle_type": "refrigerated",
        "capacity_kg": 1100.0,
        "target_temp_c": 4.0,
        "avg_speed_kmh": 32.0,
        "max_trips": 4,
    },
    {
        "code": "TRK-3",
        "name": "Truck 3 (Open)",
        "vehicle_type": "open",
        "capacity_kg": 1000.0,
        "target_temp_c": None,
        "avg_speed_kmh": 30.0,
        "max_trips": 4,
    },
    {
        "code": "TRK-4",
        "name": "Truck 4 (Open)",
        "vehicle_type": "open",
        "capacity_kg": 900.0,
        "target_temp_c": None,
        "avg_speed_kmh": 28.0,
        "max_trips": 4,
    },
]

FARMER_NAMES = [
    "Ramesh Patidar", "Sunita Verma", "Mahesh Choudhary", "Kavita Yadav",
    "Rajesh Sharma", "Deepak Tiwari", "Anita Malviya", "Harish Rathore",
    "Rekha Solanki", "Vijay Nagar FPO", "Dinesh Pawar", "Meena Joshi",
    "Santosh Thakur", "Kiran Panchal", "Ashok Parmar", "Pooja Kushwah",
    "Gopal Mandloi", "Neha Chauhan",
]


def _crop_to_params(crop: Crop) -> CropParams:
    return CropParams(
        code=crop.code,
        name=crop.name,
        l_ref_hours=crop.l_ref_hours,
        t_ref_c=crop.t_ref_c,
        q10=crop.q10,
        chilling_limit_c=crop.chilling_limit_c,
        chilling_sensitivity=crop.chilling_sensitivity,
        ethylene_producer=crop.ethylene_producer,
        ethylene_sensitive=crop.ethylene_sensitive,
        price_per_kg_inr=crop.price_per_kg_inr,
    )


def generate_batch_specs(seed: int = 42, weather_mode: str = "may_heatwave") -> list[dict]:
    """Generate 18 deterministic batches totaling ~6,800-7,500 kg (1.6x-1.8x fleet cap).

    Intentionally mixes older hardy harvests (e.g., potato/tomato harvested earlier)
    with newer fragile harvests (spinach/coriander/peas) so FIFO, FEFO, and FreshRoute
    make meaningfully different decisions.
    """
    rng = random.Random(seed)
    farm_codes = [
        "farm_sanwer",
        "farm_depalpur",
        "farm_hatod",
        "farm_betma",
        "farm_mhow",
        "farm_dewas",
    ]
    # Base blueprint ensures every farm and crop is represented and load is ~1.7x fleet cap (7140 kg)
    blueprint = [
        # (farm_code, crop_code, base_kg, base_harvest_age_hours, pre_aged_min)
        ("farm_dewas", "spinach", 340, 1.0, 0),
        ("farm_sanwer", "coriander", 280, 1.2, 0),
        ("farm_depalpur", "green_peas", 420, 2.5, 0),
        ("farm_hatod", "spinach", 310, 1.3, 0),
        ("farm_betma", "coriander", 260, 1.5, 0),
        ("farm_mhow", "green_peas", 390, 2.2, 0),
        ("farm_sanwer", "cauliflower", 430, 5.0, 0),
        ("farm_dewas", "cauliflower", 410, 6.0, 0),
        ("farm_depalpur", "tomato", 480, 10.0, 0),
        ("farm_betma", "tomato", 460, 12.0, 0),
        ("farm_hatod", "banana", 440, 11.0, 0),
        ("farm_mhow", "banana", 400, 9.5, 0),
        ("farm_sanwer", "potato", 560, 20.0, 0),
        ("farm_depalpur", "potato", 520, 22.0, 0),
        ("farm_dewas", "potato", 480, 18.0, 0),
        ("farm_mhow", "spinach", 290, 0.3, 0),
        ("farm_betma", "green_peas", 360, 1.8, 0),
        ("farm_hatod", "tomato", 450, 8.5, 0),
    ]

    # Small seed-dependent jitter so 50-scenario benchmark tests diverse conditions
    specs = []
    for idx, (farm, crop, base_kg, base_age_h, _pre) in enumerate(blueprint):
        weight_jitter = rng.uniform(0.88, 1.12)
        age_jitter = rng.uniform(-0.8, 1.1)
        if seed != 42 and idx % 3 == 0:
            # Shuffle farm assignments slightly for non-default benchmark seeds
            farm = rng.choice(farm_codes)
        weight_kg = round(base_kg * weight_jitter, 0)
        age_hours = max(0.5, base_age_h + age_jitter)
        # In heatwave mode, also slightly vary initial life used to represent field exposure
        field_exposure_extra = rng.uniform(0.0, 0.06) if weather_mode == "may_heatwave" else rng.uniform(0.0, 0.02)
        specs.append(
            {
                "code": f"B-{idx + 1:02d}",
                "origin_code": farm,
                "crop_code": crop,
                "weight_kg": weight_kg,
                "harvest_time_min": -int(round(age_hours * 60)),
                "field_exposure_extra": field_exposure_extra,
                "farmer_name": FARMER_NAMES[idx % len(FARMER_NAMES)],
                "farmer_phone": f"+91-98260-{10100 + idx * 37:05d}",
            }
        )
    return specs


def reset_and_seed_db(
    db: Session,
    seed: int = 42,
    weather_mode: str = "may_heatwave",
    clear_benchmarks: bool = False,
) -> dict:
    """Clear operational tables and seed fresh deterministic demo data."""
    # Delete child tables first to honor foreign keys (agent_steps -> agent_runs -> plans)
    db.query(AgentStep).delete()
    db.query(AgentRun).delete()
    db.query(PlanStop).delete()
    db.query(Plan).delete()
    db.query(TemperatureReading).delete()
    db.query(Event).delete()
    db.query(Batch).delete()
    if clear_benchmarks:
        db.query(BenchmarkRun).delete()
    db.commit()

    # Upsert crops
    crops_by_code: dict[str, Crop] = {c.code: c for c in db.query(Crop).all()}
    for cdata in CROPS_DATA:
        if cdata["code"] not in crops_by_code:
            c = Crop(**cdata)
            db.add(c)
            db.flush()
            crops_by_code[c.code] = c
        else:
            existing = crops_by_code[cdata["code"]]
            for k, v in cdata.items():
                setattr(existing, k, v)

    # Upsert locations
    locs_by_code: dict[str, Location] = {l.code: l for l in db.query(Location).all()}
    for ldata in LOCATIONS_DATA:
        if ldata["code"] not in locs_by_code:
            loc = Location(**ldata)
            db.add(loc)
            db.flush()
            locs_by_code[loc.code] = loc

    mandi = locs_by_code["mandi_choithram"]

    # Upsert / reset vehicles
    vehs_by_code: dict[str, Vehicle] = {v.code: v for v in db.query(Vehicle).all()}
    amb_now = ambient_temp_c(0.0, weather_mode)
    for vdata in VEHICLES_DATA:
        if vdata["code"] not in vehs_by_code:
            veh = Vehicle(
                code=vdata["code"],
                name=vdata["name"],
                vehicle_type=vdata["vehicle_type"],
                capacity_kg=vdata["capacity_kg"],
                target_temp_c=vdata["target_temp_c"],
                avg_speed_kmh=vdata["avg_speed_kmh"],
                home_location_id=mandi.id,
                current_lat=mandi.lat,
                current_lon=mandi.lon,
                status="idle",
                delay_minutes=0.0,
                active_temp_c=(
                    vdata["target_temp_c"]
                    if vdata["vehicle_type"] == "refrigerated"
                    else round(amb_now + 1.5, 1)
                ),
                max_trips=vdata["max_trips"],
            )
            db.add(veh)
            db.flush()
            vehs_by_code[veh.code] = veh
        else:
            veh = vehs_by_code[vdata["code"]]
            veh.current_lat = mandi.lat
            veh.current_lon = mandi.lon
            veh.status = "idle"
            veh.delay_minutes = 0.0
            veh.active_temp_c = (
                vdata["target_temp_c"]
                if vdata["vehicle_type"] == "refrigerated"
                else round(amb_now + 1.5, 1)
            )

    # Seed 18 batches and compute realistic life used from harvest until t=0 (06:00 AM)
    specs = generate_batch_specs(seed=seed, weather_mode=weather_mode)
    rng = random.Random(seed + 1000)
    total_kg = 0.0
    for spec in specs:
        crop = crops_by_code[spec["crop_code"]]
        origin = locs_by_code[spec["origin_code"]]
        cparams = _crop_to_params(crop)

        # Simulate field waiting from harvest_time_min to t=0 at ambient (shaded shed: -2°C cooler than peak sun)
        def _field_temp(t_min: float) -> float:
            return ambient_temp_c(t_min, weather_mode) - 2.0

        life_used = integrate_life_used(
            cparams,
            initial_life_used=spec["field_exposure_extra"],
            start_min=spec["harvest_time_min"],
            end_min=0.0,
            temp_fn=_field_temp,
        )
        # Keep batches realistic (at least 18% remaining at t=0 for main demo except extreme heatwave)
        life_used = min(life_used, 0.80 if weather_mode == "may_heatwave" else 0.65)
        init_temp = round(_field_temp(0.0), 1)
        rem_h = remaining_hours(cparams, life_used, init_temp)
        tier_color, _label = risk_tier(life_used, rem_h)
        is_high_risk = crop.is_high_risk_default or tier_color in ("red", "amber")

        batch = Batch(
            code=spec["code"],
            scenario_seed=seed,
            weather_mode=weather_mode,
            crop_id=crop.id,
            origin_location_id=origin.id,
            harvest_time_min=spec["harvest_time_min"],
            weight_kg=spec["weight_kg"],
            initial_temp_c=init_temp,
            initial_life_used=round(life_used, 5),
            current_life_used=round(life_used, 5),
            current_temp_c=init_temp,
            status="waiting",
            is_high_risk=is_high_risk,
            farmer_name=spec["farmer_name"],
            farmer_phone=spec["farmer_phone"],
        )
        db.add(batch)
        db.flush()
        total_kg += spec["weight_kg"]

        # Seed initial temperature reading
        db.add(
            TemperatureReading(
                batch_id=batch.id,
                location_id=origin.id,
                sim_time_min=0.0,
                forecast_temp_c=init_temp,
                actual_temp_c=round(init_temp + rng.uniform(-0.8, 1.2), 1),
                source="ambient",
            )
        )

    # Seed clean morning baseline time series (05:30 to 06:00) for Ambient, Reefer, and Cold Store
    cold_store = locs_by_code["cold_rau"]
    cold_t = cold_store.cold_temp_c or 3.5
    for t_step in (-30.0, -20.0, -10.0, 0.0):
        amb_step = round(ambient_temp_c(t_step, weather_mode), 1)
        db.add(
            TemperatureReading(
                location_id=cold_store.id,
                sim_time_min=t_step,
                forecast_temp_c=cold_t,
                actual_temp_c=cold_t,
                source="cold_store",
            )
        )
        for veh in vehs_by_code.values():
            v_t = round(
                vehicle_temp_c(veh.vehicle_type, veh.target_temp_c, amb_step, 0.0),
                1,
            )
            db.add(
                TemperatureReading(
                    vehicle_id=veh.id,
                    sim_time_min=t_step,
                    forecast_temp_c=v_t,
                    actual_temp_c=round(v_t + rng.uniform(-0.4, 0.6), 1),
                    source="sensor_sim",
                )
            )

    db.add(
        Event(
            sim_time_min=0.0,
            event_type="weather_change",
            title=f"Scenario initialized ({weather_mode.replace('_', ' ').title()})",
            description=(
                f"Seed {seed} loaded: {len(specs)} batches totaling {total_kg:.0f} kg "
                f"({total_kg / 4200.0:.2f}x one round of 4,200 kg fleet capacity) "
                f"at ambient {amb_now:.1f}°C."
            ),
            severity="info",
        )
    )

    db.commit()
    logger.info("Seeded DB: seed=%s weather=%s batches=%d total_kg=%.0f", seed, weather_mode, len(specs), total_kg)
    return {
        "seed": seed,
        "weather_mode": weather_mode,
        "batches": len(specs),
        "total_kg": total_kg,
        "fleet_capacity_kg": 4200.0,
        "load_ratio": round(total_kg / 4200.0, 2),
    }
