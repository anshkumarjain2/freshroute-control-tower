export interface LocationItem {
  id: number;
  code: string;
  name: string;
  location_type: 'farm' | 'main_market' | 'cold_store' | 'secondary_buyer';
  lat: number;
  lon: number;
  cold_capacity_kg: number;
  cold_temp_c: number | null;
  price_multiplier: number;
  notes: string;
}

export interface VehicleItem {
  id: number;
  code: string;
  name: string;
  vehicle_type: 'refrigerated' | 'open';
  capacity_kg: number;
  target_temp_c: number | null;
  avg_speed_kmh: number;
  current_lat: number;
  current_lon: number;
  status: string;
  delay_minutes: number;
  active_temp_c: number;
}

export interface BatchItem {
  id: number;
  code: string;
  crop_name: string;
  crop_code: string;
  origin_name: string;
  origin_code: string;
  weight_kg: number;
  value_inr: number;
  price_per_kg_inr: number;
  harvest_age_hours: number;
  current_temp_c: number;
  life_used: number;
  remaining_pct: number;
  remaining_hours: number;
  remaining_hours_best?: number;
  remaining_hours_worst?: number;
  urgency_score: number;
  risk_color: 'green' | 'amber' | 'red';
  risk_label: string;
  status: string;
  is_high_risk: boolean;
  assigned_vehicle_code: string | null;
  assigned_destination_name: string | null;
  chilling_limit_c: number;
  ethylene_producer: boolean;
  ethylene_sensitive: boolean;
  farmer_name: string;
  farmer_phone: string;
  loss_pct: number | null;
  recovered_inr: number | null;
  last_safe_action?: {
    has_safe_action: boolean;
    best_action: string | null;
    latest_start_min: number | null;
    latest_clock?: string;
    countdown_min: number | null;
    label: string;
  } | null;
}

