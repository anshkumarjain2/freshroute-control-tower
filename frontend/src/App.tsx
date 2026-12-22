import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  LogIn,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Snowflake,
  Sparkles,
  Sun,
  User,
  Warehouse,
} from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { api } from './api';
import { supabase } from './lib/supabase';
import type {
  AgentRunItem,
  AppState,
  BenchmarkResponse,
  CompareResponse,
  CropParamItem,
  PlanViewResponse,
  WarehousesResponse,
} from './types';
import { AuthGate } from './components/AuthGate';
import { ControlTower } from './components/ControlTower';
import { PlanView } from './components/PlanView';
import { WarehouseView } from './components/WarehouseView';
import { CompareView } from './components/CompareView';
import { useVoiceAssistant } from './components/VoiceBar';
import { TruckChatWidget, type ChatMessage } from './components/TruckChatWidget';
import { AddMaterialModal, AddTruckModal } from './components/AddAssetModals';

type TabKey = 'tower' | 'plan' | 'warehouses' | 'compare';

export default function App() {
  const [tab, setTab] = useState<TabKey>('tower');
  const [state, setState] = useState<AppState | null>(null);
  const [planView, setPlanView] = useState<PlanViewResponse | null>(null);
  const [warehouses, setWarehouses] = useState<WarehousesResponse | null>(null);
  const [compare, setCompare] = useState<CompareResponse | null>(null);
  const [crops, setCrops] = useState<CropParamItem[]>([]);
  const [benchmark, setBenchmark] = useState<BenchmarkResponse | null>(null);
  const [runs, setRuns] = useState<AgentRunItem[]>([]);

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(10);
  const [busy, setBusy] = useState(false);
  const [agentSending, setAgentSending] = useState(false);
  const [benchmarkBusy, setBenchmarkBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [guestMode, setGuestMode] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [animationsOff, setAnimationsOff] = useState(false);
  const [speedupRequest, setSpeedupRequest] = useState<{
    vehicle_code?: string | null;
    batch_code?: string | null;
    nonce: number;
  } | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [showAddTruck, setShowAddTruck] = useState(false);
  const [showAddMaterial, setShowAddMaterial] = useState(false);

  const warnedRef = useRef<Set<string>>(new Set());

  // Listen for Supabase Auth session changes
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
      if (nextSession) {
        setShowAuthModal(false);
        setGuestMode(false);
      }
    });
    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setSession(null);
    setGuestMode(true);
  };

  const refreshAll = useCallback(async () => {
    try {
      const [s, p, wh, c, cr, bm, rns] = await Promise.all([
        api.getState(),
        api.getPlan(),
        api.getWarehouses(),
        api.getCompare(),
        api.getCrops(),
        api.getLatestBenchmark(),
        api.getAgentRuns(10),
      ]);
      setState(s);
      setPlanView(p);
      setWarehouses(wh);
      setCompare(c);
      setCrops(cr);
      setRuns(rns);
      if (bm) setBenchmark(bm);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach FreshRoute API');
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Poll Agent Room while a background CrewAI run is active
  useEffect(() => {
    const hasRunning = runs.some((r) => r.status === 'running');
    if (!hasRunning) return;
    const id = window.setInterval(async () => {
      try {
        const latest = await api.getAgentRuns(10);
        setRuns(latest);
        if (latest[0] && latest[0].status !== 'running') {
          const [s, p, c] = await Promise.all([api.getState(), api.getPlan(), api.getCompare()]);
          setState(s);
          setPlanView(p);
          setCompare(c);
        }
      } catch {
        // ignore transient poll errors
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [runs]);

  // Live simulation loop
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(async () => {
      try {
        const next = await api.tick(speed);
        setState(next);
      } catch (e) {
        setPlaying(false);
        setError(e instanceof Error ? e.message : 'Simulation tick failed');
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [playing, speed]);

  const handleAgentCommand = useCallback(async (text: string, trigger: 'command' | 'voice' = 'command') => {
    setAgentSending(true);
    setError(null);
    setChatMessages((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}-${Math.random()}`,
        sender: 'user',
        text,
        meta: trigger === 'voice' ? 'Voice' : 'Typed',
      },
    ]);
    try {
      const res = await api.sendAgentCommand(text, trigger);
      setState(res.state);
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}-${Math.random()}`,
          sender: 'assistant',
          text: res.reply,
          meta: `${res.route_taken} · ${res.tool_name || 'reply'}`,
        },
      ]);
      if (res.needs_confirmation && res.pending_tool === 'reset_demo') {
        setConfirmReset(true);
      }
      if (res.ui_control === 'control_playback') {
        const act = res.ui_arguments?.action;
        if (act === 'play') setPlaying(true);
        if (act === 'pause') setPlaying(false);
        if (act === 'speed' && typeof res.ui_arguments?.speed === 'number') {
          setSpeed(res.ui_arguments.speed);
        }
      }
      if (res.ui_control === 'open_speedup') {
        setTab('tower');
        setSpeedupRequest({
          vehicle_code: (res.ui_arguments?.vehicle_code as string | null) ?? null,
          batch_code: (res.ui_arguments?.batch_code as string | null) ?? null,
          nonce: Date.now(),
        });
      }
      if (res.open_screen) {
        setTab(res.open_screen);
      }
      const [p, wh, c, rns] = await Promise.all([
        api.getPlan(),
        api.getWarehouses(),
        api.getCompare(),
        api.getAgentRuns(10),
      ]);
      setPlanView(p);
      setWarehouses(wh);
      setCompare(c);
      setRuns(rns);
      voiceRef.current?.(res.reply, res.language);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Agent command failed');
    } finally {
      setAgentSending(false);
    }
  }, []);

  const voiceRef = useRef<((text: string, lang?: string) => void) | null>(null);
  const voice = useVoiceAssistant((transcript) => {
    void handleAgentCommand(transcript, 'voice');
  });
  voiceRef.current = voice.speak;

  // Proactive one-time warning when a truck becomes delayed or a batch newly turns CRITICAL
  useEffect(() => {
    if (!state) return;
    for (const v of state.vehicles) {
      if (v.delay_minutes > 0 && !warnedRef.current.has(`delay:${v.code}`)) {
        warnedRef.current.add(`delay:${v.code}`);
        voice.speak(`${v.name} delayed by ${Math.round(v.delay_minutes)} minutes. A new plan is proposed — approve to apply.`);
      }
    }
    const newlyRed = state.batches.find(
      (b) => b.risk_color === 'red' && b.status === 'waiting' && !warnedRef.current.has(`red:${b.code}`)
    );
    if (newlyRed && state.sim_time_min > 0) {
      warnedRef.current.add(`red:${newlyRed.code}`);
      voice.speak(`Warning: ${newlyRed.code} ${newlyRed.crop_name} is critical with ${newlyRed.remaining_hours.toFixed(1)} hours left.`);
    }
  }, [state, voice]);

  const handleWarehouseUpdate = async (payload: {
    location_code: string;
    cold_temp_c?: number;
    cold_capacity_kg?: number;
    restore?: boolean;
  }) => {
    setBusy(true);
    setError(null);
    try {
      const wh = await api.updateWarehouse(payload);
      setWarehouses(wh);
      const [s, p, c] = await Promise.all([api.getState(), api.getPlan(), api.getCompare()]);
      setState(s);
      setPlanView(p);
      setCompare(c);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Warehouse update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAction = async (fn: () => Promise<AppState>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await fn();
      setState(next);
      const [p, wh, c, rns] = await Promise.all([
        api.getPlan(),
        api.getWarehouses(),
        api.getCompare(),
        api.getAgentRuns(10),
      ]);
      setPlanView(p);
      setWarehouses(wh);
      setCompare(c);
      setRuns(rns);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAddTruck = async (payload: {
    code: string;
    name: string;
    vehicle_type: 'refrigerated' | 'open';
    capacity_kg: number;
    avg_speed_kmh: number;
  }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.upsertVehicle(payload);
      setState(res.state);
      const [p, wh, c] = await Promise.all([api.getPlan(), api.getWarehouses(), api.getCompare()]);
      setPlanView(p);
      setWarehouses(wh);
      setCompare(c);
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-trk-${Date.now()}`,
          sender: 'assistant',
          text: `Added ${payload.name} (${payload.code}, ${payload.capacity_kg} kg, ${payload.avg_speed_kmh} km/h limit). It is now available in the fleet and Speed-Up engine.`,
          meta: 'Fleet updated',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleAddMaterial = async (payload: {
    code: string;
    crop_code: string;
    origin_code: string;
    weight_kg: number;
    harvest_age_hours: number;
  }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.upsertBatch(payload);
      setState(res.state);
      const [p, wh, c] = await Promise.all([api.getPlan(), api.getWarehouses(), api.getCompare()]);
      setPlanView(p);
      setWarehouses(wh);
      setCompare(c);
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-bat-${Date.now()}`,
          sender: 'assistant',
          text: `Added material batch ${payload.code} (${payload.weight_kg} kg ${payload.crop_code}) at ${payload.origin_code}. Checked by Q10 shelf-life & Warehouse compatibility matrix.`,
          meta: 'Material added',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (weatherMode?: 'may_heatwave' | 'december') => {
    setConfirmReset(false);
    setPlaying(false);
    setBusy(true);
    setError(null);
    warnedRef.current.clear();
    try {
      const mode = weatherMode || state?.weather_mode || 'may_heatwave';
      const res = await api.reset(42, mode);
      setState(res.state);
      const [p, wh, c, rns] = await Promise.all([
        api.getPlan(),
        api.getWarehouses(),
        api.getCompare(),
        api.getAgentRuns(10),
      ]);
      setPlanView(p);
      setWarehouses(wh);
      setCompare(c);
      setRuns(rns);
      voice.setCaption('Demo reset to Seed 42.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reset failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRunBenchmark = async () => {
    setBenchmarkBusy(true);
    setError(null);
    try {
      const bm = await api.runBenchmark(50, 100, 'mixed');
      setBenchmark(bm);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Benchmark failed');
    } finally {
      setBenchmarkBusy(false);
    }
  };

  const fifoBeatPct =
    state && state.kpi_summary.fifo_loss_inr > 0
      ? Math.round((state.kpi_summary.saved_vs_fifo_inr / state.kpi_summary.fifo_loss_inr) * 100)
      : 0;

  return (
    <div className={`min-h-screen bg-surface font-body text-ink ${animationsOff ? 'animations-off' : ''}`}>
      {/* Bright Indian Truck-Art Top Control Bar */}
      <header className="sticky top-0 z-[1000] border-b border-outline-soft bg-surface-lowest/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
          {/* Logo + Nav */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5">
              {/* Hand-painted mini truck emblem */}
              <svg width="38" height="26" viewBox="0 0 34 24" fill="none" aria-hidden="true">
                <rect x="2" y="4" width="20" height="14" rx="3" fill="#12499C" />
                <rect x="4" y="6" width="16" height="4" rx="1" fill="#F2A900" />
                <path d="M22 8H28L32 13V18H22V8Z" fill="#14663A" />
                <rect x="24" y="10" width="5" height="4" rx="1" fill="#E5EFF7" />
                <circle cx="8" cy="19" r="3" fill="#10202B" />
                <circle cx="26" cy="19" r="3" fill="#10202B" />
              </svg>
              <div>
                <h1 className="font-headline text-xl font-bold leading-none text-ink">
                  FreshRoute Indore
                </h1>
                <p className="mt-0.5 text-[11px] font-medium leading-none text-ink-muted">
                  Living produce control tower
                </p>
              </div>
            </div>

            <nav
              aria-label="Primary views"
              className="flex items-center gap-1 rounded-lg border border-outline-soft bg-surface-low p-1"
            >
              {[
                { id: 'tower' as TabKey, label: 'Control Tower', icon: Activity },
                { id: 'plan' as TabKey, label: 'Plan', icon: CalendarClock },
                { id: 'warehouses' as TabKey, label: 'Warehouses', icon: Warehouse },
                { id: 'compare' as TabKey, label: 'Compare', icon: BarChart3 },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                    tab === id
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'text-ink hover:bg-surface-mid'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </nav>
          </div>

          {/* Right Live Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {state && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                  fifoBeatPct >= 0 ? 'bg-safe text-on-safe' : 'bg-danger text-on-danger'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                FIFO beat {fifoBeatPct >= 0 ? `+${fifoBeatPct}%` : `${fifoBeatPct}%`}
              </span>
            )}

            <button
              type="button"
              onClick={() => setAnimationsOff((off) => !off)}
              aria-pressed={animationsOff}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                animationsOff
                  ? 'border-warning bg-warning-container text-on-warning-container'
                  : 'border-outline-soft bg-surface-lowest text-ink hover:bg-surface-low'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {animationsOff ? 'Animations on' : 'Animations off'}
            </button>

            {state && (
              <div className="tabular-nums rounded-lg border border-outline-soft bg-surface-low px-2.5 py-1 text-xs font-extrabold text-ink">
                {state.clock_label}
              </div>
            )}

            <div className="flex rounded-lg border border-outline-soft bg-surface-low p-0.5 text-[11px] font-bold">
              <button
                disabled={busy}
                onClick={() => handleReset('may_heatwave')}
                className={`flex items-center gap-1 rounded-md px-2 py-1 ${
                  state?.weather_mode === 'may_heatwave'
                    ? 'bg-warning text-on-warning'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Sun className="h-3 w-3" />
                May Heat
              </button>
              <button
                disabled={busy}
                onClick={() => handleReset('december')}
                className={`flex items-center gap-1 rounded-md px-2 py-1 ${
                  state?.weather_mode === 'december'
                    ? 'bg-primary text-on-primary'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Snowflake className="h-3 w-3" />
                Dec
              </button>
            </div>

            <button
              onClick={() => setPlaying((p) => !p)}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                playing ? 'bg-warning text-on-warning' : 'bg-primary text-on-primary hover:opacity-95'
              }`}
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? 'Pause' : 'Play'}
            </button>
            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="rounded-lg border border-outline-soft bg-surface-lowest px-2 py-1 text-xs font-bold text-ink"
            >
              <option value={5}>5m/s</option>
              <option value={10}>10m/s</option>
              <option value={20}>20m/s</option>
              <option value={35}>35m/s</option>
            </select>

            <button
              disabled={busy}
              onClick={() => setConfirmReset(true)}
              className="flex items-center gap-1 rounded-lg border border-outline-soft bg-surface-lowest px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-low disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>

            {session ? (
              <div className="flex items-center gap-1.5 rounded-lg border border-safe/40 bg-safe-container px-2.5 py-1 text-[11px]">
                <User className="h-3.5 w-3.5 text-safe" />
                <span className="max-w-[120px] truncate font-bold text-on-safe-container">
                  {session.user.email}
                </span>
                <button
                  onClick={() => void handleSignOut()}
                  title="Sign out"
                  className="rounded p-0.5 text-on-safe-container hover:bg-safe/20"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAuthModal(true)}
                className="flex items-center gap-1 rounded-lg border border-primary/40 bg-primary-container px-2.5 py-1 text-xs font-bold text-on-primary-container hover:opacity-90"
              >
                <LogIn className="h-3.5 w-3.5" />
                {guestMode ? 'Sign In' : 'Login'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1680px] px-4 py-4">
        {error && (
          <div className="mb-3 rounded-xl border border-danger bg-danger-container px-4 py-2.5 text-sm font-semibold text-on-danger-container">
            Error: {error}
          </div>
        )}

        {!state ? (
          <div className="flex h-[60vh] flex-col items-center justify-center gap-3 text-ink-muted">
            <svg width="64" height="44" viewBox="0 0 34 24" fill="none" className="anim-bounce">
              <rect x="2" y="4" width="20" height="14" rx="3" fill="#12499C" />
              <rect x="4" y="6" width="16" height="4" rx="1" fill="#F2A900" />
              <path d="M22 8H28L32 13V18H22V8Z" fill="#14663A" />
              <rect x="24" y="10" width="5" height="4" rx="1" fill="#E5EFF7" />
              <circle cx="8" cy="19" r="3" fill="#10202B" />
              <circle cx="26" cy="19" r="3" fill="#10202B" />
            </svg>
            <div className="font-headline text-xl font-bold text-ink">Starting FreshRoute Indore...</div>
            <div className="text-xs text-ink-muted">Connecting to FastAPI backend &amp; shelf-life engine</div>
          </div>
        ) : tab === 'tower' ? (
          <ControlTower
            state={state}
            busy={busy}
            runs={runs}
            agentSending={agentSending}
            caption={voice.caption}
            listening={voice.listening}
            voiceLang={voice.voiceLang}
            muted={voice.muted}
            onToggleLang={voice.toggleLang}
            onToggleMute={voice.toggleMute}
            onStartTalk={voice.startTalk}
            onStopTalk={voice.stopTalk}
            onStopSpeaking={voice.stopSpeaking}
            onSendCommand={(text) => void handleAgentCommand(text, 'command')}
            onApprovePlan={() => void handleAction(() => api.approvePlan(state.proposed_plan?.id))}
            onRejectPlan={() => void handleAction(() => api.rejectPlan(state.proposed_plan?.id))}
            onDelayTruck2={() => void handleAgentCommand('Truck 2 delayed 65 minutes', 'command')}
            onDelayVehicle={(veh, delayMin) =>
              void handleAgentCommand(`${veh} delayed ${delayMin} minutes`, 'command')
            }
            onTempSpike={() => void handleAgentCommand('Temperature spike 7 degrees', 'command')}
            onColdRoomFail={() => void handleAgentCommand('Cold room failure', 'command')}
            onJudgeRun={(veh, delay, temp) =>
              void handleAction(() => api.runJudgeMode(veh, delay, temp))
            }
            onToggleNoSensor={(enabled) =>
              void handleAction(() => api.setNoSensorMode(enabled))
            }
            onSpeedupApplied={(nextState) => {
              setState(nextState);
              void Promise.all([api.getPlan(), api.getWarehouses(), api.getCompare()]).then(
                ([p, wh, c]) => {
                  setPlanView(p);
                  setWarehouses(wh);
                  setCompare(c);
                }
              );
            }}
            speedupRequest={speedupRequest}
            onOpenAddTruck={() => setShowAddTruck(true)}
            onOpenAddMaterial={() => setShowAddMaterial(true)}
          />
        ) : tab === 'plan' ? (
          <PlanView
            planView={planView}
            crops={crops}
            onApprovePlan={() => void handleAction(() => api.approvePlan(planView?.proposed?.id))}
            onRejectPlan={() => void handleAction(() => api.rejectPlan(planView?.proposed?.id))}
          />
        ) : tab === 'warehouses' ? (
          <WarehouseView
            data={warehouses}
            busy={busy}
            onUpdate={(payload) => void handleWarehouseUpdate(payload)}
            onTriggerFailure={() => void handleAgentCommand('Cold room failure', 'command')}
            onOpenAddMaterial={() => setShowAddMaterial(true)}
          />
        ) : (
          <CompareView
            compare={compare}
            benchmark={benchmark}
            benchmarkBusy={benchmarkBusy}
            onRunBenchmark={handleRunBenchmark}
          />
        )}
      </main>

      {/* Global Floating Mini Truck Chatbot + Agent + Voice Assistant (Bottom-Right) */}
      {state && (
        <TruckChatWidget
          runs={runs}
          messages={chatMessages}
          llmConfigured={Boolean(state.llm_configured)}
          llmModel={state.llm_model || 'gemini/gemini-3.6-flash'}
          proposedPlan={state.proposed_plan}
          activePlan={state.active_plan}
          sending={agentSending}
          caption={voice.caption}
          listening={voice.listening}
          voiceLang={voice.voiceLang}
          muted={voice.muted}
          onToggleLang={voice.toggleLang}
          onToggleMute={voice.toggleMute}
          onStartTalk={voice.startTalk}
          onStopTalk={voice.stopTalk}
          onStopSpeaking={voice.stopSpeaking}
          onSendCommand={(text) => void handleAgentCommand(text, 'command')}
          onApprovePlan={() => void handleAction(() => api.approvePlan(state.proposed_plan?.id))}
          onRejectPlan={() => void handleAction(() => api.rejectPlan(state.proposed_plan?.id))}
          onOpenAddTruck={() => setShowAddTruck(true)}
          onOpenAddMaterial={() => setShowAddMaterial(true)}
        />
      )}

      {/* Add Truck Modal */}
      {showAddTruck && state && (
        <AddTruckModal
          existingCount={state.vehicles.length}
          busy={busy}
          onSubmit={handleAddTruck}
          onClose={() => setShowAddTruck(false)}
        />
      )}

      {/* Add Warehouse Material / Batch Modal */}
      {showAddMaterial && state && (
        <AddMaterialModal
          existingCount={state.batches.length}
          crops={crops}
          locations={state.locations}
          busy={busy}
          defaultLocationCode={tab === 'warehouses' ? 'cold_rau' : undefined}
          onSubmit={handleAddMaterial}
          onClose={() => setShowAddMaterial(false)}
        />
      )}

      {/* Supabase Login / Signup Modal (with Guest Demo Mode option) */}
      {(showAuthModal || (!session && !guestMode)) && (
        <AuthGate
          onContinueGuest={() => {
            setGuestMode(true);
            setShowAuthModal(false);
          }}
          onAuthenticated={() => {
            setGuestMode(false);
            setShowAuthModal(false);
          }}
          onClose={showAuthModal ? () => setShowAuthModal(false) : undefined}
        />
      )}

      {/* Light Confirmation Dialog before Reset Demo */}
      {confirmReset && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-outline-soft bg-surface-lowest p-5 shadow-2xl">
            <h3 className="font-headline text-lg font-bold text-ink">Confirm Demo Reset?</h3>
            <p className="mt-2 text-sm text-ink-muted">
              This will restore Seed 42 (18 batches, 4 trucks, clock 06:00) and clear uncommitted events &amp; proposals.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setConfirmReset(false)}
                className="rounded-lg border border-outline-soft bg-surface-low px-4 py-2 text-xs font-bold text-ink hover:bg-surface-mid"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleReset()}
                className="rounded-lg bg-danger px-4 py-2 text-xs font-extrabold text-on-danger hover:opacity-95"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
