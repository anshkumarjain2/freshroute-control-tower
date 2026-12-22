import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  CalendarClock,
  LogIn,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Sprout,
  Sun,
  Snowflake,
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
    try {
      const res = await api.sendAgentCommand(text, trigger);
      setState(res.state);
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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-[1000] border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 shadow-lg shadow-emerald-900/50">
              <Sprout className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold leading-tight tracking-tight text-white">
                FreshRoute <span className="text-xs font-semibold text-emerald-400">INDORE</span>
              </h1>
              <p className="text-[11px] text-slate-400">
                Shelf-Life Aware Logistics · CrewAI + OR-Tools
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
            {[
              { id: 'tower' as TabKey, label: 'Control Tower', icon: Activity },
              { id: 'plan' as TabKey, label: 'Plan', icon: CalendarClock },
              { id: 'warehouses' as TabKey, label: 'Warehouses', icon: Warehouse },
              { id: 'compare' as TabKey, label: 'Compare', icon: BarChart3 },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition ${
                  tab === id
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            {state && (
              <div className="tabular-nums rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-extrabold text-amber-300">
                {state.clock_label}
              </div>
            )}

            <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs font-bold">
              <button
                disabled={busy}
                onClick={() => handleReset('may_heatwave')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 ${
                  state?.weather_mode === 'may_heatwave'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                May Heat
              </button>
              <button
                disabled={busy}
                onClick={() => handleReset('december')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 ${
                  state?.weather_mode === 'december'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Snowflake className="h-3.5 w-3.5" />
                Dec
              </button>
            </div>

            <button
              onClick={() => setPlaying((p) => !p)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold ${
                playing ? 'bg-amber-600 text-white' : 'bg-sky-600 text-white hover:bg-sky-500'
              }`}
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {playing ? 'Pause' : 'Play'}
            </button>
            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs font-bold text-slate-200"
            >
              <option value={5}>5m/s</option>
              <option value={10}>10m/s</option>
              <option value={20}>20m/s</option>
              <option value={35}>35m/s</option>
            </select>

            <button
              disabled={busy}
              onClick={() => setConfirmReset(true)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              Reset Demo
            </button>

            {session ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1 text-xs">
                <User className="h-3.5 w-3.5 text-emerald-400" />
                <span className="max-w-[140px] truncate font-bold text-emerald-200">
                  {session.user.email}
                </span>
                <button
                  onClick={() => void handleSignOut()}
                  title="Sign out"
                  className="rounded p-1 text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAuthModal(true)}
                className="flex items-center gap-1.5 rounded-lg border border-indigo-500/50 bg-indigo-600/20 px-3 py-1.5 text-xs font-bold text-indigo-200 hover:bg-indigo-600/35"
              >
                <LogIn className="h-3.5 w-3.5" />
                {guestMode ? 'Sign In' : 'Login / Sign Up'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-5">
        {error && (
          <div className="mb-4 rounded-xl border border-red-500/60 bg-red-950/50 px-4 py-3 text-sm font-semibold text-red-200">
            Error: {error}
          </div>
        )}

        {!state ? (
          <div className="flex h-[60vh] flex-col items-center justify-center gap-3 text-slate-400">
            <Sprout className="h-10 w-10 animate-pulse text-emerald-500" />
            <div className="text-lg font-bold text-white">Starting FreshRoute Engine...</div>
            <div className="text-xs">Connecting to FastAPI backend on port 8000</div>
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
            onTempSpike={() => void handleAgentCommand('Temperature spike 7 degrees', 'command')}
            onColdRoomFail={() => void handleAgentCommand('Cold room failure', 'command')}
            onJudgeRun={(veh, delay, temp) =>
              void handleAction(() => api.runJudgeMode(veh, delay, temp))
            }
            onToggleNoSensor={(enabled) =>
              void handleAction(() => api.setNoSensorMode(enabled))
            }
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

      {/* Confirmation Dialog before Reset Demo */}
      {confirmReset && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <h3 className="text-lg font-extrabold text-white">Confirm Demo Reset?</h3>
            <p className="mt-2 text-sm text-slate-300">
              This will restore Seed 42 (18 batches, 4 trucks, clock 06:00) and clear uncommitted events &amp; proposals.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setConfirmReset(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleReset()}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-red-500"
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
