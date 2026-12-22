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
    return <div className="py-12 text-center text-ink-muted">Loading comparison metrics...</div>;
  }

  const fifo = compare.strategies.fifo;
  const fefo = compare.strategies.fefo;
  const frPrio = compare.strategies.freshroute_priority;
  const fr = compare.strategies.freshroute;
  const attr = compare.attribution;

  const rows = [
    { key: 'FIFO (Oldest First)', data: fifo, color: '#B3261E' },
    { key: 'FEFO (Earliest Expiry)', data: fefo, color: '#F2A900' },
    { key: 'FreshRoute (Priority Only)', data: frPrio, color: '#12499C' },
    { key: 'FreshRoute (Priority + Rescue)', data: fr, color: '#14663A' },
  ];

  const lossChartData = rows.map((r) => ({
    name: r.key.replace(' (Priority + Rescue)', ' (Full)').replace(' (Priority Only)', ' (No Rescue)'),
    loss: r.data?.total_loss_inr || 0,
    spoiled: r.data?.total_spoiled_kg || 0,
    color: r.color,
  }));

  const attrChartData = [
    { name: 'Priority Ordering', gain: attr.priority_gain_inr, color: '#12499C' },
    { name: 'Rescue Options', gain: attr.rescue_gain_inr, color: '#14663A' },
    { name: 'Total vs FIFO', gain: attr.total_gain_vs_fifo_inr, color: '#4F46E5' },
  ];

  return (
    <div className="space-y-4">
      {/* Fair Testing Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-safe/40 bg-safe-container p-4 shadow-sm">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-safe" />
          <div>
            <h2 className="font-headline text-lg font-bold text-on-safe-container">
              Fair Strategy Comparison (Identical Noisy Actuals)
            </h2>
            <p className="text-xs text-on-safe-container/90">{compare.fair_testing_note}</p>
          </div>
        </div>
        <span className="rounded-full border border-safe/40 bg-surface-lowest px-3 py-1 text-xs font-bold text-safe">
          Seed {compare.seed} · {compare.weather_mode === 'may_heatwave' ? 'May Heatwave' : 'December'} · v{compare.plan_version}
        </span>
      </div>

      {/* Headline Gain Attribution Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-safe/40 bg-surface-lowest p-4 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wider text-safe">Total Saved vs FIFO</div>
          <div className="tabular-nums mt-1 font-headline text-4xl font-extrabold text-safe">
            {fmtINR(attr.total_gain_vs_fifo_inr)}
          </div>
          <div className="mt-1 text-xs text-ink-muted">vs FEFO: {fmtINR(attr.gain_vs_fefo_inr)}</div>
        </div>
        <div className="rounded-xl border border-primary/40 bg-surface-lowest p-4 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wider text-primary">From Priority Order</div>
          <div className="tabular-nums mt-1 font-headline text-4xl font-extrabold text-primary">
            {fmtINR(attr.priority_gain_inr)}
          </div>
          <div className="mt-1 text-xs text-ink-muted">FIFO minus FreshRoute (no rescue)</div>
        </div>
        <div className="rounded-xl border border-warning bg-surface-lowest p-4 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wider text-on-warning-container">From Rescue Options</div>
          <div className="tabular-nums mt-1 font-headline text-4xl font-extrabold text-on-warning-container">
            {fmtINR(attr.rescue_gain_inr)}
          </div>
          <div className="mt-1 text-xs text-ink-muted">Cold store + secondary buyers + later trip</div>
        </div>
      </div>

      {/* Full Comparison Table */}
      <div className="overflow-x-auto rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-low text-xs uppercase tracking-wider text-ink-muted">
            <tr>
              <th className="px-3 py-3">Strategy</th>
              <th className="px-3 py-3 text-right">Spoiled (kg)</th>
              <th className="px-3 py-3 text-right">Rupees Lost</th>
              <th className="px-3 py-3 text-right">Avg Harvest-to-Delivery (h)</th>
              <th className="px-3 py-3 text-right">High-Risk Harvest-to-Delivery (h)</th>
              <th className="px-3 py-3 text-right">Delivered Safely</th>
              <th className="px-3 py-3 text-right">Distance (km)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-soft/60 text-ink">
            {rows.map(({ key, data, color }) => (
              <tr key={key} className={key.includes('Rescue)') ? 'bg-safe-container/45 font-bold' : 'hover:bg-surface-low'}>
                <td className="px-3 py-3">
                  <span className="mr-2 inline-block h-3 w-3 rounded-full" style={{ backgroundColor: color }} />
                  {key}
                </td>
                <td className="tabular-nums px-3 py-3 text-right">{data?.total_spoiled_kg.toFixed(1)}</td>
                <td className="tabular-nums px-3 py-3 text-right font-headline text-lg font-extrabold">{fmtINR(data?.total_loss_inr)}</td>
                <td className="tabular-nums px-3 py-3 text-right text-ink-muted">
                  {((data?.avg_harvest_to_delivery_min || 0) / 60).toFixed(2)}
                </td>
                <td className="tabular-nums px-3 py-3 text-right text-ink-muted">
                  {((data?.high_risk_harvest_to_delivery_min || 0) / 60).toFixed(2)}
                </td>
                <td
                  className={`tabular-nums px-3 py-3 text-right font-extrabold ${
                    (data?.safe_delivery_pct ?? 0) >= 55
                      ? 'text-safe'
                      : (data?.safe_delivery_pct ?? 0) >= 42
                        ? 'text-on-warning-container'
                        : 'text-danger'
                  }`}
                >
                  {data?.safe_delivery_pct.toFixed(1)}%
                </td>
                <td className="tabular-nums px-3 py-3 text-right text-ink-muted">
                  {data?.total_distance_km.toFixed(1)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
          <h3 className="mb-2 font-headline text-base font-bold text-ink">Rupees Lost by Strategy (Lower is Better)</h3>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={lossChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#D4E5F4" />
                <XAxis dataKey="name" stroke="#51606D" fontSize={10} />
                <YAxis stroke="#51606D" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#B8C9D7',
                    color: '#10202B',
                    borderRadius: '8px',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="loss" name="Loss (₹)" radius={[6, 6, 0, 0]}>
                  {lossChartData.map((d, i) => (
                    <Cell key={i} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
          <h3 className="mb-2 font-headline text-base font-bold text-ink">Gain Attribution (₹ Saved vs FIFO)</h3>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={attrChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#D4E5F4" />
                <XAxis dataKey="name" stroke="#51606D" fontSize={11} />
                <YAxis stroke="#51606D" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#B8C9D7',
                    color: '#10202B',
                    borderRadius: '8px',
                    fontSize: 12,
                  }}
                />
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
      <div className="rounded-xl border border-outline-soft bg-surface-lowest p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-primary" />
              <h3 className="font-headline text-lg font-bold text-ink">
                50-Scenario Benchmark (Honest Failure Reporting)
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              Mixed May heatwave &amp; December scenarios with random Truck 2 delays, temperature spikes, and cold-room failures.
            </p>
          </div>
          <button
            disabled={benchmarkBusy}
            onClick={onRunBenchmark}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary hover:opacity-95 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {benchmarkBusy ? 'Running 50 Scenarios...' : benchmark ? 'Re-run 50-Scenario Benchmark' : 'Run 50-Scenario Benchmark'}
          </button>
        </div>

        {benchmark ? (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <div className="rounded-lg border border-outline-soft bg-surface-low p-3">
                <div className="text-[11px] font-bold text-ink-muted">FIFO Avg Loss</div>
                <div className="tabular-nums font-headline text-2xl font-extrabold text-danger">
                  {fmtINR(benchmark.fifo_avg_loss_inr)}
                </div>
              </div>
              <div className="rounded-lg border border-outline-soft bg-surface-low p-3">
                <div className="text-[11px] font-bold text-ink-muted">FEFO Avg Loss</div>
                <div className="tabular-nums font-headline text-2xl font-extrabold text-on-warning-container">
                  {fmtINR(benchmark.fefo_avg_loss_inr)}
                </div>
              </div>
              <div className="rounded-lg border border-outline-soft bg-surface-low p-3">
                <div className="text-[11px] font-bold text-ink-muted">FreshRoute Avg Loss</div>
                <div className="tabular-nums font-headline text-2xl font-extrabold text-safe">
                  {fmtINR(benchmark.freshroute_avg_loss_inr)}
                </div>
              </div>
              <div className="rounded-lg border border-danger/50 bg-danger-container p-3">
                <div className="text-[11px] font-bold text-on-danger-container">Lost vs FIFO</div>
                <div className="tabular-nums font-headline text-2xl font-extrabold text-danger">
                  {benchmark.freshroute_loss_count_vs_fifo} / {benchmark.num_scenarios}
                </div>
              </div>
              <div className="rounded-lg border border-warning bg-warning-container p-3">
                <div className="text-[11px] font-bold text-on-warning-container">Lost vs FEFO</div>
                <div className="tabular-nums font-headline text-2xl font-extrabold text-on-warning-container">
                  {benchmark.freshroute_loss_count_vs_fefo} / {benchmark.num_scenarios}
                </div>
              </div>
            </div>

            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={benchmark.scenarios.slice(0, 50)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#D4E5F4" />
                  <XAxis dataKey="scenario" stroke="#51606D" fontSize={10} />
                  <YAxis stroke="#51606D" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#B8C9D7',
                      color: '#10202B',
                      borderRadius: '8px',
                      fontSize: 12,
                    }}
                  />
                  <Legend />
                  <Bar dataKey="fifo_loss_inr" fill="#B3261E" name="FIFO Loss ₹" />
                  <Bar dataKey="fefo_loss_inr" fill="#F2A900" name="FEFO Loss ₹" />
                  <Bar dataKey="freshroute_loss_inr" fill="#14663A" name="FreshRoute Loss ₹" />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <CheckCircle2 className="h-4 w-4 text-safe" />
              Avg attribution across {benchmark.num_scenarios} runs: Priority order saves{' '}
              <span className="font-bold text-primary">{fmtINR(benchmark.priority_avg_gain_inr)}</span> + Rescue options save{' '}
              <span className="font-bold text-safe">{fmtINR(benchmark.rescue_avg_gain_inr)}</span>.
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-dashed border-outline-soft bg-surface-low p-6 text-center text-sm text-ink-muted">
            Click &quot;Run 50-Scenario Benchmark&quot; to test FIFO, FEFO, and FreshRoute across 50 randomized heatwave &amp; winter scenarios.
          </div>
        )}
      </div>
    </div>
  );
};
