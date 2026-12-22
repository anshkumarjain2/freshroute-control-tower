import React from 'react';
import type { LocationItem, PlanStopItem, VehicleItem } from '../types';
import { fmtClock } from '../api';

interface LivingWorldMapProps {
  locations: LocationItem[];
  vehicles: VehicleItem[];
  stops: PlanStopItem[];
  coldRoomFailed: boolean;
  coldRoomTempC: number;
  coldUsedKg: number;
  coldCapacityKg: number;
  simTimeMin: number;
  onInspect: (title: string, subtitle: string, body: string) => void;
}

const NODE_COORDS: Record<string, { x: number; y: number }> = {
  farm_depalpur: { x: 112, y: 122 },
  farm_hatod: { x: 256, y: 174 },
  farm_sanwer: { x: 386, y: 108 },
  farm_dewas: { x: 744, y: 118 },
  farm_betma: { x: 122, y: 274 },
  farm_mhow: { x: 268, y: 312 },
  buyer_pithampur: { x: 128, y: 344 },
  cold_rau: { x: 384, y: 294 },
  mandi_choithram: { x: 492, y: 250 },
  buyer_vijaynagar: { x: 656, y: 206 },
};

const FIELD_PLOTS = [
  { x: 52, y: 22, rot: -12 },
  { x: 148, y: 18, rot: 8 },
  { x: 238, y: 34, rot: -6 },
  { x: 344, y: 16, rot: 14 },
  { x: 486, y: 14, rot: -10 },
  { x: 652, y: 26, rot: 11 },
  { x: 760, y: 22, rot: -8 },
  { x: 36, y: 162, rot: 10 },
  { x: 178, y: 82, rot: -14 },
  { x: 460, y: 92, rot: 7 },
  { x: 540, y: 42, rot: -15 },
  { x: 758, y: 188, rot: 9 },
  { x: 778, y: 274, rot: -12 },
  { x: 642, y: 308, rot: 14 },
  { x: 432, y: 332, rot: -7 },
  { x: 330, y: 220, rot: 12 },
  { x: 32, y: 294, rot: -9 },
  { x: 548, y: 318, rot: 6 },
];

const FARM_NODES = [
  { code: 'farm_depalpur', label: 'Depalpur', x: 112, y: 122 },
  { code: 'farm_hatod', label: 'Hatod', x: 256, y: 174 },
  { code: 'farm_sanwer', label: 'Sanwer', x: 386, y: 108 },
  { code: 'farm_dewas', label: 'Dewas', x: 744, y: 118 },
  { code: 'farm_betma', label: 'Betma', x: 122, y: 274 },
  { code: 'farm_mhow', label: 'Mhow', x: 268, y: 312 },
];

