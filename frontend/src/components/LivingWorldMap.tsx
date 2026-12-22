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

/**
 * Animated SVG Living Indore Corridor Map inspired by Indian truck art.
 * Displays waving farmers, Rau Cold Store (opening bay door + frost / outage alarm),
 * scalloped Choithram Mandi awning, secondary buyers, flowing roads, rescue crate,
 * and all 4 live animated trucks (TRK-1..TRK-4) reflecting real backend status.
 */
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
  const rescuedStop = stops.find(
    (s) => s.action === 'dropoff_cold_store' || s.action === 'dropoff_secondary'
  );

  // Subtle animated travel progress along corridor when simulation clock ticks forward
  const drivePhase = (simTimeMin % 120) / 120;

  const getTruckCoords = (v: VehicleItem, idx: number): { x: number; y: number } => {
    const delayed = v.delay_minutes > 0 || v.status === 'delayed';
    const breakdown = v.status === 'breakdown';
    if (breakdown) return { x: 408, y: 230 };
    if (delayed && v.code === 'TRK-2') return { x: 318, y: 146 };
    if (v.code === 'TRK-1') {
      // Moves between hub and Cold Store along upper rescue corridor
      const t = v.status === 'en_route' ? 0.25 + 0.5 * drivePhase : 0.48;
      return { x: 400 + t * 235, y: 145 - t * 52 };
    }
    if (v.code === 'TRK-2') {
      const t = v.status === 'en_route' ? 0.2 + 0.55 * drivePhase : 0.36;
      return { x: 250 + t * 180, y: 112 + t * 32 };
    }
    if (v.code === 'TRK-3') {
      const t = v.status === 'en_route' ? 0.15 + 0.5 * drivePhase : 0.22;
      return { x: 162 + t * 200, y: 224 + Math.sin(t * Math.PI) * 14 };
    }
    // TRK-4
    return { x: 465 + idx * 8 + (v.status === 'en_route' ? drivePhase * 120 : 0), y: 232 };
  };

  return (
    <div className="relative h-[370px] w-full overflow-hidden rounded-xl border border-outline-soft bg-surface-low shadow-sm">
      <svg
        viewBox="0 0 860 360"
        className="h-full w-full"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Animated map of Indore produce routes connecting farms, Rau Cold Store warehouse, and Choithram Mandi"
      >
        {/* Gentle terrain bands & subtle dispatch grid */}
        <rect width="860" height="360" fill="#EDF3F8" />
        <path d="M0 290 Q220 265 440 295 T860 280 V360 H0 Z" fill="#E2EFE6" />
        <path d="M0 60 Q180 30 350 65 T720 50 L860 65 V0 H0 Z" fill="#E5EFF7" />
        <path
          d="M0 120 H860 M0 240 H860 M215 0 V360 M430 0 V360 M645 0 V360"
          stroke="#D4E5F4"
          strokeWidth="1"
          opacity="0.7"
        />

        {/* Roads: AB Road, Indore Ring Road & Eastern Bypass */}
        <path
          d="M110 110 C220 110, 250 180, 390 180 C520 180, 610 105, 735 95"
          stroke="#B8C9D7"
          strokeWidth="16"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M110 110 C220 110, 250 180, 390 180 C520 180, 610 105, 735 95"
          stroke="#FFFFFF"
          strokeWidth="2.5"
          strokeDasharray="10 8"
          fill="none"
          className="anim-road"
        />

        <path
          d="M115 265 C240 265, 310 220, 445 250 C560 275, 650 260, 735 255"
          stroke="#B8C9D7"
          strokeWidth="16"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M115 265 C240 265, 310 220, 445 250 C560 275, 650 260, 735 255"
          stroke="#FFFFFF"
          strokeWidth="2.5"
          strokeDasharray="10 8"
          fill="none"
          className="anim-road"
        />

        {/* Connector highway */}
        <path
          d="M390 180 C430 180, 445 215, 445 250"
          stroke="#B8C9D7"
          strokeWidth="12"
          strokeLinecap="round"
          fill="none"
        />

        {/* Road & corridor labels */}
        <text x="278" y="138" fontSize="10" fontWeight="700" fill="#51606D">
          AB Road · Dewas Naka
        </text>
        <text x="268" y="248" fontSize="10" fontWeight="700" fill="#51606D">
          Indore Eastern Bypass
        </text>
        <text x="580" y="176" fontSize="10" fontWeight="700" fill="#12499C">
          Rescue corridor → Cold Store
        </text>

        {/* Faded delayed route line */}
        <path
          d="M390 180 C490 215, 610 245, 735 255"
          stroke="#B3261E"
          strokeWidth="3"
          strokeDasharray="5 5"
          opacity="0.35"
          fill="none"
        />
        {/* Active rescue route line */}
        <path
          d="M390 180 C510 175, 600 112, 686 96"
          stroke={coldRoomFailed ? '#B3261E' : '#12499C'}
          strokeWidth="4"
          strokeLinecap="round"
          fill="none"
          className="anim-route"
        />

        {/* Animated rescued crate badge */}
        {rescuedStop && (
          <g className="anim-crate" transform="translate(476, 134)">
            <rect
              x="0"
              y="0"
              width="34"
              height="22"
              rx="5"
              fill="#F2A900"
              stroke="#10202B"
              strokeWidth="1.5"
            />
            <circle cx="11" cy="10" r="1.5" fill="#10202B" />
            <circle cx="23" cy="10" r="1.5" fill="#10202B" />
            <path d="M12 15 Q17 12 22 15" stroke="#10202B" strokeWidth="1.5" fill="none" />
            <text x="17" y="-5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#10202B">
              {rescuedStop.batch_code || 'Rescue'}
            </text>
          </g>
        )}

        {/* FARM CLUSTER 1: Sanwer / Dewas / Hatod (West-North) with waving farmer */}
        <g
          className="cursor-pointer"
          onClick={() =>
            onInspect(
              'Sanwer · Dewas · Hatod Farms',
              'Northern FPO Collection Belt',
              'Spinach, coriander, cauliflower, and tomato crates staged under shaded sheds awaiting refrigerated pickup.'
            )
          }
        >
          <rect
            x="22"
            y="60"
            width="136"
            height="86"
            rx="12"
            fill="#FFFFFF"
            stroke="#14663A"
            strokeWidth="2.5"
          />
          <path
            d="M34 118 H146 M34 128 H146 M34 138 H146"
            stroke="#14663A"
            strokeWidth="2"
            strokeDasharray="6 4"
          />
          {/* Farmer waving */}
          <circle cx="52" cy="92" r="7" fill="#D97640" />
          <path d="M43 87 Q52 79 61 87 Z" fill="#F2A900" />
          <rect x="46" y="100" width="12" height="16" rx="3" fill="#12499C" />
          <line
            x1="58"
            y1="104"
            x2="68"
            y2="92"
            stroke="#D97640"
            strokeWidth="3"
            strokeLinecap="round"
            className="anim-wave"
          />
          {/* Crates */}
          <rect x="84" y="96" width="18" height="14" rx="2" fill="#14663A" />
          <rect x="106" y="96" width="18" height="14" rx="2" fill="#F2A900" />
          <rect x="128" y="96" width="18" height="14" rx="2" fill="#14663A" />
          <text x="90" y="77" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#10202B">
            Sanwer · Dewas
          </text>
        </g>

        {/* FARM CLUSTER 2: Depalpur / Betma / Mhow (West-South) */}
        <g
          className="cursor-pointer"
          onClick={() =>
            onInspect(
              'Mhow · Betma · Depalpur Farms',
              'South-West FPO Collection Belt',
              'Green peas, banana, tomato, and potato harvest clusters staged for pickup and Pithampur rescue routing.'
            )
          }
        >
          <rect
            x="22"
            y="218"
            width="136"
            height="84"
            rx="12"
            fill="#FFFFFF"
            stroke="#14663A"
            strokeWidth="2.5"
          />
          <path
            d="M34 272 H146 M34 282 H146"
            stroke="#14663A"
            strokeWidth="2"
            strokeDasharray="6 4"
          />
          <rect x="40" y="248" width="20" height="15" rx="2" fill="#14663A" />
          <rect x="66" y="248" width="20" height="15" rx="2" fill="#F2A900" />
          <rect x="92" y="248" width="20" height="15" rx="2" fill="#14663A" />
          <rect x="118" y="248" width="20" height="15" rx="2" fill="#B3261E" />
          <text x="90" y="236" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#10202B">
            Mhow · Betma
          </text>
        </g>

        {/* Secondary Buyers Mini Badge */}
        <g
          className="cursor-pointer"
          onClick={() =>
            onInspect(
              'Secondary Rescue Buyers',
              'Vijay Nagar Mart (72%) · Pithampur Kitchens (64%)',
              'Nearer local buyers absorb at-risk produce that cannot reach Choithram Mandi in usable condition.'
            )
          }
        >
          <rect
            x="336"
            y="296"
            width="188"
            height="42"
            rx="10"
            fill="#FEF3C7"
            stroke="#F2A900"
            strokeWidth="2"
          />
          <text x="430" y="314" textAnchor="middle" fontSize="11" fontWeight="800" fill="#4D3200">
            Rescue Buyers
          </text>
          <text x="430" y="329" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#4D3200">
            Vijay Nagar (72%) · Pithampur (64%)
          </text>
        </g>

        {/* WAREHOUSE: Rau Cold Store (North-East) with live temp & frost / outage alarm */}
        <g
          className="cursor-pointer"
          onClick={() =>
            onInspect(
              coldLoc?.name || 'Rau Cold Store',
              coldRoomFailed ? 'COMPRESSOR FAILED · ALARM' : `Cooling · ${coldRoomTempC.toFixed(1)}°C`,
              `${coldUsedKg.toFixed(0)} / ${coldCapacityKg.toFixed(0)} kg used (${Math.round(
                (coldUsedKg / Math.max(1, coldCapacityKg)) * 100
              )}%). Blocks chilling-sensitive crops (banana 13°C, tomato 10°C, potato 7°C) and ethylene conflicts.`
            )
          }
        >
          <rect
            x="682"
            y="30"
            width="158"
            height="108"
            rx="12"
            fill={coldRoomFailed ? '#FFDAD6' : '#FFFFFF'}
            stroke={coldRoomFailed ? '#B3261E' : '#12499C'}
            strokeWidth="3"
          />
          <path
            d="M682 52 H840"
            stroke={coldRoomFailed ? '#B3261E' : '#12499C'}
            strokeWidth="4"
          />
          <text x="761" y="46" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#10202B">
            {coldLoc?.name || 'Rau Cold Store'}
          </text>

          {/* Animated Warehouse Bay Door */}
          <rect
            x="698"
            y="66"
            width="46"
            height="56"
            rx="4"
            fill="#D9E2FF"
            stroke={coldRoomFailed ? '#B3261E' : '#12499C'}
            strokeWidth="1.5"
          />
          <rect
            x="698"
            y="66"
            width="46"
            height={coldRoomFailed ? 40 : 20}
            rx="2"
            fill={coldRoomFailed ? '#B3261E' : '#12499C'}
            style={{ transition: 'height 350ms ease-out' }}
          />
          {!coldRoomFailed ? (
            <g className="anim-frost">
              <circle cx="714" cy="98" r="2.8" fill="#12499C" />
              <circle cx="728" cy="108" r="2.2" fill="#12499C" />
              <circle cx="722" cy="92" r="1.8" fill="#38bdf8" />
            </g>
          ) : (
            <circle cx="825" cy="41" r="6" fill="#B3261E" className="anim-hazard" />
          )}

          {/* Live Thermometer Badge */}
          <rect
            x="756"
            y="66"
            width="70"
            height="24"
            rx="6"
            fill={coldRoomFailed ? '#B3261E' : '#14663A'}
          />
          <text x="791" y="82" textAnchor="middle" fontSize="12" fontWeight="800" fill="#FFFFFF">
            {coldRoomTempC.toFixed(1)}°C
          </text>
          <text x="791" y="103" textAnchor="middle" fontSize="10" fontWeight="700" fill="#10202B">
            {coldUsedKg.toFixed(0)}/{coldCapacityKg.toFixed(0)} kg
          </text>
          <text
            x="791"
            y="118"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="700"
            fill={coldRoomFailed ? '#B3261E' : '#14663A'}
          >
            {coldRoomFailed ? 'OUTAGE ALARM' : 'Bay open · Frost'}
          </text>
        </g>

        {/* MANDI: Choithram Mandi (South-East) with scalloped Indian awning */}
        <g
          className="cursor-pointer"
          onClick={() =>
            onInspect(
              mandiLoc?.name || 'Choithram Mandi, Indore',
              'Main Wholesale Market & Fleet Depot',
              'All 4 vehicles start and return here. Batches arriving with ≥30% remaining shelf life earn 100% mandi price with 0% spoilage loss.'
            )
          }
        >
          <rect
            x="682"
            y="204"
            width="158"
            height="98"
            rx="12"
            fill="#FFFFFF"
            stroke="#F2A900"
            strokeWidth="3"
          />
          <path
            d="M682 228 Q702 238 721 228 Q741 238 761 228 Q781 238 801 228 Q820 238 840 228 V204 H682 Z"
            fill="#F2A900"
          />
          <text x="761" y="220" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#10202B">
            Choithram Mandi
          </text>
          {/* 3 Stalls filling with crates */}
          <rect x="698" y="248" width="36" height="40" rx="4" fill="#EDF3F8" stroke="#B8C9D7" />
          <rect x="703" y="270" width="11" height="11" rx="2" fill="#14663A" />
          <rect x="718" y="270" width="11" height="11" rx="2" fill="#14663A" />

          <rect x="743" y="248" width="36" height="40" rx="4" fill="#EDF3F8" stroke="#B8C9D7" />
          <rect x="748" y="270" width="11" height="11" rx="2" fill="#F2A900" />
          <rect x="763" y="270" width="11" height="11" rx="2" fill="#14663A" />

          <rect x="788" y="248" width="36" height="40" rx="4" fill="#EDF3F8" stroke="#B8C9D7" />
          <rect x="793" y="270" width="11" height="11" rx="2" fill="#14663A" />
          <rect x="808" y="270" width="11" height="11" rx="2" fill="#12499C" />
        </g>

        {/* 4 LIVE ANIMATED ILLUSTRATED TRUCKS */}
        {vehicles.map((v, idx) => {
          const pos = getTruckCoords(v, idx);
          const isDelayed = v.delay_minutes > 0 || v.status === 'delayed';
          const isBreakdown = v.status === 'breakdown';
          const isReefer = v.vehicle_type === 'refrigerated';
          const isMoving = !isDelayed && !isBreakdown && v.status === 'en_route';
          const nextStop = stops.find((s) => s.vehicle_code === v.code && !s.is_completed);

          const boxFill = isBreakdown
            ? '#B3261E'
            : isDelayed
              ? '#F2A900'
              : isReefer
                ? '#12499C'
                : '#14663A';
          const cabFill = isBreakdown
            ? '#10202B'
            : isDelayed
              ? '#B3261E'
              : isReefer
                ? '#14663A'
                : '#12499C';

          return (
            <g
              key={v.code}
              transform={`translate(${pos.x}, ${pos.y})`}
              className="cursor-pointer"
              onClick={() =>
                onInspect(
                  v.name,
                  `${v.status.toUpperCase()}${v.delay_minutes > 0 ? ` (+${Math.round(v.delay_minutes)}m)` : ''} · ${v.active_temp_c.toFixed(1)}°C`,
                  `Capacity: ${v.capacity_kg} kg · Speed: ${v.avg_speed_kmh} km/h.${
                    nextStop
                      ? ` Next stop: ${nextStop.action.replace('_', ' ')} @ ${nextStop.location_name} (ETA ${fmtClock(nextStop.eta_min)}).`
                      : ''
                  }`
                )
              }
            >
              <g className={isMoving ? 'anim-bounce' : ''}>
                {/* Smoke puffs when delayed or broken down */}
                {(isDelayed || isBreakdown) && (
                  <circle cx="-4" cy="10" r="6" fill="#9DADBC" className="anim-smoke" />
                )}

                {/* Truck Cargo Box with hand-painted stripe */}
                <rect
                  x="0"
                  y="4"
                  width="50"
                  height="28"
                  rx="4"
                  fill={boxFill}
                  stroke="#10202B"
                  strokeWidth="1.2"
                />
                <rect x="4" y="9" width="42" height="5" rx="1.5" fill="#F2A900" />
                {isReefer && (
                  <>
                    <circle
                      cx="42"
                      cy="11"
                      r="7.5"
                      fill="#D9E2FF"
                      stroke="#12499C"
                      strokeWidth="1.5"
                    />
                    <text
                      x="42"
                      y="14.5"
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="800"
                      fill="#12499C"
                    >
                      ❄
                    </text>
                  </>
                )}

                {/* Cab with expressive eyes on windscreen */}
                <path d="M50 11 H64 L71 19 V32 H50 V11 Z" fill={cabFill} />
                <rect x="53" y="14" width="13" height="9" rx="2" fill="#FFFFFF" />
                {isBreakdown ? (
                  <path
                    d="M55 16 L59 20 M59 16 L55 20 M61 16 L65 20 M65 16 L61 20"
                    stroke="#B3261E"
                    strokeWidth="1.4"
                  />
                ) : (
                  <>
                    <circle cx="57" cy="18.5" r="1.8" fill="#10202B" />
                    <circle cx="63" cy="18.5" r="1.8" fill="#10202B" />
                    {isDelayed && (
                      <path
                        d="M55 16 L59 17 M65 16 L61 17"
                        stroke="#10202B"
                        strokeWidth="1.2"
                      />
                    )}
                  </>
                )}

                {/* Blinking hazard lights when delayed / breakdown */}
                {(isDelayed || isBreakdown) && (
                  <>
                    <circle cx="3" cy="27" r="3" fill="#F2A900" className="anim-hazard" />
                    <circle cx="68" cy="27" r="3" fill="#F2A900" className="anim-hazard" />
                  </>
                )}

                {/* Wheels (spin while moving!) */}
                <g className={isMoving ? 'anim-wheel' : ''}>
                  <circle cx="14" cy="34" r="5.5" fill="#10202B" />
                  <circle cx="14" cy="34" r="1.8" fill="#FFFFFF" />
                </g>
                <g className={isMoving ? 'anim-wheel' : ''}>
                  <circle cx="58" cy="34" r="5.5" fill="#10202B" />
                  <circle cx="58" cy="34" r="1.8" fill="#FFFFFF" />
                </g>

                {/* Label above truck */}
                <text
                  x="35"
                  y="-3"
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="800"
                  fill={isDelayed || isBreakdown ? '#B3261E' : '#10202B'}
                >
                  {v.code} · {v.active_temp_c.toFixed(0)}°C
                  {isBreakdown ? ' (Down)' : isDelayed ? ` (+${Math.round(v.delay_minutes)}m)` : ''}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
