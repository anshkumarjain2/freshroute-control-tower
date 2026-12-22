import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CalendarClock,
  Pause,
  Play,
  RotateCcw,
  Sprout,
  Sun,
  Snowflake,
} from 'lucide-react';
import { api } from './api';
import type {
  AppState,
  BenchmarkResponse,
  CompareResponse,
  CropParamItem,
  PlanViewResponse,
} from './types';
import { ControlTower } from './components/ControlTower';
import { PlanView } from './components/PlanView';
import { CompareView } from './components/CompareView';

type TabKey = 'tower' | 'plan' | 'compare';

export default function App() {
  const [tab, setTab] = useState<TabKey>('tower');
  const [state, setState] = useState<AppState | null>(null);
  const [planView, setPlanView] = useState<PlanViewResponse | null>(null);
  const [compare, setCompare] = useState<CompareResponse | null>(null);
  const [crops, setCrops] = useState<CropParamItem[]>([]);
  const [benchmark, setBenchmark] = useState<BenchmarkResponse | null>(null);

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(10); // simulated minutes per real tick
  const [busy, setBusy] = useState(false);
  const [benchmarkBusy, setBenchmarkBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [s, p, c, cr, bm] = await Promise.all([
        api.getState(),
        api.getPlan(),
        api.getCompare(),
        api.getCrops(),
        api.getLatestBenchmark(),
      ]);
      setState(s);
      setPlanView(p);
      setCompare(c);
      setCrops(cr);
      if (bm) setBenchmark(bm);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach FreshRoute API');
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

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

  const handleAction = async (fn: () => Promise<AppState>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await fn();
      setState(next);
      const [p, c] = await Promise.all([api.getPlan(), api.getCompare()]);
      setPlanView(p);
      setCompare(c);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (weatherMode?: 'may_heatwave' | 'december') => {
    setPlaying(false);
    setBusy(true);
    setError(null);
    try {
      const mode = weatherMode || state?.weather_mode || 'may_heatwave';
      const res = await api.reset(42, mode);
      setState(res.state);
      const [p, c] = await Promise.all([api.getPlan(), api.getCompare()]);
      setPlanView(p);
      setCompare(c);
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
      {/* Top Projector Navigation Bar */}
      <header className="sticky top-0 z-[1000] border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 shadow-lg shadow-emerald-900/50">
              <Sprout className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold leading-tight tracking-tight text-white">
                FreshRoute <span className="text-xs font-semibold text-emerald-400">INDORE</span>
              </h1>
              <p className="text-[11px] text-slate-400">
                Shelf-Life Aware Produce Logistics &amp; Rescue
              </p>
            </div>
          </div>

          {/* Primary Screen Tabs */}
          <nav className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
            {[
              { id: 'tower' as TabKey, label: 'Control Tower', icon: Activity },
              { id: 'plan' as TabKey, label: 'Plan', icon: CalendarClock },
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

          {/* Sim Clock, Weather, Playback & One-Button Reset */}
          <div className="flex flex-wrap items-center gap-2">
            {state && (
              <div className="tabular-nums rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-extrabold text-amber-300">
                {state.clock_label}
              </div>
            )}

            {/* Weather Mode Toggle */}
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

            {/* Play / Pause / Speed */}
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

            {/* One-Button Reset */}
            <button
              disabled={busy}
              onClick={() => handleReset()}
              className="flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              Reset Demo
            </button>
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
            onDelayTruck2={() => handleAction(() => api.delayTruck2(65))}
            onTempSpike={() => handleAction(() => api.tempSpike(7))}
            onColdRoomFail={() => handleAction(() => api.coldRoomFailure())}
          />
        ) : tab === 'plan' ? (
          <PlanView planView={planView} crops={crops} />
        ) : (
          <CompareView
            compare={compare}
            benchmark={benchmark}
            benchmarkBusy={benchmarkBusy}
            onRunBenchmark={handleRunBenchmark}
          />
        )}
      </main>
    </div>
  );
}
