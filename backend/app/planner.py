"""FreshRoute optimization & fair-comparison planning engine.

Strategies (identical vehicles, capacity, travel times, cold store, events):
  1. fifo                    - Oldest harvest first (direct to main market)
  2. fefo                    - Earliest expiry first (direct to main market)
  3. freshroute_priority     - OR-Tools PDP w/ soft shelf-life deadlines & kg*price
                               penalties, main market only (for gain attribution)
  4. freshroute              - OR-Tools PDP + repeat trips + rescue options
                               (cold store, secondary buyers, later trip) respecting
                               capacity, chilling limits, and ethylene conflicts

Planners see ONLY forecast travel times and forecast temperatures.
All strategies are scored identically with deterministic noisy 'actual' travel
times and temperatures.
"""
from __future__ import annotations

import itertools
import logging
import math
import time
from dataclasses import dataclass, field
from typing import Literal

from app.config import settings
from app.shelf_life import (
    CropParams,
    ambient_temp_c,
    delivery_loss_fraction,
    has_ethylene_conflict,
    integrate_constant_temp,
    integrate_life_used,
    remaining_hours,
    remaining_pct,
    urgency_score,
    vehicle_temp_c,
)
from app.travel import (
    actual_temp_noise_c,
    actual_travel_minutes,
    forecast_travel_minutes,
    road_distance_km,
)

logger = logging.getLogger(__name__)

StrategyName = Literal["fifo", "fefo", "freshroute_priority", "freshroute"]

try:
    from ortools.constraint_solver import pywrapcp, routing_enums_pb2

    ORTOOLS_AVAILABLE = True
except Exception:  # pragma: no cover - fallback exercised if ortools missing
    ORTOOLS_AVAILABLE = False


@dataclass(frozen=True)
class LocationData:
    id: int
    code: str
    name: str
    location_type: str  # farm | main_market | cold_store | secondary_buyer
    lat: float
    lon: float
    cold_capacity_kg: float = 0.0
    cold_temp_c: float | None = None
    price_multiplier: float = 1.0


@dataclass(frozen=True)
class VehicleData:
    id: int
    code: str
    name: str
    vehicle_type: str  # refrigerated | open
    capacity_kg: float
    target_temp_c: float | None
    avg_speed_kmh: float
    home_location_id: int
    current_lat: float
    current_lon: float
    status: str = "idle"
    delay_minutes: float = 0.0
    temp_spike_delta_c: float = 0.0
    available_at_min: float = 0.0
    max_trips: int = 4


@dataclass(frozen=True)
class BatchData:
    id: int
    code: str
    crop: CropParams
    origin_id: int
    harvest_time_min: int
    weight_kg: float
    life_used_at_plan: float
    is_high_risk: bool = False
    current_temp_c: float = 25.0
    # Optional lock for re-planning when already loaded on a vehicle
    locked_vehicle_id: int | None = None
    locked_dest_id: int | None = None


@dataclass
class PlannedStop:
    vehicle_id: int
    vehicle_code: str
    trip_index: int
    stop_seq: int
    location_id: int
    location_code: str
    location_name: str
    batch_id: int | None
    batch_code: str | None
    action: str  # pickup | dropoff_market | dropoff_cold_store | dropoff_secondary | return_depot
    eta_min: float
    actual_arrival_min: float
    load_after_kg: float
    is_completed: bool
    decision_reason: str
    predicted_remaining_pct: float | None = None
    actual_remaining_pct: float | None = None
    loss_pct: float | None = None
    spoiled_kg: float | None = None
    loss_inr: float | None = None
    recovered_inr: float | None = None


@dataclass
class BatchOutcome:
    batch_id: int
    batch_code: str
    crop_name: str
    weight_kg: float
    price_per_kg_inr: float
    gross_value_inr: float
    harvest_time_min: int
    vehicle_id: int
    vehicle_code: str
    trip_index: int
    destination_id: int
    destination_code: str
    destination_name: str
    destination_type: str
    pickup_min: float
    delivery_min: float  # actual delivery time
    harvest_to_delivery_min: float
    predicted_remaining_pct: float
    actual_remaining_pct: float
    loss_pct: float
    spoiled_kg: float
    loss_inr: float
    recovered_inr: float
    is_high_risk: bool
    is_safe: bool
    decision_reason: str
    # Same-conditions counterfactual: positive = saved INR, negative = decision lost INR vs baseline
    loss_without_decision_inr: float = 0.0
    saved_inr: float = 0.0
    baseline_comparison_label: str = ""


@dataclass
class PlanResult:
    strategy: str
    solver_used: str
    sim_time_min: float
    seed: int
    weather_mode: str
    total_distance_km: float
    total_spoiled_kg: float
    total_loss_inr: float
    total_recovered_inr: float
    total_gross_value_inr: float
    avg_harvest_to_delivery_min: float
    high_risk_harvest_to_delivery_min: float
    safe_delivery_pct: float
    cold_store_used_kg: float
    cold_store_capacity_kg: float
    cold_store_batches: list[str]
    secondary_rescued_batches: list[str]
    later_trip_batches: list[str]
    computation_ms: float
    stops: list[PlannedStop] = field(default_factory=list)
    outcomes: list[BatchOutcome] = field(default_factory=list)
    vehicle_trip_loads: list[dict] = field(default_factory=list)
    decision_log: list[str] = field(default_factory=list)


@dataclass
class ScenarioContext:
    seed: int
    weather_mode: str
    sim_time_min: float
    locations: dict[int, LocationData]
    locations_by_code: dict[str, LocationData]
    vehicles: list[VehicleData]
    batches: list[BatchData]
    cold_room_failed: bool = False
    cold_room_temp_override_c: float | None = None
    ambient_spike_delta_c: float = 0.0
    fixed_completed_stops: list[PlannedStop] = field(default_factory=list)
    fixed_completed_outcomes: list[BatchOutcome] = field(default_factory=list)
    safe_remaining_life_pct: float = field(default_factory=lambda: settings.safe_remaining_life_pct)
    no_sensor_mode: bool = False
    no_sensor_uncertainty_c: float = 4.0


def _forecast_ambient(t_min: float, ctx: ScenarioContext) -> float:
    base = ambient_temp_c(t_min, ctx.weather_mode) + ctx.ambient_spike_delta_c
    # In No-Sensor Mode, planner conservatively assumes worst-case (+4°C) weather band
    if ctx.no_sensor_mode:
        return base + ctx.no_sensor_uncertainty_c
    return base


def _actual_ambient(t_min: float, ctx: ScenarioContext, key: str) -> float:
    return _forecast_ambient(t_min, ctx) + actual_temp_noise_c(ctx.seed, key, amplitude_c=1.8)


def _cold_store_temp(ctx: ScenarioContext, cold_loc: LocationData) -> float:
    if ctx.cold_room_failed:
        # Failed compressor drifts up near shaded ambient
        return ctx.cold_room_temp_override_c or (_forecast_ambient(ctx.sim_time_min, ctx) - 4.0)
    return ctx.cold_room_temp_override_c if ctx.cold_room_temp_override_c is not None else (cold_loc.cold_temp_c or 3.5)


def _action_for_location(loc: LocationData) -> str:
    if loc.location_type == "cold_store":
        return "dropoff_cold_store"
    if loc.location_type == "secondary_buyer":
        return "dropoff_secondary"
    return "dropoff_market"


