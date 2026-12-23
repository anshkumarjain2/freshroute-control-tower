import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  CalendarClock,
  LogOut,
  Radio,
  RotateCcw,
  Warehouse,
} from 'lucide-react';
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
import { FloatingTruckChatbot } from './components/FloatingTruckChatbot';
import { DriverView } from './components/DriverView';
import { LiveVoiceAgentModal } from './components/LiveVoiceAgentModal';
import { ManualFleetPlanner } from './components/ManualFleetPlanner';
import { ManualInventoryPlanner } from './components/ManualInventoryPlanner';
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
  const [liveOpen, setLiveOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'none' | 'user' | 'demo'>(() => {
    if (typeof window === 'undefined') return 'none';
    if (sessionStorage.getItem('freshroute_demo') === '1') return 'demo';
    if (!supabase && sessionStorage.getItem('freshroute_user_email')) return 'user';
    return 'none';
  });
  const [authReady, setAuthReady] = useState<boolean>(() => !supabase);
  const [userEmail, setUserEmail] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return sessionStorage.getItem('freshroute_user_email');
  });
  const [driverRouteTruck, setDriverRouteTruck] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const m = /^\/driver\/([^/]+)/i.exec(window.location.pathname);
    if (m) return decodeURIComponent(m[1]).toUpperCase();
    const qp = new URLSearchParams(window.location.search).get('driver');
    return qp ? qp.toUpperCase() : null;
  });
  const [error, setError] = useState<string | null>(null);

  const warnedRef = useRef<Set<string>>(new Set());
  const actionBusyRef = useRef(false);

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
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session?.user) {
        setAuthMode('user');
        setUserEmail(data.session.user.email ?? null);
      }
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setAuthMode('user');
        setUserEmail(session.user.email ?? null);
      } else if (sessionStorage.getItem('freshroute_demo') !== '1') {
        setAuthMode('none');
        setUserEmail(null);
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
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
          if (latest[0].reply_text) {
            voiceRef.current?.(latest[0].reply_text, latest[0].language);
          }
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

  const voiceLangRef = useRef<'en-IN' | 'hi-IN'>('en-IN');

  const handleAgentCommand = useCallback(async (text: string, trigger: 'command' | 'voice' = 'command') => {
    setAgentSending(true);
    setError(null);
    try {
      const prefLang = voiceLangRef.current === 'hi-IN' ? 'hi' : 'en';
      const res = await api.sendAgentCommand(text, trigger, prefLang);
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
      const confirmedRun: AgentRunItem | null = res.agent_run
        ? {
            ...res.agent_run,
            user_input: res.agent_run.user_input || text,
            reply_text: res.agent_run.reply_text || res.reply,
          }
        : res.reply
          ? {
              id: res.agent_run_id || Date.now(),
              trigger_type: trigger,
              user_input: text,
              language: res.language,
              route_taken: res.route_taken,
              status: 'completed',
              model_used: 'gemini',
              summary_en: res.reply_en || res.reply,
              summary_hi: res.reply_hi || res.reply,
              reply_text: res.reply,
              proposed_plan_id: res.proposed_plan_id ?? null,
              driver_msg_en: '',
              driver_msg_hi: '',
              farmer_msg_en: '',
              farmer_msg_hi: '',
              duration_ms: 0,
              error_message: null,
              steps: [],
              created_at: new Date().toISOString(),
            }
          : null;
      if (confirmedRun) {
        setRuns((prev) => {
          const merged = new Map<number, AgentRunItem>();
          merged.set(confirmedRun.id, confirmedRun);
          for (const r of prev) {
            if (!merged.has(r.id)) merged.set(r.id, r);
          }
          return Array.from(merged.values())
            .sort((a, b) => b.id - a.id)
            .slice(0, 12);
        });
      }
      if (res.reply) {
        voiceRef.current?.(res.reply, res.language);
      }
      const [p, wh, c, rns] = await Promise.all([
        api.getPlan().catch(() => null),
        api.getWarehouses().catch(() => null),
        api.getCompare().catch(() => null),
        api.getAgentRuns(10).catch(() => [] as AgentRunItem[]),
      ]);
      if (p) setPlanView(p);
      if (wh) setWarehouses(wh);
      if (c) setCompare(c);
      setRuns((prev) => {
        const merged = new Map<number, AgentRunItem>();
        if (confirmedRun) merged.set(confirmedRun.id, confirmedRun);
        for (const r of rns) {
          if (!merged.has(r.id)) merged.set(r.id, r);
        }
        for (const r of prev) {
          if (!merged.has(r.id)) merged.set(r.id, r);
        }
        return Array.from(merged.values())
          .sort((a, b) => b.id - a.id)
          .slice(0, 12);
      });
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
  voiceLangRef.current = voice.voiceLang;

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
    if (actionBusyRef.current) return;
    actionBusyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const next = await fn();
      setState(next);
      const [p, wh, c, rns] = await Promise.all([
        api.getPlan().catch(() => null),
        api.getWarehouses().catch(() => null),
        api.getCompare().catch(() => null),
        api.getAgentRuns(10).catch(() => [] as AgentRunItem[]),
      ]);
      if (p) setPlanView(p);
      if (wh) setWarehouses(wh);
      if (c) setCompare(c);
      setRuns((prev) => {
        const merged = new Map<number, AgentRunItem>();
        for (const r of rns) {
          if (!merged.has(r.id)) merged.set(r.id, r);
        }
        for (const r of prev) {
          if (!merged.has(r.id)) merged.set(r.id, r);
        }
        return Array.from(merged.values())
          .sort((a, b) => b.id - a.id)
          .slice(0, 12);
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      actionBusyRef.current = false;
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
        api.getPlan().catch(() => null),
        api.getWarehouses().catch(() => null),
        api.getCompare().catch(() => null),
        api.getAgentRuns(10).catch(() => [] as AgentRunItem[]),
      ]);
      if (p) setPlanView(p);
      if (wh) setWarehouses(wh);
      if (c) setCompare(c);
      setRuns((prev) => {
        const merged = new Map<number, AgentRunItem>();
        for (const r of rns) {
          if (!merged.has(r.id)) merged.set(r.id, r);
        }
        for (const r of prev) {
          if (!merged.has(r.id)) merged.set(r.id, r);
        }
        return Array.from(merged.values())
          .sort((a, b) => b.id - a.id)
          .slice(0, 12);
      });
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

  const handleSignOut = async () => {
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    sessionStorage.removeItem('freshroute_demo');
    sessionStorage.removeItem('freshroute_user_email');
    setUserEmail(null);
    setAuthMode('none');
  };

  if (driverRouteTruck) {
    return (
      <DriverView
        initialTruck={driverRouteTruck}
        onExitDriverMode={() => {
          setDriverRouteTruck(null);
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/');
          }
        }}
      />
    );
  }

  if (!authReady) {
    return (
      <div
        className="flex min-h-screen items-center justify-center font-body text-sm font-semibold text-ink-muted"
        style={{
          backgroundImage:
            "linear-gradient(rgba(244, 248, 252, 0.55), rgba(244, 248, 252, 0.65)), url('/bg-freshroute.jpg')",
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        Loading FreshRoute Indore...
      </div>
    );
  }

  if (authMode === 'none') {
    return (
      <AuthGate
        onContinueDemo={() => {
          sessionStorage.setItem('freshroute_demo', '1');
          setAuthMode('demo');
        }}
        onAuthenticated={(email) => {
          sessionStorage.removeItem('freshroute_demo');
          sessionStorage.setItem('freshroute_user_email', email);
          setUserEmail(email);
          setAuthMode('user');
        }}
      />
    );
  }

  return (
    <div
      className="relative min-h-screen font-body text-ink"
      style={{
        backgroundImage: "linear-gradient(rgba(244, 248, 252, 0.50), rgba(244, 248, 252, 0.60)), url('/bg-freshroute.jpg')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
      }}
    >
      {/* Clean Bright Top Control Bar */}
      <header className="sticky top-0 z-[1000] border-b border-outline-soft bg-surface-lowest/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
          {/* Logo + Nav */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5">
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
                  Shelf-life aware produce dispatch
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
            <button
              type="button"
              onClick={() => setLiveOpen(true)}
              className="flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#1E3A8A]"
            >
              <Radio className="h-3.5 w-3.5 text-emerald-400 animate-pulse" />
              Live
            </button>

            <button
              disabled={busy}
              onClick={() => setConfirmReset(true)}
              className="flex items-center gap-1 rounded-lg border border-outline-soft bg-surface-lowest px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-low disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              title={userEmail ? `Signed in as ${userEmail}` : 'Demo mode'}
              className="flex items-center gap-1 rounded-lg border border-outline-soft bg-surface-lowest px-2.5 py-1 text-xs font-bold text-ink-muted hover:bg-surface-low hover:text-ink"
            >
              <LogOut className="h-3.5 w-3.5" />
              {authMode === 'demo' ? 'Exit Demo' : 'Sign Out'}
            </button>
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
            onDelayVehicle={(veh, delayMin) =>
              void handleAgentCommand(`${veh} delayed ${delayMin} minutes`, 'command')
            }
            onTempSpike={() => void handleAgentCommand('Temperature spike 7 degrees', 'command')}
            onColdRoomFail={() => void handleAgentCommand('Cold room failure', 'command')}
            onToggleNoSensor={(enabled) =>
              void handleAction(() => api.setNoSensorMode(enabled))
            }
          />
        ) : tab === 'plan' ? (
          <PlanView
            planView={planView}
            crops={crops}
            busy={busy}
            onApprovePlan={() => void handleAction(() => api.approvePlan(planView?.proposed?.id, planView?.proposed || state?.proposed_plan))}
            onRejectPlan={() => void handleAction(() => api.rejectPlan(planView?.proposed?.id))}
          />
        ) : tab === 'warehouses' ? (
          <WarehouseView
            data={warehouses}
            busy={busy}
            onUpdate={(payload) => void handleWarehouseUpdate(payload)}
          />
        ) : (
          <CompareView
            compare={compare}
            benchmark={benchmark}
            benchmarkBusy={benchmarkBusy}
            onRunBenchmark={handleRunBenchmark}
          />
        )}

        {state && tab === 'plan' && (
          <ManualFleetPlanner
            state={state}
            busy={busy}
            onAddTruckAndPlan={(payload) =>
              void handleAction(async () => {
                await api.upsertVehicle(payload);
                return api.manualReplan();
              })
            }
            onReplan={() => void handleAction(() => api.manualReplan())}
            onApprovePlan={() => void handleAction(() => api.approvePlan(state.proposed_plan?.id, state.proposed_plan))}
          />
        )}

        {state && tab === 'warehouses' && (
          <ManualInventoryPlanner
            state={state}
            crops={crops}
            busy={busy}
            onAddAndPlan={(payload) =>
              void handleAction(async () => {
                await api.upsertBatch(payload);
                return api.manualReplan();
              })
            }
            onRemoveBatch={(batchCode) =>
              void handleAction(async () => {
                await api.deleteBatch(batchCode);
                return api.manualReplan();
              })
            }
            onReplan={() => void handleAction(() => api.manualReplan())}
            onApprovePlan={() => void handleAction(() => api.approvePlan(state.proposed_plan?.id, state.proposed_plan))}
          />
        )}
      </main>

      {/* Floating Mini-Truck Chatbot at Bottom-Right */}
      {state && (
        <FloatingTruckChatbot
          runs={runs}
          llmConfigured={Boolean(state.llm_configured)}
          llmModel={state.llm_model || 'gemini/gemini-3-flash-preview'}
          proposedPlan={state.proposed_plan}
          activePlan={state.active_plan}
          sending={agentSending}
          busy={busy}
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
          onApprovePlan={() => void handleAction(() => api.approvePlan(state.proposed_plan?.id, state.proposed_plan))}
          onRejectPlan={() => void handleAction(() => api.rejectPlan(state.proposed_plan?.id))}
        />
      )}

      {/* Live Voice Agent Modal */}
      {state && (
        <LiveVoiceAgentModal
          open={liveOpen}
          state={state}
          onClose={() => setLiveOpen(false)}
          onStateUpdate={(next) => {
            setState(next);
            void refreshAll();
          }}
        />
      )}

      {/* Confirmation Dialog before Reset Demo */}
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
