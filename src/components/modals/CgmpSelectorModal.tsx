import { useEffect, useState } from 'react';
import { CheckCircle2, MapPin, ShieldCheck, X, Zap } from 'lucide-react';
import type { LineItem } from '../../types/domain';
import type { BuildingLocation } from '../../lib/configurator/building-structure';
import { cn } from '../../lib/utils';
import { formatCurrency } from '../../lib/math/money';
import {
  CGMP_PRESETS,
  createCgmpLineItem,
  type CgmpPresetId,
} from '../../lib/catalog/machinery-and-cgmp';
import { applyAdminCostsToLineItems } from '../../lib/catalog/base-catalog';
import {
  LocalAdminSettingsService,
  type AdminSettings,
} from '../../services/storage/admin-settings';
import { NumericInput } from '../ui/SmartInputs';

interface CgmpSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  chapterCode: string;
  nextItemNumber: number;
  locations: BuildingLocation[];
  onInsertCgmp: (item: LineItem) => void;
}

const adminService = new LocalAdminSettingsService();

export function CgmpSelectorModal({
  isOpen,
  onClose,
  chapterCode,
  nextItemNumber,
  locations,
  onInsertCgmp,
}: CgmpSelectorModalProps) {
  const [selectedId, setSelectedId] = useState<CgmpPresetId>('cgmp_basica');
  const [quantity, setQuantity] = useState(1);
  const [selectedLocId, setSelectedLocId] = useState('');
  const [adminSettings, setAdminSettings] = useState<AdminSettings | null>(null);

  useEffect(() => {
    let active = true;
    async function loadAdmin() {
      try {
        const s = await adminService.getAdminSettings();
        if (active) setAdminSettings(s);
      } catch {
        // Fallback to defaults
      }
    }
    if (isOpen) {
      loadAdmin();
    }
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const effectiveLocId = selectedLocId || locations[0]?.id || '';
  const activeLoc = locations.find((l) => l.id === effectiveLocId);
  const itemCode = `${chapterCode}.${nextItemNumber < 10 ? '0' : ''}${nextItemNumber}`;

  const buildPreviewItem = (presetId: CgmpPresetId, qty: number): LineItem => {
    const raw = createCgmpLineItem(presetId, {
      code: itemCode,
      quantity: qty,
      location: activeLoc
        ? {
            levelId: activeLoc.levelId,
            levelName: activeLoc.levelName,
            unitId: activeLoc.unitId,
            unitName: activeLoc.unitName,
            path: activeLoc.path,
          }
        : undefined,
    });
    return adminSettings
      ? applyAdminCostsToLineItems([raw], adminSettings).items[0] ?? raw
      : raw;
  };

  const selectedPreview = buildPreviewItem(selectedId, quantity);

  const handleConfirm = () => {
    onInsertCgmp(selectedPreview);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden my-6 flex flex-col">
        <div className="p-5 border-b border-border bg-muted/30 flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                Insertar Cuadro General de Mando y Protección (CGMP)
              </h2>
              <p className="text-xs text-muted-foreground">
                REBT ITC-BT-17 · Cumple automáticamente el control de protecciones del Paso 4.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
            aria-label="Cerrar selector CGMP"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto max-h-[70vh]">
          {locations.length > 1 && (
            <div className="p-3 rounded-xl border border-primary/20 bg-primary/5 space-y-1.5">
              <label className="text-xs font-bold text-primary flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                Ubicación del Cuadro en el Inmueble:
              </label>
              <select
                value={effectiveLocId}
                onChange={(e) => setSelectedLocId(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-medium"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.path}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2.5">
            {CGMP_PRESETS.map((preset) => {
              const preview = buildPreviewItem(preset.id, 1);
              const isSelected = selectedId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelectedId(preset.id)}
                  className={cn(
                    'w-full p-4 rounded-xl border text-left transition-all space-y-1.5',
                    isSelected
                      ? 'border-primary bg-primary/10 ring-1 ring-primary'
                      : 'border-border bg-background hover:bg-muted/40'
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-sm font-bold text-foreground block">
                        {preset.name}
                      </span>
                      <span className="text-xs font-medium text-primary block mt-0.5">
                        {preset.summary}
                      </span>
                    </div>
                    <span className="text-sm font-mono font-extrabold text-foreground shrink-0">
                      {formatCurrency(preview.unitCost)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-4 p-3 rounded-xl border border-border bg-muted/20">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Incluye aparamenta modular + mano de obra ({selectedPreview.components[1]?.yieldQuantity ?? 0} h).</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-semibold">Cantidad:</span>
              <div className="w-24">
                <NumericInput
                  mode="integer"
                  min={1}
                  max={50}
                  value={quantity}
                  onChange={(v) => setQuantity(Math.max(1, v))}
                  suffix="ud"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-border bg-muted/20 flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            Total Coste Directo:{' '}
            <strong className="font-mono text-primary text-sm">
              {formatCurrency(selectedPreview.totalCost)}
            </strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 shadow-xs"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Insertar CGMP</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
