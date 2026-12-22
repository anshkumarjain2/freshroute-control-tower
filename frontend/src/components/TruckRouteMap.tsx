import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap as useLeafletMap } from 'react-leaflet';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  useMap as useGoogleMap,
} from '@vis.gl/react-google-maps';
import type { BatchOutcomeItem, PlanStopItem } from '../types';
import { fmtClock, fmtINR } from '../api';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
const GOOGLE_MAPS_MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || 'DEMO_MAP_ID';

const TRIP_COLORS = ['#12499C', '#14663A', '#F2A900', '#B3261E'];

function stopColor(action: string): string {
  const a = action.toLowerCase();
  if (a.includes('pickup')) return '#12499C';
  if (a.includes('cold')) return '#0E7490';
  if (a.includes('secondary')) return '#D97706';
  if (a.includes('deliver') || a.includes('mandi')) return '#14663A';
  return '#51606D';
}

function stopLabel(action: string): string {
  const a = action.toLowerCase();
  if (a.includes('pickup')) return 'Pickup';
  if (a.includes('cold')) return 'Cold Store';
  if (a.includes('secondary')) return 'Secondary Buyer';
  if (a.includes('deliver') || a.includes('mandi')) return 'Deliver Mandi';
  return action.replace(/_/g, ' ');
}

interface TruckRouteMapProps {
  vehicleCode: string;
  stops: PlanStopItem[];
  tripIndices: number[];
  outcomeByBatch: Map<string, BatchOutcomeItem>;
}

/* ---------------- Google Maps Implementation ---------------- */

const GoogleTripPolylines: React.FC<{
  stops: PlanStopItem[];
  tripIndices: number[];
}> = ({ stops, tripIndices }) => {
  const map = useGoogleMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  const serializedKey = useMemo(
    () =>
      tripIndices
        .map((tIdx) => {
          const pts = stops
            .filter((s) => s.trip_index === tIdx)
            .map((s) => `${s.lat.toFixed(4)},${s.lon.toFixed(4)}`);
          return `${tIdx}:${pts.join('|')}`;
        })
        .join(';'),
    [stops, tripIndices]
  );

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;

    for (const pl of polylinesRef.current) pl.setMap(null);
    polylinesRef.current = [];

    const bounds = new google.maps.LatLngBounds();
    let hasPoint = false;

    for (const tIdx of tripIndices) {
      const tStops = stops.filter((s) => s.trip_index === tIdx);
      const path = tStops.map((s) => ({ lat: s.lat, lng: s.lon }));
      for (const p of path) {
        bounds.extend(p);
        hasPoint = true;
      }
      if (path.length < 2) continue;

      const color = TRIP_COLORS[tIdx % TRIP_COLORS.length];
      const dashed = tIdx > 0;
      const pl = new google.maps.Polyline({
        path,
        geodesic: true,
        strokeColor: color,
        strokeOpacity: dashed ? 0.65 : 0.9,
        strokeWeight: dashed ? 3 : 4,
        icons: [
          {
            icon: {
              path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
              scale: 3,
              strokeColor: color,
              fillColor: color,
              fillOpacity: 1,
            },
            offset: '50%',
            repeat: '80px',
          },
          ...(dashed
            ? [
                {
                  icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, scale: 3 },
                  offset: '0',
                  repeat: '14px',
                },
              ]
            : []),
        ],
      });
      pl.setMap(map);
      polylinesRef.current.push(pl);
    }

    if (hasPoint) {
      map.fitBounds(bounds, 40);
    }

    return () => {
      for (const pl of polylinesRef.current) pl.setMap(null);
      polylinesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, serializedKey]);

  return null;
};

