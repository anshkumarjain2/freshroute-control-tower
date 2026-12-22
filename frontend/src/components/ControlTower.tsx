import React, { useState } from 'react';
import {
  AlertTriangle,
  Flame,
  MessageSquare,
  Snowflake,
  Thermometer,
  Truck,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, fmtClock, fmtINR } from '../api';
import type { AgentRunItem, AppState, SmsPreview } from '../types';
import { AgentRoom } from './AgentRoom';
import { MapCanvas } from './MapCanvas';

interface ControlTowerProps {
  state: AppState;
  busy: boolean;
  runs: AgentRunItem[];
  agentSending: boolean;
  caption: string;
  listening: boolean;
  voiceLang: 'en-IN' | 'hi-IN';
  muted: boolean;
  onToggleLang: () => void;
  onToggleMute: () => void;
  onStartTalk: () => void;
  onStopTalk: () => void;
  onStopSpeaking: () => void;
  onSendCommand: (text: string) => void;
  onApprovePlan: () => void;
  onRejectPlan: () => void;
  onDelayTruck2: () => void;
  onTempSpike: () => void;
  onColdRoomFail: () => void;
  onJudgeRun: (vehicle_code: string, delay_min: number, ambient_temp_c: number) => void;
  onToggleNoSensor: (enabled: boolean) => void;
}

const RISK_STYLES: Record<string, string> = {
  red: 'bg-red-500/20 text-red-300 border-red-500/50',
  amber: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
  green: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
};

