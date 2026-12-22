# FreshRoute — How the Model, Optimiser & Each AI Agent Work (Plain English)

## 1. Shelf-Life Physics Model (Q10 + Chilling Limit)
Fresh produce spoils by **cumulative heat exposure**, not clock age alone. Every **5 simulated minutes** (`step_hours = 5 / 60`):

```text
L(T) = L_ref * Q10 ^ ((T_ref - T) / 10)          [T >= chilling_limit_c]
L_eff(T) = L(chilling_limit) / (1 + k * (limit - T))   [T < chilling_limit_c: decays FASTER]
life_used += step_hours / L_eff(T)
remaining_hours = (1 - life_used) * L_eff(T_now)
```

Loss at delivery (`SAFE_REMAINING_LIFE_PCT = 0.30`, configurable in `.env`):
- **≥30% life remaining** → **0% loss**
- **0% life remaining** → **100% loss**
- **Linear ramp** between 30% and 0%.

All crop parameters in `crops` are marked **`approximate`** with a `source` column (USDA Handbook 66, FAO, UC Davis, ICAR).

## 2. Optimiser & Fair Comparison
All strategies share the **same fleet** (2 refrigerated + 2 open, `4,200 kg` single-round capacity), cold store (`Rau Cold Store`, `3.5°C`, `2,200 kg`), secondary buyers (`Vijay Nagar Local Mart 72%`, `Pithampur Kitchens 64%`), forecast inputs, and seeded noisy **actual** travel times & temperatures.

1. **FIFO**: Oldest harvest first, direct to Choithram Mandi.
2. **FEFO**: Earliest predicted expiry first, direct to Choithram Mandi.
3. **FreshRoute (Priority Only)**: Google OR-Tools pickup-and-delivery routing (5s cap, 2s cap for agent calls, greedy fallback) with repeat trips, soft shelf-life deadlines, and `kg × price` penalties.
4. **FreshRoute (Full)**: Adds **rescue options** — cold store (only if running, capacity fits, above chilling limit, no ethylene conflict), secondary buyers, or later refrigerated trips — picking whichever recovers the most rupees.

**Strict Approval Gate**: On any delay, breakdown, temperature spike, or cold-room outage, FreshRoute immediately computes a **`proposed`** plan. Completed stops stay fixed; loaded produce stays on its truck. **Nothing overwrites the active plan until the dispatcher explicitly approves it.**

## 3. CrewAI Flow & 5 Specialized Agents (Gemini 3.6 Flash)
LLMs **never** calculate shelf life or routes themselves — every number comes from Python tools. Database text is wrapped in `<db_data>...</db_data>` and treated strictly as data, never as instructions.

- **Rule-Based Router (0 LLM calls)**: Matches English, Hindi (Devanagari), and Hinglish commands directly to tools (play/pause, delay Truck 2, risk list, compare FIFO, approve plan).
- **5-Agent `Process.sequential` Crew** (runs in the background on disruptions with `kickoff_async`, `max_iter=3`, 60s timeout cap, and `Offline mode` fallback):
  1. **Risk Analyst** (`GetRiskList` only): Ranks batches most at risk with remaining hours and ₹ at risk.
  2. **Logistics Planner** (`GetPlanSummary`, `GetComparison`): Summarizes the OR-Tools proposal vs FIFO/FEFO; guarded by `validate_planner_numbers` (max 2 retries).
  3. **Rescue Broker** (`GetPlanSummary`): Explains cold-store and secondary-buyer rescues and chilling/ethylene safety.
  4. **Safety Auditor** (`AuditProposedPlan`): Runs authoritative Python checks on capacity, chilling limits, ethylene conflicts, and numeric honesty — **code has the final say**.
  5. **Communicator** (no tools): Produces a 2-sentence summary plus Hindi & English driver and farmer messages and asks for approval.

Every agent start, tool call, tool result, and guardrail result is persisted in `agent_runs` and `agent_steps` and displayed live in the **Agent Room**.

## 4. Voice Assistant (Chrome & Edge + Offline Fallback)
- **Push-to-talk** via mic button or holding **`Space`** (no wake word).
- Uses **Web Speech API** (`en-IN` / `hi-IN` toggle) when online; automatically switches to local **`faster-whisper`** (`/api/voice/transcribe`) when offline.
- Replies spoken with **`speechSynthesis`** (preferring local OS voices), with captions, mute toggle, and instant cancel when pressing talk.
