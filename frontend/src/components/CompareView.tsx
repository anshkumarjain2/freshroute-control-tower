import React from 'react';
import { BarChart3, CheckCircle2, Play, ShieldCheck } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fmtINR } from '../api';
import type { BenchmarkResponse, CompareResponse } from '../types';

interface CompareViewProps {
  compare: CompareResponse | null;
  benchmark: BenchmarkResponse | null;
  benchmarkBusy: boolean;
  onRunBenchmark: () => void;
}

export const CompareView: React.FC<CompareViewProps> = ({
  compare,
  benchmark,
  benchmarkBusy,
  onRunBenchmark,
}) => {
  if (!compare) {
    return <div className="py-12 text-center text-slate-400">Loading comparison metrics...</div>;
  }

  const fifo = compare.strategies.fifo;
  const fefo = compare.strategies.fefo;
  const frPrio = compare.strategies.freshroute_priority;
  const fr = compare.strategies.freshroute;
  const attr = compare.attribution;

  const rows = [
    { key: 'FIFO (Oldest First)', data: fifo, color: '#ef4444' },
    { key: 'FEFO (Earliest Expiry)', data: fefo, color: '#f59e0b' },
    { key: 'FreshRoute (Priority Only)', data: frPrio, color: '#38bdf8' },
    { key: 'FreshRoute (Priority + Rescue)', data: fr, color: '#10b981' },
  ];

  const lossChartData = rows.map((r) => ({
    name: r.key.replace(' (Priority + Rescue)', '\n(Full)').replace(' (Priority Only)', '\n(No Rescue)'),
    loss: r.data?.total_loss_inr || 0,
    spoiled: r.data?.total_spoiled_kg || 0,
    color: r.color,
  }));

  const attrChartData = [
    { name: 'Priority Ordering', gain: attr.priority_gain_inr, color: '#38bdf8' },
    { name: 'Rescue Options', gain: attr.rescue_gain_inr, color: '#10b981' },
    { name: 'Total vs FIFO', gain: attr.total_gain_vs_fifo_inr, color: '#a78bfa' },
  ];

  return (
    <div className="space-y-5">
      {/* Fair Testing Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" />
          <div>
            <h2 className="text-lg font-extrabold text-white">Fair Strategy Comparison (Identical Noisy Actuals)</h2>
            <p className="text-xs text-emerald-200/90">{compare.fair_testing_note}</p>
          </div>
        </div>
        <span className="rounded-full border border-emerald-500/40 bg-slate-950 px-3 py-1 text-xs font-bold text-emerald-300">
          Seed {compare.seed} · {compare.weather_mode === 'may_heatwave' ? 'May Heatwave' : 'December'} · v{compare.plan_version}
        </span>
      </div>

      {/* Headline Gain Attribution Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-emerald-500/40 bg-slate-900 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">Total Saved vs FIFO</div>
          <div className="tabular-nums mt-1 text-4xl font-extrabold text-emerald-400">
            {fmtINR(attr.total_gain_vs_fifo_inr)}
          </div>
          <div className="mt-1 text-xs text-slate-400">vs FEFO: {fmtINR(attr.gain_vs_fefo_inr)}</div>
        </div>
        <div className="rounded-xl border border-sky-500/40 bg-slate-900 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-sky-300">From Priority Order</div>
          <div className="tabular-nums mt-1 text-4xl font-extrabold text-sky-400">
            {fmtINR(attr.priority_gain_inr)}
          </div>
          <div className="mt-1 text-xs text-slate-400">FIFO minus FreshRoute (no rescue)</div>
        </div>
        <div className="rounded-xl border border-purple-500/40 bg-slate-900 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-purple-300">From Rescue Options</div>
          <div className="tabular-nums mt-1 text-4xl font-extrabold text-purple-400">
            {fmtINR(attr.rescue_gain_inr)}
          </div>
          <div className="mt-1 text-xs text-slate-400">Cold store + secondary buyers + later trip</div>
        </div>
      </div>

      {/* Full Comparison Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-950 text-xs uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-3 py-3">Strategy</th>
              <th className="px-3 py-3 text-right">Spoiled (kg)</th>
              <th className="px-3 py-3 text-right">Rupees Lost</th>
              <th className="px-3 py-3 text-right">Avg HTD (h)</th>
              <th className="px-3 py-3 text-right">High-Risk HTD (h)</th>
              <th className="px-3 py-3 text-right">Delivered Safely</th>
              <th className="px-3 py-3 text-right">Distance (km)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {rows.map(({ key, data, color }) => (
              <tr key={key} className={key.includes('Rescue)') ? 'bg-emerald-950/20 font-bold' : ''}>
                <td className="px-3 py-3 text-white">
                  <span className="mr-2 inline-block h-3 w-3 rounded-full" style={{ backgroundColor: color }} />
                  {key}
                </td>
                <td className="tabular-nums px-3 py-3 text-right text-slate-200">{data?.total_spoiled_kg.toFixed(1)}</td>
                <td className="tabular-nums px-3 py-3 text-right text-lg text-white">{fmtINR(data?.total_loss_inr)}</td>
                <td className="tabular-nums px-3 py-3 text-right text-slate-300">
                  {((data?.avg_harvest_to_delivery_min || 0) / 60).toFixed(2)}
                </td>
                <td className="tabular-nums px-3 py-3 text-right text-slate-300">
                  {((data?.high_risk_harvest_to_delivery_min || 0) / 60).toFixed(2)}
                </td>
                <td className="tabular-nums px-3 py-3 text-right text-emerald-300">
                  {data?.safe_delivery_pct.toFixed(1)}%
                </td>
                <td className="tabular-nums px-3 py-3 text-right text-slate-300">
                  {data?.total_distance_km.toFixed(1)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
          <h3 className="mb-2 text-sm font-extrabold text-white">Rupees Lost by Strategy (Lower is Better)</h3>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={lossChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }} />
                <Bar dataKey="loss" name="Loss (₹)" radius={[6, 6, 0, 0]}>
                  {lossChartData.map((d, i) => (
                    <Cell key={i} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
          <h3 className="mb-2 text-sm font-extrabold text-white">Gain Attribution (₹ Saved vs FIFO)</h3>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={attrChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }} />
                <Bar dataKey="gain" name="Savings (₹)" radius={[6, 6, 0, 0]}>
                  {attrChartData.map((d, i) => (
                    <Cell key={i} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 50-Scenario Honest Benchmark */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-5 shadow">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-sky-400" />
              <h3 className="text-lg font-extrabold text-white">50-Scenario Benchmark (Honest Failure Reporting)</h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Mixed May heatwave & December scenarios with random Truck 2 delays, temperature spikes, and cold-room failures.
            </p>
          </div>
          <button
            disabled={benchmarkBusy}
            onClick={onRunBenchmark}
            className="flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-bold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {benchmarkBusy ? 'Running 50 Scenarios...' : 'Run 50-Scenario Benchmark'}
          </button>
        </div>

        {benchmark ? (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] font-bold text-slate-400">FIFO Avg Loss</div>
                <div className="tabular-nums text-2xl font-extrabold text-red-400">{fmtINR(benchmark.fifo_avg_loss_inr)}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] font-bold text-slate-400">FEFO Avg Loss</div>
                <div className="tabular-nums text-2xl font-extrabold text-amber-300">{fmtINR(benchmark.fefo_avg_loss_inr)}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] font-bold text-slate-400">FreshRoute Avg Loss</div>
                <div className="tabular-nums text-2xl font-extrabold text-emerald-400">{fmtINR(benchmark.freshroute_avg_loss_inr)}</div>
              </div>
              <div className="rounded-lg border border-red-500/40 bg-red-950/20 p-3">
                <div className="text-[11px] font-bold text-red-300">Lost vs FIFO</div>
                <div className="tabular-nums text-2xl font-extrabold text-red-400">
                  {benchmark.freshroute_loss_count_vs_fifo} / {benchmark.num_scenarios}
                </div>
              </div>
              <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-3">
                <div className="text-[11px] font-bold text-amber-300">Lost vs FEFO</div>
                <div className="tabular-nums text-2xl font-extrabold text-amber-300">
                  {benchmark.freshroute_loss_count_vs_fefo} / {benchmark.num_scenarios}
                </div>
              </div>
            </div>

            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={benchmark.scenarios.slice(0, 50)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="scenario" stroke="#94a3b8" fontSize={10} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }} />
                  <Legend />
                  <Bar dataKey="fifo_loss_inr" fill="#ef4444" name="FIFO Loss ₹" />
                  <Bar dataKey="fefo_loss_inr" fill="#f59e0b" name="FEFO Loss ₹" />
                  <Bar dataKey="freshroute_loss_inr" fill="#10b981" name="FreshRoute Loss ₹" />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-400">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Avg attribution across {benchmark.num_scenarios} runs: Priority order saves{' '}
              <span className="font-bold text-sky-300">{fmtINR(benchmark.priority_avg_gain_inr)}</span> + Rescue options save{' '}
              <span className="font-bold text-emerald-300">{fmtINR(benchmark.rescue_avg_gain_inr)}</span>.
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
            Click &quot;Run 50-Scenario Benchmark&quot; to test FIFO, FEFO, and FreshRoute across 50 randomized heatwave &amp; winter scenarios.
          </div>
        )}
      </div>
    </div>
  );
};
