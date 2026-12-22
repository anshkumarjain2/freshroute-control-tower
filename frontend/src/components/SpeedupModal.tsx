import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  ShieldCheck,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import { fmtINR } from '../api';
import type { SpeedupEvaluateResponse, SpeedupOption } from '../types';

interface SpeedupModalProps {
  loading: boolean;
  applyingId: string | null;
  result: SpeedupEvaluateResponse | null;
  error: string | null;
  onApply: (option: SpeedupOption) => void;
  onClose: () => void;
}

const STRATEGY_BADGE: Record<SpeedupOption['strategy_type'], { label: string; cls: string }> = {
  urgent_first: {
    label: 'Urgent First',
    cls: 'border-primary/40 bg-primary-container text-on-primary-container',
  },
  skip_low_risk: {
    label: 'Postpone Low-Risk',
    cls: 'border-warning bg-warning-container text-on-warning-container',
  },
  extra_truck: {
    label: 'Extra / Idle Truck',
    cls: 'border-safe/40 bg-safe-container text-on-safe-container',
  },
  nearer_rescue: {
    label: 'Nearer Buyer / Cold Store',
    cls: 'border-danger/40 bg-danger-container text-on-danger-container',
  },
};

export const SpeedupModal: React.FC<SpeedupModalProps> = ({
  loading,
  applyingId,
  result,
  error,
  onApply,
  onClose,
}) => {
  return (
    <div className="fixed inset-0 z-[2200] flex items-center justify-center bg-ink/45 p-4 backdrop-blur-sm">
      <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border-2 border-primary/40 bg-surface-lowest p-5 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-outline-soft pb-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-on-primary">
              <Zap className="h-5 w-5" />
            </span>
            <div>
              <h3 className="font-headline text-xl font-bold leading-tight text-ink">
                Speed up delivery
                {result?.target_batch_code
                  ? ` — ${result.target_batch_code} (${result.target_crop_name || ''})`
                  : result?.target_vehicle_code
                    ? ` — ${result.target_vehicle_code}`
                    : ''}
              </h3>
              <p className="text-xs text-ink-muted">
                {result?.current_eta_clock
                  ? `Current ETA: ${result.current_eta_clock} (${result.target_vehicle_code}) · Normal speed limits respected`
                  : 'Evaluating realistic engine options (loading & transfer time included)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close speed up modal"
            className="rounded-lg border border-outline-soft p-1.5 text-ink-muted hover:bg-surface-low hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="py-10 text-center text-sm font-semibold text-ink-muted">
            Evaluating urgent-first ordering, postponing low-risk pickups, alternate trucks, and nearer buyers...
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <div className="mt-4 rounded-xl border border-danger bg-danger-container p-4 text-sm font-semibold text-on-danger-container">
            {error}
          </div>
        )}

        {/* No Faster Option State */}
        {!loading && !error && result && !result.has_faster_option && (
          <div className="mt-4 rounded-xl border border-warning bg-warning-container p-4">
            <div className="flex items-center gap-2 font-headline text-lg font-bold text-on-warning-container">
              <AlertTriangle className="h-5 w-5" />
              {result.message || 'No faster option'}
            </div>
            <p className="mt-1.5 text-sm text-on-warning-container/90">{result.reason}</p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-outline-soft bg-surface-lowest px-4 py-2 text-xs font-bold text-ink hover:bg-surface-low"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Ranked Realistic Options */}
        {!loading && !error && result && result.has_faster_option && (
          <div className="mt-4 space-y-3">
            <div className="flex items-center gap-2 rounded-lg border border-safe/30 bg-safe-container/60 px-3 py-2 text-xs font-semibold text-on-safe-container">
              <ShieldCheck className="h-4 w-4 shrink-0 text-safe" />
              Nothing changes until you click <strong>Apply</strong>. All trucks obey normal speed limits; loading &amp; transfer times included.
            </div>

            {result.options.map((opt, idx) => {
              const badge = STRATEGY_BADGE[opt.strategy_type];
              const isApplying = applyingId === opt.option_id;
              return (
                <div
                  key={opt.option_id}
                  className={`rounded-xl border p-4 transition ${
                    idx === 0
                      ? 'border-2 border-primary bg-primary-container/15 shadow-sm'
                      : 'border-outline-soft bg-surface-low'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-extrabold uppercase ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {idx === 0 && (
                          <span className="rounded bg-safe px-2 py-0.5 text-[10px] font-extrabold uppercase text-on-safe">
                            Best option
                          </span>
                        )}
                      </div>
                      <h4 className="font-headline text-base font-bold text-ink">{opt.title}</h4>
                      <p className="text-xs text-ink-muted">{opt.description}</p>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(applyingId)}
                      onClick={() => onApply(opt)}
                      className="shrink-0 rounded-lg bg-safe px-4 py-2 text-xs font-extrabold text-on-safe hover:opacity-95 disabled:opacity-50"
                    >
                      {isApplying ? 'Applying...' : 'Apply'}
                    </button>
                  </div>

                  {/* Real Engine Numbers Grid */}
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-lg border border-outline-soft bg-surface-lowest px-2.5 py-1.5">
                      <div className="text-[10px] font-bold uppercase text-ink-muted">New arrival</div>
                      <div className="tabular-nums flex items-center gap-1 font-headline text-sm font-extrabold text-ink">
                        <span className="line-through opacity-50">{opt.current_eta_clock}</span>
                        <ArrowRight className="h-3 w-3 text-primary" />
                        <span className="text-primary">{opt.new_eta_clock}</span>
                      </div>
                    </div>
                    <div className="rounded-lg border border-outline-soft bg-surface-lowest px-2.5 py-1.5">
                      <div className="text-[10px] font-bold uppercase text-ink-muted">Time saved</div>
                      <div className="tabular-nums flex items-center gap-1 font-headline text-sm font-extrabold text-safe">
                        <Clock className="h-3.5 w-3.5" />
                        -{opt.minutes_saved.toFixed(0)} min
                      </div>
                    </div>
                    <div className="rounded-lg border border-outline-soft bg-surface-lowest px-2.5 py-1.5">
                      <div className="text-[10px] font-bold uppercase text-ink-muted">Spoilage avoided</div>
                      <div className="tabular-nums font-headline text-sm font-extrabold text-ink">
                        {opt.spoilage_avoided_kg.toFixed(1)} kg
                      </div>
                    </div>
                    <div className="rounded-lg border border-outline-soft bg-surface-lowest px-2.5 py-1.5">
                      <div className="text-[10px] font-bold uppercase text-ink-muted">Rupees impact</div>
                      <div
                        className={`tabular-nums font-headline text-sm font-extrabold ${
                          opt.rupees_saved < -0.5 ? 'text-danger' : 'text-safe'
                        }`}
                      >
                        {opt.rupees_saved >= 0
                          ? `+${fmtINR(opt.rupees_saved)}`
                          : `-${fmtINR(Math.abs(opt.rupees_saved))}`}
                      </div>
                    </div>
                  </div>

                  {/* Speed Limit / Loading Note */}
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <Truck className="h-3.5 w-3.5 text-primary" />
                      {opt.extra_time_note}
                    </span>
                  </div>

                  {/* Batches that get later as a result */}
                  {opt.delay_impact.length > 0 && (
                    <div className="mt-2 rounded-lg border border-warning bg-warning-container/60 px-2.5 py-1.5 text-[11px]">
                      <span className="font-extrabold text-on-warning-container">Gets later as a result: </span>
                      <span className="text-on-warning-container">
                        {opt.delay_impact
                          .map((d) => `${d.batch_code} (${d.crop_name}) +${d.added_min.toFixed(0)}m → ${d.new_eta_clock}`)
                          .join(' · ')}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-outline-soft bg-surface-low px-4 py-2 text-xs font-bold text-ink hover:bg-surface-mid"
              >
                Cancel (Keep current plan)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
