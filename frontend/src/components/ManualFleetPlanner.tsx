import React, { useMemo, useState } from 'react';
import { CheckCircle2, RefreshCw, Route, Truck } from 'lucide-react';
import type { AppState } from '../types';
import { fmtINR } from '../api';

interface ManualFleetPlannerProps {
  state: AppState;
  busy: boolean;
  onAddTruckAndPlan: (payload: {
    code: string;
    name: string;
    vehicle_type: 'refrigerated' | 'open';
    capacity_kg: number;
    avg_speed_kmh: number;
  }) => void;
  onReplan: () => void;
  onApprovePlan: () => void;
}

export const ManualFleetPlanner: React.FC<ManualFleetPlannerProps> = ({
  state,
  busy,
  onAddTruckAndPlan,
  onReplan,
  onApprovePlan,
}) => {
  const nextTruckCode = useMemo(() => {
    let maxNum = 0;
    for (const v of state.vehicles) {
      const m = /^TRK-(\d+)$/.exec(v.code);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `TRK-${maxNum + 1}`;
  }, [state.vehicles]);

  const [customCode, setCustomCode] = useState('');
  const [name, setName] = useState('');
  const [vehicleType, setVehicleType] = useState<'refrigerated' | 'open'>('refrigerated');
  const [capacityKg, setCapacityKg] = useState(1200);
  const [avgSpeedKmh, setAvgSpeedKmh] = useState(30);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = (customCode.trim() || nextTruckCode).toUpperCase();
    const truckName =
      name.trim() || `${code} (${vehicleType === 'refrigerated' ? 'Reefer' : 'Open'})`;
    onAddTruckAndPlan({
      code,
      name: truckName,
      vehicle_type: vehicleType,
      capacity_kg: Math.max(100, Number(capacityKg) || 1200),
      avg_speed_kmh: Math.max(10, Number(avgSpeedKmh) || 30),
    });
    setCustomCode('');
    setName('');
  };

  return (
    <section
      aria-label="Manual fleet and trip planner"
      className="mt-4 rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Truck className="h-4 w-4 text-primary" />
          <div>
            <h2 className="font-headline text-base font-bold leading-tight text-ink">
              Manual Fleet &amp; Trip Planner
            </h2>
            <p className="text-xs text-ink-muted">
              Add trucks or update capacities below and plan optimized delivery trips across your fleet.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onReplan}
            className="inline-flex items-center gap-1.5 rounded-lg border border-outline-soft bg-surface-low px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-mid disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5 text-primary" />
            Plan Trips Now
          </button>
          {state.proposed_plan && (
            <button
              type="button"
              disabled={busy}
              onClick={onApprovePlan}
              className="inline-flex items-center gap-1.5 rounded-lg bg-safe px-3 py-1.5 text-xs font-extrabold text-on-safe hover:opacity-95 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Approve Plan v{state.proposed_plan.version} ({fmtINR(state.proposed_plan.total_loss_inr)} loss)
            </button>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
        <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-muted">
          Truck Code
          <input
            type="text"
            value={customCode}
            onChange={(e) => setCustomCode(e.target.value)}
            placeholder={nextTruckCode}
            className="h-9 rounded-lg border border-outline-soft bg-surface-low px-2.5 text-xs font-semibold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-muted">
          Truck Name
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`Truck ${state.vehicles.length + 1}`}
            className="h-9 rounded-lg border border-outline-soft bg-surface-low px-2.5 text-xs font-semibold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-muted">
          Truck Type
          <select
            value={vehicleType}
            onChange={(e) => setVehicleType(e.target.value as 'refrigerated' | 'open')}
            className="h-9 rounded-lg border border-outline-soft bg-surface-low px-2.5 text-xs font-semibold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
          >
            <option value="refrigerated">Refrigerated (Reefer)</option>
            <option value="open">Open / Ambient</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-muted">
          Capacity (kg)
          <input
            type="number"
            min={100}
            max={10000}
            step={50}
            value={capacityKg}
            onChange={(e) => setCapacityKg(Number(e.target.value))}
            className="h-9 rounded-lg border border-outline-soft bg-surface-low px-2.5 text-xs font-semibold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-muted">
          Avg Speed (km/h)
          <input
            type="number"
            min={10}
            max={100}
            step={5}
            value={avgSpeedKmh}
            onChange={(e) => setAvgSpeedKmh(Number(e.target.value))}
            className="h-9 rounded-lg border border-outline-soft bg-surface-low px-2.5 text-xs font-semibold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
          />
        </label>

        <div className="flex items-end">
          <button
            type="submit"
            disabled={busy}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-extrabold text-on-primary hover:opacity-95 disabled:opacity-50"
          >
            <Route className="h-3.5 w-3.5" />
            Add Truck &amp; Plan
          </button>
        </div>
      </form>

      {/* Current Fleet Chips */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-outline-soft/60 pt-2.5">
        <span className="mr-1 text-[11px] font-bold text-ink-muted">
          Current Fleet ({state.vehicles.length}):
        </span>
        {state.vehicles.map((v) => (
          <span
            key={v.code}
            className="inline-flex items-center gap-1 rounded-full border border-outline-soft bg-surface-low px-2.5 py-0.5 text-[11px] font-semibold text-ink"
          >
            <span className="font-mono font-bold text-primary">{v.code}</span>
            <span>{v.name}</span>
            <span className="text-ink-muted">
              ({v.vehicle_type === 'refrigerated' ? 'Reefer' : 'Open'} · {v.capacity_kg.toFixed(0)}kg)
            </span>
          </span>
        ))}
      </div>
    </section>
  );
};
