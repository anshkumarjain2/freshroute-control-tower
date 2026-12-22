# FreshRoute — 3-Minute Demo Script, Judge Q&A, Limitations & Scale-Up Path

## 1. 3-Minute Hackathon Demo Script

**[0:00 – 0:25] Hook & Problem**
- *"Every May afternoon in Indore, temperatures cross 42°C. A crate of spinach harvested 4 hours ago spoils far faster than potatoes harvested 26 hours ago — yet most mandis and FPOs still dispatch oldest-harvest-first (FIFO), losing high-value leafy greens on the road."*
- *"FreshRoute combines a Q10 shelf-life physics model, Google OR-Tools routing, and smart rescue options so produce is prioritized by real remaining shelf life and rupees at risk — and runs completely offline on a Windows laptop."*

**[0:25 – 1:10] Control Tower (Live Map + Shock Event)**
- Show **Control Tower** (`May Heatwave`, Seed 42, 18 batches totaling 7,372 kg = 1.76× fleet capacity across Sanwer, Depalpur, Hatod, Betma, Mhow, and Dewas).
- Point out the **offline-safe vector map**, live moving trucks (2 refrigerated + 2 open), **risk-ranked batch countdowns** (`CRITICAL` / `AT RISK` / `SAFE`), and temperature chart.
- Click **Play** (speed `20m/s`) so trucks visibly roll along routes.
- Click **`Delay Truck 2 (+65 min)`** — watch the critical alert fire and FreshRoute **re-plan v2 in under a second**, keeping completed stops fixed and alerting FIFO, FEFO, and FreshRoute simultaneously.
- Click the SMS icon on `B-01` to show the bilingual **English + Hindi farmer SMS preview**.

**[1:10 – 1:50] Plan Screen (Before vs After + Constraints)**
- Switch to **Plan**.
- Point to the **Before (v1) vs After (v2)** vehicle timelines showing how delayed `TRK-2` shifts downstream trips.
- Show **Trip Load vs Capacity** (no trip ever exceeds 100%).
- Highlight **Cold Store & Rescue Assignments**: Rau Cold Store (`3.5°C`, 2,200 kg cap) blocks banana (`13°C` chilling limit), tomato (`10°C`), and potato (`7°C`) so cold storage never causes chilling injury.
- Scroll briefly to the **Approximate Crop Table** showing every `L_ref`, `Q10`, chilling limit, ethylene flag, and `source`.

**[1:50 – 2:45] Compare Screen + 50-Scenario Benchmark**
- Switch to **Compare**.
- Show the **Fair Testing Banner**: identical fleet, capacity, cold store, forecast inputs, and seeded noisy actual travel times & temperatures.
- Highlight the **Seed 42 heatwave result**: FreshRoute cuts spoiled kg by ~58% vs FIFO (`1,330 kg` vs `3,199 kg`), boosts safe delivery to **`66.7%`** (vs `55.6%` FEFO, `33.3%` FIFO), and cuts high-risk harvest-to-delivery time to **`10.17 h`** (vs `13.82 h` FIFO).
- Point to the **Value Attribution** split: how much comes from **priority order** vs **rescue options**.
- Show the **50-Scenario Benchmark** (mixed May heatwave & December, random delays/spikes/outages):
  - FIFO avg loss: **₹98,384** · FEFO: **₹72,884** · FreshRoute: **₹66,123** (**₹32,260/day saved vs FIFO, ₹6,761/day vs FEFO**).
  - Be transparent: *"We also measure where we lose — FreshRoute loses to FIFO in 2/50 runs and to FEFO in 10/50 runs."*

**[2:45 – 3:00] Close & Impact**
- *"Same trucks. Same farms. Same cold store. Just smarter physics-aware dispatch. Built to deploy through Farmer Producer Organisations starting with zero paid APIs."*

---

## 2. 10 Likely Judge Questions & Honest Answers

1. **Why did you use approximate Q10 numbers instead of live lab data?**
   Because real post-harvest kinetics vary by cultivar, maturity, and packaging. Every row in `crops` is explicitly marked `is_approximate=True` with its USDA/FAO/UC Davis/ICAR source. In production, FPOs calibrate `L_ref` and `Q10` per seasonal variety.

2. **How do we know the comparison isn't rigged against FIFO?**
   All strategies share the exact same vehicles, capacities, travel-time noise, temperature noise, and cold store. Planners only see **forecast** data; outcomes are scored on seeded **actual** noise. All learn of a delay at the exact same timestamp.

