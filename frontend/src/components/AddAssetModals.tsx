import React, { useState } from 'react';
import { PackagePlus, Truck, X } from 'lucide-react';
import type { CropParamItem, LocationItem } from '../types';

interface AddTruckModalProps {
  existingCount: number;
  busy: boolean;
  onSubmit: (payload: {
    code: string;
    name: string;
    vehicle_type: 'refrigerated' | 'open';
    capacity_kg: number;
    avg_speed_kmh: number;
  }) => Promise<void>;
  onClose: () => void;
}

export const AddTruckModal: React.FC<AddTruckModalProps> = ({
  existingCount,
  busy,
  onSubmit,
  onClose,
}) => {
  const nextNum = existingCount + 1;
  const [code, setCode] = useState(`TRK-${nextNum}`);
  const [name, setName] = useState(`Truck ${nextNum} (Reefer)`);
  const [vehicleType, setVehicleType] = useState<'refrigerated' | 'open'>('refrigerated');
  const [capacityKg, setCapacityKg] = useState(1200);
  const [speedKmh, setSpeedKmh] = useState(34);
  const [error, setError] = useState<string | null>(null);

  const handleTypeChange = (t: 'refrigerated' | 'open') => {
    setVehicleType(t);
    if (name.includes('(Reefer)') || name.includes('(Open)')) {
      setName(name.replace(/\((Reefer|Open)\)/, t === 'refrigerated' ? '(Reefer)' : '(Open)'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim() || !name.trim()) {
      setError('Please enter both a truck code and name.');
      return;
    }
    try {
      await onSubmit({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        vehicle_type: vehicleType,
        capacity_kg: Number(capacityKg),
        avg_speed_kmh: Number(speedKmh),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add truck');
    }
  };

  return (
    <div className="fixed inset-0 z-[2600] flex items-center justify-center bg-ink/45 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border-2 border-primary/40 bg-surface-lowest p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-outline-soft pb-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-on-primary">
              <Truck className="h-5 w-5" />
            </span>
            <div>
              <h3 className="font-headline text-lg font-bold leading-none text-ink">Add truck</h3>
              <p className="mt-0.5 text-[11px] text-ink-muted">Appears on the live map, fleet &amp; speed-up engine</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-outline-soft p-1 text-ink-muted hover:bg-surface-low"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Truck Code</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                placeholder="TRK-5"
                className="w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Truck Type</label>
              <select
                value={vehicleType}
                onChange={(e) => handleTypeChange(e.target.value as 'refrigerated' | 'open')}
                className="w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
              >
                <option value="refrigerated">Refrigerated (4°C)</option>
                <option value="open">Open (Ambient)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Display Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Truck 5 (Reefer)"
              className="w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Capacity (kg)</label>
              <input
                type="number"
                min={100}
                max={10000}
                step={50}
                value={capacityKg}
                onChange={(e) => setCapacityKg(Number(e.target.value))}
                required
                className="tabular-nums w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Speed limit (km/h)</label>
              <input
                type="number"
                min={10}
                max={90}
                step={1}
                value={speedKmh}
                onChange={(e) => setSpeedKmh(Number(e.target.value))}
                required
                className="tabular-nums w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-danger bg-danger-container px-3 py-2 text-xs text-on-danger-container">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-outline-soft bg-surface-low px-4 py-2 text-xs font-bold text-ink hover:bg-surface-mid"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-safe px-4 py-2 text-xs font-extrabold text-on-safe hover:opacity-95 disabled:opacity-50"
            >
              {busy ? 'Adding...' : 'Add truck'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface AddMaterialModalProps {
  existingCount: number;
  crops: CropParamItem[];
  locations: LocationItem[];
  busy: boolean;
  defaultLocationCode?: string;
  onSubmit: (payload: {
    code: string;
    crop_code: string;
    origin_code: string;
    weight_kg: number;
    harvest_age_hours: number;
  }) => Promise<void>;
  onClose: () => void;
}

export const AddMaterialModal: React.FC<AddMaterialModalProps> = ({
  existingCount,
  crops,
  locations,
  busy,
  defaultLocationCode,
  onSubmit,
  onClose,
}) => {
  const nextNum = existingCount + 1;
  const origins = locations.filter(
    (l) => l.location_type === 'farm' || l.location_type === 'cold_store'
  );
  const [code, setCode] = useState(`B-${String(nextNum).padStart(2, '0')}`);
  const [cropCode, setCropCode] = useState(crops[0]?.code || 'spinach');
  const [originCode, setOriginCode] = useState(
    defaultLocationCode || origins[0]?.code || 'farm_sanwer'
  );
  const [weightKg, setWeightKg] = useState(350);
  const [harvestAgeHours, setHarvestAgeHours] = useState(4);
  const [error, setError] = useState<string | null>(null);

  const selectedCrop = crops.find((c) => c.code === cropCode);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim()) {
      setError('Please enter a batch code.');
      return;
    }
    try {
      await onSubmit({
        code: code.trim().toUpperCase(),
        crop_code: cropCode,
        origin_code: originCode,
        weight_kg: Number(weightKg),
        harvest_age_hours: Number(harvestAgeHours),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add material');
    }
  };

  return (
    <div className="fixed inset-0 z-[2600] flex items-center justify-center bg-ink/45 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border-2 border-safe/40 bg-surface-lowest p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-outline-soft pb-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-safe text-on-safe">
              <PackagePlus className="h-5 w-5" />
            </span>
            <div>
              <h3 className="font-headline text-lg font-bold leading-none text-ink">
                Add warehouse material
              </h3>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                Adds a new produce batch checked by Q10, chilling &amp; ethylene rules
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-outline-soft p-1 text-ink-muted hover:bg-surface-low"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Batch Code</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                placeholder="B-19"
                className="w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Crop Material</label>
              <select
                value={cropCode}
                onChange={(e) => setCropCode(e.target.value)}
                className="w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
              >
                {crops.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} (₹{c.price_per_kg_inr}/kg)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedCrop && (
            <div className="rounded-lg border border-primary/25 bg-primary-container/25 px-3 py-2 text-[11px] font-semibold text-ink">
              Chilling limit: <strong>{selectedCrop.chilling_limit_c}°C</strong> · Q10:{' '}
              <strong>{selectedCrop.q10}</strong> · Ethylene:{' '}
              <strong>
                {selectedCrop.ethylene_producer
                  ? 'Producer'
                  : selectedCrop.ethylene_sensitive
                    ? 'Sensitive'
                    : 'Neutral'}
              </strong>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Origin / Warehouse</label>
            <select
              value={originCode}
              onChange={(e) => setOriginCode(e.target.value)}
              className="w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
            >
              {origins.map((loc) => (
                <option key={loc.code} value={loc.code}>
                  {loc.name} ({loc.location_type === 'cold_store' ? 'Warehouse' : 'Farm'})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Weight (kg)</label>
              <input
                type="number"
                min={20}
                max={4000}
                step={10}
                value={weightKg}
                onChange={(e) => setWeightKg(Number(e.target.value))}
                required
                className="tabular-nums w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Harvest Age (hours)</label>
              <input
                type="number"
                min={0}
                max={120}
                step={0.5}
                value={harvestAgeHours}
                onChange={(e) => setHarvestAgeHours(Number(e.target.value))}
                required
                className="tabular-nums w-full rounded-lg border border-outline-soft bg-surface-low px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:bg-surface-lowest focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-danger bg-danger-container px-3 py-2 text-xs text-on-danger-container">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-outline-soft bg-surface-low px-4 py-2 text-xs font-bold text-ink hover:bg-surface-mid"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-safe px-4 py-2 text-xs font-extrabold text-on-safe hover:opacity-95 disabled:opacity-50"
            >
              {busy ? 'Adding...' : 'Add material'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
