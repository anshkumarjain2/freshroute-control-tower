import React, { useEffect, useState } from 'react';
import { ArrowLeft, Download, ExternalLink, MapPin, Navigation, RefreshCw, Truck } from 'lucide-react';
import { api, fmtClock } from '../api';
import type { PlanViewResponse } from '../types';
import { downloadDriverPdf } from '../utils/driverDispatch';

interface DriverViewProps {
  initialTruck: string;
  onExitDriverMode: () => void;
}

export const DriverView: React.FC<DriverViewProps> = ({ initialTruck, onExitDriverMode }) => {
  const [planView, setPlanView] = useState<PlanViewResponse | null>(null);
  const [truck, setTruck] = useState(initialTruck.toUpperCase() || 'TRK-1');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const pv = await api.getPlan();
      setPlanView(pv);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(id);
  }, []);

  const plan = planView?.current || null;
  const availableTrucks = plan
    ? Array.from(new Set(plan.stops.map((s) => s.vehicle_code))).sort()
    : ['TRK-1', 'TRK-2', 'TRK-3', 'TRK-4'];

  const stops = plan
    ? plan.stops
        .filter((s) => s.vehicle_code === truck)
        .sort((a, b) => a.trip_index - b.trip_index || a.stop_seq - b.stop_seq)
    : [];
  const trips = plan
    ? plan.vehicle_trip_loads
        .filter((t) => t.vehicle_code === truck)
        .sort((a, b) => a.trip_index - b.trip_index)
    : [];
  const outcomesByBatch = new Map((plan?.outcomes || []).map((o) => [o.batch_code, o]));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-[#0F172A] px-4 py-3 text-white shadow-sm">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Truck className="h-5 w-5 text-emerald-400" />
            <div>
              <h1 className="font-headline text-sm font-bold leading-none">
                FreshRoute Driver Route · {truck}
              </h1>
              <p className="mt-0.5 text-[11px] text-slate-300">
                {plan ? `Active Plan v${plan.version} · Auto-syncs every 10s` : 'Loading route...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void load()}
              title="Refresh route"
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onExitDriverMode}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Control Tower
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-3 p-4">
        {/* Truck Switcher + PDF */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
          <div className="flex flex-wrap gap-1.5">
            {availableTrucks.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setTruck(v)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  truck === v
                    ? 'bg-[#0F172A] text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {v}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={!plan}
            onClick={() => plan && void downloadDriverPdf(plan, truck)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            PDF
          </button>
        </div>

        {loading && !plan ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading driver schedule...</div>
        ) : stops.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            No stops assigned to {truck} in the active plan.
          </div>
        ) : (
          trips.map((tMeta) => {
            const tStops = stops.filter((s) => s.trip_index === tMeta.trip_index);
            return (
              <div key={tMeta.trip_index} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <span className="font-headline text-sm font-bold text-[#0F172A]">
                    Trip {tMeta.trip_index + 1} · {fmtClock(tMeta.depart_min)} → {fmtClock(tMeta.finish_min)}
                  </span>
                  <span className="tabular-nums text-xs font-semibold text-slate-500">
                    {tMeta.load_kg.toFixed(0)}/{tMeta.capacity_kg.toFixed(0)} kg · {tMeta.distance_km.toFixed(1)} km
                  </span>
                </div>

                <div className="space-y-2">
                  {tStops.map((s, idx) => {
                    const o = s.batch_code ? outcomesByBatch.get(s.batch_code) : undefined;
                    const next = tStops[idx + 1];
                    const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;
                    return (
                      <div key={s.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded bg-[#1E3A8A] px-2 py-0.5 text-[10px] font-extrabold uppercase text-white">
                            #{s.stop_seq} · {s.action.replace(/_/g, ' ')}
                          </span>
                          <span className="tabular-nums font-mono text-xs font-bold text-slate-900">
                            ETA {fmtClock(s.eta_min)}
                          </span>
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                            <MapPin className="h-4 w-4 shrink-0 text-[#1E3A8A]" />
                            <span>{s.location_name.replace(', Indore', '')}</span>
                          </div>
                          <a
                            href={navUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            <Navigation className="h-3 w-3" />
                            Navigate
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>

                        {s.batch_code && (
                          <div className="mt-1.5 rounded bg-white px-2.5 py-1.5 text-xs">
                            <span className="font-bold text-[#1E3A8A]">
                              {s.batch_code} · {s.crop_name || o?.crop_name}
                              {o ? ` (${o.weight_kg.toFixed(0)} kg)` : ''}
                            </span>
                            {o && (
                              <span className="ml-2 text-slate-600">
                                → Deliver to <strong>{o.destination_name.replace(', Indore', '')}</strong>
                              </span>
                            )}
                          </div>
                        )}

                        <div className="mt-1.5 text-[11px] text-slate-500">
                          Next: <strong className="text-slate-800">{next ? next.location_name.replace(', Indore', '') : 'Trip Complete'}</strong>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </main>
    </div>
  );
};
