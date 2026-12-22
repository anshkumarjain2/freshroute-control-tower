import type {
  AppState,
  BenchmarkResponse,
  CompareResponse,
  CropParamItem,
  PlanViewResponse,
  SmsPreview,
} from './types';

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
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
  getPlan: () => apiFetch<PlanViewResponse>('/api/plan'),
  getCompare: () => apiFetch<CompareResponse>('/api/compare'),
  getCrops: () => apiFetch<CropParamItem[]>('/api/crops'),
  getLatestBenchmark: () => apiFetch<BenchmarkResponse | null>('/api/benchmark/latest'),
  runBenchmark: (num_scenarios = 50, base_seed = 100, weather_mode = 'mixed') =>
    apiFetch<BenchmarkResponse>('/api/benchmark/run', {
      method: 'POST',
      body: JSON.stringify({ num_scenarios, base_seed, weather_mode }),
    }),
  getSmsPreview: (batchCode: string) => apiFetch<SmsPreview>(`/api/sms-preview/${batchCode}`),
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