const GoogleTruckRouteMap: React.FC<TruckRouteMapProps & { apiKey: string; mapId: string }> = ({
  stops,
  tripIndices,
  outcomeByBatch,
  apiKey,
  mapId,
}) => {
  const [selectedStop, setSelectedStop] = useState<PlanStopItem | null>(null);
  const center = stops[0] ? { lat: stops[0].lat, lng: stops[0].lon } : { lat: 22.76, lng: 75.79 };

  return (
    <div className="h-[240px] w-full overflow-hidden rounded-lg border border-outline-soft bg-surface-lowest">
      <APIProvider apiKey={apiKey} language="en" region="IN">
        <GoogleMap
          defaultCenter={center}
          defaultZoom={11}
          mapId={mapId}
          internalUsageAttributionIds={['gmp_git_agentskills_v1']}
          gestureHandling="cooperative"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          style={{ width: '100%', height: '100%' }}
        >
          <GoogleTripPolylines stops={stops} tripIndices={tripIndices} />

          {stops.map((s) => {
            const bg = stopColor(s.action);
            return (
              <AdvancedMarker
                key={s.id}
                position={{ lat: s.lat, lng: s.lon }}
                onClick={() => setSelectedStop(s)}
                title={`#${s.stop_seq} ${s.location_name}`}
              >
                <div
                  style={{
                    background: bg,
                    color: '#fff',
                    width: 24,
                    height: 24,
                    borderRadius: 9999,
                    border: '2px solid #fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 10,
                    fontWeight: 800,
                    boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
                  }}
                >
                  {s.stop_seq}
                </div>
              </AdvancedMarker>
            );
          })}

          {selectedStop && (
            <InfoWindow
              position={{ lat: selectedStop.lat, lng: selectedStop.lon }}
              onCloseClick={() => setSelectedStop(null)}
            >
              <div className="min-w-[170px] space-y-1 text-xs text-slate-900">
                <div className="font-bold">
                  #{selectedStop.stop_seq} · {stopLabel(selectedStop.action)}
                </div>
                <div>{selectedStop.location_name.replace(', Indore', '')}</div>
                <div className="text-[11px] text-slate-600">
                  ETA: {fmtClock(selectedStop.eta_min)} · Load: {selectedStop.load_after_kg.toFixed(0)} kg
                </div>
                {selectedStop.batch_code && (
                  <div className="text-[11px] font-semibold text-blue-700">
                    {selectedStop.batch_code} · {selectedStop.crop_name || outcomeByBatch.get(selectedStop.batch_code)?.crop_name}
                    {outcomeByBatch.get(selectedStop.batch_code)
                      ? ` (${fmtINR(outcomeByBatch.get(selectedStop.batch_code)!.gross_value_inr)})`
                      : ''}
                  </div>
                )}
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </APIProvider>
    </div>
  );
};

/* ---------------- Leaflet Fallback Implementation ---------------- */

const FitLeafletBounds: React.FC<{ stops: PlanStopItem[] }> = ({ stops }) => {
  const map = useLeafletMap();
  const key = stops.map((s) => `${s.lat.toFixed(4)},${s.lon.toFixed(4)}`).join('|');

  useEffect(() => {
    if (!stops.length) return;
    const bounds = L.latLngBounds(stops.map((s) => [s.lat, s.lon] as [number, number]));
    map.fitBounds(bounds, { padding: [28, 28], maxZoom: 13 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);

  return null;
};

function makeStopIcon(seq: number, action: string): L.DivIcon {
  const bg = stopColor(action);
  return L.divIcon({
    className: '',
    html: `<div style="background:${bg};color:#fff;width:24px;height:24px;border-radius:9999px;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:10px;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${seq}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

const LeafletTruckRouteMap: React.FC<TruckRouteMapProps> = ({
  stops,
  tripIndices,
  outcomeByBatch,
}) => {
  const center: [number, number] = stops[0] ? [stops[0].lat, stops[0].lon] : [22.76, 75.79];

  return (
    <div className="h-[240px] w-full overflow-hidden rounded-lg border border-outline-soft bg-surface-lowest">
      <MapContainer center={center} zoom={11} scrollWheelZoom={false} className="h-full w-full">
        <TileLayer
          attribution="&copy; OpenStreetMap"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitLeafletBounds stops={stops} />

        {tripIndices.map((tIdx) => {
          const tStops = stops.filter((s) => s.trip_index === tIdx);
          if (tStops.length < 2) return null;
          const positions = tStops.map((s) => [s.lat, s.lon] as [number, number]);
          return (
            <Polyline
              key={tIdx}
              positions={positions}
              pathOptions={{
                color: TRIP_COLORS[tIdx % TRIP_COLORS.length],
                weight: tIdx > 0 ? 3 : 4,
                opacity: tIdx > 0 ? 0.7 : 0.9,
                dashArray: tIdx > 0 ? '6 6' : undefined,
              }}
            />
          );
        })}

        {stops.map((s, idx) => {
          const outcome = s.batch_code ? outcomeByBatch.get(s.batch_code) : undefined;
          const sameTripNext = stops.find(
            (n, nIdx) => nIdx > idx && n.trip_index === s.trip_index
          );
          return (
            <Marker key={s.id} position={[s.lat, s.lon]} icon={makeStopIcon(s.stop_seq, s.action)}>
              <Tooltip direction="top" offset={[0, -10]}>
                <span className="text-[11px] font-bold">
                  #{s.stop_seq} {s.location_name.replace(', Indore', '')} ({fmtClock(s.eta_min)})
                </span>
              </Tooltip>
              <Popup>
                <div className="min-w-[175px] space-y-1 text-xs">
                  <div className="font-bold">
                    #{s.stop_seq} · {stopLabel(s.action)}
                  </div>
                  <div>{s.location_name.replace(', Indore', '')}</div>
                  {s.batch_code && (
                    <div className="font-semibold text-primary">
                      {s.batch_code} · {s.crop_name || outcome?.crop_name}
                      {outcome ? ` (${outcome.weight_kg.toFixed(0)} kg · ${fmtINR(outcome.gross_value_inr)})` : ''}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-600">
                    ETA {fmtClock(s.eta_min)} · Load after: {s.load_after_kg.toFixed(0)} kg
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Next: <strong>{sameTripNext ? sameTripNext.location_name.replace(', Indore', '') : 'Trip Complete'}</strong>
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
};

export const TruckRouteMap: React.FC<TruckRouteMapProps> = (props) => {
  if (!props.stops.length) {
    return <div className="py-10 text-center text-xs text-ink-muted">No stops plotted</div>;
  }
  if (GOOGLE_MAPS_API_KEY.trim()) {
    return (
      <GoogleTruckRouteMap
        {...props}
        apiKey={GOOGLE_MAPS_API_KEY.trim()}
        mapId={GOOGLE_MAPS_MAP_ID}
      />
    );
  }
  return <LeafletTruckRouteMap {...props} />;
};
