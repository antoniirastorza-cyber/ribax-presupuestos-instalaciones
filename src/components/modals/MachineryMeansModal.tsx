import { useState } from 'react';
import { CheckCircle2, Wrench, X } from 'lucide-react';
import type { Chapter, LineItem } from '../../types/domain';
import { cn } from '../../lib/utils';
import { formatCurrency, roundMoney, toDecimal } from '../../lib/math/money';
import {
  MACHINERY_PRESETS,
  createMachineryLineItem,
  type MachineryPreset,
} from '../../lib/catalog/machinery-and-cgmp';
import { applyAdminCostsToLineItems } from '../../lib/catalog/base-catalog';
import { LocalAdminSettingsService } from '../../services/storage/admin-settings';
import { DictationInput, DictationTextarea, NumericInput } from '../ui/SmartInputs';

interface MachineryMeansModalProps {
  isOpen: boolean;
  onClose: () => void;
  chapters: Chapter[];
  initialChapterId?: string | null;
  onInsertMachinery: (targetChapterId: string | null, item: LineItem) => void;
}

const adminService = new LocalAdminSettingsService();

export function MachineryMeansModal({
  isOpen,
  onClose,
  chapters,
  initialChapterId = null,
  onInsertMachinery,
}: MachineryMeansModalProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    MACHINERY_PRESETS[0].id
  );
  const [targetChapterOverride, setTargetChapterOverride] = useState<string | null>(
    null
  );
  const [name, setName] = useState(MACHINERY_PRESETS[0].name);
  const [description, setDescription] = useState(
    MACHINERY_PRESETS[0].description
  );
  const [unit, setUnit] = useState(MACHINERY_PRESETS[0].unit);
  const [quantity, setQuantity] = useState(1);
  const [unitCost, setUnitCost] = useState(MACHINERY_PRESETS[0].defaultRate);

  const effectiveTargetChapterId =
    targetChapterOverride ?? initialChapterId ?? chapters[0]?.id ?? '__new_general__';

  const handleCloseModal = () => {
    setTargetChapterOverride(null);
    onClose();
  };

  const applyPreset = async (preset: MachineryPreset | 'custom') => {
    if (preset === 'custom') {
      setSelectedPresetId('custom');
      setName('');
      setDescription('');
      setUnit('jornada');
      setQuantity(1);
      setUnitCost(60);
      return;
    }

    setSelectedPresetId(preset.id);
    setName(preset.name);
    setDescription(preset.description);
    setUnit(preset.unit);
    setQuantity(1);

    let effectiveRate = preset.defaultRate;
    try {
      const adminS = await adminService.getAdminSettings();
      const tempItem = createMachineryLineItem({
        code: preset.code,
        name: preset.name,
        description: preset.description,
        unit: preset.unit,
        quantity: 1,
        unitCost: preset.defaultRate,
        resourceId: preset.resourceId,
      });
      const updated = applyAdminCostsToLineItems([tempItem], adminS).items[0];
      if (updated) {
        effectiveRate = updated.unitCost;
      }
    } catch {
      // Keep default preset rate
    }
    setUnitCost(effectiveRate);
  };

  if (!isOpen) return null;

  const activePreset = MACHINERY_PRESETS.find((p) => p.id === selectedPresetId);
  const totalPreview = roundMoney(toDecimal(quantity).times(toDecimal(unitCost)));

  const handleConfirm = () => {
    if (!name.trim() || quantity <= 0) return;

    const chosenChap = chapters.find((c) => c.id === effectiveTargetChapterId);
    const codePrefix = chosenChap ? chosenChap.code : 'MAQ';
    const nextNum = chosenChap ? chosenChap.items.length + 1 : 1;
    const itemCode = `${codePrefix}.${nextNum < 10 ? '0' : ''}${nextNum}`;

    const item = createMachineryLineItem({
      code: itemCode,
      name,
      description,
      unit,
      quantity,
      unitCost,
      discipline:
        chosenChap?.discipline ?? activePreset?.disciplineHint ?? 'general',
      resourceId: activePreset?.resourceId,
    });

    onInsertMachinery(
      effectiveTargetChapterId === '__new_general__'
        ? null
        : effectiveTargetChapterId,
      item
    );
    handleCloseModal();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden my-6 max-h-[90vh] flex flex-col">
        <div className="p-5 border-b border-border bg-muted/30 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                Añadir Maquinaria y Medios Auxiliares
              </h2>
              <p className="text-xs text-muted-foreground">
                Se imputa explícitamente en &quot;Equipos / Otros&quot; dentro del Coste Directo (Paso 3).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
            aria-label="Cerrar modal de maquinaria"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* Presets de maquinaria */}
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
              1. Selecciona un medio auxiliar o define uno libre
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {MACHINERY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={cn(
                    'p-3 rounded-xl border text-left transition-all',
                    selectedPresetId === preset.id
                      ? 'border-primary bg-primary/10 ring-1 ring-primary'
                      : 'border-border bg-background hover:bg-muted/40'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">
                      {preset.name}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-primary shrink-0">
                      {formatCurrency(preset.defaultRate)}/{preset.unit}
                    </span>
                  </div>
                  <span className="text-[11px] text-muted-foreground line-clamp-1 block mt-0.5">
                    {preset.description}
                  </span>
                </button>
              ))}

              <button
                type="button"
                onClick={() => applyPreset('custom')}
                className={cn(
                  'p-3 rounded-xl border text-left transition-all',
                  selectedPresetId === 'custom'
                    ? 'border-primary bg-primary/10 ring-1 ring-primary'
                    : 'border-dashed border-border bg-background hover:bg-muted/40'
                )}
              >
                <span className="text-xs font-bold text-foreground block">
                  + Maquinaria / medio auxiliar personalizado
                </span>
                <span className="text-[11px] text-muted-foreground block mt-0.5">
                  Introduce manualmente equipo, grúa, elevador, contenedor o medio auxiliar libre.
                </span>
              </button>
            </div>
          </div>

          {/* Formulario editable */}
          <div className="p-4 rounded-xl border border-border bg-muted/15 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <label className="text-[11px] font-semibold block mb-1">
                  Concepto / Equipo *
                </label>
                <DictationInput
                  value={name}
                  onChange={setName}
                  placeholder="ej. Alquiler grupo electrógeno o plataforma elevadora"
                />
              </div>

              <div className="sm:col-span-5">
                <label className="text-[11px] font-semibold block mb-1">
                  Capítulo destino
                </label>
                <select
                  value={effectiveTargetChapterId}
                  onChange={(e) => setTargetChapterOverride(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="__new_general__">
                    + Crear capítulo &quot;Partidas Generales y Medios Auxiliares&quot;
                  </option>
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-semibold block mb-1">
                  Cantidad (jornadas / horas / uds)
                </label>
                <NumericInput
                  mode="decimal"
                  min={0.1}
                  max={999}
                  value={quantity}
                  onChange={setQuantity}
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold block mb-1">
                  Unidad
                </label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="jornada">jornada</option>
                  <option value="h">h (horas)</option>
                  <option value="ud">ud (unidad / servicio)</option>
                  <option value="día">día</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold block mb-1">
                  Coste Unitario (€ / {unit})
                </label>
                <NumericInput
                  mode="decimal"
                  min={0}
                  max={99999}
                  value={unitCost}
                  onChange={setUnitCost}
                  suffix="€"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Descripción técnica para el presupuesto y Hoja de Obra
              </label>
              <DictationTextarea
                rows={2}
                value={description}
                onChange={setDescription}
                placeholder="Detalle del alquiler o medio auxiliar..."
              />
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-border bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-muted-foreground">
            Coste Directo imputado a <strong>Equipos / Otros</strong>:{' '}
            <strong className="font-mono text-primary text-sm">
              {formatCurrency(totalPreview)}
            </strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCloseModal}
              className="px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!name.trim() || quantity <= 0}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Insertar Maquinaria / Medio</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