export const ControlTower: React.FC<ControlTowerProps> = ({
  state,
  busy,
  runs,
  agentSending,
  caption,
  listening,
  voiceLang,
  muted,
  onToggleLang,
  onToggleMute,
  onStartTalk,
  onStopTalk,
  onStopSpeaking,
  onSendCommand,
  onApprovePlan,
  onRejectPlan,
  onDelayTruck2,
  onTempSpike,
  onColdRoomFail,
  onJudgeRun,
  onToggleNoSensor,
}) => {
  const [smsModal, setSmsModal] = useState<SmsPreview | null>(null);
  const [smsLoading, setSmsLoading] = useState(false);
  const [judgeTruck, setJudgeTruck] = useState('TRK-2');
  const [judgeDelay, setJudgeDelay] = useState(90);
  const [judgeTemp, setJudgeTemp] = useState(42);

  const openSms = async (batchCode: string) => {
    setSmsLoading(true);
    try {
      const preview = await api.getSmsPreview(batchCode);
      setSmsModal(preview);
    } finally {
      setSmsLoading(false);
    }
  };

  // Build temperature chart series (latest ambient / cold store / open truck points)
  const tempSeries = state.temperature_readings.slice(-30).map((t, idx) => ({
    idx,
    time: fmtClock(t.sim_time_min),
    actual: t.actual_temp_c,
    forecast: t.forecast_temp_c,
    label: t.vehicle_code || t.location_name || t.source,
  }));

  const kpi = state.kpi_summary;
  const savedPct =
    kpi.fifo_loss_inr > 0 ? Math.round((kpi.saved_vs_fifo_inr / kpi.fifo_loss_inr) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* KPI Strip — Projector-Sized Tabular Numbers */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            FreshRoute Loss
          </div>
          <div className="tabular-nums mt-1 text-3xl font-extrabold text-white">
            {fmtINR(kpi.freshroute_loss_inr)}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            vs FIFO {fmtINR(kpi.fifo_loss_inr)} · FEFO {fmtINR(kpi.fefo_loss_inr)}
          </div>
        </div>
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4 shadow">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
            Saved vs FIFO
          </div>
          <div className="tabular-nums mt-1 text-3xl font-extrabold text-emerald-400">
            {fmtINR(kpi.saved_vs_fifo_inr)}
          </div>
          <div className="mt-1 text-xs font-semibold text-emerald-300/90">
            {savedPct >= 0 ? `${savedPct}% less loss` : `${Math.abs(savedPct)}% higher loss`} · Plan v{state.plan_version}
          </div>
        </div>
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Safe Delivery (≥30% life)
          </div>
          <div className="tabular-nums mt-1 text-3xl font-extrabold text-sky-400">
            {kpi.freshroute_safe_pct.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Spoiled: {kpi.freshroute_spoiled_kg.toFixed(0)} kg
          </div>
        </div>
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Ambient / Cold Store
          </div>
          <div className="tabular-nums mt-1 text-3xl font-extrabold text-amber-300">
            {state.ambient_temp_c.toFixed(1)}°C
            <span className={`ml-2 text-xl ${state.cold_room_failed ? 'text-red-400' : 'text-sky-300'}`}>
              / {state.cold_room_temp_c.toFixed(1)}°C
            </span>
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-400">
            {state.cold_room_failed ? (
              <span className="text-red-400">COLD ROOM FAILED</span>
            ) : (
              <span>{state.weather_mode === 'may_heatwave' ? 'May Heatwave' : 'December'} · Seed {state.seed}</span>
            )}
          </div>
        </div>
      </div>

      {/* Shock Event Trigger Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-700 bg-slate-900/90 p-3">
        <span className="px-1 text-xs font-bold uppercase tracking-wider text-slate-400">
          Inject Disruption (Fair Re-plan):
        </span>
        <button
          disabled={busy}
          onClick={onDelayTruck2}
          className="flex items-center gap-2 rounded-lg border border-red-500/60 bg-red-600/20 px-4 py-2 text-sm font-bold text-red-200 transition hover:bg-red-600/35 disabled:opacity-50"
        >
          <Truck className="h-4 w-4" />
          Delay Truck 2 (+65 min)
        </button>
        <button
          disabled={busy}
          onClick={onTempSpike}
          className="flex items-center gap-2 rounded-lg border border-amber-500/60 bg-amber-600/20 px-4 py-2 text-sm font-bold text-amber-200 transition hover:bg-amber-600/35 disabled:opacity-50"
        >
          <Flame className="h-4 w-4" />
          Temperature Spike (+7°C)
        </button>
        <button
          disabled={busy || state.cold_room_failed}
          onClick={onColdRoomFail}
          className="flex items-center gap-2 rounded-lg border border-sky-500/60 bg-sky-600/20 px-4 py-2 text-sm font-bold text-sky-200 transition hover:bg-sky-600/35 disabled:opacity-50"
        >
          <Snowflake className="h-4 w-4" />
          {state.cold_room_failed ? 'Cold Room Failed' : 'Cold Room Failure'}
        </button>
        {state.truck2_delay_min > 0 && (
          <span className="ml-auto rounded-full border border-red-500/40 bg-red-500/15 px-3 py-1 text-xs font-bold text-red-300">
            TRK-2 DELAYED +{state.truck2_delay_min.toFixed(0)}m
          </span>
        )}
      </div>

      {/* Judge Mode Panel — Choose Truck, Delay & Temperature, Re-plan Live */}
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-cyan-500/40 bg-slate-900/95 px-4 py-3">
        <span className="text-xs font-extrabold uppercase tracking-wider text-cyan-300">
          Judge Mode:
        </span>
        <label className="flex items-center gap-2 text-xs font-bold text-slate-300">
          Truck
          <select
            value={judgeTruck}
            onChange={(e) => setJudgeTruck(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-white"
          >
            {state.vehicles.map((v) => (
              <option key={v.code} value={v.code}>
                {v.code} ({v.vehicle_type === 'refrigerated' ? 'Reefer' : 'Open'})
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs font-bold text-slate-300">
          Delay: <span className="tabular-nums text-amber-300">{judgeDelay}m</span>
          <input
            type="range"
            min={0}
            max={240}
            step={15}
            value={judgeDelay}
            onChange={(e) => setJudgeDelay(Number(e.target.value))}
            className="w-28 accent-amber-500"
          />
        </label>
        <label className="flex items-center gap-2 text-xs font-bold text-slate-300">
          Temp: <span className="tabular-nums text-red-300">{judgeTemp}°C</span>
          <input
            type="range"
            min={10}
            max={50}
            step={1}
            value={judgeTemp}
            onChange={(e) => setJudgeTemp(Number(e.target.value))}
            className="w-28 accent-red-500"
          />
        </label>
        <button
          disabled={busy}
          onClick={() => onJudgeRun(judgeTruck, judgeDelay, judgeTemp)}
          className="rounded-lg bg-cyan-600 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-cyan-500 disabled:opacity-50"
        >
          Re-plan Live
        </button>

        {/* No-Sensor Mode Toggle */}
        <div className="ml-auto flex items-center gap-2 border-l border-slate-700 pl-3">
          <button
            disabled={busy}
            onClick={() => onToggleNoSensor(!state.no_sensor_mode)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-extrabold transition disabled:opacity-50 ${
              state.no_sensor_mode
                ? 'border-amber-500/70 bg-amber-600/30 text-amber-200'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            No-Sensor Mode: {state.no_sensor_mode ? 'ON' : 'OFF'}
          </button>
          {state.weather_band && (
            <span className="tabular-nums text-[11px] font-semibold text-slate-400">
              Band {state.weather_band.best_c.toFixed(0)}–{state.weather_band.worst_c.toFixed(0)}°C
            </span>
          )}
        </div>
      </div>

      {/* Live CrewAI Agent Room + Voice Push-to-Talk + Approval Gate */}
      <AgentRoom
        runs={runs}
        llmConfigured={Boolean(state.llm_configured)}
        llmModel={state.llm_model || 'gemini/gemini-3.6-flash'}
        proposedPlan={state.proposed_plan}
        activePlan={state.active_plan}
        sending={agentSending}
        caption={caption}
        listening={listening}
        voiceLang={voiceLang}
        muted={muted}
        onToggleLang={onToggleLang}
        onToggleMute={onToggleMute}
        onStartTalk={onStartTalk}
        onStopTalk={onStopTalk}
        onStopSpeaking={onStopSpeaking}
        onSendCommand={onSendCommand}
        onApprovePlan={onApprovePlan}
        onRejectPlan={onRejectPlan}
      />

      {/* Main Split: Map + Fleet | Risk-Ranked Batches */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-7">
          <MapCanvas
            locations={state.locations}
            vehicles={state.vehicles}
            stops={state.active_plan?.stops || []}
            coldRoomFailed={state.cold_room_failed}
          />

          {/* Fleet Status Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {state.vehicles.map((v) => {
              const delayed = v.delay_minutes > 0 || v.status === 'delayed';
              return (
                <div
                  key={v.code}
                  className={`rounded-xl border p-3 ${
                    delayed ? 'border-red-500/70 bg-red-950/25' : 'border-slate-700 bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold text-white">{v.code}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        v.vehicle_type === 'refrigerated'
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {v.vehicle_type === 'refrigerated' ? 'REEFER' : 'OPEN'}
                    </span>
                  </div>
                  <div className="tabular-nums mt-2 flex items-baseline justify-between">
                    <span className="text-xl font-bold text-white">{v.active_temp_c.toFixed(1)}°C</span>
                    <span className="text-xs text-slate-400">{v.capacity_kg} kg</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] font-semibold">
                    <span className={delayed ? 'text-red-400' : 'text-emerald-400'}>
                      {delayed ? `DELAY +${v.delay_minutes.toFixed(0)}m` : v.status.toUpperCase()}
                    </span>
                    <span className="text-slate-400">{v.avg_speed_kmh} km/h</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Risk-Ranked Batches */}
        <div className="flex max-h-[580px] flex-col rounded-xl border border-slate-700 bg-slate-900 shadow xl:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div>
              <h2 className="text-base font-extrabold text-white">Risk-Ranked Batches ({state.batches.length})</h2>
              <p className="text-xs text-slate-400">Sorted by ₹-at-risk / remaining shelf-life hour</p>
            </div>
            <AlertTriangle className="h-5 w-5 text-amber-400" />
          </div>
          <div className="divide-y divide-slate-800 overflow-y-auto px-2 py-1">
            {state.batches.map((b) => (
              <div
                key={b.code}
                className="flex items-center justify-between gap-2 rounded-lg px-2 py-2.5 hover:bg-slate-800/50"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-300">{b.code}</span>
                    <span className="truncate text-sm font-bold text-white">{b.crop_name}</span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-extrabold ${RISK_STYLES[b.risk_color]}`}
                    >
                      {b.risk_label}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-400">
                    {b.weight_kg.toFixed(0)} kg · {fmtINR(b.value_inr)} · {b.origin_name.replace(' FPO Collection', '')} ·{' '}
                    <span className="text-slate-200">{b.assigned_vehicle_code || 'Unassigned'}</span> →{' '}
                    <span className="text-sky-300">{b.assigned_destination_name || 'Mandi'}</span>
                  </div>
                  {b.last_safe_action && (
                    <div
                      className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        b.last_safe_action.has_safe_action
                          ? (b.last_safe_action.countdown_min ?? 999) <= 60
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-sky-500/15 text-sky-300'
                          : 'bg-red-500/25 text-red-300'
                      }`}
                    >
                      Last safe: {b.last_safe_action.label}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 text-right">
                  <div>
                    <div
                      className={`tabular-nums text-base font-extrabold ${
                        b.risk_color === 'red'
                          ? 'text-red-400'
                          : b.risk_color === 'amber'
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                      }`}
                    >
                      {b.remaining_hours.toFixed(1)}h
                    </div>
                    <div className="tabular-nums text-[11px] text-slate-400">
                      {b.remaining_pct.toFixed(0)}% · {b.status}
                    </div>
                    {state.no_sensor_mode && b.remaining_hours_best != null && b.remaining_hours_worst != null && (
                      <div className="tabular-nums text-[10px] font-bold text-amber-300">
                        Best {b.remaining_hours_best.toFixed(1)}h / Worst {b.remaining_hours_worst.toFixed(1)}h
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => openSms(b.code)}
                    title="Preview Farmer SMS (EN/HI)"
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Row: Temperature Chart & Decision Log */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow xl:col-span-5">
          <div className="mb-2 flex items-center gap-2">
            <Thermometer className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-extrabold text-white">Temperature Readings (Forecast vs Actual °C)</h3>
          </div>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={tempSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} domain={[0, 'dataMax + 6']} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }}
                />
                <Line type="monotone" dataKey="forecast" stroke="#38bdf8" strokeWidth={2} dot={false} name="Forecast °C" />
                <Line type="monotone" dataKey="actual" stroke="#f59e0b" strokeWidth={2} dot={false} name="Actual °C" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow xl:col-span-7">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-white">Decision & Event Log (Plain-English Explanations)</h3>
            <span className="text-xs text-slate-400">Solver: {state.active_plan?.solver_used || '—'}</span>
          </div>
          <div className="max-h-[220px] space-y-2 overflow-y-auto pr-1">
            {state.events.map((ev) => (
              <div
                key={ev.id}
                className={`rounded-lg border px-3 py-2 text-xs ${
                  ev.severity === 'critical'
                    ? 'border-red-500/50 bg-red-950/30 text-red-100'
                    : ev.severity === 'warning'
                      ? 'border-amber-500/50 bg-amber-950/30 text-amber-100'
                      : 'border-slate-700 bg-slate-800/60 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>{ev.title}</span>
                  <span className="font-mono text-[11px] opacity-80">{fmtClock(ev.sim_time_min)}</span>
                </div>
                <div className="mt-0.5 text-slate-300">{ev.description}</div>
              </div>
            ))}
            {(state.active_plan?.decision_log || []).slice(0, 8).map((line, i) => (
              <div key={i} className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
                {line}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bilingual Farmer SMS Preview Modal */}
      {(smsModal || smsLoading) && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-white">
                Farmer SMS Preview {smsModal ? `— ${smsModal.batch_code}` : ''}
              </h3>
              <button
                onClick={() => setSmsModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {smsLoading && !smsModal ? (
              <div className="py-6 text-center text-sm text-slate-400">Generating preview...</div>
            ) : smsModal ? (
              <div className="mt-4 space-y-3">
                <div className="text-xs text-slate-400">
                  To: <span className="font-bold text-slate-200">{smsModal.farmer_name}</span> ({smsModal.farmer_phone})
                </div>
                <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-slate-100">
                  <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-sky-400">English</div>
                  {smsModal.english}
                </div>
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-sm text-emerald-100">
                  <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-400">हिन्दी (Hindi)</div>
                  {smsModal.hindi}
                </div>
                <div className="text-[11px] text-slate-500">
                  Preview only — ready to connect to your SMS/WhatsApp provider (e.g., Twilio/MSG91).
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
