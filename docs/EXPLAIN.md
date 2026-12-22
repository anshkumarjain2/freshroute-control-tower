# FreshRoute — How the Model, Optimiser & 3-Agent Copilot Work (Plain English)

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

All crop parameters in `crops` are marked **`approximate`** with a `source` column (USDA Handbook 66, FAO, UC Davis, ICAR) and calibrated so early-morning leafy greens (`Spinach` 34h, `Coriander` 38h, `Green Peas` 52h) arrive with realistic positive shelf life on priority trips.

## 2. Optimiser, Rescue & Driver Dispatch
All strategies share the **same fleet** (2 refrigerated + 2 open, `4,200 kg` single-round capacity), cold store (`Rau Cold Store`, `3.5°C`, `2,200 kg`), secondary buyers (`Vijay Nagar Local Mart 72%`, `Pithampur Kitchens 64%`), forecast inputs, and seeded noisy **actual** travel times & temperatures.

1. **FIFO**: Oldest harvest first, direct to Choithram Mandi.
2. **FEFO**: Earliest predicted expiry first, direct to Choithram Mandi.
3. **FreshRoute (Priority Only)**: Google OR-Tools pickup-and-delivery routing (5s cap, 2s cap for agent calls, greedy fallback) with repeat trips, soft shelf-life deadlines, and `kg × price` penalties.
4. **FreshRoute (Full)**: Adds **rescue options** — cold store (only if running, capacity fits, above chilling limit, no ethylene conflict), secondary buyers, or later refrigerated trips — picking whichever recovers the most rupees.

**Strict Approval Gate**: On any delay, breakdown, temperature spike, cold-room outage, or manual inventory/truck edit, FreshRoute immediately computes a **`proposed`** plan. Completed stops stay fixed; loaded produce stays on its truck. **Nothing overwrites the active plan until the dispatcher explicitly approves it.**

**Driver Dispatch**:
- **Plan Tab**: Filter by truck (`TRK-1..N`) to view its interactive **Route Map** (Google Maps / OpenStreetMap) and step-by-step trip flow cards, download an A4 **Driver Trip Sheet PDF** (`/api/plan/driver-pdf`), or open the mobile-friendly **`/driver/TRK-1`** screen with 1-tap Google Maps navigation.
- **Telegram Bot API**: When **Approve** is clicked (or via the **Telegram** button), FreshRoute automatically sends the Hindi + English route summary and attaches the **Driver Trip Sheet PDF** directly to each configured truck driver's Telegram chat.

## 3. 3-Agent Shared-Memory Orchestration (`gemini/gemini-3-flash-preview`)
LLMs **never** calculate shelf life or routes themselves — every number comes from Python tools. Database text is wrapped in `<db_data>...</db_data>` and treated strictly as data, never instructions.

- **Rule-Based Router (0 LLM calls)**: Matches English, Hindi (Devanagari), and Hinglish commands directly to tools (risk list, fleet status, inventory add/update/remove, trip reassignment, delay Truck 2, compare FIFO, approve plan).
- **Free-Form Chat (`_answer_unmatched_with_llm`)**: Unmatched questions call Gemini grounded in full live inventory, fleet, plan, and comparison data, and can also execute inventory/trip tools when requested.
- **3-Agent Shared-Memory Crew** (`SharedAgentMemory` + CrewAI `Process.sequential`, `max_iter=3`, 60s timeout cap, and `Offline mode` fallback):
  1. **Orchestrator**: Decomposes/delegates tasks to the two specialist managers via `SharedMemory`, synthesizes plain-language disruption solutions plus bilingual driver/farmer alerts, and asks for approval.
  2. **Inventory & Cold-Chain Manager**: Manages crop stock (`AddInventoryBatch`, `UpdateInventoryBatch`, `RemoveInventoryBatch`), shelf-life risk (`GetRiskList`), ambient/cold-room temperature, and chilling/ethylene safety (`AuditProposedPlan`), writing findings to `SharedMemory`.
  3. **Fleet & Route Manager**: Manages trucks, trips, deliveries, and FIFO/FEFO comparisons (`GetFleetStatus`, `GetPlanSummary`, `GetComparison`, `ReassignBatchTrip`, `UpdateTruckTrips`), reading inventory context from `SharedMemory` and guarded by `validate_planner_numbers`.

Every agent start, tool call, shared memory update, and guardrail result is persisted in `agent_runs` and `agent_steps` and displayed inside the floating **FreshRoute Copilot** (`FloatingTruckChatbot.tsx` + `AgentRoom.tsx`).

## 4. Neural Voice, Live Voice Agent & Hindi Toggle
- **Floating `FreshRoute Copilot`**: Bottom-right mini-truck button opens a clean vertical copilot with `EN` / `HI` toggle (**selecting `HI` replies in Hindi even when you ask in English**), KPI pills, collapsible trace, quick prompts, and push-to-talk mic.
- **Top-Bar `Live` Voice Agent (`LiveVoiceAgentModal.tsx`)**: Hands-free continuous voice conversation (`POST /api/agent/live`) with silence-debounced full-sentence buffering and live access to all inventory, trucks, and trips.
- **Sweet Female Neural Voice (`/api/voice/speak`)**: Powered by `gemini-2.5-flash-preview-tts` (`Aoede`), with automatic browser `speechSynthesis` fallback and local **`faster-whisper`** (`/api/voice/transcribe`) offline STT fallback.