def _evaluate_batch_trip(
    batch: BatchData,
    vehicle: VehicleData,
    dest: LocationData,
    depart_min: float,
    ctx: ScenarioContext,
    use_actual: bool = False,
    prev_loc: LocationData | None = None,
    trip_index: int = 0,
    extra_leg_min: float = 0.0,
) -> tuple[float, float, float, float, float, float]:
    """Return (pickup_min, arrival_min, life_used_at_arrival, loss_frac, recovered_inr, loss_inr)."""
    origin = ctx.locations[batch.origin_id]
    start_lat = prev_loc.lat if prev_loc else vehicle.current_lat
    start_lon = prev_loc.lon if prev_loc else vehicle.current_lon
    start_code = prev_loc.code if prev_loc else vehicle.code

    if use_actual:
        leg_to_farm = actual_travel_minutes(
            start_lat, start_lon, origin.lat, origin.lon, vehicle.avg_speed_kmh,
            ctx.seed, start_code, origin.code, trip_index,
        )
        leg_to_dest = actual_travel_minutes(
            origin.lat, origin.lon, dest.lat, dest.lon, vehicle.avg_speed_kmh,
            ctx.seed, origin.code, dest.code, trip_index,
        )
    else:
        leg_to_farm = forecast_travel_minutes(
            start_lat, start_lon, origin.lat, origin.lon, vehicle.avg_speed_kmh
        )
        leg_to_dest = forecast_travel_minutes(
            origin.lat, origin.lon, dest.lat, dest.lon, vehicle.avg_speed_kmh
        )

    pickup_min = depart_min + leg_to_farm
    # Any multi-stop tour time occurs AFTER pickup (inside cargo bay) when routing a multi-stop wave
    arrival_min = pickup_min + leg_to_dest + extra_leg_min + 8.0  # 8 min loading/unloading handling

    # Wait at farm before pickup
    if use_actual:
        wait_temp = lambda t: _actual_ambient(t, ctx, f"farm:{origin.code}:{batch.code}") - 2.0
    else:
        wait_temp = lambda t: _forecast_ambient(t, ctx) - 2.0
    life_at_pickup = integrate_life_used(
        batch.crop, batch.life_used_at_plan, ctx.sim_time_min, pickup_min, wait_temp
    )

    # Transit temp
    def _transit_temp(t: float) -> float:
        amb = (
            _actual_ambient(t, ctx, f"veh:{vehicle.code}:{batch.code}:{trip_index}")
            if use_actual
            else _forecast_ambient(t, ctx)
        )
        return vehicle_temp_c(
            vehicle.vehicle_type, vehicle.target_temp_c, amb, vehicle.temp_spike_delta_c
        )

    life_at_arrival = integrate_life_used(
        batch.crop, life_at_pickup, pickup_min, arrival_min, _transit_temp
    )

    # Cold store freezes rapid ambient heat decay immediately on arrival (scored apples-to-apples
    # at arrival with the cold store's price_multiplier representing short holding/next-day auction cost).
    life_at_eval = life_at_arrival
    if dest.location_type == "cold_store":
        c_temp = _cold_store_temp(ctx, dest)
        # Apply a small 15-min intake/chilling cooldown penalty (and chilling injury if below limit!)
        if c_temp < batch.crop.chilling_limit_c:
            life_at_eval = integrate_constant_temp(batch.crop, life_at_arrival, 120.0, c_temp)
        else:
            life_at_eval = integrate_constant_temp(batch.crop, life_at_arrival, 15.0, c_temp)

    loss_frac = delivery_loss_fraction(life_at_eval, ctx.safe_remaining_life_pct)
    gross_mandi = batch.weight_kg * batch.crop.price_per_kg_inr
    effective_gross = gross_mandi * dest.price_multiplier
    recovered = effective_gross * (1.0 - loss_frac)
    loss_inr = gross_mandi - recovered
    return pickup_min, arrival_min, life_at_eval, loss_frac, recovered, loss_inr


def _python_vrp_order_wave(
    wave_batches: list[BatchData],
    vehicle: VehicleData,
    dest_map: dict[int, LocationData],
    depart_min: float,
    ctx: ScenarioContext,
) -> tuple[list[tuple[BatchData, LocationData]], str]:
    """Exact permutation / nearest-neighbor VRP wave solver (used on serverless or fallback)."""
    mandi_loc = ctx.locations_by_code["mandi_choithram"]
    amb_now = _forecast_ambient(depart_min, ctx)

    fefo_order = sorted(
        wave_batches,
        key=lambda b: (
            remaining_hours(b.crop, b.life_used_at_plan, amb_now),
            -(b.weight_kg * b.crop.price_per_kg_inr),
        ),
    )
    remaining_w = list(wave_batches)
    nn_order: list[BatchData] = []
    cur_lat, cur_lon = mandi_loc.lat, mandi_loc.lon
    while remaining_w:
        best_b = min(
            remaining_w,
            key=lambda b: (
                forecast_travel_minutes(
                    cur_lat, cur_lon,
                    ctx.locations[b.origin_id].lat, ctx.locations[b.origin_id].lon,
                    vehicle.avg_speed_kmh,
                )
                + max(0.0, remaining_hours(b.crop, b.life_used_at_plan, amb_now) * 18.0)
            ),
        )
        remaining_w.remove(best_b)
        nn_order.append(best_b)
        cur_lat = ctx.locations[best_b.origin_id].lat
        cur_lon = ctx.locations[best_b.origin_id].lon

    def _wave_fc_loss(order: list[BatchData]) -> float:
        t_cur = depart_min
        c_lat, c_lon = mandi_loc.lat, mandi_loc.lon
        total_l = 0.0
        pick_t: dict[int, float] = {}
        pick_life: dict[int, float] = {}
        for b in order:
            o = ctx.locations[b.origin_id]
            t_cur += forecast_travel_minutes(c_lat, c_lon, o.lat, o.lon, vehicle.avg_speed_kmh)
            lp = integrate_life_used(
                b.crop, b.life_used_at_plan, ctx.sim_time_min, t_cur,
                lambda t: _forecast_ambient(t, ctx) - 2.0,
            )
            pick_t[b.id] = t_cur
            pick_life[b.id] = lp
            t_cur += 6.0
            c_lat, c_lon = o.lat, o.lon
        t_cur += forecast_travel_minutes(c_lat, c_lon, mandi_loc.lat, mandi_loc.lon, vehicle.avg_speed_kmh)
        for b in order:
            dest = dest_map[b.id]
            arr = t_cur if dest.id == mandi_loc.id else pick_t[b.id] + forecast_travel_minutes(
                ctx.locations[b.origin_id].lat, ctx.locations[b.origin_id].lon, dest.lat, dest.lon, vehicle.avg_speed_kmh
            )
            lf = integrate_life_used(
                b.crop, pick_life[b.id], pick_t[b.id], arr,
                lambda t: vehicle_temp_c(vehicle.vehicle_type, vehicle.target_temp_c, _forecast_ambient(t, ctx), vehicle.temp_spike_delta_c),
            )
            loss_f = delivery_loss_fraction(lf, ctx.safe_remaining_life_pct)
            gross = b.weight_kg * b.crop.price_per_kg_inr
            total_l += gross - gross * dest.price_multiplier * (1.0 - loss_f)
        return total_l

    best_order = fefo_order
    if len(wave_batches) <= 5:
        best_loss = float("inf")
        for perm in itertools.permutations(wave_batches):
            cand = list(perm)
            l_val = _wave_fc_loss(cand)
            if l_val < best_loss:
                best_loss = l_val
                best_order = cand
    else:
        best_order = fefo_order if _wave_fc_loss(fefo_order) <= _wave_fc_loss(nn_order) else nn_order
    return [(b, dest_map[b.id]) for b in best_order], "python_vrp_solver"