export interface EventItem {
  id: number;
  sim_time_min: number;
  event_type: string;
  title: string;
  description: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface TempReading {
  sim_time_min: number;
  forecast_temp_c: number;
  actual_temp_c: number;
  source: string;
  vehicle_code: string | null;
  location_name: string | null;
}

export interface PlanStopItem {
  id: number;
  vehicle_id: number;
  vehicle_code: string;
  vehicle_name: string;
  trip_index: number;
  stop_seq: number;
  location_id: number;
  location_code: string;
  location_name: string;
  lat: number;
  lon: number;
  batch_id: number | null;
  batch_code: string | null;
  crop_name: string | null;
  action: string;
  eta_min: number;
  actual_arrival_min: number | null;
  load_after_kg: number;
  is_completed: boolean;
  decision_reason: string;
  predicted_remaining_pct: number | null;
  actual_remaining_pct: number | null;
  loss_pct: number | null;
  spoiled_kg: number | null;
  loss_inr: number | null;
  recovered_inr: number | null;
}

export interface VehicleTripLoad {
  vehicle_id: number;
  vehicle_code: string;
  vehicle_name: string;
  vehicle_type: string;
  trip_index: number;
  depart_min: number;
  finish_min: number;
  load_kg: number;
  capacity_kg: number;
  utilization_pct: number;
  distance_km: number;
  batches: string[];
}

export interface BatchOutcomeItem {
  batch_id: number;
  batch_code: string;
  crop_name: string;
  weight_kg: number;
  price_per_kg_inr: number;
  gross_value_inr: number;
  harvest_time_min: number;
  vehicle_code: string;
  trip_index: number;
  destination_name: string;
  destination_type: string;
  delivery_min: number;
  harvest_to_delivery_min: number;
  predicted_remaining_pct: number;
  actual_remaining_pct: number;
  loss_pct: number;
  spoiled_kg: number;
  loss_inr: number;
  recovered_inr: number;
  is_high_risk: boolean;
  is_safe: boolean;
  decision_reason: string;
  loss_without_decision_inr?: number;
  saved_inr?: number;
  baseline_comparison_label?: string;
}

export interface PlanData {
  id: number;
  strategy: string;
  version: number;
  is_baseline: boolean;
  approval_status?: 'applied' | 'proposed' | 'rejected';
  scenario_seed: number;
  weather_mode: string;
  sim_time_min: number;
  solver_used: string;
  total_distance_km: number;
  total_spoiled_kg: number;
  total_loss_inr: number;
  total_recovered_inr: number;
  total_gross_value_inr: number;
  avg_harvest_to_delivery_min: number;
  high_risk_harvest_to_delivery_min: number;
  safe_delivery_pct: number;
  priority_gain_inr: number;
  rescue_gain_inr: number;
  computation_ms: number;
  cold_store_used_kg: number;
  cold_store_capacity_kg: number;
  cold_store_batches: string[];
  secondary_rescued_batches: string[];
  later_trip_batches: string[];
  vehicle_trip_loads: VehicleTripLoad[];
  outcomes: BatchOutcomeItem[];
  decision_log: string[];
  stops: PlanStopItem[];
}

export interface AppState {
  seed: number;
  weather_mode: 'may_heatwave' | 'december';
  sim_time_min: number;
  clock_label: string;
  plan_version: number;
  ambient_temp_c: number;
  ambient_spike_delta_c: number;
  no_sensor_mode?: boolean;
  weather_band?: {
    best_c: number;
    expected_c: number;
    worst_c: number;
  };
  cold_room_failed: boolean;
  cold_room_temp_c: number;
  truck2_delay_min: number;
  locations: LocationItem[];
  vehicles: VehicleItem[];
  batches: BatchItem[];
  events: EventItem[];
  temperature_readings: TempReading[];
  active_plan: PlanData | null;
  proposed_plan: PlanData | null;
  llm_configured?: boolean;
  llm_model?: string;
  kpi_summary: {
    fifo_loss_inr: number;
    fefo_loss_inr: number;
    fr_priority_loss_inr: number;
    freshroute_loss_inr: number;
    saved_vs_fifo_inr: number;
    saved_vs_fefo_inr: number;
    freshroute_safe_pct: number;
    freshroute_spoiled_kg: number;
  };
}

export interface PlanViewResponse {
  baseline: PlanData | null;
  current: PlanData | null;
  proposed: PlanData | null;
  has_replanned: boolean;
  has_proposal: boolean;
}

export interface AgentStepItem {
  id: number;
  step_seq: number;
  agent_name: string;
  event_type: string;
  tool_name: string | null;
  input_summary: string;
  output_summary: string;
  guardrail_passed: boolean | null;
}

export interface AgentRunItem {
  id: number;
  trigger_type: string;
  user_input: string;
  language: string;
  route_taken: string;
  status: string;
  model_used: string;
  summary_en: string;
  summary_hi: string;
  reply_text: string;
  proposed_plan_id: number | null;
  driver_msg_en: string;
  driver_msg_hi: string;
  farmer_msg_en: string;
  farmer_msg_hi: string;
  duration_ms: number;
  error_message: string | null;
  steps: AgentStepItem[];
  created_at: string | null;
}

export interface AgentCommandResponse {
  agent_run_id: number;
  route_taken: string;
  language: string;
  reply: string;
  reply_en?: string;
  reply_hi?: string;
  needs_confirmation: boolean;
  pending_tool?: string;
  tool_name: string | null;
  ui_control?: string | null;
  ui_arguments?: Record<string, unknown> | null;
  open_screen?: 'tower' | 'plan' | 'warehouses' | 'compare' | null;
  proposed_plan_id?: number | null;
  is_disruption?: boolean;
  agent_run: AgentRunItem;
  state: AppState;
}

export interface CompareResponse {
  seed: number;
  weather_mode: string;
  plan_version: number;
  sim_time_min: number;
  fair_testing_note: string;
  strategies: {
    fifo: PlanData | null;
    fefo: PlanData | null;
    freshroute_priority: PlanData | null;
    freshroute: PlanData | null;
  };
  attribution: {
    total_gain_vs_fifo_inr: number;
    priority_gain_inr: number;
    rescue_gain_inr: number;
    gain_vs_fefo_inr: number;
  };
}

export interface CropParamItem {
  code: string;
  name: string;
  l_ref_hours: number;
  t_ref_c: number;
  q10: number;
  chilling_limit_c: number;
  chilling_sensitivity: number;
  ethylene_producer: boolean;
  ethylene_sensitive: boolean;
  price_per_kg_inr: number;
  is_approximate: boolean;
  source: string;
}

export interface BenchmarkResponse {
  id: number;
  scenario_seed: number;
  weather_mode: string;
  num_scenarios: number;
  fifo_avg_loss_inr: number;
  fefo_avg_loss_inr: number;
  freshroute_avg_loss_inr: number;
  freshroute_priority_only_avg_loss_inr: number;
  freshroute_loss_count_vs_fifo: number;
  freshroute_loss_count_vs_fefo: number;
  fifo_avg_spoiled_kg: number;
  fefo_avg_spoiled_kg: number;
  freshroute_avg_spoiled_kg: number;
  fifo_avg_safe_pct: number;
  fefo_avg_safe_pct: number;
  freshroute_avg_safe_pct: number;
  priority_avg_gain_inr: number;
  rescue_avg_gain_inr: number;
  scenarios: Array<{
    scenario: number;
    seed: number;
    weather_mode: string;
    delay_truck2_min: number;
    ambient_spike_c: number;
    cold_room_failed: boolean;
    fifo_loss_inr: number;
    fefo_loss_inr: number;
    fr_priority_loss_inr: number;
    freshroute_loss_inr: number;
    gain_vs_fifo_inr: number;
    gain_vs_fefo_inr: number;
    lost_vs_fifo: boolean;
    lost_vs_fefo: boolean;
  }>;
}

export interface SmsPreview {
  batch_code: string;
  farmer_name: string;
  farmer_phone: string;
  english: string;
  hindi: string;
}

export interface WarehouseCompatItem {
  batch_code: string;
  crop_name: string;
  origin_name: string;
  weight_kg: number;
  chilling_limit_c: number;
  ethylene_producer: boolean;
  ethylene_sensitive: boolean;
  remaining_pct: number;
  status:
    | 'stored'
    | 'eligible'
    | 'blocked_chilling'
    | 'blocked_ethylene'
    | 'blocked_capacity'
    | 'blocked_outage';
  reason: string;
}

export interface WarehouseItem {
  id: number;
  code: string;
  name: string;
  lat: number;
  lon: number;
  set_temp_c: number;
  effective_temp_c: number;
  capacity_kg: number;
  used_kg: number;
  available_kg: number;
  utilization_pct: number;
  price_multiplier: number;
  failed: boolean;
  stored_batches: string[];
  plan_version: number;
  plan_approval_status: string;
  notes: string;
  compatibility: WarehouseCompatItem[];
}

export interface WarehousesResponse {
  ambient_temp_c: number;
  cold_room_failed: boolean;
  warehouses: WarehouseItem[];
}

export interface SpeedupDelayImpact {
  batch_code: string;
  crop_name: string;
  added_min: number;
  new_eta_clock: string;
}

export interface SpeedupOption {
  option_id: string;
  strategy_type: 'urgent_first' | 'skip_low_risk' | 'extra_truck' | 'nearer_rescue';
  title: string;
  description: string;
  target_batch_code: string;
  target_crop_name: string;
  vehicle_code: string;
  destination_code: string;
  destination_name: string;
  current_eta_min: number;
  current_eta_clock: string;
  new_eta_min: number;
  new_eta_clock: string;
  minutes_saved: number;
  spoilage_avoided_kg: number;
  rupees_saved: number;
  extra_time_note: string;
  capacity_ok: boolean;
  delay_impact: SpeedupDelayImpact[];
}

export interface SpeedupEvaluateResponse {
  target_vehicle_code: string | null;
  target_batch_code: string | null;
  target_crop_name?: string;
  current_eta_min?: number;
  current_eta_clock?: string;
  has_faster_option: boolean;
  message: string;
  reason: string;
  options: SpeedupOption[];
}
