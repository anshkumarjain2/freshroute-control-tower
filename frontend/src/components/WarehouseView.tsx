import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Snowflake,
  Thermometer,
  Warehouse,
} from 'lucide-react';
import type { WarehouseCompatItem, WarehousesResponse } from '../types';

interface WarehouseViewProps {
  data: WarehousesResponse | null;
  busy: boolean;
  onUpdate: (payload: {
    location_code: string;
    cold_temp_c?: number;
    cold_capacity_kg?: number;
    restore?: boolean;
  }) => void;
  onTriggerFailure: () => void;
}

const STATUS_BADGE: Record<WarehouseCompatItem['status'], { label: string; cls: string }> = {
  stored: {
    label: 'STORED',
    cls: 'border-sky-500/50 bg-sky-500/20 text-sky-200',
  },
  eligible: {
    label: 'ELIGIBLE',
    cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  blocked_chilling: {
    label: 'CHILLING BLOCKED',
    cls: 'border-amber-500/50 bg-amber-500/20 text-amber-200',
  },
  blocked_ethylene: {
    label: 'ETHYLENE BLOCKED',
    cls: 'border-purple-500/50 bg-purple-500/20 text-purple-200',
  },
  blocked_capacity: {
    label: 'FULL',
    cls: 'border-red-500/50 bg-red-500/20 text-red-200',
  },
  blocked_outage: {
    label: 'OUTAGE',
    cls: 'border-red-500/60 bg-red-600/25 text-red-200',
  },
};

export const WarehouseView: React.FC<WarehouseViewProps> = ({
  data,
  busy,
  onUpdate,
  onTriggerFailure,
}) => {
  const wh = data?.warehouses[0] || null;
  const [setTemp, setSetTemp] = useState<number>(wh?.set_temp_c ?? 3.5);
  const [capKg, setCapKg] = useState<number>(wh?.capacity_kg ?? 2200);

  useEffect(() => {
    if (wh) {
      setSetTemp(wh.set_temp_c);
      setCapKg(wh.capacity_kg);
    }
  }, [wh?.set_temp_c, wh?.capacity_kg]);

  if (!data || !wh) {
    return <div className="py-12 text-center text-slate-400">Loading warehouse data...</div>;
  }

  const storedCount = wh.compatibility.filter((c) => c.status === 'stored').length;
  const eligibleCount = wh.compatibility.filter((c) => c.status === 'eligible').length;
  const chillBlocked = wh.compatibility.filter((c) => c.status === 'blocked_chilling').length;
  const ethBlocked = wh.compatibility.filter((c) => c.status === 'blocked_ethylene').length;

  return (
    <div className="space-y-5">
      {/* Header Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div
          className={`rounded-xl border p-5 shadow lg:col-span-7 ${
            wh.failed ? 'border-red-500/70 bg-red-950/25' : 'border-sky-500/40 bg-slate-900'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-xl ${
                  wh.failed ? 'bg-red-600/30 text-red-300' : 'bg-sky-600/30 text-sky-300'
                }`}
              >
                <Warehouse className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-white">{wh.name}</h2>
                <p className="text-xs text-slate-400">
                  {wh.notes} · Plan v{wh.plan_version} ({wh.plan_approval_status})
                </p>
              </div>
            </div>
            <span
              className={`rounded-full border px-3 py-1 text-xs font-extrabold uppercase ${
                wh.failed
                  ? 'border-red-500/60 bg-red-600/20 text-red-200'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {wh.failed ? 'Compressor Failed' : 'Online & Cooling'}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <div className="text-[11px] font-bold uppercase text-slate-400">Chamber Temp</div>
              <div
                className={`tabular-nums mt-0.5 text-3xl font-extrabold ${
                  wh.failed ? 'text-red-400' : 'text-sky-300'
                }`}
              >
                {wh.effective_temp_c.toFixed(1)}°C
              </div>
              <div className="text-[11px] text-slate-400">Set: {wh.set_temp_c.toFixed(1)}°C</div>
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase text-slate-400">Storage Used</div>
              <div className="tabular-nums mt-0.5 text-3xl font-extrabold text-white">
                {wh.used_kg.toFixed(0)} <span className="text-base text-slate-400">kg</span>
              </div>
              <div className="text-[11px] text-slate-400">
                of {wh.capacity_kg.toFixed(0)} kg ({wh.utilization_pct.toFixed(1)}%)
              </div>
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase text-slate-400">Available</div>
              <div className="tabular-nums mt-0.5 text-3xl font-extrabold text-emerald-400">
                {wh.available_kg.toFixed(0)} <span className="text-base text-slate-400">kg</span>
              </div>
              <div className="text-[11px] text-slate-400">{storedCount} batches stored</div>
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase text-slate-400">Ambient Outside</div>
              <div className="tabular-nums mt-0.5 text-3xl font-extrabold text-amber-300">
                {data.ambient_temp_c.toFixed(1)}°C
              </div>
              <div className="text-[11px] text-slate-400">
                Value factor: {Math.round(wh.price_multiplier * 100)}%
              </div>
            </div>
          </div>

          <div className="mt-4">
            <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all ${wh.failed ? 'bg-red-500' : 'bg-sky-400'}`}
                style={{ width: `${Math.min(100, wh.utilization_pct)}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-300">
              <span className="flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" /> {storedCount} stored
              </span>
              <span className="flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> {eligibleCount} eligible
              </span>
              <span className="flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-400" /> {chillBlocked} chilling-blocked
              </span>
              <span className="flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-purple-400" /> {ethBlocked} ethylene-blocked
              </span>
            </div>
          </div>
        </div>

        {/* Warehouse Chamber Controls */}
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-5 shadow lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-extrabold text-white">
            <Thermometer className="h-4 w-4 text-sky-400" />
            Warehouse Controls (Re-plans for Approval)
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Adjust chamber temperature (e.g., try 13°C to unlock Banana/Tomato/Potato storage!) or capacity and propose a new plan.
          </p>

          <div className="mt-4 space-y-4">
            <div>
              <div className="flex justify-between text-xs font-bold text-slate-300">
                <span>Set Temperature (°C)</span>
                <span className="tabular-nums text-sky-300">{setTemp.toFixed(1)}°C</span>
              </div>
              <input
                type="range"
                min={0}
                max={18}
                step={0.5}
                value={setTemp}
                onChange={(e) => setSetTemp(Number(e.target.value))}
                className="mt-1.5 w-full accent-sky-500"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>0°C (Greens)</span>
                <span>10°C (Tomato)</span>
                <span>13°C+ (Banana)</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold text-slate-300">
                <span>Capacity (kg)</span>
                <span className="tabular-nums text-emerald-300">{capKg.toFixed(0)} kg</span>
              </div>
              <input
                type="range"
                min={500}
                max={6000}
                step={100}
                value={capKg}
                onChange={(e) => setCapKg(Number(e.target.value))}
                className="mt-1.5 w-full accent-emerald-500"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                disabled={busy}
                onClick={() =>
                  onUpdate({
                    location_code: wh.code,
                    cold_temp_c: setTemp,
                    cold_capacity_kg: capKg,
                  })
                }
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Apply &amp; Propose Re-plan
              </button>

              {wh.failed ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    onUpdate({
                      location_code: wh.code,
                      restore: true,
                    })
                  }
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Snowflake className="h-3.5 w-3.5" />
                  Restore Compressor
                </button>
              ) : (
                <button
                  disabled={busy}
                  onClick={onTriggerFailure}
                  className="flex items-center gap-1.5 rounded-lg border border-red-500/60 bg-red-600/20 px-3 py-2 text-xs font-bold text-red-200 hover:bg-red-600/35 disabled:opacity-50"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Simulate Outage
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Batch Compatibility Matrix */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 shadow">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-white">
              Batch Storage Compatibility Matrix ({wh.compatibility.length} batches)
            </h3>
            <p className="text-xs text-slate-400">
              Every batch checked against {wh.name} chilling limit ({wh.effective_temp_c.toFixed(1)}°C), ethylene flags, and free capacity.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400">
              <tr>
                <th className="px-2.5 py-2">Batch</th>
                <th className="px-2.5 py-2">Crop</th>
                <th className="px-2.5 py-2">Origin</th>
                <th className="px-2.5 py-2 text-right">Weight</th>
                <th className="px-2.5 py-2 text-right">Chill Limit</th>
                <th className="px-2.5 py-2">Ethylene</th>
                <th className="px-2.5 py-2 text-right">Life Left</th>
                <th className="px-2.5 py-2">Status</th>
                <th className="px-2.5 py-2">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-200">
              {wh.compatibility.map((row) => {
                const badge = STATUS_BADGE[row.status];
                return (
                  <tr
                    key={row.batch_code}
                    className={row.status === 'stored' ? 'bg-sky-950/25' : 'hover:bg-slate-800/40'}
                  >
                    <td className="px-2.5 py-2 font-mono font-bold text-white">{row.batch_code}</td>
                    <td className="px-2.5 py-2 font-bold">{row.crop_name}</td>
                    <td className="px-2.5 py-2 text-slate-400">
                      {row.origin_name.replace(' FPO Collection', '')}
                    </td>
                    <td className="tabular-nums px-2.5 py-2 text-right">{row.weight_kg.toFixed(0)} kg</td>
                    <td className="tabular-nums px-2.5 py-2 text-right">{row.chilling_limit_c.toFixed(0)}°C</td>
                    <td className="px-2.5 py-2">
                      {row.ethylene_producer ? 'Producer ' : ''}
                      {row.ethylene_sensitive ? 'Sensitive' : ''}
                      {!row.ethylene_producer && !row.ethylene_sensitive ? 'Neutral' : ''}
                    </td>
                    <td className="tabular-nums px-2.5 py-2 text-right">{row.remaining_pct.toFixed(0)}%</td>
                    <td className="px-2.5 py-2">
                      <span className={`rounded border px-2 py-0.5 text-[10px] font-extrabold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-slate-300">{row.reason}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
