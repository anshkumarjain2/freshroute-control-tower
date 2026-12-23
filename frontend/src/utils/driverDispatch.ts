import { fmtClock } from '../api';
import type { PlanData } from '../types';

export const DEFAULT_DRIVER_PHONES: Record<string, string> = {
  'TRK-1': '919826011001',
  'TRK-2': '919826011002',
  'TRK-3': '919826011003',
  'TRK-4': '919826011004',
};

export function getDriverPhone(vCode: string): string {
  try {
    return (
      localStorage.getItem(`freshroute_driver_phone_${vCode}`) ||
      DEFAULT_DRIVER_PHONES[vCode] ||
      '919826011000'
    );
  } catch {
    return DEFAULT_DRIVER_PHONES[vCode] || '919826011000';
  }
}

export function getAffectedTrucks(proposed: PlanData | null, active: PlanData | null): string[] {
  if (!proposed) return [];
  if (!active) {
    return Array.from(new Set(proposed.stops.map((s) => s.vehicle_code))).sort();
  }
  const actMap = new Map(active.outcomes.map((o) => [o.batch_code, o]));
  const changed = new Set<string>();
  for (const o of proposed.outcomes) {
    const prev = actMap.get(o.batch_code);
    if (
      !prev ||
      prev.vehicle_code !== o.vehicle_code ||
      prev.destination_name !== o.destination_name
    ) {
      changed.add(o.vehicle_code);
    }
  }
  if (changed.size === 0) {
    return Array.from(new Set(proposed.stops.map((s) => s.vehicle_code))).sort();
  }
  return Array.from(changed).sort();
}

export function buildDriverDispatchMessage(plan: PlanData, vCode: string): string {
  const vStops = plan.stops
    .filter((s) => s.vehicle_code === vCode)
    .sort((a, b) => a.trip_index - b.trip_index || a.stop_seq - b.stop_seq);
  const outcomesByBatch = new Map(plan.outcomes.map((o) => [o.batch_code, o]));

  const stopLines = vStops.slice(0, 12).map((s) => {
    const loc = s.location_name.replace(', Indore', '');
    const act = s.action.replace(/_/g, ' ').toUpperCase();
    const o = s.batch_code ? outcomesByBatch.get(s.batch_code) : undefined;
    const cargo = s.batch_code
      ? ` | ${s.batch_code} ${s.crop_name || o?.crop_name || ''} (${o ? `${o.weight_kg.toFixed(0)}kg` : ''})`
      : '';
    return `• T${s.trip_index + 1} #${s.stop_seq} [${fmtClock(s.eta_min)}] ${act} @ ${loc}${cargo}`;
  });

  const driverUrl = getDriverViewUrl(vCode);
  const pdfUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/plan/driver-pdf?vehicle_code=${encodeURIComponent(vCode)}&v=${plan.version}`
      : `/api/plan/driver-pdf?vehicle_code=${encodeURIComponent(vCode)}&v=${plan.version}`;

  return [
    `🚛 FreshRoute Dispatch — ${vCode} (Plan v${plan.version})`,
    `कृपया नीचे दिए गए क्रम के अनुसार पिकअप और डिलीवरी करें:`,
    '',
    ...stopLines,
    vStops.length > 12 ? `... (+${vStops.length - 12} more stops)` : '',
    '',
    `📱 Mobile Route: ${driverUrl}`,
    `📄 Driver PDF: ${pdfUrl}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function getDriverViewUrl(vCode: string): string {
  if (typeof window !== 'undefined') {
    return `${window.location.origin}/driver/${encodeURIComponent(vCode)}`;
  }
  return `/driver/${encodeURIComponent(vCode)}`;
}

export async function downloadDriverPdf(plan: PlanData, vehicleCode?: string): Promise<void> {
  const cleanCode = vehicleCode && vehicleCode.toUpperCase() !== 'ALL' ? vehicleCode.toUpperCase() : undefined;
  const filename = cleanCode
    ? `FreshRoute_${cleanCode}_Trip_Sheet_v${plan.version}.pdf`
    : `FreshRoute_All_Trucks_Trip_Sheet_v${plan.version}.pdf`;

  const res = await fetch('/api/plan/driver-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ plan, vehicle_code: cleanCode }),
  });

  if (!res.ok) {
    throw new Error(`Failed to generate PDF (${res.status})`);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
