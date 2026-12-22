import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Copy, Download, ExternalLink, Info, MapPin, MessageSquare, Package, Send, Truck, X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, fmtClock, fmtINR } from '../api';
import type { BatchOutcomeItem, CropParamItem, PlanData, PlanStopItem, PlanViewResponse } from '../types';
import { buildDriverDispatchMessage, buildDriverSmsUrl, getDriverPhone, getDriverViewUrl } from '../utils/driverDispatch';
import { TruckRouteMap } from './TruckRouteMap';

interface PlanViewProps {
  planView: PlanViewResponse | null;
  crops: CropParamItem[];
  onApprovePlan?: () => void;
  onRejectPlan?: () => void;
}

const VEH_ORDER = ['TRK-1', 'TRK-2', 'TRK-3', 'TRK-4'];
const TRIP_COLORS = ['#12499C', '#14663A', '#F2A900', '#B3261E'];

function TimelineBlock({
  plan,
  title,
  selectedTruck,
}: {
  plan: PlanData;
  title: string;
  selectedTruck: string;
}) {
  const maxFinish = Math.max(360, ...plan.vehicle_trip_loads.map((t) => t.finish_min));
  const step = maxFinish / 6;
  const ticks = Array.from({ length: 7 }, (_, i) => Math.round(i * step));
  const visibleVehicles = selectedTruck === 'ALL'
    ? Array.from(new Set([...VEH_ORDER, ...plan.vehicle_trip_loads.map((t) => t.vehicle_code)]))
    : [selectedTruck];

  return (
    <div className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-headline text-base font-bold text-ink">{title}</h3>
          <p className="text-xs text-ink-muted">
            Version v{plan.version} · Loss {fmtINR(plan.total_loss_inr)} · Distance {plan.total_distance_km.toFixed(1)} km · Solver {plan.solver_used}
          </p>
        </div>
        <span className="rounded-full border border-outline-soft bg-surface-low px-3 py-1 text-xs font-bold text-ink">
          {plan.vehicle_trip_loads.length} total trips
        </span>
      </div>

      {/* Evenly aligned Time Header across [0, maxFinish] */}
      <div className="mb-1 ml-24 flex justify-between font-mono text-[11px] font-semibold text-ink-muted">
        {ticks.map((t) => (
          <span key={t}>{fmtClock(t)}</span>
        ))}
      </div>

      <div className="space-y-2.5">
        {visibleVehicles.map((vCode) => {
          const trips = plan.vehicle_trip_loads.filter((t) => t.vehicle_code === vCode);
          return (
            <div key={vCode} className="flex items-center gap-3">
              <div className="w-20 shrink-0 text-right">
                <div className="font-headline text-xs font-bold text-ink">{vCode}</div>
                <div className="text-[10px] font-semibold text-ink-muted">
                  {trips[0]?.vehicle_type === 'refrigerated' ? 'Reefer' : 'Open'}
                </div>
              </div>
              <div className="relative h-10 flex-1 overflow-hidden rounded-lg border border-outline-soft bg-surface-low">
                {trips.map((trip) => {
                  const leftPct = Math.min(98, Math.max(0, (trip.depart_min / maxFinish) * 100));
                  const widthPct = Math.max(6, ((trip.finish_min - trip.depart_min) / maxFinish) * 100);
                  const bg = TRIP_COLORS[trip.trip_index % TRIP_COLORS.length];
                  const isDark = trip.trip_index % TRIP_COLORS.length !== 2;
                  return (
                    <div
                      key={`${vCode}-${trip.trip_index}`}
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.min(widthPct, 100 - leftPct)}%`,
                        backgroundColor: bg,
                      }}
                      title={`Trip ${trip.trip_index + 1}: ${fmtClock(trip.depart_min)}-${fmtClock(trip.finish_min)} · ${trip.load_kg}/${trip.capacity_kg} kg · ${trip.batches.join(', ')}`}
                      className={`absolute bottom-1 top-1 flex items-center overflow-hidden rounded px-1.5 text-[10px] font-extrabold shadow-sm ${
                        isDark ? 'text-white' : 'text-ink'
                      }`}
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

function actionMeta(action: string): { label: string; badgeClass: string; nodeColor: string } {
  const a = action.toLowerCase();
  if (a.includes('pickup')) {
    return { label: 'Pickup', badgeClass: 'bg-primary-container text-on-primary-container border-primary/30', nodeColor: '#12499C' };
  }
  if (a.includes('cold')) {
    return { label: 'Cold Store', badgeClass: 'bg-primary text-white border-primary', nodeColor: '#0E7490' };
  }
  if (a.includes('secondary')) {
    return { label: 'Secondary Buyer', badgeClass: 'bg-warning-container text-on-warning-container border-warning', nodeColor: '#D97706' };
  }
  if (a.includes('deliver') || a.includes('mandi')) {
    return { label: 'Deliver Mandi', badgeClass: 'bg-safe-container text-on-safe-container border-safe/40', nodeColor: '#14663A' };
  }
  return { label: action.replace(/_/g, ' '), badgeClass: 'bg-surface-mid text-ink-muted border-outline-soft', nodeColor: '#51606D' };
}

function TruckRoutePicture({
  plan,
  selectedTruck,
}: {
  plan: PlanData;
  selectedTruck: string;
}) {
  const [driverPhones, setDriverPhones] = useState<Record<string, string>>({});
  const [copiedTruck, setCopiedTruck] = useState<string | null>(null);
  const [tgStatus, setTgStatus] = useState<Record<string, string>>({});

  const sendTelegram = async (vCode: string) => {
    setTgStatus((prev) => ({ ...prev, [vCode]: 'Sending...' }));
    try {
      await api.dispatchTelegram(vCode);
      setTgStatus((prev) => ({ ...prev, [vCode]: 'Sent!' }));
      window.setTimeout(() => {
        setTgStatus((prev) => {
          const nxt = { ...prev };
          delete nxt[vCode];
          return nxt;
        });
      }, 2500);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed';
      setTgStatus((prev) => ({ ...prev, [vCode]: msg.includes('TELEGRAM_BOT_TOKEN') ? 'Set Token' : 'Error' }));
    }
  };
  const outcomeByBatch = useMemo(() => {
    const m = new Map<string, BatchOutcomeItem>();
    for (const o of plan.outcomes) m.set(o.batch_code, o);
    return m;
  }, [plan.outcomes]);

  const truckCodes = useMemo(() => {
    const all = Array.from(
      new Set([
        ...plan.vehicle_trip_loads.map((t) => t.vehicle_code),
        ...plan.stops.map((s) => s.vehicle_code),
      ])
    ).sort();
    return selectedTruck === 'ALL' ? all : all.filter((c) => c === selectedTruck);
  }, [plan.vehicle_trip_loads, plan.stops, selectedTruck]);

  if (truckCodes.length === 0) {
    return (
      <div className="rounded-xl border border-outline-soft bg-surface-lowest p-4 text-center text-xs text-ink-muted">
        No routes or stops recorded for {selectedTruck}.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {truckCodes.map((vCode) => {
        const trips = plan.vehicle_trip_loads
          .filter((t) => t.vehicle_code === vCode)
          .sort((a, b) => a.trip_index - b.trip_index);
        const vStops = plan.stops
          .filter((s) => s.vehicle_code === vCode)
          .sort((a, b) => a.trip_index - b.trip_index || a.stop_seq - b.stop_seq);
        const vOutcomes = plan.outcomes.filter((o) => o.vehicle_code === vCode);

        const tripIndices = Array.from(
          new Set([...trips.map((t) => t.trip_index), ...vStops.map((s) => s.trip_index)])
        ).sort((a, b) => a - b);

        const vName = trips[0]?.vehicle_name || vStops[0]?.vehicle_name || vCode;
        const vType = trips[0]?.vehicle_type === 'refrigerated' ? 'Refrigerated (Reefer)' : 'Open / Ambient';
        const totalDist = trips.reduce((acc, t) => acc + t.distance_km, 0);
        const totalLoad = trips.reduce((acc, t) => acc + t.load_kg, 0);
        const totalLoss = vOutcomes.reduce((acc, o) => acc + o.loss_inr, 0);
        const driverPhone = driverPhones[vCode] ?? getDriverPhone(vCode);

        return (
          <div key={vCode} className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
            {/* Truck Summary Header */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-outline-soft/70 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-container text-primary">
                  <Truck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-headline text-base font-bold text-ink">
                    {vCode} · {vName}
                  </h3>
                  <p className="text-xs text-ink-muted">
                    {vType} · {tripIndices.length} trip(s) · {vStops.length} stops · {totalDist.toFixed(1)} km · {totalLoad.toFixed(0)} kg total · Expected loss {fmtINR(totalLoss)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                <input
                  type="tel"
                  value={driverPhone}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDriverPhones((prev) => ({ ...prev, [vCode]: val }));
                    try {
                      localStorage.setItem(`freshroute_driver_phone_${vCode}`, val);
                    } catch {
                      // ignore
                    }
                  }}
                  title="Driver WhatsApp phone (with country code, e.g. 919826011001)"
                  aria-label={`${vCode} driver phone`}
                  className="h-7 w-28 rounded-lg border border-outline-soft bg-surface-low px-2 font-mono text-[11px] font-semibold text-ink focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void sendTelegram(vCode)}
                  title="Send route & PDF directly to driver's Telegram"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0088cc] px-2.5 py-1 text-xs font-extrabold text-white hover:opacity-95"
                >
                  <Send className="h-3.5 w-3.5" />
                  {tgStatus[vCode] || 'Telegram'}
                </button>
                <a
                  href={buildDriverSmsUrl(plan, vCode, driverPhone)}
                  className="inline-flex items-center gap-1 rounded-lg border border-outline-soft bg-surface-low px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-mid"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-primary" />
                  SMS
                </a>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(buildDriverDispatchMessage(plan, vCode));
                    setCopiedTruck(vCode);
                    window.setTimeout(() => setCopiedTruck(null), 2000);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-outline-soft bg-surface-low px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-mid"
                >
                  {copiedTruck === vCode ? <Check className="h-3.5 w-3.5 text-safe" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedTruck === vCode ? 'Copied' : 'Copy'}
                </button>
                <a
                  href={getDriverViewUrl(vCode)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary-container/40 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary-container"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Driver View
                </a>
                <a
                  href={`/api/plan/driver-pdf?vehicle_code=${encodeURIComponent(vCode)}`}
                  download={`FreshRoute_${vCode}_Trip_Sheet.pdf`}
                  className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-extrabold text-on-primary hover:opacity-95"
                >
                  <Download className="h-3.5 w-3.5" />
                  PDF
                </a>
                {vOutcomes.map((o) => (
                  <span
                    key={o.batch_code}
                    className="inline-flex items-center gap-1 rounded-full border border-outline-soft bg-surface-low px-2.5 py-0.5 text-ink"
                  >
                    <Package className="h-3 w-3 text-primary" />
                    {o.batch_code} {o.crop_name} ({o.weight_kg.toFixed(0)} kg → {o.destination_name.replace(', Indore', '')})
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              {/* Visual Route Map */}
              <div className="rounded-xl border border-outline-soft bg-surface-low p-3 xl:col-span-4">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-ink-muted">
                  <span className="inline-flex items-center gap-1 text-ink">
                    <MapPin className="h-3.5 w-3.5 text-primary" />
                    Route Map ({vCode})
                  </span>
                  <span>Indore Live Corridor</span>
                </div>
                <TruckRouteMap
                  vehicleCode={vCode}
                  stops={vStops}
                  tripIndices={tripIndices}
                  outcomeByBatch={outcomeByBatch}
                />
                <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-semibold text-ink-muted">
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#12499C]" /> Pickup</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#14663A]" /> Mandi</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#0E7490]" /> Cold Store</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" /> Secondary</span>
                </div>
              </div>

              {/* Step-by-step Visual Flow Cards per Trip */}
              <div className="space-y-3 xl:col-span-8">
                {tripIndices.map((tIdx) => {
                  const tripMeta = trips.find((t) => t.trip_index === tIdx);
                  const tStops = vStops.filter((s) => s.trip_index === tIdx);
                  return (
                    <div key={tIdx} className="rounded-xl border border-outline-soft bg-surface-low p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-headline font-bold text-ink">
                          Trip {tIdx + 1}
                          {tripMeta ? ` · ${fmtClock(tripMeta.depart_min)} → ${fmtClock(tripMeta.finish_min)}` : ''}
                        </span>
                        {tripMeta && (
                          <span className="tabular-nums font-semibold text-ink-muted">
                            Load {tripMeta.load_kg.toFixed(0)}/{tripMeta.capacity_kg.toFixed(0)} kg ({Math.round(tripMeta.utilization_pct)}%) · {tripMeta.distance_km.toFixed(1)} km · Goods: {tripMeta.batches.join(', ') || '—'}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-stretch gap-2">
                        {tStops.map((s: PlanStopItem, idx: number) => {
                          const nextStop = tStops[idx + 1];
                          const meta = actionMeta(s.action);
                          const outcome = s.batch_code ? outcomeByBatch.get(s.batch_code) : undefined;
                          return (
                            <React.Fragment key={s.id}>
                              <div className="min-w-[195px] flex-1 rounded-lg border border-outline-soft bg-surface-lowest p-2.5 text-[11px] shadow-xs">
                                <div className="flex items-center justify-between gap-1">
                                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${meta.badgeClass}`}>
                                    #{s.stop_seq} · {meta.label}
                                  </span>
                                  <span className="tabular-nums font-mono font-bold text-ink">
                                    {fmtClock(s.eta_min)}
                                  </span>
                                </div>

                                <div className="mt-1.5 font-bold text-ink">
                                  {s.location_name.replace(', Indore', '')}
                                </div>

                                {s.batch_code ? (
                                  <div className="mt-1 rounded bg-surface-low px-2 py-1 text-[10px]">
                                    <div className="font-bold text-primary">
                                      {s.batch_code} · {s.crop_name || outcome?.crop_name || 'Produce'}
                                      {outcome ? ` (${outcome.weight_kg.toFixed(0)} kg · ${fmtINR(outcome.gross_value_inr)})` : ''}
                                    </div>
                                    {outcome && (
                                      <div className="text-ink-muted">
                                        Deliver to: <strong className="text-ink">{outcome.destination_name.replace(', Indore', '')}</strong>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div className="mt-1 text-[10px] text-ink-muted">No batch cargo at this stop</div>
                                )}

                                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-ink-muted">
                                  <span>Load after: <strong className="text-ink">{s.load_after_kg.toFixed(0)} kg</strong></span>
                                  {s.predicted_remaining_pct != null && (
                                    <span>Life: <strong className="text-ink">{s.predicted_remaining_pct.toFixed(0)}%</strong></span>
                                  )}
                                  {s.loss_inr != null && s.loss_inr > 0 && (
                                    <span className="font-bold text-danger">Loss {fmtINR(s.loss_inr)}</span>
                                  )}
                                </div>

                                <div className="mt-1 border-t border-outline-soft/60 pt-1 text-[10px] text-ink-muted">
                                  Next: <strong className="text-ink">{nextStop ? nextStop.location_name.replace(', Indore', '') : 'Trip Complete'}</strong>
                                </div>
                              </div>

                              {nextStop && (
                                <div className="hidden items-center text-primary sm:flex">
                                  <ArrowRight className="h-4 w-4" />
                                </div>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const PlanView: React.FC<PlanViewProps> = ({ planView, crops, onApprovePlan, onRejectPlan }) => {
  const [showBaseline, setShowBaseline] = useState(false);
  const [showCropModal, setShowCropModal] = useState(false);
  const [selectedTruck, setSelectedTruck] = useState<string>('ALL');
  const [tgStatus, setTgStatus] = useState<Record<string, string>>({});

  const sendTelegram = async (vCode: string) => {
    setTgStatus((prev) => ({ ...prev, [vCode]: 'Sending...' }));
    try {
      await api.dispatchTelegram(vCode);
      setTgStatus((prev) => ({ ...prev, [vCode]: 'Sent!' }));
      window.setTimeout(() => {
        setTgStatus((prev) => {
          const nxt = { ...prev };
          delete nxt[vCode];
          return nxt;
        });
      }, 2500);
    } catch {
      setTgStatus((prev) => ({ ...prev, [vCode]: 'Error' }));
    }
  };

  if (!planView?.current) {
    return <div className="py-12 text-center text-ink-muted">Loading plan schedule...</div>;
  }

  const activePlan = showBaseline && planView.baseline ? planView.baseline : (planView.proposed || planView.current);
  const availableTrucks = Array.from(
    new Set([
      ...VEH_ORDER.filter((v) => activePlan.vehicle_trip_loads.some((t) => t.vehicle_code === v) || activePlan.stops.some((s) => s.vehicle_code === v)),
      ...activePlan.vehicle_trip_loads.map((t) => t.vehicle_code),
      ...activePlan.stops.map((s) => s.vehicle_code),
    ])
  ).sort();

  const filteredTrips = selectedTruck === 'ALL'
    ? activePlan.vehicle_trip_loads
    : activePlan.vehicle_trip_loads.filter((t) => t.vehicle_code === selectedTruck);
  const filteredOutcomes = selectedTruck === 'ALL'
    ? activePlan.outcomes
    : activePlan.outcomes.filter((o) => o.vehicle_code === selectedTruck);
  const filteredStops = selectedTruck === 'ALL'
    ? activePlan.stops
    : activePlan.stops.filter((s) => s.vehicle_code === selectedTruck);

  const loadData = [...filteredTrips]
    .sort((a, b) => a.depart_min - b.depart_min || a.vehicle_code.localeCompare(b.vehicle_code))
    .map((t) => ({
      label: `${t.vehicle_code} T${t.trip_index + 1}`,
      load: t.load_kg,
      cap: t.capacity_kg,
      pct: t.utilization_pct,
    }));

  return (
    <div className="space-y-4">
      {/* Header Toggle + Crop Parameters Info Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
        <div>
          <h2 className="font-headline text-xl font-bold text-ink">Delivery Timeline, Capacity &amp; Storage Assignments</h2>
          <p className="text-xs text-ink-muted">
            {planView.has_replanned
              ? `Disruption triggered re-planning: comparing Baseline v${planView.baseline?.version} vs Active v${planView.current.version}.`
              : 'Showing Baseline v1 plan. Trigger a problem on Control Tower to compare Before vs After.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCropModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-outline-soft bg-surface-low px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-mid"
          >
            <Info className="h-3.5 w-3.5 text-primary" />
            Crop Q10 Reference ({crops.length})
          </button>

          {planView.has_replanned && (
            <div className="flex rounded-lg border border-outline-soft bg-surface-low p-1">
              <button
                onClick={() => setShowBaseline(false)}
                className={`rounded-md px-3 py-1 text-xs font-bold ${!showBaseline ? 'bg-safe text-on-safe' : 'text-ink-muted'}`}
              >
                After Re-plan (v{planView.current.version})
              </button>
              <button
                onClick={() => setShowBaseline(true)}
                className={`rounded-md px-3 py-1 text-xs font-bold ${showBaseline ? 'bg-warning text-on-warning' : 'text-ink-muted'}`}
              >
                Before (v{planView.baseline?.version})
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Truck Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-outline-soft bg-surface-lowest px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
            <Truck className="h-4 w-4 text-primary" />
            Filter by Truck:
          </span>
          <button
            type="button"
            onClick={() => setSelectedTruck('ALL')}
            className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
              selectedTruck === 'ALL'
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline-soft bg-surface-low text-ink-muted hover:text-ink'
            }`}
          >
            All Trucks ({availableTrucks.length})
          </button>
          {availableTrucks.map((vCode) => (
            <button
              key={vCode}
              type="button"
              onClick={() => setSelectedTruck(vCode)}
              className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                selectedTruck === vCode
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-soft bg-surface-low text-ink-muted hover:text-ink'
              }`}
            >
              {vCode}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-ink-muted">
            Showing {filteredTrips.length} trip(s) · {filteredStops.length} stop(s) · {filteredOutcomes.length} batch(es)
          </span>
          {selectedTruck !== 'ALL' && (
            <>
              <button
                type="button"
                onClick={() => void sendTelegram(selectedTruck)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0088cc] px-2.5 py-1 text-xs font-extrabold text-white hover:opacity-95"
              >
                <Send className="h-3.5 w-3.5" />
                {tgStatus[selectedTruck] || `Telegram ${selectedTruck}`}
              </button>
              <a
                href={buildDriverSmsUrl(activePlan, selectedTruck, getDriverPhone(selectedTruck))}
                className="inline-flex items-center gap-1 rounded-lg border border-outline-soft bg-surface-low px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-mid"
              >
                <MessageSquare className="h-3.5 w-3.5 text-primary" />
                SMS
              </a>
              <a
                href={getDriverViewUrl(selectedTruck)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary-container/40 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary-container"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Driver View
              </a>
            </>
          )}
          <a
            href={`/api/plan/driver-pdf${selectedTruck !== 'ALL' ? `?vehicle_code=${encodeURIComponent(selectedTruck)}` : ''}`}
            download={
              selectedTruck !== 'ALL'
                ? `FreshRoute_${selectedTruck}_Trip_Sheet.pdf`
                : 'FreshRoute_All_Trucks_Trip_Sheet.pdf'
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1 text-xs font-extrabold text-on-primary hover:opacity-95"
          >
            <Download className="h-3.5 w-3.5" />
            Download Driver PDF
          </a>
        </div>
      </div>

      {/* Visual Complete Route Picture (shown only for the selected truck) */}
      {selectedTruck !== 'ALL' && (
        <TruckRoutePicture plan={activePlan} selectedTruck={selectedTruck} />
      )}

      {/* Timelines */}
      {planView.proposed && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-warning bg-warning-container px-4 py-2.5 text-xs">
            <span className="font-bold text-on-warning-container">
              Proposed Plan v{planView.proposed.version} is awaiting your approval (Active: v{planView.current.version}).
            </span>
            <div className="flex gap-2">
              {onApprovePlan && (
                <button onClick={onApprovePlan} className="rounded-md bg-safe px-3 py-1 font-extrabold text-on-safe hover:opacity-95">
                  Approve &amp; Apply
                </button>
              )}
              {onRejectPlan && (
                <button onClick={onRejectPlan} className="rounded-md border border-danger bg-surface-lowest px-3 py-1 font-bold text-danger hover:bg-danger-container">
                  Reject
                </button>
              )}
            </div>
          </div>
          <TimelineBlock plan={planView.proposed} title={`Proposed Schedule — Awaiting Approval (v${planView.proposed.version})`} selectedTruck={selectedTruck} />
        </div>
      )}
      <TimelineBlock
        plan={planView.current}
        title={planView.has_replanned ? `Active Schedule — Applied (v${planView.current.version})` : 'Vehicle Trip Schedule (v1)'}
        selectedTruck={selectedTruck}
      />
      {planView.has_replanned && planView.baseline && (
        <TimelineBlock plan={planView.baseline} title={`Baseline Schedule — Before Disruption (v${planView.baseline.version})`} selectedTruck={selectedTruck} />
      )}

      {/* Load vs Capacity + Storage & Rescue Assignments */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm xl:col-span-7">
          <h3 className="mb-2 font-headline text-base font-bold text-ink">Trip Load vs Capacity (kg)</h3>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={loadData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#D4E5F4" />
                <XAxis dataKey="label" stroke="#51606D" fontSize={11} />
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
                <Bar dataKey="cap" fill="#D4E5F4" name="Truck Capacity (kg)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="load" fill="#12499C" name="Loaded Produce (kg)" radius={[4, 4, 0, 0]}>
                  {loadData.map((d, i) => (
                    <Cell key={i} fill={d.pct > 100 ? '#B3261E' : d.pct > 85 ? '#14663A' : '#12499C'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm xl:col-span-5">
          <h3 className="mb-3 font-headline text-base font-bold text-ink">Cold Store &amp; Rescue Assignments</h3>
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-primary/30 bg-primary-container/30 p-3">
              <div className="flex justify-between font-bold text-primary">
                <span>Rau Cold Store (3.5°C)</span>
                <span className="tabular-nums">
                  {activePlan.cold_store_used_kg.toFixed(0)} / {activePlan.cold_store_capacity_kg.toFixed(0)} kg
                </span>
              </div>
              <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-surface-lowest">
                <div
                  className="h-full bg-primary"
                  style={{
                    width: `${Math.min(100, (activePlan.cold_store_used_kg / Math.max(1, activePlan.cold_store_capacity_kg)) * 100)}%`,
                  }}
                />
              </div>
              <div className="mt-2 text-ink">
                Stored: {activePlan.cold_store_batches.length > 0 ? activePlan.cold_store_batches.join(', ') : 'None (protected chilling limits / ethylene)'}
              </div>
            </div>

            <div className="rounded-lg border border-warning bg-warning-container p-3">
              <div className="font-bold text-on-warning-container">Secondary Buyer Rescues</div>
              <div className="mt-1 text-on-warning-container">
                {activePlan.secondary_rescued_batches.length > 0
                  ? activePlan.secondary_rescued_batches.join(', ')
                  : 'None required — all batches reached Mandi or cold store safely.'}
              </div>
            </div>

            <div className="rounded-lg border border-safe/30 bg-safe-container p-3">
              <div className="font-bold text-safe">Deferred to Later Trip (Main Market)</div>
              <div className="mt-1 text-on-safe-container">
                {activePlan.later_trip_batches.length > 0
                  ? activePlan.later_trip_batches.join(', ')
                  : 'None'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Decision Rupees Saved */}
      <div className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-headline text-base font-bold text-ink">
            Rupees Saved per Decision (With vs Without, Same Route Timing)
          </h3>
          <span className="text-[11px] font-semibold text-ink-muted">
            Positive = saved ₹ · Negative (red) = decision lost ₹ vs counterfactual
          </span>
        </div>
        <div className="max-h-[300px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-surface-low text-ink-muted">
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
            <tbody className="divide-y divide-outline-soft/60 text-ink">
              {filteredOutcomes.map((o) => {
                const saved = o.saved_inr ?? 0;
                const neg = saved < -0.5;
                const pos = saved > 0.5;
                return (
                  <tr key={o.batch_code} className={neg ? 'bg-danger-container/45' : 'hover:bg-surface-low'}>
                    <td className="px-2 py-2 font-mono font-extrabold text-ink">{o.batch_code}</td>
                    <td className="px-2 py-2 font-semibold">{o.crop_name}</td>
                    <td className="px-2 py-2">
                      {o.vehicle_code} → {o.destination_name.replace(', Indore', '')}
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right">{fmtINR(o.loss_inr)}</td>
                    <td className="tabular-nums px-2 py-2 text-right text-ink-muted">
                      {fmtINR(o.loss_without_decision_inr ?? o.loss_inr)}
                    </td>
                    <td
                      className={`tabular-nums px-2 py-2 text-right font-extrabold ${
                        neg ? 'text-danger' : pos ? 'text-safe' : 'text-ink-muted'
                      }`}
                    >
                      {pos ? `+${fmtINR(saved)}` : neg ? `-${fmtINR(Math.abs(saved))}` : '₹0'}
                    </td>
                    <td className="px-2 py-2 text-ink-muted">{o.baseline_comparison_label || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stop-by-Stop Manifest */}
      <div className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm">
        <h3 className="mb-3 font-headline text-base font-bold text-ink">Stop Manifest &amp; One-Sentence Explanations</h3>
        <div className="max-h-[340px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-surface-low text-ink-muted">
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
            <tbody className="divide-y divide-outline-soft/60 text-ink">
              {filteredStops.map((s) => (
                <tr key={s.id} className="hover:bg-surface-low">
                  <td className="tabular-nums px-2 py-2 text-ink-muted">{s.stop_seq}</td>
                  <td className="px-2 py-2 font-bold">{s.vehicle_code} T{s.trip_index + 1}</td>
                  <td className="px-2 py-2 capitalize">{s.action.replace('_', ' ')}</td>
                  <td className="px-2 py-2">{s.location_name}</td>
                  <td className="px-2 py-2 font-mono">{s.batch_code || '—'}</td>
                  <td className="tabular-nums px-2 py-2">{fmtClock(s.eta_min)}</td>
                  <td className="px-2 py-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        s.is_completed ? 'bg-safe-container text-on-safe-container' : 'bg-surface-mid text-ink-muted'
                      }`}
                    >
                      {s.is_completed ? 'FIXED' : 'PLANNED'}
                    </span>
                  </td>
                  <td className="max-w-md px-2 py-2 text-ink-muted">{s.decision_reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Crop Reference Modal (moved out of main Plan page to reduce clutter) */}
      {showCropModal && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-3xl rounded-2xl border border-outline-soft bg-surface-lowest p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="font-headline text-lg font-bold text-ink">
                  Crop Shelf-Life Parameters (Approximate Reference)
                </h3>
                <p className="text-xs text-ink-muted">Used by the 5-minute Q10 + chilling-limit physics engine</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCropModal(false)}
                className="rounded-lg p-1 text-ink-muted hover:bg-surface-low hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-low text-ink-muted">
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
                <tbody className="divide-y divide-outline-soft/60 text-ink">
                  {crops.map((c) => {
                    const flags = [
                      c.ethylene_producer ? 'Producer' : '',
                      c.ethylene_sensitive ? 'Sensitive' : '',
                    ].filter(Boolean);
                    return (
                      <tr key={c.code} className="hover:bg-surface-low">
                        <td className="px-2 py-2 font-bold text-ink">{c.name}</td>
                        <td className="tabular-nums px-2 py-2">{c.l_ref_hours} h</td>
                        <td className="tabular-nums px-2 py-2">{c.q10}</td>
                        <td className="tabular-nums px-2 py-2">{c.chilling_limit_c}°C</td>
                        <td className="px-2 py-2">{flags.length ? flags.join(' · ') : 'Neutral'}</td>
                        <td className="tabular-nums px-2 py-2 font-semibold">₹{c.price_per_kg_inr}</td>
                        <td className="px-2 py-2 text-ink-muted">{c.source}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
