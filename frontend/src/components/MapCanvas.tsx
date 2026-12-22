import React, { useMemo, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, Circle } from 'react-leaflet';
import type { LocationItem, PlanStopItem, VehicleItem } from '../types';
import { fmtClock } from '../api';
import { GoogleMapCanvas } from './GoogleMapCanvas';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
const GOOGLE_MAPS_MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || 'DEMO_MAP_ID';

interface MapCanvasProps {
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

function makeLocationIcon(loc: LocationItem, coldRoomFailed: boolean): L.DivIcon {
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

  return L.divIcon({
    className: 'freshroute-marker',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2px solid ${border};color:#fff;font-weight:800;font-size:${isMandi ? 14 : 11}px;display:flex;align-items:center;justify-content:center;box-shadow:0 0 12px rgba(0,0,0,0.65);">${glyph}</div>`,
  });
}

function makeVehicleIcon(v: VehicleItem): L.DivIcon {
  const color = VEH_COLORS[v.code] || '#38bdf8';
  const delayed = v.status === 'delayed' || v.delay_minutes > 0;
  const ring = delayed ? '#ef4444' : '#ffffff';
  const tempTxt = `${v.active_temp_c.toFixed(0)}°`;
  return L.divIcon({
    className: 'freshroute-marker',
    iconSize: [44, 28],
    iconAnchor: [22, 14],
    html: `<div style="padding:2px 6px;border-radius:6px;background:${color};border:2px solid ${ring};color:#020617;font-weight:800;font-size:11px;white-space:nowrap;box-shadow:0 2px 10px rgba(0,0,0,0.75);text-align:center;">${v.code.replace('TRK-', 'T')} ${tempTxt}${delayed ? '!' : ''}</div>`,
  });
}

const LeafletMapCanvas: React.FC<MapCanvasProps> = ({
  locations,
  vehicles,
  stops,
  coldRoomFailed,
}) => {
  const [showTiles, setShowTiles] = useState(true); // Live OpenStreetMap tiles fallback until Google Maps key is set

  const routesByVehicle = useMemo(() => {
    const grouped: Record<string, Array<[number, number]>> = {};
    const sorted = [...stops].sort((a, b) => a.stop_seq - b.stop_seq);
    const mandi = locations.find((l) => l.location_type === 'main_market');
    for (const s of sorted) {
      if (!grouped[s.vehicle_code]) {
        grouped[s.vehicle_code] = mandi ? [[mandi.lat, mandi.lon]] : [];
      }
      grouped[s.vehicle_code].push([s.lat, s.lon]);
    }
    return grouped;
  }, [stops, locations]);

  const mandi = locations.find((l) => l.location_type === 'main_market');
  const center: [number, number] = [22.76, 75.79];

  // Offline ring-road reference circles centered at Choithram Mandi
  const gridRings = [10000, 20000, 30000, 40000];

  return (
    <div className="relative h-[370px] w-full overflow-hidden rounded-xl border border-outline-soft bg-surface-low shadow-sm">
      {/* Map Header Overlay */}
      <div className="pointer-events-none absolute left-3 top-3 z-[500] flex items-center gap-2 rounded-lg border border-outline-soft bg-surface-lowest/95 px-3 py-1.5 text-xs font-bold text-ink shadow-sm backdrop-blur">
        <span className="h-2 w-2 rounded-full bg-warning" />
        <span>Indore Corridor · Add VITE_GOOGLE_MAPS_API_KEY for Google Maps</span>
      </div>
      <button
        onClick={() => setShowTiles((t) => !t)}
        className="absolute right-3 top-3 z-[500] rounded-lg border border-outline-soft bg-surface-lowest/95 px-2.5 py-1 text-xs font-bold text-ink shadow-sm hover:bg-surface-low"
      >
        {showTiles ? 'Hide Tiles' : 'Show Map Tiles'}
      </button>

      {/* Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-[500] flex flex-wrap gap-3 rounded-lg border border-outline-soft bg-surface-lowest/95 px-3 py-1.5 text-[11px] font-bold text-ink shadow-sm">
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-safe" /> Mandi (M)</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-primary" /> Cold Store (C)</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-warning" /> Buyer (B)</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-outline" /> Farm (F)</span>
      </div>

      <MapContainer
        center={center}
        zoom={10}
        scrollWheelZoom={true}
        className="h-full w-full"
        attributionControl={false}
      >
        {showTiles && (
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            opacity={0.75}
          />
        )}

        {/* Offline coordinate distance rings around Choithram Mandi */}
        {mandi &&
          gridRings.map((r) => (
            <Circle
              key={r}
              center={[mandi.lat, mandi.lon]}
              radius={r}
              pathOptions={{
                color: '#334155',
                weight: 1,
                dashArray: '4 6',
                fillOpacity: 0.0,
              }}
            />
          ))}

        {/* Route Polylines */}
        {Object.entries(routesByVehicle).map(([code, coords]) => (
          <Polyline
            key={code}
            positions={coords}
            pathOptions={{
              color: VEH_COLORS[code] || '#38bdf8',
              weight: 3,
              opacity: 0.72,
              dashArray: code.includes('3') || code.includes('4') ? '6 6' : undefined,
            }}
          />
        ))}

        {/* Location Markers */}
        {locations.map((loc) => (
          <Marker
            key={loc.code}
            position={[loc.lat, loc.lon]}
            icon={makeLocationIcon(loc, coldRoomFailed)}
          >
            <Tooltip direction="top" offset={[0, -14]} permanent={loc.location_type !== 'farm' || true}>
              <span className="text-[11px] font-bold text-slate-900">
                {loc.name.replace(' FPO Collection', '').replace(', Indore', '')}
              </span>
            </Tooltip>
            <Popup>
              <div className="min-w-[180px] text-xs text-slate-900">
                <div className="font-bold">{loc.name}</div>
                <div className="mt-1 capitalize text-slate-600">Type: {loc.location_type.replace('_', ' ')}</div>
                {loc.location_type === 'cold_store' && (
                  <div className="mt-1 font-semibold">
                    Cap: {loc.cold_capacity_kg} kg · Temp: {loc.cold_temp_c?.toFixed(1)}°C
                    {coldRoomFailed ? ' (FAILED!)' : ''}
                  </div>
                )}
                {loc.location_type === 'secondary_buyer' && (
                  <div className="mt-1 font-semibold">
                    Price: {Math.round(loc.price_multiplier * 100)}% of Mandi
                  </div>
                )}
                <div className="mt-1 text-slate-600">{loc.notes}</div>
              </div>
            </Popup>
          </Marker>
        ))}

        {/* Live Moving Vehicle Markers */}
        {vehicles.map((v) => {
          const nextStop = stops.find((s) => s.vehicle_code === v.code && !s.is_completed);
          return (
            <Marker
              key={v.code}
              position={[v.current_lat, v.current_lon]}
              icon={makeVehicleIcon(v)}
              zIndexOffset={1000}
            >
              <Popup>
                <div className="min-w-[200px] text-xs text-slate-900">
                  <div className="font-bold">{v.name}</div>
                  <div>Type: {v.vehicle_type} · Cap: {v.capacity_kg} kg</div>
                  <div>Cargo Temp: {v.active_temp_c.toFixed(1)}°C</div>
                  <div>Status: <span className="font-bold uppercase">{v.status}</span>{v.delay_minutes > 0 ? ` (+${v.delay_minutes}m delay)` : ''}</div>
                  {nextStop && (
                    <div className="mt-1 border-t border-slate-200 pt-1">
                      Next: {nextStop.action.replace('_', ' ')} @ {nextStop.location_name} (ETA {fmtClock(nextStop.eta_min)})
                    </div>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
};

export const MapCanvas: React.FC<MapCanvasProps> = (props) => {
  if (GOOGLE_MAPS_API_KEY.trim()) {
    return (
      <GoogleMapCanvas
        apiKey={GOOGLE_MAPS_API_KEY.trim()}
        mapId={GOOGLE_MAPS_MAP_ID}
        {...props}
      />
    );
  }
  return <LeafletMapCanvas {...props} />;
};
