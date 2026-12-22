# FreshRoute — 3-Minute Demo Script, Judge Q&A, Limitations & Scale-Up Path

## 1. The 5-Command Live Demo Script (3 Minutes)

**[0:00 – 0:25] Hook**
- May afternoon in Indore hits `42°C+`. Spinaches spoil 20× faster than potatoes, yet FIFO dispatches oldest harvests first.
- FreshRoute pairs a Q10 + chilling-injury physics engine, Google OR-Tools routing, and approval-gated **CrewAI agents (Gemini 3.6 Flash)** — working offline on a laptop when internet drops.

**[0:25 – 1:10] Step 1 & 2 (Voice / Typed Hinglish)**
1. Say or click: **`"What is most at risk right now?"`** → Rule router hits `get_risk_list` in milliseconds (0 LLM cost) and speaks the exact top-risk batches, hours left, and ₹ at risk.
2. Say or click: **`"Truck 2 do ghante late hai"`** → `TRK-2` delays `+120 min`, planner immediately proposes **v2** (active plan stays **v1**!), and the **5-agent CrewAI sequential crew** lights up the **Agent Room** (`Risk Analyst → Logistics Planner → Rescue Broker → Safety Auditor → Communicator`).

**[1:10 – 1:55] Step 3 & 4 (Explain + Explicit Approval)**
3. Say or click: **`"Why did you suggest that change?"`** → Reads the exact plain-English numeric justification.
4. Show the **Plan** tab: **Proposed v2** vs **Active v1** vs **Baseline v1**, capacity chart (≤100%), chilling-safe cold store, and bilingual driver/farmer messages.
5. Say or click: **`"Haan, plan apply karo"`** → Promotes **v2** to active! Nothing applied without explicit approval.

**[1:55 – 2:45] Step 5 (Fair Comparison + 50-Scenario Benchmark)**
6. Say or click: **`"FIFO se compare karo"`** → Navigates straight to **Compare**.
7. Show **Fair Testing** (identical noisy actuals across FIFO, FEFO, FreshRoute) and the **50-scenario benchmark**:
   - FIFO avg loss: **₹98,384** · FEFO: **₹72,884** · FreshRoute: **₹66,123** (**₹32,260/day saved vs FIFO, ₹6,761/day vs FEFO**).
   - Honest failure count: FreshRoute loses **`2 / 50`** vs FIFO and **`10 / 50`** vs FEFO.

**[2:45 – 3:00] Close**
- Same trucks, same farms, same cold store — physics-aware dispatch + human-in-the-loop AI ready for FPO rollout.

---

## 2. 10 Likely Judge Questions & Honest Answers
1. **Can the LLM hallucinate shelf life or truck routes?** No. Agents never compute math — they only call Python tools, and `validate_planner_numbers` + `audit_plan_in_code` guardrails reject mismatched numbers (max 2 retries). Code has the final say.
2. **What if the internet dies mid-pitch?** Core engine, planner, UI, offline vector map, rule-based EN/HI/Hinglish commands, template explanations, approval gate, and `faster-whisper` local voice all keep working cleanly (`Offline mode` badge shown).
3. **Why did you keep a human approval gate?** Real FPO dispatchers cannot let an LLM silently reroute paid drivers or send perishable produce to a 64% buyer. Agents **propose**; humans **approve**.
4. **Why does FreshRoute lose 10/50 times to FEFO and 2/50 to FIFO?** Forecasts lack future traffic noise. On mild December mornings or when congestion hits right after a discounted rescue diversion, FEFO can occasionally edge it out. Reporting losses honestly keeps the benchmark credible.
5. **Are crop shelf-life numbers lab-exact?** No — every row in `crops` is marked `is_approximate=True` with its USDA/FAO/UC Davis/ICAR source.
6. **How do you defend against prompt injection via farm/batch text?** Database outputs are wrapped inside `<db_data>...</db_data>` and agents are instructed to treat them purely as data; sensitive actions require explicit user approval.
7. **Does chilling injury really make shelf life shorter?** Yes — below `chilling_limit_c` (banana `13°C`, tomato `10°C`, potato `7°C`), `L_eff(T)` drops sharply and `test_below_chilling_limit_uses_life_faster` verifies it.
8. **How fast is CrewAI re-planning?** Rule-matched direct commands take `<20 ms` (0 LLM). On disruptions, the OR-Tools proposal appears immediately (`2s` agent cap) while the 5-agent sequential crew runs via `kickoff_async` in the background (60s timeout fallback).
9. **Can we swap SQLite for PostgreSQL?** Yes — change `DATABASE_URL` in `backend/.env`. All 11 tables use SQLAlchemy 2.1 ORM with foreign keys.
10. **What prevents a demo freeze?** Fixed Seed `42`, one-button Reset Demo with confirmation dialog, `CREWAI_TRACING_ENABLED=false`, greedy fallback if OR-Tools times out, and local SVG map markers when tiles fail.

---

## 3. Limitations & Scale-Up Path
- **Limitations**: Straight-line `× 1.3` distance approximation; single-curve Q10 model without humidity/bruising; fixed secondary buyer multipliers; single depot at Choithram Mandi.
- **Scale-Up**:
  1. **IoT Sensors over MQTT**: ESP32 + SHT40 probes streaming into Mosquitto → FastAPI → `temperature_readings`.
  2. **Self-Hosted Road Routing**: OSRM / Valhalla with OpenStreetMap Madhya Pradesh extract (zero paid API keys).
  3. **PostgreSQL + Task Queue**: Switch `DATABASE_URL` to PostgreSQL/TimescaleDB and move heavy solves/benchmarks to Celery/RQ workers.
  4. **FPO Rollout**: Pilot with Indore/Dewas Farmer Producer Organisations using real mandi deduction logs to calibrate `L_ref` and `Q10`, plus DLT-approved Hindi/English SMS & WhatsApp alerts.
