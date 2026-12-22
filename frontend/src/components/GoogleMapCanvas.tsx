import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map,
  useMap,
} from '@vis.gl/react-google-maps';
import type { LocationItem, PlanStopItem, VehicleItem } from '../types';
import { fmtClock } from '../api';

interface GoogleMapCanvasProps {
  apiKey: string;
  mapId?: string;
  locations: LocationItem[];
  vehicles: VehicleItem[];
  stops: PlanStopItem[];
  coldRoomFailed: boolean;
}

const VEH_COLORS: Record<string, string> = {
  'TRK-1': '#38bdf8',
  'TRK-2': '#a78bfa',
  'TRK-3': '#fbbf24',
  'TRK-4': '#fb7185',
};

/**
 * Draws optimized vehicle route polylines using the Google Maps JS Polyline API.
 * Stores Polyline instances in useRef and depends only on a serialized primitive key
 * to prevent runaway re-renders. Uses optimizer stop coordinates directly (zero extra
 * Routes API billing per tick).
 */
const RoutePolylines: React.FC<{
  routes: Array<{ code: string; path: Array<{ lat: number; lng: number }>; dashed: boolean }>;
}> = ({ routes }) => {
  const map = useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  const serializedKey = useMemo(
    () =>
      routes
        .map(
          (r) =>
            `${r.code}:${r.path.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|')}`
        )
        .join(';'),
    [routes]
  );

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;

    // Clear previous polylines
    for (const pl of polylinesRef.current) {
      pl.setMap(null);
    }
    polylinesRef.current = [];

    for (const route of routes) {
      if (route.path.length < 2) continue;
      const color = VEH_COLORS[route.code] || '#38bdf8';
      const pl = new google.maps.Polyline({
        path: route.path,
        geodesic: true,
        strokeColor: color,
        strokeOpacity: route.dashed ? 0.55 : 0.85,
        strokeWeight: route.dashed ? 3 : 4,
        icons: route.dashed
          ? [
              {
                icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, scale: 3 },
                offset: '0',
                repeat: '14px',
              },
            ]
          : undefined,
      });
      pl.setMap(map);
      polylinesRef.current.push(pl);
    }

    return () => {
      for (const pl of polylinesRef.current) {
        pl.setMap(null);
      }
      polylinesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, serializedKey]);

  return null;
};

