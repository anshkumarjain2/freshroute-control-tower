# FreshRoute — How the Model & Optimiser Work (Plain English)

## 1. The Core Problem
Fresh vegetables and fruits do not spoil by the clock alone — they spoil by **cumulative heat exposure**.
A crate of spinach picked 4 hours ago in a 42°C May afternoon in Indore can spoil far faster than a crate of potatoes picked 26 hours ago. Traditional **FIFO (First-In, First-Out)** dispatches the oldest harvest first, which often puts hardy potatoes on a refrigerated van while high-value leafy greens wilt at the farm.

## 2. Shelf-Life Physics Model (Q10 + Chilling Limit)
FreshRoute tracks a single dimensionless number for every batch: `life_used` (from `0.0` fresh to `1.0` completely spoiled).

Every **5 simulated minutes** (`step_hours = 5 / 60`), we compute the effective shelf life at the batch's actual temperature `T`:

```text
L(T) = L_ref * Q10 ^ ((T_ref - T) / 10)
life_used += step_hours / L(T)
remaining_hours = (1 - life_used) * L(T_now)
```

- **`L_ref`** is the approximate shelf life (hours) at reference temperature **`T_ref = 20°C`**.
- **`Q10`** is how much faster respiration and decay run when temperature rises by `10°C` (typically `1.8` to `2.5` for produce).
- **Chilling injury (below `chilling_limit_c`)**: Some warm-season crops (like banana below `13°C`, tomato below `10°C`, potato below `7°C`) suffer cellular chilling damage in cold storage. Below the chilling limit, FreshRoute **does not** let shelf life stretch longer — instead it anchors `L` at `chilling_limit_c` and accelerates decay:

```text
L_eff(T) = L(chilling_limit) / (1 + k * (chilling_limit - T))
```

All crop parameters in the `crops` table are marked **`approximate`** with a `source` column referencing USDA Handbook 66, FAO post-harvest guides, UC Davis Postharvest Center, and ICAR guidelines.

## 3. Spoilage Loss Curve at Delivery
At arrival (configurable in `.env` via `SAFE_REMAINING_LIFE_PCT=0.30`):
- **30% or more shelf life left** -> **0% loss** (safe wholesale delivery).
- **0% shelf life left** -> **100% loss**.
- **Between 0% and 30%** -> loss rises linearly from 0% to 100%.

## 4. Fair Testing (Forecast vs Actual)
To avoid rigging the comparison:
- **All three strategies** (FIFO, FEFO, FreshRoute) share the exact same fleet (2 refrigerated vans, 2 open pickups, 4,200 kg total single-round capacity), cold store (Rau Cold Store, 2,200 kg, 3.5°C), secondary buyers, and farm batches.
- **Planners only see forecast** travel times (`straight_line * 1.3 / speed`) and forecast ambient temperatures.
- **Results are scored with noisy "actual"** travel times (seeded traffic congestion) and noisy "actual" temperatures — **identical across all strategies** for the same seed.
- **On a delay or failure**, all strategies learn of the disruption at the **exact same moment**.

## 5. Three Strategies Compared
1. **FIFO**: Oldest harvest time first, sent directly to Choithram Mandi.
2. **FEFO**: Earliest predicted expiry first, sent directly to Choithram Mandi.
3. **FreshRoute (Priority Only)**: Uses **Google OR-Tools** pickup-and-delivery routing (5-second limit with a deterministic greedy fallback) with capacity limits, soft shelf-life deadlines, and penalties weighted by `kg × price`. Main market only — used to isolate how much savings come from **priority ordering & routing**.
4. **FreshRoute (Full)**: Adds **rescue options** whenever a batch cannot reach Choithram Mandi in usable condition.

## 6. Rescue Options & Constraints
Before wasting truck space on a batch destined to spoil at the main market, FreshRoute checks:
1. **Rau Cold Store (3.5°C, 90% holding-adjusted value)** — allowed only if:
   - the cold room is running,
   - remaining cold-store capacity fits the batch,
   - `cold_temp >= crop.chilling_limit_c` (so banana/tomato/potato are protected from chilling injury),
   - no ethylene conflict exists with already-stored produce.
2. **Secondary Buyers** — Vijay Nagar Local Mart (`72%` price) or Pithampur Kitchens (`64%` price) when faster delivery saves more rupees than a late Mandi drop.
3. **Later Trip (Next Round)** — repeat trips allow fragile crops to wait briefly for a returning refrigerated van instead of baking in an open truck.

FreshRoute picks whichever feasible option **recovers the most rupees**.

## 7. Live Re-Planning
When the dispatcher triggers **Delay Truck 2**, **Temperature Spike**, or **Cold Room Failure**:
- Already-completed stops stay **fixed**.
- Produce already loaded on a truck stays **locked** on that truck.
- Remaining waiting batches are re-planned with updated risk, vehicle availability, and cold-room status.
- Every single decision emits a **one-sentence explanation containing real numbers** (kg, ₹, hours left, temperature, or capacity used).