def _ortools_order_wave(
    wave_batches: list[BatchData],
    vehicle: VehicleData,
    dest_map: dict[int, LocationData],
    depart_min: float,
    ctx: ScenarioContext,
) -> tuple[list[tuple[BatchData, LocationData]], str]:
    """Use Google OR-Tools PDP routing (5s limit) to sequence pickups & dropoffs for one trip.

    Falls back cleanly to deterministic greedy value-urgency ordering if OR-Tools is unavailable
    or fails to find a feasible solution.
    """
    if len(wave_batches) <= 1:
        return [(b, dest_map[b.id]) for b in wave_batches], ("ortools" if ORTOOLS_AVAILABLE else "python_vrp_solver")

    if not ORTOOLS_AVAILABLE:
        return _python_vrp_order_wave(wave_batches, vehicle, dest_map, depart_min, ctx)

    try:
        # Build nodes: 0 = vehicle start, for each batch i: pickup = 1+2*i, dropoff = 2+2*i
        n = len(wave_batches)
        node_locs: list[tuple[float, float]] = [(vehicle.current_lat, vehicle.current_lon)]
        demands: list[int] = [0]
        deadlines_min: list[int] = [24 * 60]
        penalties: list[int] = [0]

        amb = _forecast_ambient(depart_min, ctx)
        for b in wave_batches:
            origin = ctx.locations[b.origin_id]
            dest = dest_map[b.id]
            node_locs.append((origin.lat, origin.lon))
            node_locs.append((dest.lat, dest.lon))
            w = max(1, int(round(b.weight_kg)))
            demands.append(w)
            demands.append(-w)

            # Soft deadline = remaining hours until hitting safe_remaining_life_pct (30%)
            target_life = max(0.0, 1.0 - ctx.safe_remaining_life_pct)
            life_left = max(0.0, target_life - b.life_used_at_plan)
            veh_t = vehicle_temp_c(vehicle.vehicle_type, vehicle.target_temp_c, amb, vehicle.temp_spike_delta_c)
            rem_h_safe = remaining_hours(b.crop, 1.0 - life_left, veh_t)
            soft_dl = int(max(15, round(depart_min + rem_h_safe * 60.0)))
            deadlines_min.append(24 * 60)
            deadlines_min.append(soft_dl)

            # Penalty weighted by kg * price
            val_inr = max(100, int(round(b.weight_kg * b.crop.price_per_kg_inr)))
            penalties.append(val_inr)
            penalties.append(val_inr)

        num_nodes = len(node_locs)
        manager = pywrapcp.RoutingIndexManager(num_nodes, 1, 0)
        routing = pywrapcp.RoutingModel(manager)

        time_matrix: list[list[int]] = []
        for i in range(num_nodes):
            row = []
            for j in range(num_nodes):
                if i == j:
                    row.append(0)
                else:
                    mins = forecast_travel_minutes(
                        node_locs[i][0], node_locs[i][1], node_locs[j][0], node_locs[j][1],
                        vehicle.avg_speed_kmh,
                    )
                    # Add small service time when arriving at farm/drop
                    row.append(max(1, int(round(mins + 5))))
            time_matrix.append(row)

        def transit_cb(from_index: int, to_index: int) -> int:
            return time_matrix[manager.IndexToNode(from_index)][manager.IndexToNode(to_index)]

        transit_idx = routing.RegisterTransitCallback(transit_cb)
        routing.SetArcCostEvaluatorOfAllVehicles(transit_idx)

        def demand_cb(from_index: int) -> int:
            return demands[manager.IndexToNode(from_index)]

        demand_idx = routing.RegisterUnaryTransitCallback(demand_cb)
        routing.AddDimensionWithVehicleCapacity(
            demand_idx, 0, [int(round(vehicle.capacity_kg)) + 5], True, "Capacity"
        )

        routing.AddDimension(transit_idx, 60, 24 * 60, False, "Time")
        time_dim = routing.GetDimensionOrDie("Time")
        time_dim.CumulVar(routing.Start(0)).SetValue(int(round(depart_min)))

        for i in range(n):
            p_node = 1 + 2 * i
            d_node = 2 + 2 * i
            p_idx = manager.NodeToIndex(p_node)
            d_idx = manager.NodeToIndex(d_node)
            routing.AddPickupAndDelivery(p_idx, d_idx)
            routing.solver().Add(routing.VehicleVar(p_idx) == routing.VehicleVar(d_idx))
            routing.solver().Add(time_dim.CumulVar(p_idx) <= time_dim.CumulVar(d_idx))
            # Soft deadline weighted by kg * price per minute late
            late_cost = max(5, int(round(penalties[d_node] / 120.0)))
            time_dim.SetCumulVarSoftUpperBound(d_idx, deadlines_min[d_node], late_cost)

            # On refrigerated vehicles, penalize late FARM PICKUP so fragile batches get
            # precooled FIRST instead of baking at the farm while the truck visits hardy farms!
            if vehicle.vehicle_type == "refrigerated":
                b_ref = wave_batches[i]
                rem_h_amb = remaining_hours(b_ref.crop, b_ref.life_used_at_plan, amb)
                # Higher weight for lower remaining hours at ambient & higher INR value
                pickup_heat_weight = max(1, int(round(penalties[p_node] / max(30.0, rem_h_amb * 120.0))))
                time_dim.SetCumulVarSoftUpperBound(p_idx, int(round(depart_min)), pickup_heat_weight)

        search_params = pywrapcp.DefaultRoutingSearchParameters()
        search_params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PARALLEL_CHEAPEST_INSERTION
        # Use AUTOMATIC with 5s hard cap and fast solution limit so small waves solve in <50ms
        # while larger waves still benefit from OR-Tools local search.
        search_params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.AUTOMATIC
        search_params.time_limit.seconds = max(1, min(5, settings.ortools_time_limit_seconds))
        search_params.solution_limit = 40

        solution = routing.SolveWithParameters(search_params)
        if not solution:
            raise RuntimeError("OR-Tools found no solution within time limit")

        # Extract pickup sequence
        seen: set[int] = set()
        ordered: list[tuple[BatchData, LocationData]] = []
        idx = routing.Start(0)
        while not routing.IsEnd(idx):
            node = manager.IndexToNode(idx)
            if node >= 1 and (node - 1) % 2 == 0:
                b_i = (node - 1) // 2
                if b_i not in seen:
                    seen.add(b_i)
                    b = wave_batches[b_i]
                    ordered.append((b, dest_map[b.id]))
            idx = solution.Value(routing.NextVar(idx))

        # Safety check: append any missed batch
        for b_i, b in enumerate(wave_batches):
            if b_i not in seen:
                ordered.append((b, dest_map[b.id]))
        return ordered, "ortools"
    except Exception as exc:
        logger.warning("OR-Tools wave solve falling back to Python VRP solver: %s", exc)
        return _python_vrp_order_wave(wave_batches, vehicle, dest_map, depart_min, ctx)