3. **Why does FreshRoute sometimes lose to FEFO (10/50 scenarios) or FIFO (2/50)?**
   Because planners see forecasts, not future traffic spikes. When a rescued batch takes a lower-price secondary buyer (`0.64x`–`0.72x`) right before traffic clears, or when multi-stop pickup order hits unexpected congestion on a mild December morning, FEFO can occasionally beat it by a small margin. Reporting those losses honestly proves the simulation isn't cherry-picked.

4. **Why not solve the entire multi-trip fleet in one giant OR-Tools call?**
   With 18 batches × 4 trucks × 4 trips, a single global VRPPDP with nonlinear Q10 decay and rescue decisions can time out beyond 5 seconds on a laptop. Wave-by-wave OR-Tools PDP with a greedy fallback guarantees sub-second re-planning during live disruptions.

5. **Does it really handle chilling injury correctly?**
   Yes — below a crop's `chilling_limit_c` (banana `13°C`, tomato `10°C`, potato `7°C`), `effective_shelf_life_hours()` stops biological slowdown and accelerates decay linearly. And `test_below_chilling_limit_uses_life_faster` enforces this in `pytest`.

6. **How do ethylene conflicts work in practice?**
   `has_ethylene_conflict()` flags pairs where one crop emits ethylene (tomato, banana) and the other is sensitive (spinach, coriander, green peas, cauliflower, banana). FreshRoute blocks conflicting mixes in the cold store and avoids co-loading them on enclosed reefers.

7. **What happens if the internet goes down at the mandi or during the demo?**
   FreshRoute has zero runtime internet dependencies: SQLite runs locally, Vite bundles React/Recharts/Leaflet locally, and `MapCanvas` defaults to an offline vector radar grid with SVG markers and optional OSM tile toggle.

8. **Can this switch to PostgreSQL without rewriting code?**
   Yes — change `DATABASE_URL` in `.env` from `sqlite:///./freshroute.db` to `postgresql+psycopg2://...`. All 9 tables use standard SQLAlchemy 2.0 ORM with foreign keys.

9. **What if the cold room fails mid-morning?**
   Click **Cold Room Failure** on the Control Tower. Ambient drift updates the chamber temperature, FreshRoute stops routing new batches into Rau Cold Store, and re-plans remaining loads toward fast Mandi delivery or secondary buyers.

10. **What is the biggest gap before real-world FPO pilots?**
    Connecting real low-cost BLE/MQTT temperature loggers, replacing straight-line `× 1.3` distances with self-hosted road routing (OSRM/Valhalla), and validating actual buyer demand caps and mandi auction prices across seasons.

---

## 3. Known Limitations
- Road distance uses `haversine × 1.3` rather than live turn-by-turn road graphs or real-time traffic APIs.
- Shelf-life parameters are literature-approximate (`Q10` single-curve model; humidity, bruising, and packaging atmosphere are not yet modeled).
- Secondary buyers have fixed price multipliers (`0.72`, `0.64`) without volume caps or bidding latency.
- Single-depot fleet starting at Choithram Mandi; multi-depot / inter-district pooling is future work.
- Farmer SMS preview is simulated offline (no live Twilio/DLT gateway wired).

---

## 4. Scale-Up Path (Production Rollout)
1. **IoT Sensors over MQTT**: Low-cost ESP32 + SHT40 temperature/humidity probes on crates and reefers publishing to a local Mosquitto broker -> FastAPI ingestion worker -> `temperature_readings`.
2. **Self-Hosted Road Routing**: Deploy **OSRM** or **Valhalla** on an OpenStreetMap Madhya Pradesh extract for exact farm-to-mandi travel times (still zero paid API keys).
3. **Database & Workers**: Switch `DATABASE_URL` to **PostgreSQL** with TimescaleDB for high-frequency sensor logs; offload batch OR-Tools solves & nightly benchmarks to **Celery/RQ** background workers.
4. **Dispatcher Auth & Bilingual Mobile Alerts**: Role-based login for FPO dispatchers; connect DLT-approved Hindi/English SMS & WhatsApp templates for farm pickup ETAs and rescue approvals.
5. **FPO Rollout**: Pilot with 1–2 Indore/Dewas **Farmer Producer Organisations** during peak tomato and leafy-green harvest seasons, logging predicted vs actual mandi auction deductions to continuously calibrate crop `L_ref` and `Q10`.
