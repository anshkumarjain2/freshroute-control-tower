import React, { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtClock, fmtINR } from '../api';
import type { CropParamItem, PlanData, PlanViewResponse } from '../types';

interface PlanViewProps {
  planView: PlanViewResponse | null;
  crops: CropParamItem[];
  onApprovePlan?: () => void;
  onRejectPlan?: () => void;
}

const VEH_ORDER = ['TRK-1', 'TRK-2', 'TRK-3', 'TRK-4'];
const TRIP_COLORS = ['#0ea5e9', '#10b981', '#a78bfa', '#f59e0b'];

function TimelineBlock({ plan, title }: { plan: PlanData; title: string }) {
  const maxFinish = Math.max(300, ...plan.vehicle_trip_loads.map((t) => t.finish_min), 360);
  const ticks = [0, 60, 120, 180, 240, 300, 360, 420].filter((t) => t <= maxFinish + 30);

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-white">{title}</h3>
          <p className="text-xs text-slate-400">
            Version v{plan.version} · Loss {fmtINR(plan.total_loss_inr)} · Distance {plan.total_distance_km.toFixed(1)} km · Solver {plan.solver_used}
          </p>
        </div>
        <span className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-bold text-slate-200">
          {plan.vehicle_trip_loads.length} total trips
        </span>
      </div>

      {/* Time Header */}
      <div className="mb-1 ml-24 flex justify-between text-[11px] font-mono text-slate-400">
        {ticks.map((t) => (
          <span key={t}>{fmtClock(t)}</span>
        ))}
      </div>

      <div className="space-y-2.5">
        {VEH_ORDER.map((vCode) => {
          const trips = plan.vehicle_trip_loads.filter((t) => t.vehicle_code === vCode);
          return (
            <div key={vCode} className="flex items-center gap-3">
              <div className="w-20 shrink-0 text-right">
                <div className="text-xs font-extrabold text-white">{vCode}</div>
                <div className="text-[10px] text-slate-400">
                  {trips[0]?.vehicle_type === 'refrigerated' ? 'Reefer' : 'Open'}
                </div>
              </div>
              <div className="relative h-10 flex-1 overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
                {trips.map((trip) => {
                  const leftPct = Math.min(98, Math.max(0, (trip.depart_min / maxFinish) * 100));
                  const widthPct = Math.max(6, ((trip.finish_min - trip.depart_min) / maxFinish) * 100);
                  return (
                    <div
                      key={`${vCode}-${trip.trip_index}`}
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.min(widthPct, 100 - leftPct)}%`,
                        backgroundColor: TRIP_COLORS[trip.trip_index % TRIP_COLORS.length],
                      }}
                      title={`Trip ${trip.trip_index + 1}: ${fmtClock(trip.depart_min)}-${fmtClock(trip.finish_min)} · ${trip.load_kg}/${trip.capacity_kg} kg · ${trip.batches.join(', ')}`}
                      className="absolute bottom-1 top-1 flex items-center overflow-hidden rounded px-1.5 text-[10px] font-extrabold text-slate-950 shadow"
                    >
                      <span className="truncate">
                        T{trip.trip_index + 1}: {trip.batches.join(',')} ({Math.round(trip.utilization_pct)}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const PlanView: React.FC<PlanViewProps> = ({ planView, crops, onApprovePlan, onRejectPlan }) => {
  const [showBaseline, setShowBaseline] = useState(false);

  if (!planView?.current) {
    return <div className="py-12 text-center text-slate-400">Loading plan schedule...</div>;
  }

  const activePlan = showBaseline && planView.baseline ? planView.baseline : (planView.proposed || planView.current);
  const loadData = activePlan.vehicle_trip_loads.map((t) => ({
    label: `${t.vehicle_code} T${t.trip_index + 1}`,
    load: t.load_kg,
    cap: t.capacity_kg,
    pct: t.utilization_pct,
  }));

  return (
    <div className="space-y-5">
      {/* Header Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 p-4">
        <div>
          <h2 className="text-xl font-extrabold text-white">Delivery Timeline, Capacity & Storage Assignments</h2>
          <p className="text-xs text-slate-400">
            {planView.has_replanned
              ? `Disruption triggered re-planning: comparing Baseline v${planView.baseline?.version} vs Active v${planView.current.version}.`
              : 'Showing Baseline v1 plan. Trigger a disruption on Control Tower to compare Before vs After.'}
          </p>
        </div>
        {planView.has_replanned && (
          <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-1">
            <button
              onClick={() => setShowBaseline(false)}
              className={`rounded-md px-3 py-1.5 text-xs font-bold ${!showBaseline ? 'bg-emerald-600 text-white' : 'text-slate-400'}`}
            >
              After Re-plan (v{planView.current.version})
            </button>
            <button
              onClick={() => setShowBaseline(true)}
              className={`rounded-md px-3 py-1.5 text-xs font-bold ${showBaseline ? 'bg-amber-600 text-white' : 'text-slate-400'}`}
            >
              Before (v{planView.baseline?.version})
            </button>
          </div>
        )}
      </div>

      {/* Timelines: show proposed if pending approval, active, and baseline */}
      {planView.proposed && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/60 bg-amber-950/35 px-4 py-2.5 text-xs">
            <span className="font-bold text-amber-200">
              Proposed Plan v{planView.proposed.version} is awaiting your approval (Active: v{planView.current.version}).
            </span>
            <div className="flex gap-2">
              {onApprovePlan && (
                <button onClick={onApprovePlan} className="rounded-md bg-emerald-600 px-3 py-1 font-extrabold text-white hover:bg-emerald-500">
                  Approve &amp; Apply
                </button>
              )}
              {onRejectPlan && (
                <button onClick={onRejectPlan} className="rounded-md border border-red-500/60 px-3 py-1 font-bold text-red-200 hover:bg-red-600/30">
                  Reject
                </button>
              )}
            </div>
          </div>
          <TimelineBlock plan={planView.proposed} title={`Proposed Schedule — Awaiting Approval (v${planView.proposed.version})`} />
        </div>
      )}
      <TimelineBlock
        plan={planView.current}
        title={planView.has_replanned ? `Active Schedule — Applied (v${planView.current.version})` : 'Vehicle Trip Schedule (v1)'}
      />
      {planView.has_replanned && planView.baseline && (
        <TimelineBlock plan={planView.baseline} title={`Baseline Schedule — Before Disruption (v${planView.baseline.version})`} />
      )}

      {/* Load vs Capacity + Storage & Rescue Assignments */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow xl:col-span-7">
          <h3 className="mb-2 text-sm font-extrabold text-white">Trip Load vs Capacity (Never Exceeds 100%)</h3>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={loadData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }} />
                <Bar dataKey="cap" fill="#334155" name="Capacity (kg)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="load" name="Loaded (kg)" radius={[4, 4, 0, 0]}>
                  {loadData.map((d, i) => (
                    <Cell key={i} fill={d.pct > 100 ? '#ef4444' : d.pct > 85 ? '#10b981' : '#38bdf8'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow xl:col-span-5">
          <h3 className="mb-3 text-sm font-extrabold text-white">Cold Store & Rescue Assignments</h3>
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-sky-500/30 bg-sky-950/20 p-3">
              <div className="flex justify-between font-bold text-sky-300">
                <span>Rau Cold Store (3.5°C)</span>
                <span className="tabular-nums">
                  {activePlan.cold_store_used_kg.toFixed(0)} / {activePlan.cold_store_capacity_kg.toFixed(0)} kg
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-sky-400"
                  style={{
                    width: `${Math.min(100, (activePlan.cold_store_used_kg / Math.max(1, activePlan.cold_store_capacity_kg)) * 100)}%`,
                  }}
                />
              </div>
              <div className="mt-2 text-slate-300">
                Stored: {activePlan.cold_store_batches.length > 0 ? activePlan.cold_store_batches.join(', ') : 'None (protected chilling limits / ethylene)'}
              </div>
            </div>

            <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3">
              <div className="font-bold text-amber-300">Secondary Buyer Rescues</div>
              <div className="mt-1 text-slate-300">
                {activePlan.secondary_rescued_batches.length > 0
                  ? activePlan.secondary_rescued_batches.join(', ')
                  : 'None required — all batches reached Mandi or cold store safely.'}
              </div>
            </div>

            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3">
              <div className="font-bold text-emerald-300">Deferred to Later Trip (Main Market)</div>
              <div className="mt-1 text-slate-300">
                {activePlan.later_trip_batches.length > 0
                  ? activePlan.later_trip_batches.join(', ')
                  : 'None'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Decision Rupees Saved (With vs Without — shows negative results honestly!) */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-white">
            Rupees Saved per Decision (With vs Without, Same Conditions)
          </h3>
          <span className="text-[11px] text-slate-400">
            Positive = saved ₹ · Negative (red) = decision lost ₹ vs counterfactual
          </span>
        </div>
        <div className="max-h-[300px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-2 py-2">Batch</th>
                <th className="px-2 py-2">Crop</th>
                <th className="px-2 py-2">Decision</th>
                <th className="px-2 py-2 text-right">Loss With</th>
                <th className="px-2 py-2 text-right">Loss Without</th>
                <th className="px-2 py-2 text-right">₹ Saved</th>
                <th className="px-2 py-2">Counterfactual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-200">
              {activePlan.outcomes.map((o) => {
                const saved = o.saved_inr ?? 0;
                const neg = saved < -0.5;
                const pos = saved > 0.5;
                return (
                  <tr key={o.batch_code} className={neg ? 'bg-red-950/20' : 'hover:bg-slate-800/40'}>
                    <td className="px-2 py-2 font-mono font-bold text-white">{o.batch_code}</td>
                    <td className="px-2 py-2">{o.crop_name}</td>
                    <td className="px-2 py-2">
                      {o.vehicle_code} → {o.destination_name.replace(', Indore', '')}
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right">{fmtINR(o.loss_inr)}</td>
                    <td className="tabular-nums px-2 py-2 text-right text-slate-400">
                      {fmtINR(o.loss_without_decision_inr ?? o.loss_inr)}
                    </td>
                    <td
                      className={`tabular-nums px-2 py-2 text-right font-extrabold ${
                        neg ? 'text-red-400' : pos ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {pos ? `+${fmtINR(saved)}` : neg ? `-${fmtINR(Math.abs(saved))}` : '₹0'}
                    </td>
                    <td className="px-2 py-2 text-slate-400">{o.baseline_comparison_label || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stop-by-Stop Manifest */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
        <h3 className="mb-3 text-sm font-extrabold text-white">Stop Manifest & One-Sentence Explanations</h3>
        <div className="max-h-[340px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-2 py-2">#</th>
                <th className="px-2 py-2">Truck</th>
                <th className="px-2 py-2">Action</th>
                <th className="px-2 py-2">Location</th>
                <th className="px-2 py-2">Batch</th>
                <th className="px-2 py-2">ETA</th>
                <th className="px-2 py-2">Status</th>
                <th className="px-2 py-2">Explanation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-200">
              {activePlan.stops.map((s) => (
                <tr key={s.id} className="hover:bg-slate-800/40">
                  <td className="tabular-nums px-2 py-2 text-slate-400">{s.stop_seq}</td>
                  <td className="px-2 py-2 font-bold">{s.vehicle_code} T{s.trip_index + 1}</td>
                  <td className="px-2 py-2 capitalize">{s.action.replace('_', ' ')}</td>
                  <td className="px-2 py-2">{s.location_name}</td>
                  <td className="px-2 py-2 font-mono">{s.batch_code || '—'}</td>
                  <td className="tabular-nums px-2 py-2">{fmtClock(s.eta_min)}</td>
                  <td className="px-2 py-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        s.is_completed ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-300'
                      }`}
                    >
                      {s.is_completed ? 'FIXED' : 'PLANNED'}
                    </span>
                  </td>
                  <td className="max-w-md px-2 py-2 text-slate-300">{s.decision_reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Approximate Crop Parameters Table */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white">Crop Shelf-Life Parameters (Approximate Reference Table)</h3>
          <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-300">
            ALL VALUES APPROXIMATE
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400">
              <tr>
                <th className="px-2 py-2">Crop</th>
                <th className="px-2 py-2">L_ref (h @ 20°C)</th>
                <th className="px-2 py-2">Q10</th>
                <th className="px-2 py-2">Chilling Limit</th>
                <th className="px-2 py-2">Ethylene</th>
                <th className="px-2 py-2">Price (₹/kg)</th>
                <th className="px-2 py-2">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-200">
              {crops.map((c) => (
                <tr key={c.code}>
                  <td className="px-2 py-2 font-bold text-white">{c.name}</td>
                  <td className="tabular-nums px-2 py-2">{c.l_ref_hours} h</td>
                  <td className="tabular-nums px-2 py-2">{c.q10}</td>
                  <td className="tabular-nums px-2 py-2">{c.chilling_limit_c}°C</td>
                  <td className="px-2 py-2">
                    {c.ethylene_producer ? 'Producer ' : ''}
                    {c.ethylene_sensitive ? 'Sensitive' : ''}
                    {!c.ethylene_producer && !c.ethylene_sensitive ? 'Neutral' : ''}
                  </td>
                  <td className="tabular-nums px-2 py-2">₹{c.price_per_kg_inr}</td>
                  <td className="px-2 py-2 text-slate-400">{c.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