def _cold_store_allowed(batch: BatchData, cold_loc: LocationData, ctx: ScenarioContext, cold_used_kg: float, cold_crops: list[CropParams]) -> bool:
    if ctx.cold_room_failed:
        return False
    if cold_used_kg + batch.weight_kg > cold_loc.cold_capacity_kg + 1e-6:
        return False
    c_temp = _cold_store_temp(ctx, cold_loc)
    if c_temp < batch.crop.chilling_limit_c:
        return False
    if any(has_ethylene_conflict(batch.crop, c) for c in cold_crops):
        return False
    return True


def _choose_best_destination(
    batch: BatchData,
    vehicle: VehicleData,
    depart_min: float,
    ctx: ScenarioContext,
    allow_rescue: bool,
    cold_used_kg: float,
    cold_crops: list[CropParams],
    all_vehicles: list[VehicleData],
    veh_available: dict[int, float],
    extra_leg_min: float = 0.0,
) -> tuple[LocationData, str]:
    """Select destination recovering the most rupees while respecting constraints.

    Accounts for multi-stop wave pickup time via `extra_leg_min` so rescue triggers
    realistically when a batch would otherwise arrive degraded at Choithram Mandi.
    """
    mandi = ctx.locations_by_code["mandi_choithram"]
    if not allow_rescue:
        return mandi, "Direct to main market (no rescue strategy)."

    _p, arr_m, lm, loss_m, rec_m, _l_inr_m = _evaluate_batch_trip(
        batch, vehicle, mandi, depart_min, ctx, use_actual=False, extra_leg_min=extra_leg_min
    )
    if loss_m <= 0.02:
        return mandi, "main_market"

    best_loc = mandi
    best_rec = rec_m
    best_tag = "main_market"

    for loc in ctx.locations.values():
        if loc.location_type == "cold_store":
            if not _cold_store_allowed(batch, loc, ctx, cold_used_kg, cold_crops):
                continue
            _pc, _ac, lc, _loss_c, rec_c, _ = _evaluate_batch_trip(
                batch, vehicle, loc, depart_min, ctx, use_actual=False, extra_leg_min=min(extra_leg_min, 20.0)
            )
            if rec_c > best_rec + 2200:
                best_loc = loc
                best_rec = rec_c
                best_tag = "cold_store"
        elif loc.location_type == "secondary_buyer":
            _ps, arr_s, _ls, _loss_s, rec_s, _ = _evaluate_batch_trip(
                batch, vehicle, loc, depart_min, ctx, use_actual=False, extra_leg_min=0.0
            )
            if rec_s > best_rec + 2200:
                best_loc = loc
                best_rec = rec_s
                best_tag = "secondary_buyer"

    return best_loc, best_tag


def _reefer_regret_score(batch: BatchData, depart_min: float, ctx: ScenarioContext) -> float:
    """Counterfactual INR saved by assigning this batch to a refrigerated van vs open truck."""
    mandi = ctx.locations_by_code["mandi_choithram"]
    amb = _forecast_ambient(depart_min, ctx)
    origin = ctx.locations[batch.origin_id]
    dist_h = (
        road_distance_km(mandi.lat, mandi.lon, origin.lat, origin.lon) * 2.0 / 30.0
    ) + 1.6  # realistic multi-stop round transit + wait hours
    wait_min = dist_h * 60.0

    life_open = integrate_constant_temp(batch.crop, batch.life_used_at_plan, wait_min, amb + 2.0)
    life_reefer = integrate_constant_temp(batch.crop, batch.life_used_at_plan, wait_min, 4.0)
    loss_open = delivery_loss_fraction(life_open, ctx.safe_remaining_life_pct)
    loss_reefer = delivery_loss_fraction(life_reefer, ctx.safe_remaining_life_pct)
    gross = batch.weight_kg * batch.crop.price_per_kg_inr
    regret = (loss_open - loss_reefer) * gross
    # Combine counterfactual regret with urgency so imminent-spoilage batches always go first
    return regret + urgency_score(batch.crop, batch.weight_kg, batch.life_used_at_plan, amb) * 0.25


