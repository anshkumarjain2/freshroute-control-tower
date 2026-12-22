import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  PackagePlus,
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
  onOpenAddMaterial: () => void;
}

const STATUS_BADGE: Record<WarehouseCompatItem['status'], { label: string; cls: string }> = {
  stored: {
    label: 'STORED',
    cls: 'border-primary/40 bg-primary-container text-on-primary-container',
  },
  eligible: {
    label: 'ELIGIBLE',
    cls: 'border-safe/40 bg-safe-container text-on-safe-container',
  },
  blocked_chilling: {
    label: 'CHILLING BLOCKED',
    cls: 'border-warning bg-warning-container text-on-warning-container',
  },
  blocked_ethylene: {
    label: 'ETHYLENE BLOCKED',
    cls: 'border-outline bg-surface-high text-ink',
  },
  blocked_capacity: {
    label: 'FULL',
    cls: 'border-danger/50 bg-danger-container text-on-danger-container',
  },
  blocked_outage: {
    label: 'OUTAGE',
    cls: 'border-danger bg-danger text-on-danger',
  },
};

export const WarehouseView: React.FC<WarehouseViewProps> = ({
  data,
  busy,
  onUpdate,
  onTriggerFailure,
  onOpenAddMaterial,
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
    return <div className="py-12 text-center text-ink-muted">Loading warehouse data...</div>;
  }

  const storedCount = wh.compatibility.filter((c) => c.status === 'stored').length;
  const eligibleCount = wh.compatibility.filter((c) => c.status === 'eligible').length;
  const chillBlocked = wh.compatibility.filter((c) => c.status === 'blocked_chilling').length;
  const ethBlocked = wh.compatibility.filter((c) => c.status === 'blocked_ethylene').length;

  return (
    <div className="space-y-4">
      {/* Header Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div
          className={`rounded-xl border p-5 shadow-sm lg:col-span-7 ${
            wh.failed ? 'border-danger bg-danger-container/35' : 'border-primary/40 bg-surface-lowest'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-xl ${
                  wh.failed ? 'bg-danger text-on-danger' : 'bg-primary text-on-primary'
                }`}
              >
                <Warehouse className="h-7 w-7" />
              </div>
              <div>
                <h2 className="font-headline text-xl font-bold text-ink">{wh.name}</h2>
                <p className="text-xs text-ink-muted">
                  {wh.notes} · Plan v{wh.plan_version} ({wh.plan_approval_status})
                </p>
              </div>
            </div>
            <span
              className={`rounded-full border px-3 py-1 text-xs font-extrabold uppercase ${
                wh.failed
                  ? 'border-danger bg-danger text-on-danger'
                  : 'border-safe/40 bg-safe-container text-on-safe-container'
              }`}
            >
              {wh.failed ? 'Compressor Failed' : 'Online & Cooling'}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <div className="text-[11px] font-bold uppercase text-ink-muted">Chamber Temp</div>
              <div
                className={`tabular-nums mt-0.5 font-headline text-3xl font-extrabold ${
                  wh.failed ? 'text-danger' : 'text-primary'
                }`}
              >
                {wh.effective_temp_c.toFixed(1)}°C
              </div>
              <div className="text-[11px] text-ink-muted">Set: {wh.set_temp_c.toFixed(1)}°C</div>
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase text-ink-muted">Storage Used</div>
              <div className="tabular-nums mt-0.5 font-headline text-3xl font-extrabold text-ink">
                {wh.used_kg.toFixed(0)} <span className="text-base text-ink-muted">kg</span>
              </div>
              <div className="text-[11px] text-ink-muted">
                of {wh.capacity_kg.toFixed(0)} kg ({wh.utilization_pct.toFixed(1)}%)
              </div>
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase text-ink-muted">Available</div>
              <div className="tabular-nums mt-0.5 font-headline text-3xl font-extrabold text-safe">
                {wh.available_kg.toFixed(0)} <span className="text-base text-ink-muted">kg</span>
              </div>
              <div className="text-[11px] text-ink-muted">{storedCount} batches stored</div>
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase text-ink-muted">Ambient Outside</div>
              <div className="tabular-nums mt-0.5 font-headline text-3xl font-extrabold text-on-warning-container">
                {data.ambient_temp_c.toFixed(1)}°C
              </div>
              <div className="text-[11px] text-ink-muted">
                Value factor: {Math.round(wh.price_multiplier * 100)}%
              </div>
            </div>
          </div>

          <div className="mt-4">
            <div className="h-3 w-full overflow-hidden rounded-full bg-surface-high">
              <div
                className={`h-full transition-all ${wh.failed ? 'bg-danger' : 'bg-primary'}`}
                style={{ width: `${Math.min(100, wh.utilization_pct)}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold text-ink">
              <span className="flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-primary" /> {storedCount} stored
              </span>
              <span className="flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-safe" /> {eligibleCount} eligible
              </span>
              <span className="flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-warning" /> {chillBlocked} chilling-blocked
              </span>
              <span className="flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-outline" /> {ethBlocked} ethylene-blocked
              </span>
            </div>
          </div>
        </div>

        {/* Warehouse Chamber Controls */}
        <div className="rounded-xl border border-outline-soft bg-surface-lowest p-5 shadow-sm lg:col-span-5">
          <div className="flex items-center gap-2 font-headline text-base font-bold text-ink">
            <Thermometer className="h-4 w-4 text-primary" />
            Warehouse Controls (Re-plans for Approval)
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Adjust chamber temperature (e.g., try 13°C to unlock Banana/Tomato/Potato storage!) or capacity and propose a new plan.
          </p>

          <div className="mt-4 space-y-4">
            <div>
              <div className="flex justify-between text-xs font-bold text-ink">
                <span>Set Temperature (°C)</span>
                <span className="tabular-nums text-primary">{setTemp.toFixed(1)}°C</span>
              </div>
              <input
                type="range"
                min={0}
                max={18}
                step={0.5}
                value={setTemp}
                onChange={(e) => setSetTemp(Number(e.target.value))}
                className="mt-1.5 w-full accent-primary"
              />
              <div className="flex justify-between text-[10px] font-semibold text-ink-muted">
                <span>0°C (Greens)</span>
                <span>10°C (Tomato)</span>
                <span>13°C+ (Banana)</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold text-ink">
                <span>Capacity (kg)</span>
                <span className="tabular-nums text-safe">{capKg.toFixed(0)} kg</span>
              </div>
              <input
                type="range"
                min={500}
                max={6000}
                step={100}
                value={capKg}
                onChange={(e) => setCapKg(Number(e.target.value))}
                className="mt-1.5 w-full accent-safe"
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
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-extrabold text-on-primary hover:opacity-95 disabled:opacity-50"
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
                  className="flex items-center gap-1.5 rounded-lg bg-safe px-4 py-2 text-xs font-extrabold text-on-safe hover:opacity-95 disabled:opacity-50"
                >
                  <Snowflake className="h-3.5 w-3.5" />
                  Restore Compressor
                </button>
              ) : (
                <button
                  disabled={busy}
                  onClick={onTriggerFailure}
                  className="flex items-center gap-1.5 rounded-lg border border-danger bg-danger-container px-3 py-2 text-xs font-bold text-on-danger-container hover:opacity-90 disabled:opacity-50"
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
      <div className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-headline text-base font-bold text-ink">
              Batch Storage Compatibility Matrix ({wh.compatibility.length} batches)
            </h3>
            <p className="text-xs text-ink-muted">
              Every batch checked against {wh.name} chilling limit ({wh.effective_temp_c.toFixed(1)}°C), ethylene flags, and free capacity.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onOpenAddMaterial}
            className="inline-flex items-center gap-1.5 rounded-lg bg-safe px-3.5 py-2 text-xs font-extrabold text-on-safe hover:opacity-95 disabled:opacity-50"
          >
            <PackagePlus className="h-4 w-4" />
            Add warehouse material
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-low text-ink-muted">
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
            <tbody className="divide-y divide-outline-soft/60 text-ink">
              {wh.compatibility.map((row) => {
                const badge = STATUS_BADGE[row.status];
                return (
                  <tr
                    key={row.batch_code}
                    className={row.status === 'stored' ? 'bg-primary-container/30' : 'hover:bg-surface-low'}
                  >
                    <td className="px-2.5 py-2 font-mono font-extrabold text-ink">{row.batch_code}</td>
                    <td className="px-2.5 py-2 font-bold">{row.crop_name}</td>
                    <td className="px-2.5 py-2 text-ink-muted">
                      {row.origin_name.replace(' FPO Collection', '')}
                    </td>
                    <td className="tabular-nums px-2.5 py-2 text-right">{row.weight_kg.toFixed(0)} kg</td>
                    <td className="tabular-nums px-2.5 py-2 text-right">{row.chilling_limit_c.toFixed(0)}°C</td>
                    <td className="px-2.5 py-2">
                      {row.ethylene_producer ? 'Producer ' : ''}
                      {row.ethylene_sensitive ? 'Sensitive' : ''}
                      {!row.ethylene_producer && !row.ethylene_sensitive ? 'Neutral' : ''}
                    </td>
                    <td className="tabular-nums px-2.5 py-2 text-right font-semibold">{row.remaining_pct.toFixed(0)}%</td>
                    <td className="px-2.5 py-2">
                      <span className={`rounded border px-2 py-0.5 text-[10px] font-extrabold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-ink-muted">{row.reason}</td>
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
