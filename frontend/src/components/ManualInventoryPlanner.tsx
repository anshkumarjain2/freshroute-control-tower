import React, { useMemo, useState } from 'react';
import { CheckCircle2, PackagePlus, RefreshCw, Route, Trash2 } from 'lucide-react';
import type { AppState, CropParamItem } from '../types';
import { fmtINR } from '../api';

interface ManualInventoryPlannerProps {
  state: AppState;
  crops: CropParamItem[];
  busy: boolean;
  onAddAndPlan: (payload: {
    code: string;
    crop_code: string;
    origin_code: string;
    weight_kg: number;
    harvest_age_hours: number;
  }) => void;
  onRemoveBatch: (batchCode: string) => void;
  onReplan: () => void;
  onApprovePlan: () => void;
}

export const ManualInventoryPlanner: React.FC<ManualInventoryPlannerProps> = ({
  state,
  crops,
  busy,
  onAddAndPlan,
  onRemoveBatch,
  onReplan,
  onApprovePlan,
}) => {
  const farms = useMemo(
    () => state.locations.filter((l) => l.location_type === 'farm'),
    [state.locations]
  );

  const nextBatchCode = useMemo(() => {
    let maxNum = 0;
    for (const b of state.batches) {
      const m = /^B-(\d+)$/.exec(b.code);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `B-${String(maxNum + 1).padStart(2, '0')}`;
  }, [state.batches]);

  const [cropCode, setCropCode] = useState(crops[0]?.code || 'spinach');
  const [originCode, setOriginCode] = useState(farms[0]?.code || 'farm_hatod');
  const [weightKg, setWeightKg] = useState(250);
  const [harvestAgeH, setHarvestAgeH] = useState(0.5);
  const [customCode, setCustomCode] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = (customCode.trim() || nextBatchCode).toUpperCase();
    onAddAndPlan({
      code,
      crop_code: cropCode || crops[0]?.code || 'spinach',
      origin_code: originCode || farms[0]?.code || 'farm_hatod',
      weight_kg: Math.max(10, Number(weightKg) || 250),
      harvest_age_hours: Math.max(0, Number(harvestAgeH) || 0.5),
    });
    setCustomCode('');
  };

  return (
    <section
      aria-label="Manual inventory and trip planner"
      className="mt-4 rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PackagePlus className="h-4 w-4 text-primary" />
          <div>
            <h2 className="font-headline text-base font-bold leading-tight text-ink">
              Manual Inventory &amp; Trip Planner
            </h2>
            <p className="text-xs text-ink-muted">
              Add or remove produce batches below and plan truck trips around your updated inventory.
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
          Batch Code
          <input
            type="text"
            value={customCode}
            onChange={(e) => setCustomCode(e.target.value)}
            placeholder={nextBatchCode}
            className="h-9 rounded-lg border border-outline-soft bg-surface-low px-2.5 text-xs font-semibold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-muted">
          Crop
          <select
            value={cropCode}
            onChange={(e) => setCropCode(e.target.value)}
            className="h-9 rounded-lg border border-outline-soft bg-surface-low px-2.5 text-xs font-semibold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
          >
            {crops.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} (₹{c.price_per_kg_inr}/kg)
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-muted">
          Farm Origin
          <select
            value={originCode}
            onChange={(e) => setOriginCode(e.target.value)}
            className="h-9 rounded-lg border border-outline-soft bg-surface-low px-2.5 text-xs font-semibold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
          >
            {farms.map((f) => (
              <option key={f.code} value={f.code}>
                {f.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-muted">
          Weight (kg)
          <input
            type="number"
            min={10}
            max={5000}
            step={10}
            value={weightKg}
            onChange={(e) => setWeightKg(Number(e.target.value))}
            className="h-9 rounded-lg border border-outline-soft bg-surface-low px-2.5 text-xs font-semibold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-muted">
          Harvest Age (h)
          <input
            type="number"
            min={0}
            max={48}
            step={0.5}
            value={harvestAgeH}
            onChange={(e) => setHarvestAgeH(Number(e.target.value))}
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
            Add &amp; Plan Trips
          </button>
        </div>
      </form>

      {/* Quick Remove Inventory Chips */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-outline-soft/60 pt-2.5">
        <span className="mr-1 text-[11px] font-bold text-ink-muted">
          Current Inventory ({state.batches.length}):
        </span>
        {state.batches.map((b) => (
          <span
            key={b.code}
            className="inline-flex items-center gap-1 rounded-full border border-outline-soft bg-surface-low px-2 py-0.5 text-[11px] font-semibold text-ink"
          >
            <span className="font-mono font-bold text-primary">{b.code}</span>
            <span>{b.crop_name}</span>
            <span className="text-ink-muted">({b.weight_kg.toFixed(0)}kg)</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRemoveBatch(b.code)}
              title={`Remove ${b.code} and replan`}
              className="ml-0.5 rounded-full p-0.5 text-ink-muted hover:bg-danger-container hover:text-danger disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
    </section>
  );
};
