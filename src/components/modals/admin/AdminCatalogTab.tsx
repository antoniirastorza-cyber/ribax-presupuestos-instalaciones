import { useMemo, useRef, useState } from 'react';
import Decimal from 'decimal.js';
import {
  AlertCircle,
  CheckCircle2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Store,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { Discipline } from '../../../types/domain';
import { cn } from '../../../lib/utils';
import { formatCurrency } from '../../../lib/math/money';
import {
  BASE_COMPONENTS_CATALOG,
  DEFAULT_LABOR_ONLY_BY_ID,
  DEFAULT_LABOR_WITH_MATERIALS_BY_ID,
  calculateSupplierNetCost,
  findBestSupplierForComponent,
  resolveEffectiveComponentCost,
  syncSupplierMatrixToMaterialOverrides,
  type ActiveSupplierSelections,
  type BaseMarketOverridesMap,
  type CanonicalLaborRoleId,
  type SupplierCompany,
  type SupplierPriceMatrix,
} from '../../../lib/catalog/base-catalog';
import {
  LocalAdminSettingsService,
  type AdminSettings,
  type LaborRateConfig,
  type MaterialOverrideConfig,
} from '../../../services/storage/admin-settings';
import { DictationInput, NumericInput } from '../../ui/SmartInputs';

export interface CatalogApplySummary {
  updatedCount: number;
  updatedComponentCount: number;
  averageDiscountPct: number;
}

interface AdminCatalogTabProps {
  settings: AdminSettings;
  adminService: LocalAdminSettingsService;
  onSettingsUpdated: (updated: AdminSettings, message: string) => void;
  onApplyToActiveEstimate?: (
    updated: AdminSettings
  ) => CatalogApplySummary | void;
}

const SUGGESTED_SUPPLIERS = ['Saltoki', 'Sonepar', 'Rexel', 'Obramat'];

const DISCIPLINE_FILTERS: Array<{ id: 'all' | Discipline; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'electricidad', label: 'Electricidad' },
  { id: 'fontaneria', label: 'Fontanería' },
  { id: 'climatizacion', label: 'Climatización' },
  { id: 'general', label: 'Maquinaria / Otros' },
];

function summarizeBaseMarketOverrides(overrides: BaseMarketOverridesMap): {
  editedCount: number;
  discountedCount: number;
  avgDiscountPct: number;
} {
  let editedCount = 0;
  let discountedCount = 0;
  let dtoSum = new Decimal(0);

  for (const ov of Object.values(overrides)) {
    if (!ov) continue;
    editedCount += 1;
    const dto = ov.discountPct ?? 0;
    if (dto > 0) {
      discountedCount += 1;
      dtoSum = dtoSum.plus(dto);
    }
  }

  const avgDiscountPct =
    discountedCount > 0
      ? dtoSum.dividedBy(discountedCount).toDecimalPlaces(2).toNumber()
      : 0;

  return { editedCount, discountedCount, avgDiscountPct };
}

