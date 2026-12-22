import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Flame,
  Map as MapIcon,
  MessageSquare,
  PackagePlus,
  Plus,
  Scale,
  Snowflake,
  Sparkles,
  Thermometer,
  Truck,
  X,
  Zap,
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
import { LivingWorldMap } from './LivingWorldMap';
import { MapCanvas } from './MapCanvas';
import { SpeedupModal } from './SpeedupModal';
import type { SpeedupEvaluateResponse, SpeedupOption } from '../types';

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
  onDelayVehicle: (vehicle_code: string, delay_min: number) => void;
  onTempSpike: () => void;
  onColdRoomFail: () => void;
  onJudgeRun: (vehicle_code: string, delay_min: number, ambient_temp_c: number) => void;
  onToggleNoSensor: (enabled: boolean) => void;
  onSpeedupApplied: (nextState: AppState) => void;
  speedupRequest: { vehicle_code?: string | null; batch_code?: string | null; nonce: number } | null;
  onOpenAddTruck: () => void;
  onOpenAddMaterial: () => void;
}

function ProduceCrateFace({ risk }: { risk: 'green' | 'amber' | 'red' }) {
  if (risk === 'green') {
    return (
      <svg width="28" height="28" viewBox="0 0 36 36" aria-label="Fresh crate" className="shrink-0">
        <rect x="4" y="6" width="28" height="24" rx="5" fill="#14663A" />
        <circle cx="13" cy="16" r="2" fill="#FFFFFF" />
        <circle cx="23" cy="16" r="2" fill="#FFFFFF" />
        <path d="M13 22 Q18 26 23 22" stroke="#FFFFFF" strokeWidth="2" fill="none" strokeLinecap="round" />
      </svg>
    );
  }
  if (risk === 'amber') {
    return (
      <svg width="28" height="28" viewBox="0 0 36 36" aria-label="Sweating crate" className="shrink-0">
        <rect x="4" y="6" width="28" height="24" rx="5" fill="#F2A900" />
        <circle cx="13" cy="16" r="2" fill="#10202B" />
        <circle cx="23" cy="16" r="2" fill="#10202B" />
        <line x1="13" y1="23" x2="23" y2="23" stroke="#10202B" strokeWidth="2" strokeLinecap="round" />
        <path d="M29 9 C31 12 31 14 29 14 C27 14 27 12 29 9 Z" fill="#12499C" />
      </svg>
    );
  }
  return (
    <svg width="28" height="28" viewBox="0 0 36 36" aria-label="Wilted crate" className="shrink-0">
      <rect x="4" y="6" width="28" height="24" rx="5" fill="#B3261E" />
      <path d="M11 13 L15 17 M15 13 L11 17 M21 13 L25 17 M25 13 L21 17" stroke="#FFFFFF" strokeWidth="1.9" />
      <path d="M13 24 Q18 20 23 24" stroke="#FFFFFF" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

const RISK_PILL: Record<string, string> = {
  red: 'bg-danger-container text-on-danger-container border-danger/50',
  amber: 'bg-warning-container text-on-warning-container border-warning',
  green: 'bg-safe-container text-on-safe-container border-safe/40',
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
  onDelayVehicle,
  onTempSpike,
  onColdRoomFail,
  onJudgeRun,
  onToggleNoSensor,
  onSpeedupApplied,
  speedupRequest,
  onOpenAddTruck,
  onOpenAddMaterial,
}) => {
  const [mapMode, setMapMode] = useState<'living' | 'real'>('living');
  const [smsModal, setSmsModal] = useState<SmsPreview | null>(null);
  const [smsLoading, setSmsLoading] = useState(false);
  const [problemTruck, setProblemTruck] = useState('TRK-2');
  const [problemDelay, setProblemDelay] = useState(65);
  const [judgeTruck, setJudgeTruck] = useState('TRK-2');
  const [judgeDelay, setJudgeDelay] = useState(90);
  const [judgeTemp, setJudgeTemp] = useState(42);
  const [inspector, setInspector] = useState<{ title: string; subtitle: string; body: string } | null>(null);

  // Speed-up delivery modal state (never changes plan until user clicks Apply)
  const [speedupOpen, setSpeedupOpen] = useState(false);
  const [speedupLoading, setSpeedupLoading] = useState(false);
  const [speedupResult, setSpeedupResult] = useState<SpeedupEvaluateResponse | null>(null);
  const [speedupError, setSpeedupError] = useState<string | null>(null);
  const [speedupApplyingId, setSpeedupApplyingId] = useState<string | null>(null);
  const [speedupCtx, setSpeedupCtx] = useState<{ vehicle_code?: string | null; batch_code?: string | null }>({});

  const openSpeedup = React.useCallback(
    async (vehicle_code?: string | null, batch_code?: string | null) => {
      setSpeedupCtx({ vehicle_code: vehicle_code ?? null, batch_code: batch_code ?? null });
      setSpeedupOpen(true);
      setSpeedupLoading(true);
      setSpeedupError(null);
      setSpeedupResult(null);
      try {
        const res = await api.evaluateSpeedup({
          vehicle_code: vehicle_code ?? null,
          batch_code: batch_code ?? null,
        });
        setSpeedupResult(res);
      } catch (e) {
        setSpeedupError(e instanceof Error ? e.message : 'Unable to evaluate speed-up options');
      } finally {
        setSpeedupLoading(false);
      }
    },
    []
  );

  // Open Speed-Up panel automatically when triggered by voice or agent command
  React.useEffect(() => {
    if (!speedupRequest) return;
    void openSpeedup(speedupRequest.vehicle_code, speedupRequest.batch_code);
  }, [speedupRequest, openSpeedup]);

  const handleApplySpeedup = async (opt: SpeedupOption) => {
    setSpeedupApplyingId(opt.option_id);
    setSpeedupError(null);
    try {
      const res = await api.applySpeedup({
        option_id: opt.option_id,
        vehicle_code: speedupCtx.vehicle_code ?? opt.vehicle_code,
        batch_code: speedupCtx.batch_code ?? opt.target_batch_code,
      });
      onSpeedupApplied(res.state);
      setSpeedupOpen(false);
      inspect(
        `Applied: ${opt.title}`,
        `New ETA ${opt.new_eta_clock} · Saved ${opt.minutes_saved.toFixed(0)} min`,
        `Avoided ${opt.spoilage_avoided_kg.toFixed(1)} kg spoilage (${fmtINR(opt.rupees_saved)}). Map, timeline, and truck routes updated.`
      );
    } catch (e) {
      setSpeedupError(e instanceof Error ? e.message : 'Failed to apply speed-up option');
    } finally {
      setSpeedupApplyingId(null);
    }
  };

  const inspect = (title: string, subtitle: string, body: string) => {
    setInspector({ title, subtitle, body });
  };

  const openSms = async (batchCode: string) => {
    setSmsLoading(true);
    try {
      const preview = await api.getSmsPreview(batchCode);
      setSmsModal(preview);
    } finally {
      setSmsLoading(false);
    }
  };

  // Real counts from backend state
  const atRiskCount = state.batches.filter((b) => b.risk_color === 'red' || b.risk_color === 'amber').length;
  const savedCount = state.batches.filter((b) => b.risk_color === 'green').length;
  const lateTruckCount = state.vehicles.filter((v) => v.delay_minutes > 0 || v.status === 'delayed' || v.status === 'breakdown').length;

  const coldStoreLoc = state.locations.find((l) => l.location_type === 'cold_store');
  const coldUsedKg = state.active_plan?.cold_store_used_kg ?? 0;
  const coldCapacityKg = state.active_plan?.cold_store_capacity_kg ?? coldStoreLoc?.cold_capacity_kg ?? 2200;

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

  const rescuedCount =
    (state.active_plan?.cold_store_batches.length ?? 0) +
    (state.active_plan?.secondary_rescued_batches.length ?? 0);

  return (
    <div className="space-y-3.5">
      {/* ROW 1: Full-width Key Numbers Strip (Mic/Chat moved to floating bottom-right Truck icon) */}
      <section
        aria-label="Key numbers"
        className="grid grid-cols-2 items-center gap-3 rounded-xl border border-outline-soft bg-surface-lowest px-4 py-3 shadow-sm sm:grid-cols-4 lg:grid-cols-5"
      >
        <div className="flex items-center gap-2.5 border-r border-outline-soft/70 pr-2">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-danger/50 bg-danger-container text-on-danger-container">
            <AlertCircle className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">At risk</p>
            <p className="tabular-nums font-headline text-2xl font-extrabold leading-none text-ink">
              {atRiskCount}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 border-r-0 pr-2 sm:border-r sm:border-outline-soft/70">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-safe/40 bg-safe-container text-on-safe-container">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">Fresh</p>
            <p className="tabular-nums font-headline text-2xl font-extrabold leading-none text-ink">
              {savedCount}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 border-r border-outline-soft/70 pr-2">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-warning bg-warning-container text-on-warning-container">
            <Clock className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">Late trucks</p>
            <p className="tabular-nums font-headline text-2xl font-extrabold leading-none text-ink">
              {lateTruckCount}
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-center border-r-0 pr-2 lg:border-r lg:border-outline-soft/70">
          <p className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">Active fleet</p>
          <p className="tabular-nums font-headline text-2xl font-extrabold leading-none text-primary">
            {state.vehicles.length} / {state.batches.length}
          </p>
          <p className="tabular-nums mt-0.5 text-[11px] text-ink-muted">
            {state.vehicles.length} trucks · {state.batches.length} batches
          </p>
        </div>

        <div className="col-span-2 flex flex-col justify-center sm:col-span-4 lg:col-span-1">
          <p className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">Saved vs FIFO</p>
          <p className="tabular-nums font-headline text-2xl font-extrabold leading-none text-safe">
            {fmtINR(kpi.saved_vs_fifo_inr)}
          </p>
          <p className="tabular-nums mt-0.5 text-[11px] text-ink-muted">
            {savedPct >= 0 ? `${savedPct}% less loss` : `${Math.abs(savedPct)}% higher`} · {state.ambient_temp_c.toFixed(0)}°C / Cold {state.cold_room_temp_c.toFixed(1)}°C
          </p>
        </div>
      </section>

      {/* Separate "Simulate a problem" panel (disruptions & Judge Mode) */}
      <section
        aria-label="Simulate a problem"
        className="rounded-xl border border-outline-soft bg-surface-lowest px-4 py-3 shadow-sm"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-danger-container text-danger">
              <AlertCircle className="h-4 w-4" />
            </span>
            <h2 className="font-headline text-sm font-bold uppercase tracking-wide text-ink">
              Simulate a problem
            </h2>
            <span className="text-[11px] text-ink-muted">
              Inject delays or heat shocks to test live recovery (fair across FIFO, FEFO &amp; FreshRoute)
            </span>
          </div>

          {/* No-Sensor Mode Toggle */}
          <div className="flex items-center gap-2">
            <button
              disabled={busy}
              onClick={() => onToggleNoSensor(!state.no_sensor_mode)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-extrabold transition disabled:opacity-50 ${
                state.no_sensor_mode
                  ? 'border-warning bg-warning-container text-on-warning-container'
                  : 'border-outline-soft bg-surface-low text-ink-muted hover:bg-surface-mid'
              }`}
            >
              No-Sensor: {state.no_sensor_mode ? 'ON' : 'OFF'}
            </button>
            {state.weather_band && (
              <span className="tabular-nums text-[11px] font-semibold text-ink-muted">
                {state.weather_band.best_c.toFixed(0)}–{state.weather_band.worst_c.toFixed(0)}°C
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Delay any truck */}
          <div className="flex items-center gap-1.5 rounded-lg border border-danger/40 bg-danger-container/35 px-2.5 py-1">
            <select
              value={problemTruck}
              onChange={(e) => setProblemTruck(e.target.value)}
              aria-label="Choose truck to delay"
              className="rounded border border-outline-soft bg-surface-lowest px-1.5 py-0.5 text-xs font-bold text-ink"
            >
              {state.vehicles.map((v) => (
                <option key={v.code} value={v.code}>
                  {v.code}
                </option>
              ))}
            </select>
            <select
              value={problemDelay}
              onChange={(e) => setProblemDelay(Number(e.target.value))}
              aria-label="Delay minutes"
              className="rounded border border-outline-soft bg-surface-lowest px-1.5 py-0.5 text-xs font-bold text-ink"
            >
              <option value={30}>+30m</option>
              <option value={65}>+65m</option>
              <option value={120}>+120m</option>
              <option value={180}>+180m</option>
            </select>
            <button
              disabled={busy}
              onClick={() => onDelayVehicle(problemTruck, problemDelay)}
              className="flex items-center gap-1 rounded-md bg-danger px-2.5 py-1 text-xs font-extrabold text-on-danger transition hover:opacity-90 disabled:opacity-50"
            >
              <Truck className="h-3.5 w-3.5" />
              Delay truck
            </button>
          </div>

          <button
            disabled={busy}
            onClick={onDelayTruck2}
            className="flex items-center gap-1 rounded-lg border border-danger/50 bg-danger-container px-2.5 py-1.5 text-xs font-bold text-on-danger-container transition hover:opacity-90 disabled:opacity-50"
          >
            Quick: Delay Truck 2 (+65m)
          </button>

          <button
            disabled={busy}
            onClick={onTempSpike}
            className="flex items-center gap-1.5 rounded-lg border border-warning bg-warning-container px-3 py-1.5 text-xs font-extrabold text-on-warning-container transition hover:opacity-90 disabled:opacity-50"
          >
            <Flame className="h-3.5 w-3.5" />
            Temp Spike (+7°C)
          </button>
          <button
            disabled={busy || state.cold_room_failed}
            onClick={onColdRoomFail}
            className="flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary-container px-3 py-1.5 text-xs font-extrabold text-on-primary-container transition hover:opacity-90 disabled:opacity-50"
          >
            <Snowflake className="h-3.5 w-3.5" />
            {state.cold_room_failed ? 'Cold Room Failed' : 'Cold Room Failure'}
          </button>

          <div className="hidden h-5 w-px bg-outline-soft xl:block" />

          {/* Judge Mode Controls */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-ink">
            <span className="inline-flex items-center gap-1 uppercase tracking-wider text-primary">
              <Scale className="h-3.5 w-3.5" />
              Judge Mode:
            </span>
            <select
              value={judgeTruck}
              onChange={(e) => setJudgeTruck(e.target.value)}
              className="rounded-md border border-outline-soft bg-surface-low px-2 py-1 text-xs font-bold text-ink"
            >
              {state.vehicles.map((v) => (
                <option key={v.code} value={v.code}>
                  {v.code} ({v.vehicle_type === 'refrigerated' ? 'Reefer' : 'Open'})
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-ink-muted">
              Delay <span className="tabular-nums text-ink">{judgeDelay}m</span>
              <input
                type="range"
                min={0}
                max={240}
                step={15}
                value={judgeDelay}
                onChange={(e) => setJudgeDelay(Number(e.target.value))}
                className="w-20 accent-warning"
              />
            </label>
            <label className="flex items-center gap-1.5 text-ink-muted">
              Temp <span className="tabular-nums text-danger">{judgeTemp}°C</span>
              <input
                type="range"
                min={10}
                max={50}
                step={1}
                value={judgeTemp}
                onChange={(e) => setJudgeTemp(Number(e.target.value))}
                className="w-20 accent-danger"
              />
            </label>
            <button
              disabled={busy}
              onClick={() => onJudgeRun(judgeTruck, judgeDelay, judgeTemp)}
              className="rounded-md bg-primary px-3 py-1 text-xs font-extrabold text-on-primary hover:opacity-95 disabled:opacity-50"
            >
              Re-plan Live
            </button>
          </div>
        </div>
      </section>

      {/* ROW 2: Living Map (8) + Batches by Risk with Crate Faces (4) */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
        <section
          aria-label="Indore living map"
          className="flex flex-col gap-2.5 rounded-xl border border-outline-soft bg-surface-lowest p-3.5 shadow-sm lg:col-span-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-headline text-lg font-bold leading-none text-ink">
                Indore produce run — {mapMode === 'living' ? 'Live world' : 'Real map'}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-primary-container px-2.5 py-0.5 text-[11px] font-bold text-on-primary-container">
                <Sparkles className="h-3 w-3" />
                Plan v{state.plan_version} · {rescuedCount} rescued
              </span>
              {state.cold_room_failed && (
                <span className="rounded-full bg-danger px-2.5 py-0.5 text-[11px] font-extrabold text-on-danger">
                  COLD ROOM OUTAGE
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden text-[11px] text-ink-muted sm:inline">
                Click any truck, farm, warehouse, or mandi to inspect
              </span>
              <button
                type="button"
                onClick={() => setMapMode((m) => (m === 'living' ? 'real' : 'living'))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-outline-soft bg-surface-low px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-mid"
              >
                <MapIcon className="h-3.5 w-3.5 text-primary" />
                {mapMode === 'living' ? 'Real Map (Google / OSM)' : 'Animated SVG World'}
              </button>
            </div>
          </div>

          {mapMode === 'living' ? (
            <LivingWorldMap
              locations={state.locations}
              vehicles={state.vehicles}
              stops={state.active_plan?.stops || []}
              coldRoomFailed={state.cold_room_failed}
              coldRoomTempC={state.cold_room_temp_c}
              coldUsedKg={coldUsedKg}
              coldCapacityKg={coldCapacityKg}
              simTimeMin={state.sim_time_min}
              onInspect={inspect}
            />
          ) : (
            <MapCanvas
              locations={state.locations}
              vehicles={state.vehicles}
              stops={state.active_plan?.stops || []}
              coldRoomFailed={state.cold_room_failed}
            />
          )}

          {/* Fleet Header + Add Truck button */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-ink-muted">
              Fleet ({state.vehicles.length} trucks)
            </span>
            <button
              type="button"
              onClick={onOpenAddTruck}
              className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary-container/40 px-2.5 py-1 text-[11px] font-extrabold text-primary hover:bg-primary hover:text-on-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              Add truck
            </button>
          </div>

          {/* 4+ Live Fleet Mini Cards with "Speed up delivery" button on EVERY truck */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {state.vehicles.map((v) => {
              const delayed = v.delay_minutes > 0 || v.status === 'delayed' || v.status === 'breakdown';
              return (
                <div
                  key={v.code}
                  className={`flex flex-col justify-between rounded-xl border p-2.5 transition hover:border-primary ${
                    delayed ? 'border-danger/60 bg-danger-container/40' : 'border-outline-soft bg-surface-low'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      inspect(
                        v.name,
                        `${v.vehicle_type === 'refrigerated' ? 'Refrigerated' : 'Open'} · ${v.status.toUpperCase()}`,
                        `Temp: ${v.active_temp_c.toFixed(1)}°C · Capacity: ${v.capacity_kg} kg · Speed: ${v.avg_speed_kmh} km/h · Delay: ${Math.round(v.delay_minutes)} min.`
                      )
                    }
                    className="w-full text-left"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-headline text-sm font-bold text-ink">{v.code}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                          v.vehicle_type === 'refrigerated'
                            ? 'bg-primary-container text-on-primary-container'
                            : 'bg-warning-container text-on-warning-container'
                        }`}
                      >
                        {v.vehicle_type === 'refrigerated' ? 'Reefer' : 'Open'}
                      </span>
                    </div>
                    <div className="tabular-nums mt-1 flex items-baseline justify-between">
                      <span className="font-headline text-lg font-extrabold text-ink">{v.active_temp_c.toFixed(1)}°C</span>
                      <span className="text-[11px] font-semibold text-ink-muted">{v.capacity_kg} kg</span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[11px] font-bold">
                      <span className={delayed ? 'text-danger' : 'text-safe'}>
                        {delayed ? `DELAY +${v.delay_minutes.toFixed(0)}m` : v.status.toUpperCase()}
                      </span>
                      <span className="text-ink-muted">{v.avg_speed_kmh} km/h</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void openSpeedup(v.code, null)}
                    className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-primary/40 bg-surface-lowest px-2 py-1 text-[11px] font-extrabold text-primary transition hover:bg-primary hover:text-on-primary disabled:opacity-50"
                  >
                    <Zap className="h-3 w-3" />
                    Speed up delivery
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Batches by Risk with SVG Produce Crate Faces */}
        <section
          aria-label="Batches by risk"
          className="flex max-h-[530px] flex-col rounded-xl border border-outline-soft bg-surface-lowest p-3.5 shadow-sm lg:col-span-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-outline-soft/70 pb-2">
            <div>
              <h2 className="font-headline text-lg font-bold leading-none text-ink">
                Batches by risk ({state.batches.length})
              </h2>
              <p className="mt-0.5 text-[11px] text-ink-muted">Fresh / Sweating / Wilted · sorted by urgency</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenAddMaterial}
                className="inline-flex items-center gap-1 rounded-lg border border-safe/40 bg-safe-container px-2 py-1 text-[11px] font-extrabold text-on-safe-container hover:bg-safe hover:text-on-safe"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>
          </div>

          <div className="mt-2 flex-1 divide-y divide-outline-soft/60 overflow-y-auto pr-1">
            {state.batches.map((b) => (
              <div
                key={b.code}
                className="flex items-start justify-between gap-2 rounded-lg px-1.5 py-2 hover:bg-surface-low"
              >
                <button
                  type="button"
                  onClick={() =>
                    inspect(
                      `${b.code} — ${b.crop_name}`,
                      `${b.risk_label} · ${b.weight_kg.toFixed(0)} kg · ${fmtINR(b.value_inr)}`,
                      `Origin: ${b.origin_name}. Assigned: ${b.assigned_vehicle_code || 'Unassigned'} → ${
                        b.assigned_destination_name || 'Mandi'
                      }. Remaining life: ${b.remaining_hours.toFixed(1)}h (${b.remaining_pct.toFixed(0)}%). Temp: ${b.current_temp_c.toFixed(
                        1
                      )}°C. Chilling limit: ${b.chilling_limit_c}°C.${
                        b.last_safe_action ? ` Last safe action: ${b.last_safe_action.label}.` : ''
                      }`
                    )
                  }
                  className="flex min-w-0 flex-1 items-start gap-2 text-left"
                >
                  <ProduceCrateFace risk={b.risk_color} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-extrabold text-ink">{b.code}</span>
                      <span className="truncate text-xs font-bold text-ink">{b.crop_name}</span>
                      <span className={`rounded border px-1.5 py-0 text-[10px] font-extrabold ${RISK_PILL[b.risk_color]}`}>
                        {b.risk_label}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-ink-muted">
                      {b.weight_kg.toFixed(0)} kg · {b.origin_name.replace(' FPO Collection', '')} →{' '}
                      <strong className="text-primary">{b.assigned_vehicle_code || 'Wait'}</strong>
                    </div>
                    {b.last_safe_action && (
                      <div
                        className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          b.last_safe_action.has_safe_action
                            ? (b.last_safe_action.countdown_min ?? 999) <= 60
                              ? 'bg-warning-container text-on-warning-container'
                              : 'bg-primary-container text-on-primary-container'
                            : 'bg-danger-container text-on-danger-container'
                        }`}
                      >
                        Last safe: {b.last_safe_action.label}
                      </div>
                    )}
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1.5 text-right">
                  <div>
                    <div
                      className={`tabular-nums font-headline text-sm font-extrabold leading-tight ${
                        b.risk_color === 'red' ? 'text-danger' : b.risk_color === 'amber' ? 'text-on-warning-container' : 'text-safe'
                      }`}
                    >
                      {b.remaining_hours.toFixed(1)}h
                    </div>
                    <div className="tabular-nums text-[10px] font-semibold text-ink-muted">
                      {b.remaining_pct.toFixed(0)}%
                    </div>
                    {state.no_sensor_mode && b.remaining_hours_best != null && b.remaining_hours_worst != null && (
                      <div className="tabular-nums text-[9px] font-bold text-on-warning-container">
                        {b.remaining_hours_best.toFixed(1)}/{b.remaining_hours_worst.toFixed(1)}h
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openSms(b.code)}
                    title="Preview Farmer SMS (EN/HI)"
                    className="rounded-md border border-outline-soft bg-surface-lowest p-1.5 text-ink-muted hover:border-primary hover:text-primary"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                  </button>
                  {(b.risk_color === 'red' || b.risk_color === 'amber') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void openSpeedup(b.assigned_vehicle_code, b.code)}
                      title={`Speed up delivery for ${b.code}`}
                      className="rounded-md border border-primary/40 bg-primary-container/50 p-1.5 text-primary hover:bg-primary hover:text-on-primary disabled:opacity-50"
                    >
                      <Zap className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* ROW 3: 5-Character Agent Room (8) + Decision Log (4) */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
        <div className="lg:col-span-8">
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
            onInspect={inspect}
          />
        </div>

        <section
          aria-label="Decision log"
          className="flex flex-col rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm lg:col-span-4"
        >
          <div className="flex items-center justify-between pb-2">
            <h2 className="font-headline text-lg font-bold leading-none text-ink">Decision log</h2>
            <span className="tabular-nums text-[11px] font-semibold text-ink-muted">
              Solver: {state.active_plan?.solver_used || '—'}
            </span>
          </div>
          <div className="max-h-[265px] space-y-1.5 overflow-y-auto pr-1">
            {state.events.map((ev) => (
              <div
                key={ev.id}
                className={`rounded-lg border px-2.5 py-2 text-xs ${
                  ev.severity === 'critical'
                    ? 'border-danger/50 bg-danger-container text-on-danger-container'
                    : ev.severity === 'warning'
                      ? 'border-warning bg-warning-container text-on-warning-container'
                      : 'border-outline-soft bg-surface-low text-ink'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="truncate">{ev.title}</span>
                  <span className="tabular-nums font-mono text-[10px] opacity-80">{fmtClock(ev.sim_time_min)}</span>
                </div>
                <div className="mt-0.5 text-[11px] opacity-90">{ev.description}</div>
              </div>
            ))}
            {(state.active_plan?.decision_log || []).slice(0, 8).map((line, i) => (
              <div
                key={i}
                className="rounded-lg border border-outline-soft/70 bg-surface-low px-2.5 py-1.5 text-[11px] text-ink"
              >
                {line}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Temperature Chart Strip */}
      <section className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Thermometer className="h-4 w-4 text-primary" />
            <h3 className="font-headline text-base font-bold text-ink">
              Temperature readings (Forecast vs Actual °C)
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-ink-muted">
            {state.weather_mode === 'may_heatwave' ? 'May Heatwave' : 'December'} · Seed {state.seed} · Cold room{' '}
            {state.cold_room_temp_c.toFixed(1)}°C
          </span>
        </div>
        <div className="h-[190px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={tempSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#D4E5F4" />
              <XAxis dataKey="time" stroke="#51606D" fontSize={11} />
              <YAxis stroke="#51606D" fontSize={11} domain={[0, 'dataMax + 6']} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#B8C9D7',
                  color: '#10202B',
                  borderRadius: '8px',
                  fontSize: 12,
                }}
              />
              <Line type="monotone" dataKey="forecast" stroke="#12499C" strokeWidth={2.5} dot={false} name="Forecast °C" />
              <Line type="monotone" dataKey="actual" stroke="#F2A900" strokeWidth={2.5} dot={false} name="Actual °C" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Fixed Entity Inspector Drawer */}
      {inspector && (
        <aside
          aria-live="polite"
          className="fixed bottom-5 right-24 z-[1500] w-80 rounded-xl border-2 border-primary bg-surface-lowest p-4 shadow-xl"
        >
          <div className="mb-1.5 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-headline text-base font-bold text-ink">{inspector.title}</h3>
              <p className="text-xs font-bold text-primary">{inspector.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => setInspector(null)}
              aria-label="Close inspector"
              className="rounded-lg border border-outline-soft p-1 text-ink-muted hover:bg-surface-low"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">{inspector.body}</p>
        </aside>
      )}

      {/* Speed-up delivery modal (evaluates realistic options; only applies on click) */}
      {speedupOpen && (
        <SpeedupModal
          loading={speedupLoading}
          applyingId={speedupApplyingId}
          result={speedupResult}
          error={speedupError}
          onApply={(opt) => void handleApplySpeedup(opt)}
          onClose={() => setSpeedupOpen(false)}
        />
      )}

      {/* Light Farmer SMS Preview Modal */}
      {(smsModal || smsLoading) && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-outline-soft bg-surface-lowest p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-lg font-bold text-ink">
                Farmer SMS Preview {smsModal ? `— ${smsModal.batch_code}` : ''}
              </h3>
              <button
                type="button"
                onClick={() => setSmsModal(null)}
                className="rounded-lg p-1 text-ink-muted hover:bg-surface-low hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {smsLoading && !smsModal ? (
              <div className="py-6 text-center text-sm text-ink-muted">Generating preview...</div>
            ) : smsModal ? (
              <div className="mt-4 space-y-3">
                <div className="text-xs text-ink-muted">
                  To: <span className="font-bold text-ink">{smsModal.farmer_name}</span> ({smsModal.farmer_phone})
                </div>
                <div className="rounded-xl border border-primary/30 bg-primary-container/30 p-3 text-sm text-ink">
                  <div className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-primary">English</div>
                  {smsModal.english}
                </div>
                <div className="rounded-xl border border-safe/30 bg-safe-container p-3 text-sm text-on-safe-container">
                  <div className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-safe">हिन्दी (Hindi)</div>
                  {smsModal.hindi}
                </div>
                <div className="text-[11px] text-ink-muted">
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