export const LivingWorldMap: React.FC<LivingWorldMapProps> = ({
  locations,
  vehicles,
  stops,
  coldRoomFailed,
  coldRoomTempC,
  coldUsedKg,
  coldCapacityKg,
  simTimeMin,
  onInspect,
}) => {
  const coldLoc = locations.find((l) => l.location_type === 'cold_store');
  const mandiLoc = locations.find((l) => l.location_type === 'main_market');
  const rescuedStops = stops.filter(
    (s) => s.action === 'dropoff_cold_store' || s.action === 'dropoff_secondary'
  );

  const drivePhase = (simTimeMin % 120) / 120;

  const getTruckPose = (v: VehicleItem, idx: number): { x: number; y: number } => {
    const isDelayed = v.delay_minutes > 0 || v.status === 'delayed';
    const isBreakdown = v.status === 'breakdown';

    // When idle at t=0 before simulation starts, stage trucks neatly around Choithram Mandi
    if (v.status === 'idle' && simTimeMin <= 0.1) {
      const offsets = [
        { x: 452, y: 222 },
        { x: 468, y: 266 },
        { x: 528, y: 218 },
        { x: 536, y: 268 },
      ];
      return offsets[idx % offsets.length];
    }

    // Interpolate along current/next stop in real active plan
    const vStops = stops.filter((s) => s.vehicle_code === v.code).sort((a, b) => a.stop_seq - b.stop_seq);
    const completed = vStops.filter((s) => s.is_completed);
    const pending = vStops.filter((s) => !s.is_completed);
    if (pending.length > 0) {
      const prevLocCode = completed.length > 0 ? completed[completed.length - 1].location_code : 'mandi_choithram';
      const nextLocCode = pending[0].location_code;
      const p0 = NODE_COORDS[prevLocCode] || NODE_COORDS.mandi_choithram;
      const p1 = NODE_COORDS[nextLocCode] || NODE_COORDS.mandi_choithram;
      const t = isBreakdown ? 0.45 : isDelayed ? 0.35 : 0.22 + 0.56 * drivePhase;
      return {
        x: p0.x + (p1.x - p0.x) * t,
        y: p0.y + (p1.y - p0.y) * t,
      };
    }

    // Default corridor positions if no pending stops
    const defaults = [
      { x: 356, y: 266 },
      { x: 238, y: 256 },
      { x: 185, y: 146 },
      { x: 696, y: 164 },
    ];
    return defaults[idx % defaults.length];
  };

  return (
    <div className="space-y-2">
      <div className="relative h-[380px] w-full overflow-hidden rounded-xl border border-[#dce5dc] bg-[#EAF4E4] shadow-sm">
        {/* Top-left LIVE SIMULATION pill */}
        <div className="pointer-events-none absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#dce5dc] bg-white/95 px-3 py-1 text-[11px] font-extrabold tracking-wide text-[#08634b] shadow-sm">
          <span className="h-2 w-2 rounded-full bg-[#16a34a] anim-pulse" />
          LIVE SIMULATION
        </div>

        <svg
          viewBox="0 0 860 390"
          className="h-full w-full"
          preserveAspectRatio="xMidYMid slice"
          role="img"
          aria-label="Indore district produce distribution network showing 6 farms, Choithram Mandi, Rau Cold Store, Vijay Nagar, and Pithampur"
        >
          {/* Base meadow */}
          <rect width="860" height="390" fill="#EAF4E4" />

          {/* Soft green crop field patches */}
          {FIELD_PLOTS.map((f, i) => (
            <g key={i} transform={`translate(${f.x}, ${f.y}) rotate(${f.rot})`}>
              <rect width="58" height="36" rx="5" fill="#DCEBCF" stroke="#CCE0BC" strokeWidth="1" />
              <line x1="8" y1="6" x2="8" y2="30" stroke="#CEE2BE" strokeWidth="2" />
              <line x1="18" y1="6" x2="18" y2="30" stroke="#CEE2BE" strokeWidth="2" />
              <line x1="28" y1="6" x2="28" y2="30" stroke="#CEE2BE" strokeWidth="2" />
              <line x1="38" y1="6" x2="38" y2="30" stroke="#CEE2BE" strokeWidth="2" />
              <line x1="48" y1="6" x2="48" y2="30" stroke="#CEE2BE" strokeWidth="2" />
            </g>
          ))}

          {/* Indore urban circle */}
          <ellipse cx="525" cy="232" rx="138" ry="102" fill="#E3EDE0" opacity="0.65" />

          {/* Khan River */}
          <path
            d="M552 -10 C538 75, 588 128, 578 212 C568 292, 646 318, 616 400"
            stroke="#9AD1EA"
            strokeWidth="14"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M552 -10 C538 75, 588 128, 578 212 C568 292, 646 318, 616 400"
            stroke="#BCE3F4"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
          <text
            x="636"
            y="302"
            transform="rotate(24 636 302)"
            fontSize="11"
            fontStyle="italic"
            fontWeight="600"
            fill="#477A94"
          >
            Khan River
          </text>

          {/* Secondary subtle connector lanes */}
          <path
            d="M40 365 Q240 315 492 250 T860 155"
            stroke="#FFFFFF"
            strokeWidth="5"
            fill="none"
            opacity="0.55"
          />
          <path
            d="M210 -10 Q360 130 492 250 T775 395"
            stroke="#FFFFFF"
            strokeWidth="5"
            fill="none"
            opacity="0.45"
          />

          {/* Main Indore Road Network (double-lined crisp white/sage roads) */}
          {[
            // Depalpur -> Hatod -> Mandi
            'M112 122 Q184 148 256 174 Q374 214 492 250',
            // Sanwer -> Mandi
            'M386 108 Q438 178 492 250',
            // Dewas -> Vijay Nagar -> Mandi
            'M744 118 Q700 162 656 206 Q574 228 492 250',
            // Betma -> Mandi (amber-tinted dashed corridor when delayed)
            'M122 274 Q306 292 492 250',
            // Betma -> Pithampur -> Mhow -> Rau Cold Store -> Mandi
            'M122 274 L128 344 Q198 330 268 312 Q326 302 384 294 Q438 272 492 250',
            // Hatod -> Rau Cold Store
            'M256 174 Q320 234 384 294',
          ].map((d, i) => (
            <g key={i}>
              <path d={d} stroke="#B7C8B7" strokeWidth="10" strokeLinecap="round" fill="none" />
              <path d={d} stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" fill="none" />
            </g>
          ))}

          {/* Delayed route highlight (amber dashed line from Betma toward Mandi if any truck delayed) */}
          {vehicles.some((v) => v.delay_minutes > 0 || v.status === 'delayed') && (
            <path
              d="M122 274 Q306 292 492 250"
              stroke="#D97706"
              strokeWidth="2.5"
              strokeDasharray="6 5"
              fill="none"
            />
          )}

          {/* Rescue Route Curved Blue Dashed Arc */}
          <path
            d={
              rescuedStops.length > 0 || !coldRoomFailed
                ? 'M492 250 C430 165, 365 190, 384 294'
                : 'M492 250 C540 220, 610 212, 656 206'
            }
            stroke={coldRoomFailed ? '#B3261E' : '#2563EB'}
            strokeWidth="2.5"
            strokeDasharray="6 5"
            fill="none"
            className="anim-road"
          />

          {/* INDORE City Watermark */}
          <text
            x="518"
            y="188"
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            letterSpacing="4"
            fill="#607769"
            opacity="0.7"
          >
            INDORE
          </text>

          {/* 6 FARMS (House icon + farmer + crisp pill label) */}
          {FARM_NODES.map((f) => {
            const loc = locations.find((l) => l.code === f.code);
            return (
              <g
                key={f.code}
                transform={`translate(${f.x}, ${f.y})`}
                className="cursor-pointer"
                onClick={() =>
                  onInspect(
                    loc?.name || `${f.label} FPO Collection`,
                    'Farm Collection Point',
                    loc?.notes || `Staged harvest produce awaiting refrigerated or open pickup.`
                  )
                }
              >
                {/* Farm barn / cottage */}
                <polygon points="-14,-16 0,-27 14,-16" fill="#C2592B" stroke="#FFFFFF" strokeWidth="1" />
                <rect x="-11" y="-16" width="22" height="13" rx="1.5" fill="#F5E6CA" stroke="#C2592B" strokeWidth="1.2" />
                <rect x="-3" y="-11" width="6" height="8" fill="#8B4513" />
                {/* Waving farmer */}
                <circle cx="17" cy="-16" r="3" fill="#B45309" />
                <line x1="17" y1="-13" x2="17" y2="-4" stroke="#14663A" strokeWidth="2.5" />
                <line x1="17" y1="-11" x2="22" y2="-16" stroke="#B45309" strokeWidth="2" className="anim-wave" />
                {/* White pill badge */}
                <rect x="-38" y="2" width="76" height="20" rx="6" fill="#FFFFFF" stroke="#D5E0D5" strokeWidth="1.2" />
                <circle cx="-26" cy="12" r="3.5" fill="#15803D" />
                <text x="-18" y="15.5" fontSize="10.5" fontWeight="700" fill="#172B24">
                  {f.label}
                </text>
              </g>
            );
          })}

          {/* DESTINATION 1: Choithram Mandi (Main Market) */}
          <g
            transform="translate(492, 250)"
            className="cursor-pointer"
            onClick={() =>
              onInspect(
                mandiLoc?.name || 'Choithram Mandi, Indore',
                'Main Wholesale Market & Fleet Depot',
                'All 4 vehicles stage here. Produce arriving with ≥30% remaining shelf life earns 100% mandi price with 0% loss.'
              )
            }
          >
            <rect x="-26" y="-26" width="52" height="24" rx="3" fill="#FFF7ED" stroke="#D97706" strokeWidth="1.6" />
            <path
              d="M-28 -26 Q-18 -19 -9 -26 Q0 -19 9 -26 Q18 -19 28 -26 L26 -35 H-26 Z"
              fill="#EA580C"
            />
            <rect x="-18" y="-14" width="10" height="10" rx="1.5" fill="#16A34A" />
            <rect x="-4" y="-14" width="10" height="10" rx="1.5" fill="#F59E0B" />
            <rect x="10" y="-14" width="10" height="10" rx="1.5" fill="#EA580C" />
            <rect x="-56" y="4" width="112" height="21" rx="6" fill="#FFFFFF" stroke="#FDBA74" strokeWidth="1.3" />
            <circle cx="-44" cy="14.5" r="3.5" fill="#C2410C" />
            <text x="-36" y="18" fontSize="10.5" fontWeight="800" fill="#172B24">
              Choithram Mandi
            </text>
          </g>

          {/* DESTINATION 2: Rau Cold Store */}
          <g
            transform="translate(384, 294)"
            className="cursor-pointer"
            onClick={() =>
              onInspect(
                coldLoc?.name || 'Rau Cold Store',
                coldRoomFailed ? 'COMPRESSOR OUTAGE · ALARM' : `Sealed · ${coldRoomTempC.toFixed(1)}°C`,
                `${coldUsedKg.toFixed(0)} / ${coldCapacityKg.toFixed(0)} kg used (${Math.round(
                  (coldUsedKg / Math.max(1, coldCapacityKg)) * 100
                )}%). Protects greens while enforcing chilling limits & ethylene rules.`
              )
            }
          >
            <rect
              x="-24"
              y="-24"
              width="48"
              height="24"
              rx="3"
              fill={coldRoomFailed ? '#FEE2E2' : '#EFF6FF'}
              stroke={coldRoomFailed ? '#B3261E' : '#2563EB'}
              strokeWidth="1.8"
            />
            <rect
              x="-18"
              y="-18"
              width="18"
              height="16"
              rx="2"
              fill={coldRoomFailed ? '#B3261E' : '#1D4ED8'}
            />
            <text x="11" y="-9" textAnchor="middle" fontSize="11" fontWeight="800" fill={coldRoomFailed ? '#B3261E' : '#2563EB'}>
              {coldRoomFailed ? '!' : '❄'}
            </text>
            <rect x="-54" y="4" width="108" height="21" rx="6" fill="#FFFFFF" stroke={coldRoomFailed ? '#FCA5A5' : '#93C5FD'} strokeWidth="1.3" />
            <circle cx="-42" cy="14.5" r="3.5" fill={coldRoomFailed ? '#B3261E' : '#2563EB'} />
            <text x="-34" y="18" fontSize="10" fontWeight="800" fill="#172B24">
              Rau Cold Store ({coldRoomTempC.toFixed(0)}°C)
            </text>
          </g>

          {/* DESTINATION 3: Vijay Nagar Local Mart */}
          <g
            transform="translate(656, 206)"
            className="cursor-pointer"
            onClick={() =>
              onInspect(
                'Vijay Nagar Local Mart',
                'Secondary Rescue Buyer (72% Mandi Price)',
                'Fast retail buyer in eastern Indore absorbing at-risk lots that would otherwise spoil before Mandi.'
              )
            }
          >
            <rect x="-20" y="-22" width="40" height="20" rx="3" fill="#F5F3FF" stroke="#7C3AED" strokeWidth="1.5" />
            <rect x="-22" y="-26" width="44" height="6" rx="2" fill="#7C3AED" />
            <rect x="-46" y="4" width="92" height="20" rx="6" fill="#FFFFFF" stroke="#DDD6FE" strokeWidth="1.2" />
            <circle cx="-35" cy="14" r="3.5" fill="#7C3AED" />
            <text x="-27" y="17.5" fontSize="10.5" fontWeight="700" fill="#172B24">
              Vijay Nagar
            </text>
          </g>

          {/* DESTINATION 4: Pithampur Kitchens */}
          <g
            transform="translate(128, 344)"
            className="cursor-pointer"
            onClick={() =>
              onInspect(
                'Pithampur Kitchens',
                'Institutional Buyer (64% Mandi Price)',
                'Near-Betma / Mhow institutional buyer for high-volume rescue.'
              )
            }
          >
            <rect x="-20" y="-22" width="40" height="20" rx="3" fill="#F5F3FF" stroke="#7C3AED" strokeWidth="1.5" />
            <rect x="-22" y="-26" width="44" height="6" rx="2" fill="#7C3AED" />
            <rect x="-42" y="4" width="84" height="20" rx="6" fill="#FFFFFF" stroke="#DDD6FE" strokeWidth="1.2" />
            <circle cx="-31" cy="14" r="3.5" fill="#7C3AED" />
            <text x="-23" y="17.5" fontSize="10.5" fontWeight="700" fill="#172B24">
              Pithampur
            </text>
          </g>

          {/* 4 LIVE ANIMATED TRUCKS */}
          {vehicles.map((v, idx) => {
            const pos = getTruckPose(v, idx);
            const isDelayed = v.delay_minutes > 0 || v.status === 'delayed';
            const isBreakdown = v.status === 'breakdown';
            const isReefer = v.vehicle_type === 'refrigerated';
            const isMoving = !isDelayed && !isBreakdown && (v.status === 'en_route' || simTimeMin > 0.1);
            const nextStop = stops.find((s) => s.vehicle_code === v.code && !s.is_completed);

            const bodyColor = isBreakdown
              ? '#B3261E'
              : isDelayed
                ? '#EA580C'
                : isReefer
                  ? '#1D4ED8'
                  : '#15803D';

            return (
              <g
                key={v.code}
                transform={`translate(${pos.x - 16}, ${pos.y - 12})`}
                className="cursor-pointer"
                onClick={() =>
                  onInspect(
                    v.name,
                    `${v.status.toUpperCase()}${v.delay_minutes > 0 ? ` (+${Math.round(v.delay_minutes)}m)` : ''} · ${v.active_temp_c.toFixed(1)}°C`,
                    `Capacity: ${v.capacity_kg} kg · Speed: ${v.avg_speed_kmh} km/h.${
                      nextStop
                        ? ` Next: ${nextStop.action.replace('_', ' ')} @ ${nextStop.location_name} (ETA ${fmtClock(nextStop.eta_min)}).`
                        : ''
                    }`
                  )
                }
              >
                <g className={isMoving ? 'anim-bounce' : ''}>
                  {(isDelayed || isBreakdown) && (
                    <circle cx="-3" cy="6" r="4.5" fill="#9CA3AF" className="anim-smoke" />
                  )}
                  {/* Mini illustrated truck */}
                  <rect x="0" y="2" width="22" height="13" rx="2.5" fill={bodyColor} stroke="#FFFFFF" strokeWidth="1" />
                  <path d="M22 5 H29 L33 10 V15 H22 Z" fill={bodyColor} stroke="#FFFFFF" strokeWidth="0.9" />
                  <rect x="24" y="6.5" width="6" height="4" rx="1" fill="#E0F2FE" />
                  {(isDelayed || isBreakdown) && (
                    <circle cx="2" cy="12" r="2.2" fill="#FACC15" className="anim-hazard" />
                  )}
                  <circle cx="7" cy="16" r="3.2" fill="#1F2937" />
                  <circle cx="26" cy="16" r="3.2" fill="#1F2937" />
                </g>
              </g>
            );
          })}

          {/* Compass Rose (Bottom-Right) */}
          <g transform="translate(812, 344)">
            <circle cx="0" cy="0" r="18" fill="#FFFFFF" stroke="#D5E0D5" strokeWidth="1.2" />
            <polygon points="0,-10 -3.5,2 0,-1 3.5,2" fill="#172B24" />
            <text x="0" y="-11" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#172B24">
              N
            </text>
          </g>
        </svg>
      </div>

      {/* Bottom Legend Bar matching screenshot */}
      <div className="flex flex-wrap items-center gap-4 px-1 text-xs font-semibold text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#15803D]" /> Farm
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#C2410C]" /> Mandi
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" /> Cold store
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#7C3AED]" /> Delivery
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-4 border-t-2 border-dashed border-[#2563EB]" /> Rescue route
        </span>
      </div>
    </div>
  );
};