def _simulate_vehicle_trip(
    vehicle: VehicleData,
    trip_index: int,
    depart_min: float,
    assigned: list[tuple[BatchData, LocationData, str]],
    ctx: ScenarioContext,
    seq_start: int,
    prev_stop_loc: LocationData,
) -> tuple[list[PlannedStop], list[BatchOutcome], float, float, float, float]:
    """Execute one vehicle trip with real pickup-and-delivery ordering.

    Rescue batches (cold_store / secondary_buyer) are dropped off IMMEDIATELY after
    pickup so they avoid extra multi-stop heat exposure and free vehicle capacity.
    Main-market batches stay onboard and are delivered together at Choithram Mandi.
    """
    stops: list[PlannedStop] = []
    outcomes: list[BatchOutcome] = []
    seq = seq_start
    total_dist = 0.0
    t_fc = depart_min
    t_act = depart_min
    cur_loc = prev_stop_loc
    load_kg = 0.0
    peak_load = 0.0

    pickup_times_fc: dict[int, float] = {}
    pickup_times_act: dict[int, float] = {}
    life_at_pickup_fc: dict[int, float] = {}
    life_at_pickup_act: dict[int, float] = {}
    onboard_mandi: list[tuple[BatchData, LocationData, str]] = []
    onboard_rescue: list[tuple[BatchData, LocationData, str]] = []

    def _record_dropoff(
        b: BatchData,
        dest: LocationData,
        dest_reason: str,
        arr_fc: float,
        arr_act: float,
    ) -> None:
        nonlocal load_kg, seq
        life_fc = integrate_life_used(
            b.crop, life_at_pickup_fc[b.id], pickup_times_fc[b.id], arr_fc,
            lambda t: vehicle_temp_c(vehicle.vehicle_type, vehicle.target_temp_c, _forecast_ambient(t, ctx), vehicle.temp_spike_delta_c),
        )
        life_act = integrate_life_used(
            b.crop, life_at_pickup_act[b.id], pickup_times_act[b.id], arr_act,
            lambda t, _bc=b.code: vehicle_temp_c(
                vehicle.vehicle_type, vehicle.target_temp_c,
                _actual_ambient(t, ctx, f"veh:{vehicle.code}:{_bc}:{trip_index}"),
                vehicle.temp_spike_delta_c,
            ),
        )
        if dest.location_type == "cold_store":
            c_fc = _cold_store_temp(ctx, dest)
            c_act = c_fc + actual_temp_noise_c(ctx.seed, f"cold:{b.code}", amplitude_c=0.6)
            hold_m = 120.0 if c_fc < b.crop.chilling_limit_c else 15.0
            life_fc = integrate_constant_temp(b.crop, life_fc, hold_m, c_fc)
            life_act = integrate_constant_temp(b.crop, life_act, hold_m, c_act)

        loss_frac = delivery_loss_fraction(life_act, ctx.safe_remaining_life_pct)
        gross_mandi = b.weight_kg * b.crop.price_per_kg_inr
        effective_gross = gross_mandi * dest.price_multiplier
        recovered_inr = effective_gross * (1.0 - loss_frac)
        loss_inr = gross_mandi - recovered_inr
        spoiled_kg = b.weight_kg * loss_frac
        load_kg = max(0.0, load_kg - b.weight_kg)
        pred_rem = remaining_pct(life_fc)
        act_rem = remaining_pct(life_act)
        is_safe = act_rem >= ctx.safe_remaining_life_pct * 100.0 - 1e-6

        if dest.location_type == "cold_store":
            c_temp_disp = _cold_store_temp(ctx, dest)
            reason_core = (
                f"Diverted to {dest.name} ({c_temp_disp:.1f}°C) — {act_rem:.0f}% life left, "
                f"recovers ₹{recovered_inr:,.0f}."
            )
        elif dest.location_type == "secondary_buyer":
            reason_core = (
                f"Rescued via {dest.name} ({int(dest.price_multiplier*100)}% price) — {act_rem:.0f}% life left, "
                f"recovers ₹{recovered_inr:,.0f}."
            )
        elif is_safe:
            reason_core = f"Direct to Mandi — reaches safely ({act_rem:.0f}% life left, ₹{recovered_inr:,.0f} value)."
        else:
            reason_core = (
                f"Direct to Mandi — arrived with {act_rem:.0f}% life left (forecast {pred_rem:.0f}%), "
                f"loss ₹{loss_inr:,.0f}."
            )

        full_reason = (
            f"{b.code} {b.crop.name} ({b.weight_kg:.0f} kg) -> {dest.name} via {vehicle.code} trip {trip_index + 1}: "
            f"{reason_core}"
        )
        stops.append(
            PlannedStop(
                vehicle_id=vehicle.id,
                vehicle_code=vehicle.code,
                trip_index=trip_index,
                stop_seq=seq,
                location_id=dest.id,
                location_code=dest.code,
                location_name=dest.name,
                batch_id=b.id,
                batch_code=b.code,
                action=_action_for_location(dest),
                eta_min=round(arr_fc, 1),
                actual_arrival_min=round(arr_act, 1),
                load_after_kg=round(load_kg, 1),
                is_completed=False,
                decision_reason=full_reason,
                predicted_remaining_pct=pred_rem,
                actual_remaining_pct=act_rem,
                loss_pct=round(loss_frac * 100.0, 2),
                spoiled_kg=round(spoiled_kg, 2),
                loss_inr=round(loss_inr, 2),
                recovered_inr=round(recovered_inr, 2),
            )
        )
        # Same-conditions counterfactual for per-decision Rupees Saved (identical tour pickup/arrival!)
        mandi_loc = ctx.locations_by_code.get("mandi_choithram")
        p_t = pickup_times_act[b.id]
        l_p = life_at_pickup_act[b.id]
        if dest.location_type != "main_market" and mandi_loc is not None:
            # Counterfactual: continue from pickup to Choithram Mandi on same truck & timing
            orig_loc = ctx.locations[b.origin_id]
            leg_to_mandi = actual_travel_minutes(
                orig_loc.lat, orig_loc.lon, mandi_loc.lat, mandi_loc.lon,
                vehicle.avg_speed_kmh, ctx.seed, orig_loc.code, mandi_loc.code, trip_index,
            )
            cf_arr = max(arr_act, p_t + leg_to_mandi)
            life_cf = integrate_life_used(
                b.crop, l_p, p_t, cf_arr,
                lambda t, _bc=b.code: vehicle_temp_c(
                    vehicle.vehicle_type, vehicle.target_temp_c,
                    _actual_ambient(t, ctx, f"veh:{vehicle.code}:{_bc}:{trip_index}"),
                    vehicle.temp_spike_delta_c,
                ),
            )
            loss_without = gross_mandi * delivery_loss_fraction(life_cf, ctx.safe_remaining_life_pct)
            cf_label = f"vs Mandi on {vehicle.code}"
        elif vehicle.vehicle_type == "refrigerated":
            # Counterfactual: exact same pickup & arrival timing on an open ambient truck
            life_cf = integrate_life_used(
                b.crop, l_p, p_t, arr_act,
                lambda t, _bc=b.code: vehicle_temp_c(
                    "open", None,
                    _actual_ambient(t, ctx, f"veh:{vehicle.code}:{_bc}:{trip_index}"),
                    ctx.ambient_spike_delta_c,
                ),
            )
            loss_without = gross_mandi * delivery_loss_fraction(life_cf, ctx.safe_remaining_life_pct)
            cf_label = "vs open truck (same route)"
        else:
            # Counterfactual: delayed +60 min (later FIFO-style wave) on same vehicle & destination
            life_cf = integrate_life_used(
                b.crop, b.life_used_at_plan, ctx.sim_time_min, arr_act + 60.0,
                lambda t, _bc=b.code: vehicle_temp_c(
                    vehicle.vehicle_type, vehicle.target_temp_c,
                    _actual_ambient(t, ctx, f"veh:{vehicle.code}:{_bc}:{trip_index}"),
                    vehicle.temp_spike_delta_c,
                ),
            )
            loss_without = gross_mandi * delivery_loss_fraction(life_cf, ctx.safe_remaining_life_pct)
            cf_label = "vs +60m later"

        saved_inr = round(loss_without - loss_inr, 2)

        outcomes.append(
            BatchOutcome(
                batch_id=b.id,
                batch_code=b.code,
                crop_name=b.crop.name,
                weight_kg=b.weight_kg,
                price_per_kg_inr=b.crop.price_per_kg_inr,
                gross_value_inr=round(gross_mandi, 2),
                harvest_time_min=b.harvest_time_min,
                vehicle_id=vehicle.id,
                vehicle_code=vehicle.code,
                trip_index=trip_index,
                destination_id=dest.id,
                destination_code=dest.code,
                destination_name=dest.name,
                destination_type=dest.location_type,
                pickup_min=round(pickup_times_act[b.id], 1),
                delivery_min=round(arr_act, 1),
                harvest_to_delivery_min=round(arr_act - b.harvest_time_min, 1),
                predicted_remaining_pct=pred_rem,
                actual_remaining_pct=act_rem,
                loss_pct=round(loss_frac * 100.0, 2),
                spoiled_kg=round(spoiled_kg, 2),
                loss_inr=round(loss_inr, 2),
                recovered_inr=round(recovered_inr, 2),
                is_high_risk=b.is_high_risk,
                is_safe=is_safe,
                decision_reason=full_reason,
                loss_without_decision_inr=round(loss_without, 2),
                saved_inr=saved_inr,
                baseline_comparison_label=cf_label,
            )
        )
        seq += 1

    # 1. Pickups (and immediate dropoff for rescue batches!)
    for b, dest, dest_reason in assigned:
        origin = ctx.locations[b.origin_id]
        dist_km = road_distance_km(cur_loc.lat, cur_loc.lon, origin.lat, origin.lon)
        total_dist += dist_km
        leg_fc = forecast_travel_minutes(
            cur_loc.lat, cur_loc.lon, origin.lat, origin.lon, vehicle.avg_speed_kmh
        )
        leg_act = actual_travel_minutes(
            cur_loc.lat, cur_loc.lon, origin.lat, origin.lon, vehicle.avg_speed_kmh,
            ctx.seed, cur_loc.code, origin.code, trip_index,
        )
        arr_fc = t_fc + leg_fc
        arr_act = t_act + leg_act

        life_p_fc = integrate_life_used(
            b.crop, b.life_used_at_plan, ctx.sim_time_min, arr_fc,
            lambda t, _o=origin: _forecast_ambient(t, ctx) - 2.0,
        )
        life_p_act = integrate_life_used(
            b.crop, b.life_used_at_plan, ctx.sim_time_min, arr_act,
            lambda t, _o=origin, _bc=b.code: _actual_ambient(t, ctx, f"farm:{_o.code}:{_bc}") - 2.0,
        )
        pickup_times_fc[b.id] = arr_fc
        pickup_times_act[b.id] = arr_act
        life_at_pickup_fc[b.id] = life_p_fc
        life_at_pickup_act[b.id] = life_p_act

        load_kg += b.weight_kg
        peak_load = max(peak_load, load_kg)
        rem_h_now = remaining_hours(b.crop, life_p_fc, _forecast_ambient(arr_fc, ctx))
        reason = (
            f"Picked up {b.code} {b.crop.name} ({b.weight_kg:.0f} kg, ₹{b.weight_kg*b.crop.price_per_kg_inr:,.0f}) "
            f"on {vehicle.name} trip {trip_index + 1} — {rem_h_now:.1f} h est. life remaining."
        )
        stops.append(
            PlannedStop(
                vehicle_id=vehicle.id,
                vehicle_code=vehicle.code,
                trip_index=trip_index,
                stop_seq=seq,
                location_id=origin.id,
                location_code=origin.code,
                location_name=origin.name,
                batch_id=b.id,
                batch_code=b.code,
                action="pickup",
                eta_min=round(arr_fc, 1),
                actual_arrival_min=round(arr_act, 1),
                load_after_kg=round(load_kg, 1),
                is_completed=False,
                decision_reason=reason,
                predicted_remaining_pct=remaining_pct(life_p_fc),
                actual_remaining_pct=remaining_pct(life_p_act),
            )
        )
        seq += 1
        t_fc = arr_fc + 6.0
        t_act = arr_act + 6.0
        cur_loc = origin

        if dest.location_type in ("cold_store", "secondary_buyer"):
            # Deliver rescue batch after pickups (or immediately only if no other urgent batches remain)
            onboard_rescue.append((b, dest, dest_reason))
        else:
            onboard_mandi.append((b, dest, dest_reason))

    # 1b. Deliver rescue batches before final Mandi dropoff (so Mandi batches aren't delayed mid-pickup!)
    for b, dest, dest_reason in onboard_rescue:
        d_km = road_distance_km(cur_loc.lat, cur_loc.lon, dest.lat, dest.lon)
        total_dist += d_km
        dl_fc = forecast_travel_minutes(
            cur_loc.lat, cur_loc.lon, dest.lat, dest.lon, vehicle.avg_speed_kmh
        )
        dl_act = actual_travel_minutes(
            cur_loc.lat, cur_loc.lon, dest.lat, dest.lon, vehicle.avg_speed_kmh,
            ctx.seed, cur_loc.code, dest.code, trip_index,
        )
        d_arr_fc = t_fc + dl_fc
        d_arr_act = t_act + dl_act
        _record_dropoff(b, dest, dest_reason, d_arr_fc, d_arr_act)
        t_fc = d_arr_fc + 6.0
        t_act = d_arr_act + 6.0
        cur_loc = dest

    # 2. Deliver remaining main-market batches together at Choithram Mandi
    if onboard_mandi:
        mandi = onboard_mandi[0][1]
        dist_km = road_distance_km(cur_loc.lat, cur_loc.lon, mandi.lat, mandi.lon)
        total_dist += dist_km
        leg_fc = forecast_travel_minutes(
            cur_loc.lat, cur_loc.lon, mandi.lat, mandi.lon, vehicle.avg_speed_kmh
        )
        leg_act = actual_travel_minutes(
            cur_loc.lat, cur_loc.lon, mandi.lat, mandi.lon, vehicle.avg_speed_kmh,
            ctx.seed, cur_loc.code, mandi.code, trip_index,
        )
        arr_fc = t_fc + leg_fc
        arr_act = t_act + leg_act
        for b, dest, dest_reason in onboard_mandi:
            _record_dropoff(b, dest, dest_reason, arr_fc, arr_act)
        t_fc = arr_fc + 6.0
        t_act = arr_act + 6.0
        cur_loc = mandi

    # Return to depot (Choithram Mandi) if not already there
    mandi = ctx.locations_by_code["mandi_choithram"]
    if cur_loc.id != mandi.id:
        dist_km = road_distance_km(cur_loc.lat, cur_loc.lon, mandi.lat, mandi.lon)
        total_dist += dist_km
        t_fc += forecast_travel_minutes(
            cur_loc.lat, cur_loc.lon, mandi.lat, mandi.lon, vehicle.avg_speed_kmh
        )
        t_act += actual_travel_minutes(
            cur_loc.lat, cur_loc.lon, mandi.lat, mandi.lon, vehicle.avg_speed_kmh,
            ctx.seed, cur_loc.code, mandi.code, trip_index,
        )
        stops.append(
            PlannedStop(
                vehicle_id=vehicle.id,
                vehicle_code=vehicle.code,
                trip_index=trip_index,
                stop_seq=seq,
                location_id=mandi.id,
                location_code=mandi.code,
                location_name=mandi.name,
                batch_id=None,
                batch_code=None,
                action="return_depot",
                eta_min=round(t_fc, 1),
                actual_arrival_min=round(t_act, 1),
                load_after_kg=0.0,
                is_completed=False,
                decision_reason=f"{vehicle.code} returns to {mandi.name} for next trip.",
            )
        )

    return stops, outcomes, total_dist, t_fc, t_act, peak_load