export const GoogleMapCanvas: React.FC<GoogleMapCanvasProps> = ({
  apiKey,
  mapId,
  locations,
  vehicles,
  stops,
  coldRoomFailed,
}) => {
  const [selectedLoc, setSelectedLoc] = useState<LocationItem | null>(null);
  const [selectedVeh, setSelectedVeh] = useState<VehicleItem | null>(null);

  const routes = useMemo(() => {
    const grouped: Record<string, Array<{ lat: number; lng: number }>> = {};
    const sorted = [...stops].sort((a, b) => a.stop_seq - b.stop_seq);
    const mandi = locations.find((l) => l.location_type === 'main_market');
    for (const s of sorted) {
      if (!grouped[s.vehicle_code]) {
        grouped[s.vehicle_code] = mandi ? [{ lat: mandi.lat, lng: mandi.lon }] : [];
      }
      grouped[s.vehicle_code].push({ lat: s.lat, lng: s.lon });
    }
    return Object.entries(grouped).map(([code, path]) => ({
      code,
      path,
      dashed: code.includes('3') || code.includes('4'),
    }));
  }, [stops, locations]);

  const effectiveMapId = mapId && mapId.trim() ? mapId.trim() : 'DEMO_MAP_ID';

  return (
    <div className="relative h-[440px] w-full overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900 shadow-lg">
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-slate-700/90 bg-slate-950/90 px-3 py-1.5 text-xs font-semibold text-slate-200 backdrop-blur">
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        <span>Indore Live Corridor · Google Maps</span>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap gap-3 rounded-lg border border-slate-700/90 bg-slate-950/90 px-3 py-1.5 text-[11px] font-medium text-slate-300">
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" /> Mandi (M)</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-500" /> Cold Store (C)</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500" /> Buyer (B)</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-500" /> Farm (F)</span>
      </div>

      <APIProvider apiKey={apiKey} language="en" region="IN">
        <Map
          defaultCenter={{ lat: 22.76, lng: 75.79 }}
          defaultZoom={10}
          mapId={effectiveMapId}
          internalUsageAttributionIds={['gmp_git_agentskills_v1']}
          gestureHandling="greedy"
          disableDefaultUI={false}
          style={{ width: '100%', height: '100%' }}
        >
          <RoutePolylines routes={routes} />

          {/* Locations (AdvancedMarker — modern replacement for deprecated google.maps.Marker) */}
          {locations.map((loc) => {
            const isMandi = loc.location_type === 'main_market';
            const isCold = loc.location_type === 'cold_store';
            const isBuyer = loc.location_type === 'secondary_buyer';
            const bg = isMandi
              ? '#10b981'
              : isCold
                ? coldRoomFailed
                  ? '#ef4444'
                  : '#0ea5e9'
                : isBuyer
                  ? '#f59e0b'
                  : '#334155';
            const border = isMandi ? '#d1fae5' : isCold ? '#e0f2fe' : isBuyer ? '#fef3c7' : '#94a3b8';
            const glyph = isMandi ? 'M' : isCold ? 'C' : isBuyer ? 'B' : 'F';
            const size = isMandi ? 30 : 24;

            return (
              <AdvancedMarker
                key={loc.code}
                position={{ lat: loc.lat, lng: loc.lon }}
                title={loc.name}
                onClick={() => {
                  setSelectedVeh(null);
                  setSelectedLoc(loc);
                }}
              >
                <div
                  style={{
                    width: size,
                    height: size,
                    borderRadius: 9999,
                    background: bg,
                    border: `2px solid ${border}`,
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: isMandi ? 14 : 11,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 0 12px rgba(0,0,0,0.65)',
                    cursor: 'pointer',
                  }}
                >
                  {glyph}
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Live Vehicles */}
          {vehicles.map((v) => {
            const color = VEH_COLORS[v.code] || '#38bdf8';
            const delayed = v.status === 'delayed' || v.delay_minutes > 0;
            return (
              <AdvancedMarker
                key={v.code}
                position={{ lat: v.current_lat, lng: v.current_lon }}
                title={v.name}
                zIndex={1000}
                onClick={() => {
                  setSelectedLoc(null);
                  setSelectedVeh(v);
                }}
              >
                <div
                  style={{
                    padding: '2px 7px',
                    borderRadius: 6,
                    background: color,
                    border: `2px solid ${delayed ? '#ef4444' : '#ffffff'}`,
                    color: '#020617',
                    fontWeight: 800,
                    fontSize: 11,
                    whiteSpace: 'nowrap',
                    boxShadow: '0 2px 10px rgba(0,0,0,0.75)',
                    cursor: 'pointer',
                  }}
                >
                  {v.code.replace('TRK-', 'T')} {v.active_temp_c.toFixed(0)}°{delayed ? '!' : ''}
                </div>
              </AdvancedMarker>
            );
          })}

          {selectedLoc && (
            <InfoWindow
              position={{ lat: selectedLoc.lat, lng: selectedLoc.lon }}
              onCloseClick={() => setSelectedLoc(null)}
            >
              <div className="min-w-[180px] text-xs text-slate-900">
                <div className="font-bold">{selectedLoc.name}</div>
                <div className="mt-1 capitalize text-slate-600">
                  Type: {selectedLoc.location_type.replace('_', ' ')}
                </div>
                {selectedLoc.location_type === 'cold_store' && (
                  <div className="mt-1 font-semibold">
                    Cap: {selectedLoc.cold_capacity_kg} kg · Temp: {selectedLoc.cold_temp_c?.toFixed(1)}°C
                    {coldRoomFailed ? ' (FAILED!)' : ''}
                  </div>
                )}
                {selectedLoc.location_type === 'secondary_buyer' && (
                  <div className="mt-1 font-semibold">
                    Price: {Math.round(selectedLoc.price_multiplier * 100)}% of Mandi
                  </div>
                )}
                <div className="mt-1 text-slate-600">{selectedLoc.notes}</div>
              </div>
            </InfoWindow>
          )}

          {selectedVeh && (
            <InfoWindow
              position={{ lat: selectedVeh.current_lat, lng: selectedVeh.current_lon }}
              onCloseClick={() => setSelectedVeh(null)}
            >
              <div className="min-w-[200px] text-xs text-slate-900">
                <div className="font-bold">{selectedVeh.name}</div>
                <div>
                  Type: {selectedVeh.vehicle_type} · Cap: {selectedVeh.capacity_kg} kg
                </div>
                <div>Cargo Temp: {selectedVeh.active_temp_c.toFixed(1)}°C</div>
                <div>
                  Status: <span className="font-bold uppercase">{selectedVeh.status}</span>
                  {selectedVeh.delay_minutes > 0 ? ` (+${selectedVeh.delay_minutes}m delay)` : ''}
                </div>
                {(() => {
                  const nextStop = stops.find(
                    (s) => s.vehicle_code === selectedVeh.code && !s.is_completed
                  );
                  return nextStop ? (
                    <div className="mt-1 border-t border-slate-200 pt-1">
                      Next: {nextStop.action.replace('_', ' ')} @ {nextStop.location_name} (ETA{' '}
                      {fmtClock(nextStop.eta_min)})
                    </div>
                  ) : null;
                })()}
              </div>
            </InfoWindow>
          )}
        </Map>
      </APIProvider>
    </div>
  );
};
