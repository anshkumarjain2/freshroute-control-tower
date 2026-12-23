import { supabase } from './lib/supabase';
import type {
  AgentCommandResponse,
  AgentRunItem,
  AppState,
  BenchmarkResponse,
  CompareResponse,
  CropParamItem,
  PlanData,
  PlanViewResponse,
  SmsPreview,
  WarehousesResponse,
} from './types';

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  let authHeader: Record<string, string> = {};
  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) authHeader = { Authorization: `Bearer ${token}` };
    } catch {
      // ignore offline session read issues
    }
  }
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...authHeader, ...(options?.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getState: () => apiFetch<AppState>('/api/state'),
  reset: (seed = 42, weather_mode: 'may_heatwave' | 'december' = 'may_heatwave') =>
    apiFetch<{ state: AppState }>('/api/reset', {
      method: 'POST',
      body: JSON.stringify({ seed, weather_mode }),
    }),
  tick: (minutes: number) =>
    apiFetch<AppState>('/api/sim/tick', {
      method: 'POST',
      body: JSON.stringify({ minutes }),
    }),
  delayTruck2: (delay_min = 65) =>
    apiFetch<AppState>('/api/events/delay-truck2', {
      method: 'POST',
      body: JSON.stringify({ delay_min }),
    }),
  tempSpike: (delta_c = 7) =>
    apiFetch<AppState>('/api/events/temp-spike', {
      method: 'POST',
      body: JSON.stringify({ delta_c }),
    }),
  coldRoomFailure: () =>
    apiFetch<AppState>('/api/events/cold-room-failure', {
      method: 'POST',
    }),
  runJudgeMode: (vehicle_code: string, delay_min: number, ambient_temp_c: number) =>
    apiFetch<AppState>('/api/events/judge-mode', {
      method: 'POST',
      body: JSON.stringify({ vehicle_code, delay_min, ambient_temp_c }),
    }),
  setNoSensorMode: (enabled: boolean) =>
    apiFetch<AppState>('/api/settings/no-sensor', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
  manualReplan: () =>
    apiFetch<AppState>('/api/events/replan', {
      method: 'POST',
    }),
  upsertBatch: (payload: {
    code: string;
    crop_code: string;
    origin_code: string;
    weight_kg: number;
    harvest_age_hours: number;
  }) =>
    apiFetch<{ created?: string; updated?: string; state: AppState }>('/api/batches', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteBatch: (batchCode: string) =>
    apiFetch<{ deleted: string; state: AppState }>(`/api/batches/${encodeURIComponent(batchCode)}`, {
      method: 'DELETE',
    }),
  upsertVehicle: (payload: {
    code: string;
    name: string;
    vehicle_type: 'refrigerated' | 'open';
    capacity_kg: number;
    avg_speed_kmh: number;
  }) =>
    apiFetch<{ created?: string; updated?: string; state: AppState }>('/api/vehicles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approvePlan: (plan_id?: number, proposed_plan?: PlanData | null) =>
    apiFetch<AppState>('/api/plan/approve', {
      method: 'POST',
      body: JSON.stringify({ plan_id: plan_id ?? null, proposed_plan: proposed_plan ?? null }),
    }),
  rejectPlan: (plan_id?: number) =>
    apiFetch<AppState>('/api/plan/reject', {
      method: 'POST',
      body: JSON.stringify({ plan_id: plan_id ?? null }),
    }),
  sendAgentCommand: (
    text: string,
    trigger_type: 'command' | 'voice' = 'command',
    preferred_language?: 'auto' | 'en' | 'hi'
  ) =>
    apiFetch<AgentCommandResponse>('/api/agent/command', {
      method: 'POST',
      body: JSON.stringify({ text, trigger_type, preferred_language, run_async: true }),
    }),
  sendLiveAgentQuery: (text: string, preferred_language: 'en' | 'hi' = 'en') =>
    apiFetch<{
      reply: string;
      language: string;
      model_used: string;
      tool_executed: string | null;
      state: AppState;
    }>('/api/agent/live', {
      method: 'POST',
      body: JSON.stringify({ text, trigger_type: 'voice', preferred_language, run_async: false }),
    }),
  getAgentRuns: (limit = 10) => apiFetch<AgentRunItem[]>(`/api/agent/runs?limit=${limit}`),
  speakAudio: async (text: string, language: string): Promise<Blob> => {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language }),
    });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
    return res.blob();
  },
  transcribeAudio: async (blob: Blob, language: string) => {
    const fd = new FormData();
    fd.append('audio', blob, 'recording.webm');
    fd.append('language', language);
    const res = await fetch('/api/voice/transcribe', { method: 'POST', body: fd });
    if (!res.ok) throw new Error(await res.text());
    return res.json() as Promise<{ text: string; language: string; engine: string }>;
  },
  getPlan: () => apiFetch<PlanViewResponse>('/api/plan'),
  getWarehouses: () => apiFetch<WarehousesResponse>('/api/warehouses'),
  updateWarehouse: (payload: {
    location_code?: string;
    cold_temp_c?: number;
    cold_capacity_kg?: number;
    restore?: boolean;
  }) =>
    apiFetch<WarehousesResponse>('/api/warehouses/update', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getCompare: () => apiFetch<CompareResponse>('/api/compare'),
  getCrops: () => apiFetch<CropParamItem[]>('/api/crops'),
  getLatestBenchmark: () => apiFetch<BenchmarkResponse | null>('/api/benchmark/latest'),
  runBenchmark: (num_scenarios = 50, base_seed = 100, weather_mode = 'mixed') =>
    apiFetch<BenchmarkResponse>('/api/benchmark/run', {
      method: 'POST',
      body: JSON.stringify({ num_scenarios, base_seed, weather_mode }),
    }),
  getSmsPreview: (batchCode: string) => apiFetch<SmsPreview>(`/api/sms-preview/${batchCode}`),
  dispatchTelegram: (vehicleCode: string, plan?: PlanData | null, chatId?: string, force?: boolean) =>
    apiFetch<{ sent: boolean; skipped_duplicate?: boolean; vehicle_code: string; chat_id: string }>(
      `/api/dispatch/telegram/${encodeURIComponent(vehicleCode)}${
        chatId ? `?chat_id=${encodeURIComponent(chatId)}` : ''
      }`,
      {
        method: 'POST',
        body: JSON.stringify({ plan: plan ?? null, chat_id: chatId ?? null, force: Boolean(force) }),
      }
    ),
};

export function fmtINR(val: number | null | undefined): string {
  if (val == null || Number.isNaN(val)) return '₹0';
  return '₹' + Math.round(val).toLocaleString('en-IN');
}

export function fmtClock(simMin: number): string {
  const total = Math.max(0, Math.round(6 * 60 + simMin));
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