def run_strategy(
    ctx: ScenarioContext,
    strategy: StrategyName,
    use_ortools: bool = True,
) -> PlanResult:
    """Compute a complete multi-trip plan and score it fairly against noisy actuals."""
    t0 = time.perf_counter()
    mandi = ctx.locations_by_code["mandi_choithram"]
    cold_store = ctx.locations_by_code.get("cold_rau")
    allow_rescue = strategy == "freshroute"
    is_freshroute = strategy in ("freshroute", "freshroute_priority")

    # Separate locked (already loaded on a truck during re-planning) and unassigned batches
    locked_by_veh: dict[int, list[BatchData]] = {}
    remaining: list[BatchData] = []
    for b in ctx.batches:
        if b.locked_vehicle_id is not None:
            locked_by_veh.setdefault(b.locked_vehicle_id, []).append(b)
        else:
            remaining.append(b)

    amb0 = _forecast_ambient(ctx.sim_time_min, ctx)

    # Sort unassigned batches according to strategy
    if strategy == "fifo":
        remaining.sort(key=lambda b: (b.harvest_time_min, b.code))
    elif strategy == "fefo":
        remaining.sort(key=lambda b: (remaining_hours(b.crop, b.life_used_at_plan, amb0), b.code))
    else:
        # FreshRoute prioritizes earliest-expiry (FEFO) with rupee-value tie-breaking
        remaining.sort(
            key=lambda b: (
                round(remaining_hours(b.crop, b.life_used_at_plan, amb0), 1),
                -(b.weight_kg * b.crop.price_per_kg_inr),
                b.code,
            )
        )

    veh_available: dict[int, float] = {
        v.id: max(ctx.sim_time_min, v.available_at_min) + (v.delay_minutes if v.status in ("delayed", "idle", "en_route") else 0.0)
        for v in ctx.vehicles
    }
    veh_trips: dict[int, int] = {v.id: 0 for v in ctx.vehicles}
    veh_loc: dict[int, LocationData] = {v.id: mandi for v in ctx.vehicles}

    # Include any already-completed stops & outcomes from re-planning
    all_stops: list[PlannedStop] = list(ctx.fixed_completed_stops)
    all_outcomes: list[BatchOutcome] = list(ctx.fixed_completed_outcomes)
    vehicle_trip_loads: list[dict] = []
    decision_log: list[str] = []
    total_distance_km = 0.0
    seq_counter = (max((s.stop_seq for s in all_stops), default=0)) + 1

    cold_used_kg = 0.0
    cold_crops: list[CropParams] = []
    cold_batches: list[str] = []
    secondary_batches: list[str] = []
    later_trip_batches: list[str] = []
    solvers_seen: set[str] = set()

    # Keep rolling until every batch is assigned (repeat trips!)
    assigned_batch_ids: set[int] = {o.batch_id for o in all_outcomes}
    max_rounds = 40
    round_i = 0

    while (remaining or any(locked_by_veh.values())) and round_i < max_rounds:
        round_i += 1
        # Choose next available vehicle; for FreshRoute break ties in favor of refrigerated vans
        active_vehs = [v for v in ctx.vehicles if v.status != "breakdown"]
        if not active_vehs:
            break

        if is_freshroute:
            next_veh = min(
                active_vehs,
                key=lambda v: (
                    round(veh_available[v.id], 1),
                    0 if v.vehicle_type == "refrigerated" else 1,
                    -v.capacity_kg,
                ),
            )
        else:
            next_veh = min(active_vehs, key=lambda v: (round(veh_available[v.id], 1), v.code))

        depart_min = veh_available[next_veh.id]
        trip_idx = veh_trips[next_veh.id]
        load_kg = 0.0
        wave: list[BatchData] = []
        wave_crops: list[CropParams] = []

        # 1. Locked batches already sitting on this vehicle must stay on it
        locked_here = locked_by_veh.pop(next_veh.id, [])
        for lb in locked_here:
            wave.append(lb)
            wave_crops.append(lb.crop)
            load_kg += lb.weight_kg

        # 2. Fill remaining capacity for this trip
        still_waiting: list[BatchData] = []
        for b in remaining:
            if b.id in assigned_batch_ids:
                continue
            fits = (load_kg + b.weight_kg) <= next_veh.capacity_kg + 1e-6
            if not fits:
                still_waiting.append(b)
                continue

            if allow_rescue:
                # Avoid mixing ethylene producers + sensitive crops in enclosed reefer if alternatives exist
                if next_veh.vehicle_type == "refrigerated" and wave_crops:
                    if any(has_ethylene_conflict(b.crop, c) for c in wave_crops):
                        if len(still_waiting) < len(remaining):
                            still_waiting.append(b)
                            continue
            if allow_rescue:
                # Avoid wasting scarce refrigerated space on very hardy potato while fragile batches remain
                if next_veh.vehicle_type == "refrigerated" and b.crop.code == "potato":
                    has_fragile_open = any(x.crop.code != "potato" for x in still_waiting)
                    if has_fragile_open and trip_idx == 0:
                        still_waiting.append(b)
                        continue

            wave.append(b)
            wave_crops.append(b.crop)
            load_kg += b.weight_kg

        # Guarantee progress if nothing passed soft filters (e.g., ethylene deferral or hardy crop left)
        if not wave and still_waiting:
            forced = still_waiting.pop(0)
            wave.append(forced)
            load_kg += forced.weight_kg

        remaining = still_waiting
        if not wave:
            break

        # Choose destinations AFTER wave is formed so multi-stop tour time is included fairly!
        dest_map: dict[int, LocationData] = {}
        reason_map: dict[int, str] = {}
        # Estimate extra multi-stop pickup duration honestly from the wave's other stops
        wave_est_tour_min = 0.0
        cur_p = veh_loc[next_veh.id]
        for b in wave:
            o_loc = ctx.locations[b.origin_id]
            wave_est_tour_min += forecast_travel_minutes(
                cur_p.lat, cur_p.lon, o_loc.lat, o_loc.lon, next_veh.avg_speed_kmh
            ) + 6.0
            cur_p = o_loc

        for idx_b, b in enumerate(wave):
            if b.locked_dest_id is not None and b.locked_dest_id in ctx.locations:
                d_loc = ctx.locations[b.locked_dest_id]
                d_reason = f"Kept loaded destination {d_loc.name} during re-plan."
            else:
                # Extra delay incurred by remaining pickups before heading to dropoff
                solo_leg = forecast_travel_minutes(
                    veh_loc[next_veh.id].lat, veh_loc[next_veh.id].lon,
                    ctx.locations[b.origin_id].lat, ctx.locations[b.origin_id].lon,
                    next_veh.avg_speed_kmh,
                )
                extra_min = max(0.0, wave_est_tour_min - solo_leg)
                d_loc, d_reason = _choose_best_destination(
                    batch=b,
                    vehicle=next_veh,
                    depart_min=depart_min,
                    ctx=ctx,
                    allow_rescue=allow_rescue,
                    cold_used_kg=cold_used_kg,
                    cold_crops=cold_crops,
                    all_vehicles=active_vehs,
                    veh_available=veh_available,
                    extra_leg_min=extra_min,
                )
            dest_map[b.id] = d_loc
            reason_map[b.id] = d_reason
            if d_loc.location_type == "cold_store":
                cold_used_kg += b.weight_kg
                cold_crops.append(b.crop)
                cold_batches.append(b.code)
            elif d_loc.location_type == "secondary_buyer":
                secondary_batches.append(b.code)
            if trip_idx >= 1 and d_loc.location_type == "main_market":
                later_trip_batches.append(b.code)

        # Route sequencing
        if is_freshroute and use_ortools:
            ordered_wave, solver_tag = _ortools_order_wave(wave, next_veh, dest_map, depart_min, ctx)
            solvers_seen.add(solver_tag)
        else:
            ordered_wave = [(b, dest_map[b.id]) for b in wave]
            solvers_seen.add(f"{strategy}_heuristic")

        assigned_tuples = [(b, d, reason_map[b.id]) for b, d in ordered_wave]
        trip_stops, trip_outcomes, trip_dist, finish_fc, _finish_act, peak_load = _simulate_vehicle_trip(
            vehicle=next_veh,
            trip_index=trip_idx,
            depart_min=depart_min,
            assigned=assigned_tuples,
            ctx=ctx,
            seq_start=seq_counter,
            prev_stop_loc=veh_loc[next_veh.id],
        )

        all_stops.extend(trip_stops)
        all_outcomes.extend(trip_outcomes)
        for o in trip_outcomes:
            assigned_batch_ids.add(o.batch_id)
            decision_log.append(o.decision_reason)

        seq_counter += len(trip_stops)
        total_distance_km += trip_dist
        vehicle_trip_loads.append(
            {
                "vehicle_id": next_veh.id,
                "vehicle_code": next_veh.code,
                "vehicle_name": next_veh.name,
                "vehicle_type": next_veh.vehicle_type,
                "trip_index": trip_idx,
                "depart_min": round(depart_min, 1),
                "finish_min": round(finish_fc, 1),
                "load_kg": round(peak_load, 1),
                "capacity_kg": next_veh.capacity_kg,
                "utilization_pct": round((peak_load / next_veh.capacity_kg) * 100.0, 1),
                "distance_km": round(trip_dist, 1),
                "batches": [b.code for b, _, _ in assigned_tuples],
            }
        )

        veh_available[next_veh.id] = finish_fc + 8.0  # turnaround time at depot
        veh_trips[next_veh.id] = trip_idx + 1
        veh_loc[next_veh.id] = mandi

    # Aggregate metrics from scored outcomes
    total_gross = sum(o.gross_value_inr for o in all_outcomes)
    total_loss = sum(o.loss_inr for o in all_outcomes)
    total_recovered = sum(o.recovered_inr for o in all_outcomes)
    total_spoiled = sum(o.spoiled_kg for o in all_outcomes)
    n_out = len(all_outcomes)
    avg_htd = (sum(o.harvest_to_delivery_min for o in all_outcomes) / n_out) if n_out else 0.0
    hr = [o for o in all_outcomes if o.is_high_risk]
    hr_htd = (sum(o.harvest_to_delivery_min for o in hr) / len(hr)) if hr else avg_htd
    safe_pct = (sum(1 for o in all_outcomes if o.is_safe) / n_out * 100.0) if n_out else 0.0

    solver_used = (
        "ortools"
        if "ortools" in solvers_seen
        else ("python_vrp_solver" if "python_vrp_solver" in solvers_seen else f"{strategy}_heuristic")
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    return PlanResult(
        strategy=strategy,
        solver_used=solver_used,
        sim_time_min=ctx.sim_time_min,
        seed=ctx.seed,
        weather_mode=ctx.weather_mode,
        total_distance_km=round(total_distance_km, 2),
        total_spoiled_kg=round(total_spoiled, 2),
        total_loss_inr=round(total_loss, 2),
        total_recovered_inr=round(total_recovered, 2),
        total_gross_value_inr=round(total_gross, 2),
        avg_harvest_to_delivery_min=round(avg_htd, 1),
        high_risk_harvest_to_delivery_min=round(hr_htd, 1),
        safe_delivery_pct=round(safe_pct, 1),
        cold_store_used_kg=round(cold_used_kg, 1),
        cold_store_capacity_kg=(cold_store.cold_capacity_kg if cold_store else 0.0),
        cold_store_batches=cold_batches,
        secondary_rescued_batches=secondary_batches,
        later_trip_batches=later_trip_batches,
        computation_ms=round(elapsed_ms, 1),
        stops=all_stops,
        outcomes=all_outcomes,
        vehicle_trip_loads=vehicle_trip_loads,
        decision_log=decision_log,
    )


def compare_all_strategies(ctx: ScenarioContext, use_ortools: bool = True) -> dict:
    """Run FIFO, FEFO, FreshRoute (priority-only), and FreshRoute (full) on identical data."""
    fifo = run_strategy(ctx, "fifo", use_ortools=False)
    fefo = run_strategy(ctx, "fefo", use_ortools=False)
    fr_prio = run_strategy(ctx, "freshroute_priority", use_ortools=use_ortools)
    fr_full = run_strategy(ctx, "freshroute", use_ortools=use_ortools)

    priority_gain = round(fifo.total_loss_inr - fr_prio.total_loss_inr, 2)
    rescue_gain = round(fr_prio.total_loss_inr - fr_full.total_loss_inr, 2)
    total_gain = round(fifo.total_loss_inr - fr_full.total_loss_inr, 2)

    return {
        "fifo": fifo,
        "fefo": fefo,
        "freshroute_priority": fr_prio,
        "freshroute": fr_full,
        "attribution": {
            "total_gain_vs_fifo_inr": total_gain,
            "priority_gain_inr": priority_gain,
            "rescue_gain_inr": rescue_gain,
            "gain_vs_fefo_inr": round(fefo.total_loss_inr - fr_full.total_loss_inr, 2),
        },
    }


def compute_last_safe_action(
    batch: BatchData,
    ctx: ScenarioContext,
    cold_used_kg: float = 0.0,
    cold_crops: list[CropParams] | None = None,
    step_min: int = 15,
    max_lookahead_min: int = 480,
) -> dict:
    """Find the latest start time that still delivers `batch` in usable condition (>= safe threshold).

    Simulates every feasible action (Reefer -> Mandi, Open -> Mandi, Cold Store, Secondary Buyers)
    at increasing departure offsets from `ctx.sim_time_min`. If none works even now, says so.
    """
    mandi = ctx.locations_by_code.get("mandi_choithram")
    if not mandi:
        return {"has_safe_action": False, "action_label": "None", "reason": "No market configured."}

    reefers = [v for v in ctx.vehicles if v.vehicle_type == "refrigerated" and v.status != "breakdown"]
    opens = [v for v in ctx.vehicles if v.vehicle_type == "open" and v.status != "breakdown"]
    stored_crops = cold_crops or []

    # Candidate actions: (label, vehicle, destination)
    candidates: list[tuple[str, VehicleData, LocationData]] = []
    if reefers:
        r_v = min(reefers, key=lambda v: v.delay_minutes)
        candidates.append(("Reefer → Mandi", r_v, mandi))
    if opens:
        o_v = min(opens, key=lambda v: v.delay_minutes)
        candidates.append(("Open → Mandi", o_v, mandi))

    for loc in ctx.locations.values():
        if loc.location_type == "cold_store" and reefers:
            if _cold_store_allowed(batch, loc, ctx, cold_used_kg, stored_crops):
                candidates.append((f"Cold Store ({loc.name.split()[0]})", reefers[0], loc))
        elif loc.location_type == "secondary_buyer" and (opens or reefers):
            v_fast = opens[0] if opens else reefers[0]
            candidates.append((f"Rescue → {loc.name.split()[0]}", v_fast, loc))

    if not candidates:
        return {
            "has_safe_action": False,
            "best_action": None,
            "latest_start_min": None,
            "countdown_min": None,
            "actions": [],
            "label": "No safe action — no active vehicles",
        }

    action_results = []
    best_action = None
    best_latest: float | None = None

    for label, veh, dest in candidates:
        latest_ok: float | None = None
        for offset in range(0, max_lookahead_min + 1, step_min):
            depart = ctx.sim_time_min + offset
            _p, _a, life_eval, loss_frac, _rec, _linr = _evaluate_batch_trip(
                batch, veh, dest, depart, ctx, use_actual=False
            )
            if (1.0 - life_eval) >= ctx.safe_remaining_life_pct - 1e-6 and loss_frac <= 0.001:
                latest_ok = depart
            else:
                break
        if latest_ok is not None:
            countdown = round(latest_ok - ctx.sim_time_min, 0)
            action_results.append(
                {
                    "action": label,
                    "vehicle_code": veh.code,
                    "destination_code": dest.code,
                    "latest_start_min": round(latest_ok, 1),
                    "countdown_min": countdown,
                    "safe": True,
                }
            )
            if best_latest is None or latest_ok > best_latest:
                best_latest = latest_ok
                best_action = label
        else:
            action_results.append(
                {
                    "action": label,
                    "vehicle_code": veh.code,
                    "destination_code": dest.code,
                    "latest_start_min": None,
                    "countdown_min": None,
                    "safe": False,
                }
            )

    if best_latest is None:
        return {
            "has_safe_action": False,
            "best_action": None,
            "latest_start_min": None,
            "countdown_min": None,
            "actions": action_results,
            "label": "No safe action — cannot meet 30% usable threshold",
        }

    best_cd = round(best_latest - ctx.sim_time_min, 0)
    hh = int((6 + best_latest // 60) % 24)
    mm = int(best_latest % 60)
    return {
        "has_safe_action": True,
        "best_action": best_action,
        "latest_start_min": round(best_latest, 1),
        "latest_clock": f"{hh:02d}:{mm:02d}",
        "countdown_min": best_cd,
        "actions": action_results,
        "label": f"{best_action} by {hh:02d}:{mm:02d} ({int(best_cd)}m left)",
    }
