# FreshRoute — 3-Minute Demo Script, Judge Q&A, Limitations & Scale-Up Path

## 1. The 5-Command Live Demo Script (3 Minutes)

**[0:00 – 0:25] Hook**
- May afternoon in Indore hits `42°C+`. Spinaches spoil 20× faster than potatoes, yet FIFO dispatches oldest harvests first.
- FreshRoute pairs a Q10 + chilling-injury physics engine, Google OR-Tools routing, **3-agent shared-memory orchestration (`gemini/gemini-3-flash-preview`)**, neural female voice (`Aoede`), and **1-click Telegram Driver PDF dispatch** — working offline when internet drops.

**[0:25 – 1:10] Step 1 & 2 (Floating Copilot or Live Voice Agent)**
1. Open the bottom-right **FreshRoute Copilot** (or click **Live** next to **Reset**) and ask: **`"What is most at risk?"`** → Rule router hits `get_risk_list` in milliseconds (0 LLM cost) and speaks the exact top-risk batches, hours left, and ₹ at risk.
2. Command: **`"Truck 2 do ghante late hai"`** → `TRK-2` delays `+120 min`, planner immediately proposes **v2** (active plan stays **v1**!), the **3-agent shared-memory crew** (`Orchestrator ↔ Inventory & Cold-Chain Manager ↔ Fleet & Route Manager`) updates the Copilot status strip, and replies with a **plain-language solution** explaining which crops moved to faster trucks or cold storage.

**[1:10 – 1:55] Step 3 & 4 (Plan Map, Approval & Telegram Driver Dispatch)**
3. Open the **Plan** tab and filter by **`TRK-3`** (or **`TRK-1`**) to show its interactive **Google/OSM Route Map**, step-by-step trip flow cards, and **Download Driver PDF**.
4. Click **Approve** (or say **`"Haan, plan apply karo"`**) → Promotes **v2** to active and automatically sends the updated route summary + **Driver Trip Sheet PDF** to the drivers on **Telegram** (and updates the mobile **`/driver/TRK-1`** screen).
5. Show the **Warehouses** tab's **Manual Inventory & Trip Planner** (add/remove batches and replan) and the **Plan** tab's **Manual Fleet & Trip Planner** (add trucks and replan).

**[1:55 – 2:45] Step 5 (Fair Comparison + 50-Scenario Benchmark)**
6. Say or click: **`"FIFO se compare karo"`** → Navigates straight to **Compare**.
7. Show **Fair Testing** (identical noisy actuals across FIFO, FEFO, FreshRoute) and the **50-scenario benchmark**:
   - FIFO avg loss: **₹98,384** · FEFO: **₹72,884** · FreshRoute: **₹66,123** (**₹32,260/day saved vs FIFO, ₹6,761/day vs FEFO**).
   - Honest failure count: FreshRoute loses **`2 / 50`** vs FIFO and **`10 / 50`** vs FEFO.

**[2:45 – 3:00] Close**
- Same trucks, same farms, same cold store — physics-aware dispatch + human-in-the-loop AI + instant Telegram PDF delivery ready for FPO rollout.

---

## 2. 10 Likely Judge Questions & Honest Answers
1. **Can the LLM hallucinate shelf life or truck routes?** No. Agents never compute math — they only call Python tools, and `validate_planner_numbers` + `audit_plan_in_code` guardrails reject mismatched numbers (max 2 retries). Code has the final say.
2. **What if the internet dies mid-pitch?** Core engine, planner, UI, offline vector map, rule-based EN/HI/Hinglish commands, template explanations, approval gate, and `faster-whisper` local voice all keep working cleanly (`Offline` badge shown).
3. **Why did you keep a human approval gate?** Real FPO dispatchers cannot let an LLM silently reroute paid drivers or send perishable produce to a 64% buyer. Agents **propose**; humans **approve**.
4. **How do truck drivers actually receive updated routes?** On **Approve** (or via the **Telegram** button), FreshRoute pushes the Hindi/English route and **Driver Trip Sheet PDF** to the driver's Telegram via the free Telegram Bot API, and also provides a live mobile **`/driver/TRK-1`** view with 1-tap Google Maps navigation.
5. **Why does FreshRoute lose 10/50 times to FEFO and 2/50 to FIFO?** Forecasts lack future traffic noise. On mild December mornings or when congestion hits right after a discounted rescue diversion, FEFO can occasionally edge it out. Reporting losses honestly keeps the benchmark credible.
6. **Are crop shelf-life numbers lab-exact?** No — every row in `crops` is marked `is_approximate=True` with its USDA/FAO/UC Davis/ICAR source.
7. **How do you defend against prompt injection via farm/batch text?** Database outputs are wrapped inside `<db_data>...</db_data>` and agents are instructed to treat them purely as data; sensitive actions require explicit user approval.
8. **Does chilling injury really make shelf life shorter?** Yes — below `chilling_limit_c` (banana `13°C`, tomato `10°C`, potato `7°C`), `L_eff(T)` drops sharply and `test_below_chilling_limit_uses_life_faster` verifies it.
9. **How fast is the 3-agent orchestration & Live Voice Agent?** Rule-matched direct commands take `<20 ms` (0 LLM). On disruptions, the OR-Tools proposal appears immediately (`2s` agent cap) while the 3-agent shared-memory crew runs in the background. Live Voice Agent queries answer in ~2s using `gemini-3-flash-preview` + `Aoede` neural TTS.
10. **Can we swap SQLite for PostgreSQL?** Yes — change `DATABASE_URL` in `backend/.env`. All 11 tables use SQLAlchemy 2.1 ORM with foreign keys.

---

## 3. Limitations & Scale-Up Path
- **Limitations**: Straight-line `× 1.3` distance approximation; single-curve Q10 model without humidity/bruising; fixed secondary buyer multipliers; single depot at Choithram Mandi.
- **Scale-Up**:
  1. **IoT Sensors over MQTT**: ESP32 + SHT40 probes streaming into Mosquitto → FastAPI → `temperature_readings`.
  2. **Self-Hosted Road Routing**: OSRM / Valhalla with OpenStreetMap Madhya Pradesh extract (zero paid API keys).
  3. **PostgreSQL + Task Queue**: Switch `DATABASE_URL` to PostgreSQL/TimescaleDB and move heavy solves/benchmarks to Celery/RQ workers.
  4. **FPO Rollout**: Pilot with Indore/Dewas Farmer Producer Organisations using real mandi deduction logs to calibrate `L_ref` and `Q10`, alongside Telegram Bot Mini Apps and DLT-approved Hindi/English SMS alerts.