export function AdminCatalogTab({
  settings,
  adminService,
  onSettingsUpdated,
  onApplyToActiveEstimate,
}: AdminCatalogTabProps) {
  const initialBaseOverrides = settings.baseMarketOverrides ?? {};
  const initialSummary = summarizeBaseMarketOverrides(initialBaseOverrides);

  const [laborRates, setLaborRates] = useState<LaborRateConfig[]>(
    settings.laborRates
  );
  const [suppliers, setSuppliers] = useState<SupplierCompany[]>(
    settings.suppliers ?? []
  );
  const [matrix, setMatrix] = useState<SupplierPriceMatrix>(
    settings.supplierPriceMatrix ?? {}
  );
  const [activeSelections, setActiveSelections] =
    useState<ActiveSupplierSelections>(settings.activeSupplierSelections ?? {});
  const [baseMarketOverrides, setBaseMarketOverrides] =
    useState<BaseMarketOverridesMap>(initialBaseOverrides);
  const [batchBaseDiscountPct, setBatchBaseDiscountPct] = useState<number>(
    initialSummary.avgDiscountPct
  );
  const batchBaseDiscountRef = useRef<number>(initialSummary.avgDiscountPct);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [materialOverrides, setMaterialOverrides] = useState<
    MaterialOverrideConfig[]
  >(settings.materialOverrides ?? []);

  // Filtros catálogo
  const [searchTerm, setSearchTerm] = useState('');
  const [disciplineFilter, setDisciplineFilter] = useState<'all' | Discipline>(
    'all'
  );

  // Añadir nuevo proveedor
  const [newSupplierName, setNewSupplierName] = useState('');

  // Añadir material personalizado extra (fuera del catálogo base)
  const [showNewMaterialForm, setShowNewMaterialForm] = useState(false);
  const [newMatName, setNewMatName] = useState('');
  const [newMatPvp, setNewMatPvp] = useState(0);
  const [newMatDiscount, setNewMatDiscount] = useState(0);

  const catalogResourceIds = useMemo(
    () => new Set(BASE_COMPONENTS_CATALOG.map((c) => c.resourceId)),
    []
  );

  const customExtraMaterials = useMemo(
    () =>
      materialOverrides.filter((m) => !catalogResourceIds.has(m.resourceId)),
    [materialOverrides, catalogResourceIds]
  );

  const catalogCounts = useMemo(() => {
    const counts: Record<'all' | Discipline, number> = {
      all: BASE_COMPONENTS_CATALOG.length,
      electricidad: 0,
      fontaneria: 0,
      climatizacion: 0,
      general: 0,
    };
    for (const item of BASE_COMPONENTS_CATALOG) {
      counts[item.discipline] = (counts[item.discipline] ?? 0) + 1;
    }
    return counts;
  }, []);

  const filteredCatalog = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return BASE_COMPONENTS_CATALOG.filter((item) => {
      if (
        disciplineFilter !== 'all' &&
        item.discipline !== disciplineFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [searchTerm, disciplineFilter]);

  const activeBaseSummary = useMemo(
    () => summarizeBaseMarketOverrides(baseMarketOverrides),
    [baseMarketOverrides]
  );

  const handleAddSupplier = (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    if (
      suppliers.some(
        (s) => s.name.trim().toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      return;
    }
    const created: SupplierCompany = {
      id: `sup-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name: trimmed,
    };
    setSuppliers((prev) => [...prev, created]);
    setNewSupplierName('');
    setHasUnsavedChanges(true);
  };

  const handleRemoveSupplier = (supplierId: string) => {
    setSuppliers((prev) => prev.filter((s) => s.id !== supplierId));
    setMatrix((prev) => {
      const next: SupplierPriceMatrix = {};
      for (const [resId, row] of Object.entries(prev)) {
        const rowCopy = { ...row };
        delete rowCopy[supplierId];
        next[resId] = rowCopy;
      }
      return next;
    });
    setActiveSelections((prev) => {
      const next = { ...prev };
      for (const [resId, selectedId] of Object.entries(next)) {
        if (selectedId === supplierId) {
          next[resId] = 'base';
        }
      }
      return next;
    });
    setHasUnsavedChanges(true);
  };

  const handleQuoteChange = (
    resourceId: string,
    supplierId: string,
    patch: { pvpPrice?: number; discountPercent?: number }
  ) => {
    setMatrix((prev) => {
      const currentRow = prev[resourceId] ?? {};
      const currentEntry = currentRow[supplierId] ?? {
        pvpPrice: 0,
        discountPercent: 0,
        netCost: 0,
      };
      const nextPvp = patch.pvpPrice ?? currentEntry.pvpPrice;
      const nextDto = patch.discountPercent ?? currentEntry.discountPercent;
      const nextNet = calculateSupplierNetCost(nextPvp, nextDto);

      return {
        ...prev,
        [resourceId]: {
          ...currentRow,
          [supplierId]: {
            pvpPrice: nextPvp,
            discountPercent: nextDto,
            netCost: nextNet,
          },
        },
      };
    });
    setHasUnsavedChanges(true);
  };

  const handleBaseMarketChange = (
    resourceId: string,
    defaultMarketPrice: number,
    patch: { pvp?: number; discountPct?: number }
  ) => {
    setBaseMarketOverrides((prev) => {
      const curr = prev[resourceId] ?? {};
      const nextPvp = patch.pvp !== undefined ? patch.pvp : curr.pvp;
      const nextDto =
        patch.discountPct !== undefined
          ? Math.max(0, Math.min(95, patch.discountPct))
          : curr.discountPct;

      const matchesDefaultPvp =
        nextPvp === undefined || nextPvp === defaultMarketPrice;
      const matchesDefaultDto = nextDto === undefined || nextDto === 0;

      if (matchesDefaultPvp && matchesDefaultDto) {
        const copy = { ...prev };
        delete copy[resourceId];
        return copy;
      }

      return {
        ...prev,
        [resourceId]: {
          pvp: nextPvp,
          discountPct: nextDto,
        },
      };
    });
    setHasUnsavedChanges(true);
  };

  const buildUpdatedSettings = (overrides?: {
    laborRates?: LaborRateConfig[];
    suppliers?: SupplierCompany[];
    matrix?: SupplierPriceMatrix;
    activeSelections?: ActiveSupplierSelections;
    baseMarketOverrides?: BaseMarketOverridesMap;
    materialOverrides?: MaterialOverrideConfig[];
  }): AdminSettings => {
    const nextLaborRates = overrides?.laborRates ?? laborRates;
    const nextSuppliers = overrides?.suppliers ?? suppliers;
    const nextMatrix = overrides?.matrix ?? matrix;
    const nextSelections = overrides?.activeSelections ?? activeSelections;
    const nextBaseMarket = overrides?.baseMarketOverrides ?? baseMarketOverrides;
    const nextMatOverrides = overrides?.materialOverrides ?? materialOverrides;

    const syncedOverrides = syncSupplierMatrixToMaterialOverrides(
      nextMatOverrides,
      nextSuppliers,
      nextMatrix,
      nextSelections,
      nextBaseMarket
    );

    return {
      ...settings,
      laborRates: nextLaborRates,
      suppliers: nextSuppliers,
      supplierPriceMatrix: nextMatrix,
      activeSupplierSelections: nextSelections,
      baseMarketOverrides: nextBaseMarket,
      materialOverrides: syncedOverrides,
    };
  };

  const persistBaseMarketOverrides = async (
    nextBaseMarket: BaseMarketOverridesMap,
    message: string
  ) => {
    setBaseMarketOverrides(nextBaseMarket);
    const updated = buildUpdatedSettings({
      baseMarketOverrides: nextBaseMarket,
    });
    await adminService.saveAdminSettings(updated);
    setMaterialOverrides(updated.materialOverrides);
    setHasUnsavedChanges(false);
    onSettingsUpdated(updated, message);
  };

  const handleResetBaseMarketItem = async (resourceId: string) => {
    if (!(resourceId in baseMarketOverrides)) return;
    const copy = { ...baseMarketOverrides };
    delete copy[resourceId];
    await persistBaseMarketOverrides(
      copy,
      'Precio y descuento de Base Mercado restaurados al catálogo original y guardados.'
    );
  };

  const handleApplyBatchBaseDiscount = async () => {
    const rawPct = batchBaseDiscountRef.current;
    const cleanDto = Math.max(0, Math.min(95, Number.isFinite(rawPct) ? rawPct : 0));
    setBatchBaseDiscountPct(cleanDto);

    const next = { ...baseMarketOverrides };
    for (const comp of filteredCatalog) {
      const existingPvp = next[comp.resourceId]?.pvp;
      if (
        cleanDto === 0 &&
        (existingPvp === undefined || existingPvp === comp.baseMarketPrice)
      ) {
        delete next[comp.resourceId];
      } else {
        next[comp.resourceId] = {
          ...(existingPvp !== undefined ? { pvp: existingPvp } : {}),
          discountPct: cleanDto,
        };
      }
    }

    const msg =
      cleanDto > 0
        ? `Descuento Base Mercado del ${cleanDto}% aplicado a ${filteredCatalog.length} componente(s) y guardado.`
        : `Descuento Base Mercado restablecido al 0% en ${filteredCatalog.length} componente(s) y guardado.`;
    await persistBaseMarketOverrides(next, msg);
  };

  const handleResetAllFilteredBaseMarket = async () => {
    const next = { ...baseMarketOverrides };
    for (const comp of filteredCatalog) {
      delete next[comp.resourceId];
    }
    batchBaseDiscountRef.current = 0;
    setBatchBaseDiscountPct(0);
    await persistBaseMarketOverrides(
      next,
      `Valores originales de Base Mercado restaurados en ${filteredCatalog.length} componente(s) y guardados.`
    );
  };

  const handleSaveAllCatalog = async () => {
    const updated = buildUpdatedSettings();
    await adminService.saveAdminSettings(updated);
    setMaterialOverrides(updated.materialOverrides);
    setHasUnsavedChanges(false);
    onSettingsUpdated(
      updated,
      'Catálogo multiproveedor y tarifas de mano de obra guardados.'
    );
  };

  const handleApplyToBudget = async () => {
    const updated = buildUpdatedSettings();
    await adminService.saveAdminSettings(updated);
    setMaterialOverrides(updated.materialOverrides);
    setHasUnsavedChanges(false);
    const applySummary = onApplyToActiveEstimate?.(updated);

    let msg =
      'Catálogo guardado y aplicado al presupuesto activo. Escalera REA recalculada.';
    if (applySummary) {
      if (applySummary.updatedCount > 0) {
        const dtoText =
          applySummary.averageDiscountPct > 0
            ? ` (dto. medio ${applySummary.averageDiscountPct.toFixed(1)}%)`
            : '';
        msg = `Guardado y aplicado al presupuesto activo: ${applySummary.updatedCount} partida(s) / ${applySummary.updatedComponentCount} componente(s) actualizados${dtoText}.`;
      } else {
        msg =
          'Catálogo guardado en este dispositivo. El presupuesto activo no tenía partidas con cambios pendientes.';
      }
    }
    onSettingsUpdated(updated, msg);
  };

  return (
    <div className="space-y-6">
      {/* BARRA STICKY SIEMPRE VISIBLE PARA GUARDAR Y APLICAR */}
      <div className="sticky top-0 z-20 -mx-1 px-3.5 py-2.5 rounded-xl border border-border bg-card/95 backdrop-blur-xs shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {hasUnsavedChanges ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              Cambios pendientes sin guardar
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              Catálogo y tarifas guardados
            </span>
          )}

          {activeBaseSummary.discountedCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 font-mono text-[11px] font-bold">
              Dto. Base Mercado: {activeBaseSummary.discountedCount}/{catalogCounts.all} refs (media{' '}
              {activeBaseSummary.avgDiscountPct.toFixed(1)}%)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSaveAllCatalog}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 shrink-0 shadow-2xs"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Guardar Tarifas y Catálogo</span>
          </button>

          {onApplyToActiveEstimate && (
            <button
              type="button"
              onClick={handleApplyToBudget}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-500/25 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Aplicar al presupuesto activo</span>
            </button>
          )}
        </div>
      </div>

      {/* 1. TARIFAS DE MANO DE OBRA */}
      <div className="space-y-3">
        <div>
          <h4 className="text-sm font-bold flex items-center gap-2">
            <Wrench className="w-4 h-4 text-primary" />
            Coste/Hora por Categoría Profesional (€/h)
          </h4>
          <p className="text-xs text-muted-foreground">
            Se aplica como coste empresa/hora al generar partidas nuevas o recalcular desde Admin.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {laborRates.map((lr, idx) => {
            const canonicalId = lr.id as CanonicalLaborRoleId;
            const withMaterialsVal =
              lr.rateWithMaterials ??
              lr.hourlyRate ??
              DEFAULT_LABOR_WITH_MATERIALS_BY_ID[canonicalId] ??
              28;
            const laborOnlyVal =
              lr.rateLaborOnly ??
              DEFAULT_LABOR_ONLY_BY_ID[canonicalId] ??
              37;

            return (
              <div
                key={lr.id}
                className="p-3.5 rounded-xl border border-border bg-card space-y-2.5"
              >
                <span className="text-xs font-bold text-foreground block truncate">
                  {lr.role}
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <span className="text-[10px] font-semibold text-muted-foreground block mb-1">
                      Obra + Materiales (€/h)
                    </span>
                    <NumericInput
                      mode="decimal"
                      min={10}
                      max={150}
                      value={withMaterialsVal}
                      onChange={(val) => {
                        const updated = [...laborRates];
                        updated[idx] = {
                          ...lr,
                          hourlyRate: val,
                          rateWithMaterials: val,
                          rateLaborOnly: laborOnlyVal,
                        };
                        setLaborRates(updated);
                        setHasUnsavedChanges(true);
                      }}
                      suffix="€/h"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 block mb-1">
                      Solo Mano de Obra (€/h)
                    </span>
                    <NumericInput
                      mode="decimal"
                      min={10}
                      max={180}
                      value={laborOnlyVal}
                      onChange={(val) => {
                        const updated = [...laborRates];
                        updated[idx] = {
                          ...lr,
                          hourlyRate: withMaterialsVal,
                          rateWithMaterials: withMaterialsVal,
                          rateLaborOnly: val,
                        };
                        setLaborRates(updated);
                        setHasUnsavedChanges(true);
                      }}
                      suffix="€/h"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. CATÁLOGO BASE MULTIPROVEEDOR */}
      <div className="space-y-4 pt-4 border-t border-border">
        <div>
          <h4 className="text-sm font-bold flex items-center gap-2">
            <Package className="w-4 h-4 text-primary" />
            Catálogo de Componentes Base y Comparativa por Casa Comercial ({BASE_COMPONENTS_CATALOG.length})
          </h4>
          <p className="text-xs text-muted-foreground">
            Añade tus distribuidores (Saltoki, Sonepar, Rexel, Obramat...), introduce su PVP y % de descuento y elige qué proveedor aplicar al cálculo.
          </p>
        </div>

        {/* Gestión de Casas Comerciales / Proveedores */}
        <div className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-bold flex items-center gap-1.5 text-foreground">
              <Store className="w-3.5 h-3.5 text-primary" />
              Casas Comerciales / Proveedores ({suppliers.length})
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              {SUGGESTED_SUPPLIERS.filter(
                (name) =>
                  !suppliers.some(
                    (s) => s.name.toLowerCase() === name.toLowerCase()
                  )
              ).map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => handleAddSupplier(name)}
                  className="px-2 py-1 rounded-md border border-primary/30 bg-primary/10 text-primary text-[11px] font-semibold hover:bg-primary/20"
                >
                  + {name}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newSupplierName}
              onChange={(e) => setNewSupplierName(e.target.value)}
              placeholder="Otro distribuidor (ej. Electro Stocks, Salvador Escoda...)"
              className="flex-1 px-3 py-1.5 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              type="button"
              disabled={!newSupplierName.trim()}
              onClick={() => handleAddSupplier(newSupplierName)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Añadir Casa Comercial</span>
            </button>
          </div>

          {suppliers.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {suppliers.map((sup) => (
                <span
                  key={sup.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border bg-card text-xs font-semibold"
                >
                  <span>{sup.name}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSupplier(sup.id)}
                    className="text-muted-foreground hover:text-destructive"
                    title={`Quitar columna de ${sup.name}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Filtros de búsqueda y disciplina */}
        <div className="space-y-2">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar cable, enchufe, caldera, multicapa, PVC, split, aerotermia..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DISCIPLINE_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDisciplineFilter(f.id)}
                  className={cn(
                    'px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap',
                    disciplineFilter === f.id
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card border-border text-muted-foreground hover:text-foreground'
                  )}
                >
                  {f.label} ({catalogCounts[f.id]})
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              Mostrando <strong className="text-foreground">{filteredCatalog.length}</strong> de{' '}
              <strong className="text-foreground">{catalogCounts.all}</strong> componentes base
              {suppliers.length > 1 && ' · Desliza la tabla para ver todos los proveedores'}
            </span>

            <div className="flex flex-wrap items-center gap-1.5 bg-muted/30 px-2.5 py-1.5 rounded-lg border border-border">
              <span className="font-semibold text-foreground">
                Dto. general Base Mercado:
              </span>
              <div className="w-20">
                <NumericInput
                  mode="decimal"
                  min={0}
                  max={95}
                  value={batchBaseDiscountPct}
                  onChange={(val) => {
                    batchBaseDiscountRef.current = val;
                    setBatchBaseDiscountPct(val);
                  }}
                  suffix="%"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyBatchBaseDiscount}
                className="px-2.5 py-1 rounded-md bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 font-semibold transition-colors"
              >
                Aplicar a filtrados ({filteredCatalog.length})
              </button>
              <button
                type="button"
                onClick={handleResetAllFilteredBaseMarket}
                title="Restaurar PVP original y 0% dto. en los componentes filtrados"
                className="px-2 py-1 rounded-md border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground font-medium"
              >
                Restaurar base
              </button>
            </div>
          </div>
        </div>

        {/* Tabla Comparativa Multiproveedor */}
        <div className="overflow-auto rounded-xl border border-border max-h-[44vh] min-h-[200px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-muted border-b border-border shadow-2xs">
              <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="py-2.5 px-3 font-bold min-w-[210px]">
                  Componente Base
                </th>
                <th className="py-2.5 px-3 font-bold min-w-[185px] border-l border-border">
                  Base Mercado (PVP € / Dto % / Neto)
                </th>
                {suppliers.map((sup) => (
                  <th
                    key={sup.id}
                    className="py-2.5 px-3 font-bold min-w-[180px] border-l border-border"
                  >
                    {sup.name} (PVP / Dto% / Neto)
                  </th>
                ))}
                <th className="py-2.5 px-3 font-bold min-w-[175px] border-l border-border">
                  Fuente Activa
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-card">
              {filteredCatalog.map((comp) => {
                const best = findBestSupplierForComponent(
                  comp.resourceId,
                  suppliers,
                  matrix
                );
                const effective = resolveEffectiveComponentCost(
                  comp,
                  suppliers,
                  matrix,
                  activeSelections,
                  baseMarketOverrides
                );
                const selectedVal = activeSelections[comp.resourceId] ?? 'base';
                const baseOv = baseMarketOverrides[comp.resourceId];
                const basePvp = baseOv?.pvp ?? comp.baseMarketPrice;
                const baseDto = baseOv?.discountPct ?? 0;
                const baseNet = calculateSupplierNetCost(basePvp, baseDto);
                const isBaseEdited =
                  basePvp !== comp.baseMarketPrice || baseDto > 0;

                return (
                  <tr key={comp.resourceId} className="hover:bg-muted/20">
                    <td className="py-2.5 px-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-muted text-muted-foreground">
                          {comp.code}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          ({comp.unit})
                        </span>
                      </div>
                      <span className="font-semibold text-foreground block mt-0.5">
                        {comp.name}
                      </span>
                      {comp.notes && (
                        <span className="text-[10px] text-muted-foreground block">
                          {comp.notes}
                        </span>
                      )}
                    </td>

                    <td className="py-2 px-2.5 border-l border-border align-top space-y-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        <div>
                          <span className="text-[9px] text-muted-foreground block">
                            PVP €
                          </span>
                          <NumericInput
                            mode="decimal"
                            min={0}
                            max={99999}
                            value={basePvp}
                            onChange={(val) =>
                              handleBaseMarketChange(
                                comp.resourceId,
                                comp.baseMarketPrice,
                                { pvp: val }
                              )
                            }
                          />
                        </div>
                        <div>
                          <span className="text-[9px] text-muted-foreground block">
                            Dto %
                          </span>
                          <NumericInput
                            mode="decimal"
                            min={0}
                            max={95}
                            value={baseDto}
                            onChange={(val) =>
                              handleBaseMarketChange(
                                comp.resourceId,
                                comp.baseMarketPrice,
                                { discountPct: val }
                              )
                            }
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-muted-foreground">
                          Neto:{' '}
                          <strong
                            className={cn(
                              isBaseEdited ? 'text-primary' : 'text-foreground'
                            )}
                          >
                            {formatCurrency(baseNet)}
                          </strong>
                        </span>
                        {isBaseEdited && (
                          <button
                            type="button"
                            onClick={() => handleResetBaseMarketItem(comp.resourceId)}
                            title={`Restaurar catálogo (${formatCurrency(comp.baseMarketPrice)})`}
                            className="p-0.5 rounded text-muted-foreground hover:text-primary hover:bg-muted"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>

                    {suppliers.map((sup) => {
                      const entry = matrix[comp.resourceId]?.[sup.id] ?? {
                        pvpPrice: 0,
                        discountPercent: 0,
                        netCost: 0,
                      };
                      const isBest =
                        best?.supplierId === sup.id && entry.pvpPrice > 0;

                      return (
                        <td
                          key={sup.id}
                          className={cn(
                            'py-2 px-2.5 border-l border-border align-top space-y-1.5',
                            isBest && 'bg-emerald-500/10'
                          )}
                        >
                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <span className="text-[9px] text-muted-foreground block">
                                PVP €
                              </span>
                              <NumericInput
                                mode="decimal"
                                min={0}
                                max={99999}
                                value={entry.pvpPrice}
                                onChange={(val) =>
                                  handleQuoteChange(comp.resourceId, sup.id, {
                                    pvpPrice: val,
                                  })
                                }
                              />
                            </div>
                            <div>
                              <span className="text-[9px] text-muted-foreground block">
                                Dto %
                              </span>
                              <NumericInput
                                mode="decimal"
                                min={0}
                                max={100}
                                value={entry.discountPercent}
                                onChange={(val) =>
                                  handleQuoteChange(comp.resourceId, sup.id, {
                                    discountPercent: val,
                                  })
                                }
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span className="text-muted-foreground">Neto:</span>
                            <span
                              className={cn(
                                'font-bold',
                                isBest
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : entry.pvpPrice > 0
                                  ? 'text-foreground'
                                  : 'text-muted-foreground'
                              )}
                            >
                              {entry.pvpPrice > 0
                                ? formatCurrency(entry.netCost)
                                : '-'}
                              {isBest && ' ★'}
                            </span>
                          </div>
                        </td>
                      );
                    })}

                    <td className="py-2.5 px-3 border-l border-border align-top space-y-1">
                      <select
                        value={selectedVal}
                        onChange={(e) => {
                          setActiveSelections((prev) => ({
                            ...prev,
                            [comp.resourceId]: e.target.value,
                          }));
                          setHasUnsavedChanges(true);
                        }}
                        className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        <option value="base">
                          Base Mercado ({formatCurrency(baseNet)})
                        </option>
                        {suppliers.map((sup) => {
                          const q = matrix[comp.resourceId]?.[sup.id];
                          const disabled = !q || q.pvpPrice <= 0;
                          return (
                            <option
                              key={sup.id}
                              value={sup.id}
                              disabled={disabled}
                            >
                              {sup.name}
                              {q && q.pvpPrice > 0
                                ? ` (${formatCurrency(q.netCost)})`
                                : ' (sin precio)'}
                            </option>
                          );
                        })}
                      </select>

                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-muted-foreground">Aplicado:</span>
                        <span className="font-mono font-bold text-primary flex items-center gap-1">
                          {effective.sourceType === 'supplier' && (
                            <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                          )}
                          {formatCurrency(effective.netCost)}
                        </span>
                      </div>
                      {effective.discountPercent > 0 && (
                        <div className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 text-right">
                          PVP {formatCurrency(effective.pvpPrice)} -{' '}
                          {effective.discountPercent.toFixed(1)}% dto.
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. MATERIALES PERSONALIZADOS ADICIONALES */}
      <div className="space-y-3 pt-4 border-t border-border">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-bold">
              Materiales Personalizados Extra (PVP y Descuento)
            </h4>
            <p className="text-xs text-muted-foreground">
              Referencias adicionales fuera del catálogo estándar.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewMaterialForm(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Añadir Material</span>
          </button>
        </div>

        {showNewMaterialForm && (
          <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-primary">
                Nuevo Material Personalizado
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowNewMaterialForm(false);
                  setNewMatName('');
                  setNewMatPvp(0);
                  setNewMatDiscount(0);
                }}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Cancelar
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold block mb-1">
                  Nombre / Referencia:
                </label>
                <DictationInput
                  value={newMatName}
                  onChange={setNewMatName}
                  placeholder="ej. Magnetotérmico curva C 25A"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-1">
                  PVP Tarifa (€):
                </label>
                <NumericInput
                  mode="decimal"
                  min={0}
                  max={99999}
                  value={newMatPvp}
                  onChange={setNewMatPvp}
                  suffix="€"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-1">
                  Descuento (%):
                </label>
                <NumericInput
                  mode="decimal"
                  min={0}
                  max={99.99}
                  value={newMatDiscount}
                  onChange={setNewMatDiscount}
                  suffix="%"
                />
              </div>
            </div>
            {newMatPvp > 0 && (
              <p className="text-[11px] font-mono text-primary font-bold">
                Coste Neto:{' '}
                {new Decimal(newMatPvp)
                  .times(new Decimal(1).minus(new Decimal(newMatDiscount).div(100)))
                  .toDecimalPlaces(2)
                  .toFixed(2)}{' '}
                €
              </p>
            )}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={!newMatName.trim() || newMatPvp <= 0}
                onClick={async () => {
                  const netCost = calculateSupplierNetCost(
                    newMatPvp,
                    newMatDiscount
                  );
                  const newMat: MaterialOverrideConfig = {
                    id: `mat-${Date.now()}`,
                    resourceId: `res-custom-${Date.now()}`,
                    name: newMatName.trim(),
                    pvpPrice: newMatPvp,
                    discountPercent: newMatDiscount,
                    netCost,
                  };
                  const updatedMats = [...materialOverrides, newMat];
                  setMaterialOverrides(updatedMats);
                  const updated = buildUpdatedSettings({
                    materialOverrides: updatedMats,
                  });
                  await adminService.saveAdminSettings(updated);
                  setMaterialOverrides(updated.materialOverrides);
                  setHasUnsavedChanges(false);
                  setShowNewMaterialForm(false);
                  setNewMatName('');
                  setNewMatPvp(0);
                  setNewMatDiscount(0);
                  onSettingsUpdated(
                    updated,
                    `Material "${newMat.name}" añadido.`
                  );
                }}
                className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
              >
                Guardar Material
              </button>
            </div>
          </div>
        )}

        {customExtraMaterials.length > 0 && (
          <div className="max-h-48 overflow-y-auto space-y-2">
            {customExtraMaterials.map((mat) => (
              <div
                key={mat.id}
                className="p-3 rounded-xl border border-border bg-card flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <span className="text-xs font-semibold text-foreground block truncate">
                    {mat.name}
                  </span>
                  <span className="text-[11px] text-muted-foreground font-mono">
                    PVP: {mat.pvpPrice.toFixed(2)} € • Dto:{' '}
                    {mat.discountPercent.toFixed(1)}% •{' '}
                    <span className="text-primary font-bold">
                      Neto: {mat.netCost.toFixed(2)} €
                    </span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const updatedMats = materialOverrides.filter(
                      (m) => m.id !== mat.id
                    );
                    const updated = buildUpdatedSettings({
                      materialOverrides: updatedMats,
                    });
                    await adminService.saveAdminSettings(updated);
                    setMaterialOverrides(updated.materialOverrides);
                    setHasUnsavedChanges(false);
                    onSettingsUpdated(updated, 'Material eliminado.');
                  }}
                  className="p-1 rounded text-muted-foreground hover:text-destructive shrink-0"
                  title="Eliminar material"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
