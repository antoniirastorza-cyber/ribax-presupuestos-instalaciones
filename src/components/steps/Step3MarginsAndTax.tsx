import { useMemo } from 'react';
import {
  Percent,
  TrendingUp,
  Scale,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Info,
  Package,
  Clock,
  Wrench,
  Layers,
  Receipt,
  Building2,
  Sparkles,
} from 'lucide-react';
import type { Estimate, MaterialDiscountPolicy, VatRegimeType } from '../../types/domain';
import { cn } from '../../lib/utils';
import { formatCurrency, roundMoney, toDecimal } from '../../lib/math/money';
import {
  calculateFinancialScenarios,
  calculatePricingLadder,
  extractEstimateCostBreakdown,
  calculateChapterProfitability,
  recalculateEstimateFinancials,
  type PricingLadderInput,
} from '../../lib/math/pricing-ladder';
import { checkAeatReducedVatEligibility } from '../../lib/math/aeat-iva';
import { validateSpanishTaxId } from '../../lib/validation/spanish-tax-id';
import { NumericInput } from '../ui/SmartInputs';
import { ConceptHelpPopover } from '../ui/ConceptHelpPopover';

interface Step3Props {
  estimate: Estimate;
  onUpdateEstimate: (updater: (prev: Estimate) => Estimate) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
}

interface MarginPreset {
  id: string;
  label: string;
  description: string;
  ci: number;
  gg: number;
  bi: number;
}

const MARGIN_PRESETS: MarginPreset[] = [
  {
    id: 'standard',
    label: 'Estándar Edificación (5 / 13 / 6)',
    description: 'Coeficientes habituales LCSP / obra técnica',
    ci: 5,
    gg: 13,
    bi: 6,
  },
  {
    id: 'home-renovation',
    label: 'Reforma Vivienda (4 / 10 / 12)',
    description: 'Estructura ligera con margen comercial directo',
    ci: 4,
    gg: 10,
    bi: 12,
  },
  {
    id: 'competitive',
    label: 'Obra Competitiva (3 / 8 / 6)',
    description: 'Ajustado para licitación o cliente recurrente',
    ci: 3,
    gg: 8,
    bi: 6,
  },
  {
    id: 'maintenance',
    label: 'Mantenimiento / Urgencia (6 / 12 / 18)',
    description: 'Desplazamientos, medios y margen ampliado',
    ci: 6,
    gg: 12,
    bi: 18,
  },
];

function formatPct(value: number): string {
  return `${value.toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function getVatLabel(vatType: VatRegimeType): string {
  if (vatType === 'reducido_10') return 'IVA Reducido 10% (Vivienda)';
  if (vatType === 'isp_0') return 'IVA 0% (Inversión Sujeto Pasivo)';
  return 'IVA General 21%';
}

export function Step3MarginsAndTax({
  estimate,
  onUpdateEstimate,
  onPrevStep,
  onNextStep,
}: Step3Props) {
  // 1. Real-time direct cost breakdown from chapters
  const costBreakdown = useMemo(
    () => extractEstimateCostBreakdown(estimate.chapters),
    [estimate.chapters]
  );

  const isNaturalPersonOrCommunity =
    estimate.financials.aeatIsNaturalPersonOrCommunity ?? true;
  const isDwellingOverTwoYears = estimate.financials.aeatDwellingOverTwoYears ?? true;
  const commercialDiscountPct = estimate.financials.commercialDiscountPercentage ?? 0;
  const contingencyPct = estimate.financials.contingencyPct ?? 0;
  const activeScenario =
    estimate.financials.activeScenario ?? (contingencyPct > 0 ? 'with_contingency' : 'base');
  const laborOnlyMode = Boolean(estimate.financials.laborOnlyMode);
  const materialDiscountPolicy: MaterialDiscountPolicy =
    estimate.financials.materialDiscountPolicy ?? 'retain_discount_on_pvp';

  // 2. Live financial ladder synchronized with chapters & persisted parameters
  const liveFinancials = useMemo(
    () =>
      calculatePricingLadder({
        directCostTotal: costBreakdown.directCostTotal,
        materialCostTotal: costBreakdown.materialCostTotal,
        grossMaterialCostTotal: costBreakdown.grossMaterialCostTotal,
        laborCostTotal: costBreakdown.laborCostTotal,
        laborHoursTotal: costBreakdown.laborHoursTotal,
        machineryCostTotal: costBreakdown.machineryCostTotal,
        indirectCostPercentage: estimate.financials.indirectCostPercentage,
        contingencyPct,
        activeScenario,
        laborOnlyMode,
        materialDiscountPolicy,
        overheadPercentage: estimate.financials.overheadPercentage,
        industrialProfitPercentage: estimate.financials.industrialProfitPercentage,
        commercialDiscountPercentage: commercialDiscountPct,
        vatType: estimate.financials.vatType,
        clientSuppliedMaterials: estimate.financials.clientSuppliedMaterials,
        aeatIsNaturalPersonOrCommunity: isNaturalPersonOrCommunity,
        aeatDwellingOverTwoYears: isDwellingOverTwoYears,
      }),
    [
      costBreakdown,
      estimate.financials.indirectCostPercentage,
      estimate.financials.overheadPercentage,
      estimate.financials.industrialProfitPercentage,
      estimate.financials.vatType,
      estimate.financials.clientSuppliedMaterials,
      commercialDiscountPct,
      contingencyPct,
      activeScenario,
      laborOnlyMode,
      materialDiscountPolicy,
      isNaturalPersonOrCommunity,
      isDwellingOverTwoYears,
    ]
  );

  // 2b. Live Base vs With-Contingency scenario comparison
  const scenarioComparison = useMemo(
    () => calculateFinancialScenarios(estimate),
    [estimate]
  );

  // 3. Live AEAT 40% eligibility evaluation
  const aeatCheck = useMemo(
    () =>
      checkAeatReducedVatEligibility({
        netTaxBase: liveFinancials.netTaxBase,
        materialCost: costBreakdown.materialCostTotal,
        clientSuppliedMaterials: liveFinancials.clientSuppliedMaterials,
        isNaturalPersonOrCommunity,
        isDwellingOverTwoYears,
      }),
    [
      liveFinancials.netTaxBase,
      liveFinancials.clientSuppliedMaterials,
      costBreakdown.materialCostTotal,
      isNaturalPersonOrCommunity,
      isDwellingOverTwoYears,
    ]
  );

  // 4. Chapter-level profitability rows reconciled to exact global Net Tax Base
  const chapterRows = useMemo(
    () => calculateChapterProfitability(estimate.chapters, liveFinancials),
    [estimate.chapters, liveFinancials]
  );

  // Contextual Step 1 hints for AEAT check
  const clientTaxCheck = useMemo(
    () => validateSpanishTaxId(estimate.client.nifCif),
    [estimate.client.nifCif]
  );
  const isClientCompanyCif =
    clientTaxCheck.isValid &&
    clientTaxCheck.type === 'CIF' &&
    !estimate.client.nifCif.trim().toUpperCase().startsWith('H'); // H = Comunidad de Propietarios
  const isCommercialBuilding =
    estimate.project.buildingStructure?.propertyType === 'commercial_industrial';

  // Persist every change automatically in IndexedDB via AppShell
  const updateFinancials = (patch: Partial<PricingLadderInput>) => {
    onUpdateEstimate((prev) => recalculateEstimateFinancials(prev, patch));
  };

  // Derived UI helpers (using Decimal)
  const cdTotal = liveFinancials.directCost;
  const matSharePct =
    cdTotal > 0
      ? roundMoney(toDecimal(costBreakdown.materialCostTotal).dividedBy(cdTotal).times(100))
      : 0;
  const labSharePct =
    cdTotal > 0
      ? roundMoney(toDecimal(costBreakdown.laborCostTotal).dividedBy(cdTotal).times(100))
      : 0;
  const machSharePct =
    cdTotal > 0
      ? Math.max(0, roundMoney(toDecimal(100).minus(matSharePct).minus(labSharePct)))
      : 0;

  const effectivePassCoefficient =
    cdTotal > 0
      ? toDecimal(liveFinancials.netTaxBase).dividedBy(cdTotal).toDecimalPlaces(3).toNumber()
      : 0;

  const aeatHeadroomAmount = Math.max(
    0,
    roundMoney(
      toDecimal(aeatCheck.maxAllowedMaterialCost).minus(aeatCheck.effectiveMaterialCost)
    )
  );
  const aeatBarVisualPct = Math.min(100, aeatCheck.materialRatioPercentage);

  const hasChaptersWithCosts = estimate.chapters.length > 0 && cdTotal > 0;
  const isForcingReduced10 =
    liveFinancials.vatType === 'reducido_10' && !aeatCheck.isValid;

  const grossMarginAmount = liveFinancials.grossMarginAmount ?? 0;
  const grossMarginOnSalePct = liveFinancials.grossMarginOnSalePercentage ?? 0;
  const grossMarginOnCostPct = liveFinancials.grossMarginOnCostPercentage ?? 0;
  const netProfitAmount = liveFinancials.netProfitAmount ?? 0;
  const netProfitOnSalePct = liveFinancials.netProfitOnSalePercentage ?? 0;
  const netProfitOnCostPct = liveFinancials.netProfitOnCostPercentage ?? 0;
  const executionCost = liveFinancials.executionCost ?? 0;
  const contingencyAmount = liveFinancials.contingencyAmount ?? 0;
  const executionWithContingency =
    liveFinancials.executionCostWithContingency ?? executionCost;
  const grossSaleSubtotal = liveFinancials.grossSaleSubtotal ?? 0;
  const commercialDiscountAmount = liveFinancials.commercialDiscountAmount ?? 0;
  const materialDiscountSavings = liveFinancials.materialDiscountSavings ?? 0;
  const grossMaterialCostTotal =
    liveFinancials.grossMaterialCostTotal ?? costBreakdown.materialCostTotal;
  const averageMaterialDiscountPct = liveFinancials.averageMaterialDiscountPct ?? 0;
  const saleDirectCost = liveFinancials.saleDirectCost ?? cdTotal;
  const hasRetainedDiscount =
    !laborOnlyMode &&
    materialDiscountSavings > 0 &&
    materialDiscountPolicy === 'retain_discount_on_pvp';

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-8">
      {/* CABECERA DEL PASO 3 */}
      <div className="bg-card text-card-foreground border border-border rounded-xl p-5 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Percent className="w-5 h-5 text-primary" />
            Paso 3: Márgenes Comerciales, Escalera REA y Fiscalidad AEAT
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Ajusta tus coeficientes de paso, evalúa el límite legal del 40% en materiales para IVA al 10% y revisa la rentabilidad real por capítulo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onPrevStep}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs sm:text-sm font-semibold transition-colors shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver a Mediciones</span>
          </button>
          <button
            type="button"
            onClick={onNextStep}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs sm:text-sm font-semibold hover:opacity-90 transition-opacity shadow-xs"
          >
            <span>Continuar a Auditoría</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* AVISO SI NO HAY PARTIDAS NI COSTE DIRECTO TODAVÍA */}
      {!hasChaptersWithCosts && (
        <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>Sin costes directos registrados todavía:</strong> puedes preconfigurar aquí tus porcentajes de margen e IVA, y en cuanto añadas partidas en el Paso 2 todos los importes se calcularán automáticamente.
            </span>
          </div>
          <button
            type="button"
            onClick={onPrevStep}
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition-colors shrink-0"
          >
            Ir al Paso 2: Mediciones
          </button>
        </div>
      )}

      {/* 4 KPI CARDS RESUMEN */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-card border border-border rounded-xl shadow-xs">
          <span className="text-xs text-muted-foreground block font-medium mb-1">
            Coste Directo Total (CD)
          </span>
          <span className="text-xl sm:text-2xl font-black font-mono text-foreground">
            {formatCurrency(cdTotal)}
          </span>
          <span className="text-[11px] text-muted-foreground block mt-1">
            Mat: {formatCurrency(costBreakdown.materialCostTotal)} • MO: {formatCurrency(costBreakdown.laborCostTotal)}
          </span>
        </div>

        <div className="p-4 bg-card border border-border rounded-xl shadow-xs">
          <span className="text-xs text-muted-foreground block font-medium mb-1">
            Base Imponible (Subtotal PVP)
          </span>
          <span className="text-xl sm:text-2xl font-black font-mono text-primary">
            {formatCurrency(liveFinancials.netTaxBase)}
          </span>
          <span className="text-[11px] text-muted-foreground block mt-1">
            Coeficiente paso efectivo: <span className="font-mono font-semibold text-foreground">×{effectivePassCoefficient.toFixed(3)}</span>
          </span>
        </div>

        <div className="p-4 bg-card border border-border rounded-xl shadow-xs">
          <span className="text-xs text-muted-foreground block font-medium mb-1">
            Beneficio Neto Real (tras CI + GG)
          </span>
          <span
            className={cn(
              'text-xl sm:text-2xl font-black font-mono',
              netProfitAmount >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-destructive'
            )}
          >
            {formatCurrency(netProfitAmount)}
          </span>
          <span className="text-[11px] text-muted-foreground block mt-1">
            {hasRetainedDiscount ? (
              <>
                BI {formatCurrency(liveFinancials.industrialProfitAmount)} +{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  Dto. {formatCurrency(materialDiscountSavings)}
                </strong>
              </>
            ) : (
              <>
                Margen bruto s/CD:{' '}
                <span className="font-mono font-semibold text-foreground">
                  {formatCurrency(grossMarginAmount)}
                </span>{' '}
                ({formatPct(grossMarginOnSalePct)})
              </>
            )}
          </span>
        </div>

        <div className="p-4 bg-card border border-primary/30 bg-primary/5 rounded-xl shadow-xs">
          <span className="text-xs text-primary block font-semibold mb-1">
            Total Presupuesto (IVA incl.)
          </span>
          <span className="text-xl sm:text-2xl font-black font-mono text-foreground">
            {formatCurrency(liveFinancials.totalWithTax)}
          </span>
          <span className="text-[11px] text-muted-foreground block mt-1">
            {getVatLabel(liveFinancials.vatType)}: <span className="font-mono font-semibold text-foreground">{formatCurrency(liveFinancials.vatAmount)}</span>
          </span>
        </div>
      </div>

      {/* BLOQUE 1 + BLOQUE 2: REJILLA DE 2 COLUMNAS EN PANTALLAS GRANDES */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* ── BLOQUE 1: ESCALERA FINANCIERA REA Y MÁRGENES COMERCIALES (7 COLS) ── */}
        <section className="xl:col-span-7 bg-card border border-border rounded-xl p-5 sm:p-6 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
            <div className="flex items-center gap-2 flex-wrap">
              <TrendingUp className="w-5 h-5 text-primary" />
              <h2 className="text-base font-bold">
                1. Escalera Financiera REA y Márgenes Comerciales
              </h2>
              {(laborOnlyMode ||
                (liveFinancials.clientSuppliedMaterials &&
                  costBreakdown.materialCostTotal === 0)) && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30">
                  Solo Mano de Obra
                </span>
              )}
            </div>
            <span className="text-xs text-muted-foreground font-mono">
              Precisión Decimal.js
            </span>
          </div>

          {/* Desglose del Coste Directo (CD) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Composición del Coste Directo (CD)
                </h3>
                <ConceptHelpPopover conceptKey="coste_directo" />
              </div>
              <span className="text-xs font-mono font-bold text-foreground">
                Total CD: {formatCurrency(cdTotal)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-lg border border-border bg-muted/20 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Package className="w-3.5 h-3.5 text-sky-500" />
                    Materiales (neto real)
                  </span>
                  <span className="font-mono font-semibold">{formatPct(matSharePct)}</span>
                </div>
                <div className="text-base font-bold font-mono text-foreground">
                  {formatCurrency(costBreakdown.materialCostTotal)}
                </div>
                {!laborOnlyMode && materialDiscountSavings > 0 ? (
                  <div className="space-y-0.5 text-[11px]">
                    <p className="text-muted-foreground font-mono">
                      PVP tarifa: {formatCurrency(grossMaterialCostTotal)}
                    </p>
                    <p className="text-emerald-600 dark:text-emerald-400 font-semibold font-mono">
                      -{formatCurrency(materialDiscountSavings)} (-{averageMaterialDiscountPct.toFixed(1)}%{' '}
                      {materialDiscountPolicy === 'retain_discount_on_pvp' ? 'retenido' : 'trasladado'})
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    Con descuentos de proveedor aplicados
                  </p>
                )}
              </div>

              <div className="p-3.5 rounded-lg border border-border bg-muted/20 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                    Mano de Obra
                  </span>
                  <span className="font-mono font-semibold">{formatPct(labSharePct)}</span>
                </div>
                <div className="text-base font-bold font-mono text-foreground">
                  {formatCurrency(costBreakdown.laborCostTotal)}
                </div>
                <p className="text-[11px] text-muted-foreground font-mono">
                  {costBreakdown.laborHoursTotal.toLocaleString('es-ES', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  h totales imputadas
                </p>
              </div>

              <div className="p-3.5 rounded-lg border border-border bg-muted/20 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Wrench className="w-3.5 h-3.5 text-emerald-500" />
                    Equipos / Otros
                  </span>
                  <span className="font-mono font-semibold">{formatPct(machSharePct)}</span>
                </div>
                <div className="text-base font-bold font-mono text-foreground">
                  {formatCurrency(costBreakdown.machineryCostTotal)}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Maquinaria, medios y partidas alzadas
                </p>
              </div>
            </div>

            {/* Barra visual composición del CD */}
            {cdTotal > 0 && (
              <div className="h-2 w-full rounded-full overflow-hidden bg-muted flex">
                <div
                  className="bg-sky-500 transition-all"
                  style={{ width: `${matSharePct}%` }}
                  title={`Materiales: ${formatPct(matSharePct)}`}
                />
                <div
                  className="bg-amber-500 transition-all"
                  style={{ width: `${labSharePct}%` }}
                  title={`Mano de Obra: ${formatPct(labSharePct)}`}
                />
                <div
                  className="bg-emerald-500 transition-all"
                  style={{ width: `${machSharePct}%` }}
                  title={`Otros/Equipos: ${formatPct(machSharePct)}`}
                />
              </div>
            )}
            {/* Política de Descuentos de Distribuidores / Catálogo */}
            {!laborOnlyMode && (
              <div className="p-3.5 rounded-xl border border-border bg-muted/15 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Política de Descuentos de Distribuidores / Catálogo
                  </span>
                  {materialDiscountSavings > 0 && (
                    <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      Ahorro distribuidores: {formatCurrency(materialDiscountSavings)} (
                      {averageMaterialDiscountPct.toFixed(1)}% medio)
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateFinancials({
                        materialDiscountPolicy: 'retain_discount_on_pvp',
                      })
                    }
                    className={cn(
                      'p-2.5 rounded-lg border text-left transition-all',
                      materialDiscountPolicy === 'retain_discount_on_pvp'
                        ? 'bg-emerald-500/10 border-emerald-500/50 text-foreground ring-1 ring-emerald-500/40'
                        : 'bg-background border-border hover:bg-muted/40 text-muted-foreground'
                    )}
                  >
                    <span className="text-xs font-bold block text-foreground">
                      Facturar a PVP y retener descuento (Recomendado)
                    </span>
                    <span className="text-[11px] text-muted-foreground block mt-0.5">
                      La oferta al cliente se calcula sobre PVP; el descuento del distribuidor suma directamente al Beneficio Neto Real.
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateFinancials({
                        materialDiscountPolicy: 'pass_discount_to_client',
                      })
                    }
                    className={cn(
                      'p-2.5 rounded-lg border text-left transition-all',
                      materialDiscountPolicy === 'pass_discount_to_client'
                        ? 'bg-primary/10 border-primary text-foreground ring-1 ring-primary/40'
                        : 'bg-background border-border hover:bg-muted/40 text-muted-foreground'
                    )}
                  >
                    <span className="text-xs font-bold block text-foreground">
                      Trasladar descuento al cliente (Abaratar oferta)
                    </span>
                    <span className="text-[11px] text-muted-foreground block mt-0.5">
                      La escalera de precios y Base Imponible al cliente parten del coste neto tras descuentos de proveedor.
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Presets rápidos de márgenes */}
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
              Presets rápidos de estructura (CI / GG / BI)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {MARGIN_PRESETS.map((preset) => {
                const isActive =
                  liveFinancials.indirectCostPercentage === preset.ci &&
                  liveFinancials.overheadPercentage === preset.gg &&
                  liveFinancials.industrialProfitPercentage === preset.bi;

                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      updateFinancials({
                        indirectCostPercentage: preset.ci,
                        overheadPercentage: preset.gg,
                        industrialProfitPercentage: preset.bi,
                      })
                    }
                    className={cn(
                      'p-2.5 rounded-lg border text-left transition-all',
                      isActive
                        ? 'bg-primary/10 border-primary text-primary shadow-2xs'
                        : 'bg-background border-border hover:bg-muted/50 text-foreground'
                    )}
                  >
                    <span className="text-xs font-bold block">{preset.label}</span>
                    <span className="text-[11px] text-muted-foreground block">
                      {preset.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Escalera de Precios Editable */}
          <div className="rounded-xl border border-border overflow-hidden">
            <div className="px-4 py-2.5 bg-muted/40 border-b border-border flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Desglose paso a paso de la Escalera de Precios
              </span>
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Importe (€)
              </span>
            </div>

            <div className="divide-y divide-border text-sm">
              {/* Fila 1: CD Real y desglose PVP vs Neto cuando hay ahorro retenido */}
              {hasRetainedDiscount ? (
                <>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-card">
                    <div>
                      <span className="font-medium text-foreground block">
                        Materiales a PVP tarifa (base oferta cliente)
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Valor bruto de mercado antes de tus descuentos de distribuidor / Base Mercado
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-foreground shrink-0">
                      {formatCurrency(grossMaterialCostTotal)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-emerald-500/5">
                    <div>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400 block">
                        − Ahorro descuentos distribuidores (retenido)
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Descuento medio efectivo del {averageMaterialDiscountPct.toFixed(2)}% retenido como rentabilidad interna
                      </span>
                    </div>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                      −{formatCurrency(materialDiscountSavings)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-card">
                    <div>
                      <span className="font-semibold text-foreground block">
                        = Materiales directos (coste neto real adquisición)
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Coste real de compra en distribuidores (usado también en regla AEAT 40%)
                      </span>
                    </div>
                    <span className="font-mono font-bold text-foreground shrink-0">
                      {formatCurrency(costBreakdown.materialCostTotal)}
                    </span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-3 bg-muted/20">
                    <div>
                      <span className="font-bold text-foreground block">
                        Coste Directo Real (CD Real = Mat. neto + MO + Maq.)
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Base real de desembolso de obra · Base CD sobre PVP para oferta cliente:{' '}
                        <span className="font-mono font-semibold text-foreground">
                          {formatCurrency(saleDirectCost)}
                        </span>
                      </span>
                    </div>
                    <span className="font-mono font-extrabold text-foreground shrink-0">
                      {formatCurrency(cdTotal)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="px-4 py-3 flex items-center justify-between gap-3 bg-card">
                  <div>
                    <span className="font-semibold text-foreground block">
                      Coste Directo (CD)
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Suma de materiales, mano de obra y equipos de los capítulos
                    </span>
                  </div>
                  <span className="font-mono font-bold text-foreground shrink-0">
                    {formatCurrency(cdTotal)}
                  </span>
                </div>
              )}

              {/* Fila 2: CI % */}
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="ci-percentage"
                      className="font-semibold text-foreground"
                    >
                      + Costes Indirectos de Obra (CI %)
                    </label>
                    <ConceptHelpPopover conceptKey="costes_indirectos" />
                  </div>
                  <span className="text-xs text-muted-foreground block">
                    Furgoneta, herramienta menor, EPIs y dirección técnica sobre CD
                  </span>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {[0, 3, 5, 8].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => updateFinancials({ indirectCostPercentage: val })}
                        className={cn(
                          'px-2 py-0.5 rounded text-[11px] font-mono border transition-colors',
                          liveFinancials.indirectCostPercentage === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {val}%
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-28">
                    <NumericInput
                      id="ci-percentage"
                      mode="decimal"
                      min={0}
                      max={100}
                      value={liveFinancials.indirectCostPercentage}
                      onChange={(val) =>
                        updateFinancials({ indirectCostPercentage: val })
                      }
                      suffix="%"
                    />
                  </div>
                  <span className="font-mono font-semibold w-28 text-right text-foreground">
                    +{formatCurrency(liveFinancials.indirectCostAmount)}
                  </span>
                </div>
              </div>

              {/* Fila 3: Coste Ejecución Material */}
              <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-muted/20">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  = Coste de Ejecución Material (CD + CI)
                </span>
                <span className="font-mono font-bold text-foreground">
                  {formatCurrency(executionCost)}
                </span>
              </div>

              {/* Fila 3b: Imprevistos de Obra (%) */}
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <label
                      htmlFor="contingency-percentage"
                      className="font-semibold text-foreground"
                    >
                      + Imprevistos de Obra (%)
                    </label>
                    <ConceptHelpPopover conceptKey="imprevistos_escenarios" />
                    {contingencyPct > 0 && activeScenario === 'base' && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">
                        Escenario Base activo (0% aplicado)
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground block">
                    Reserva técnica sobre (CD + CI) para comparador Base vs. Con Imprevistos
                  </span>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {[0, 3, 6, 10].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => updateFinancials({ contingencyPct: val })}
                        className={cn(
                          'px-2 py-0.5 rounded text-[11px] font-mono border transition-colors',
                          contingencyPct === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {val}%
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-28">
                    <NumericInput
                      id="contingency-percentage"
                      mode="decimal"
                      min={0}
                      max={50}
                      value={contingencyPct}
                      onChange={(val) => updateFinancials({ contingencyPct: val })}
                      suffix="%"
                    />
                  </div>
                  <span
                    className={cn(
                      'font-mono font-semibold w-28 text-right',
                      contingencyAmount > 0
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-muted-foreground'
                    )}
                  >
                    +{formatCurrency(contingencyAmount)}
                  </span>
                </div>
              </div>

              {contingencyAmount > 0 && (
                <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-sky-500/5">
                  <span className="text-xs font-bold uppercase tracking-wider text-sky-800 dark:text-sky-300">
                    = Ejecución Ajustada con Imprevistos (CD + CI + {formatPct(contingencyPct)})
                  </span>
                  <span className="font-mono font-bold text-foreground">
                    {formatCurrency(executionWithContingency)}
                  </span>
                </div>
              )}

              {/* Fila 4: GG % */}
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="gg-percentage"
                      className="font-semibold text-foreground"
                    >
                      + Gastos Generales de Estructura (GG %)
                    </label>
                    <ConceptHelpPopover conceptKey="gastos_generales" />
                  </div>
                  <span className="text-xs text-muted-foreground block">
                    Oficina, nave, seguros, administración y software sobre (CD + CI)
                  </span>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {[0, 8, 10, 13, 15].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => updateFinancials({ overheadPercentage: val })}
                        className={cn(
                          'px-2 py-0.5 rounded text-[11px] font-mono border transition-colors',
                          liveFinancials.overheadPercentage === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {val}%
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-28">
                    <NumericInput
                      id="gg-percentage"
                      mode="decimal"
                      min={0}
                      max={100}
                      value={liveFinancials.overheadPercentage}
                      onChange={(val) => updateFinancials({ overheadPercentage: val })}
                      suffix="%"
                    />
                  </div>
                  <span className="font-mono font-semibold w-28 text-right text-foreground">
                    +{formatCurrency(liveFinancials.overheadAmount)}
                  </span>
                </div>
              </div>

              {/* Fila 5: BI % */}
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="bi-percentage"
                      className="font-semibold text-foreground"
                    >
                      + Beneficio Industrial / Margen Comercial (BI %)
                    </label>
                    <ConceptHelpPopover conceptKey="beneficio_industrial" />
                  </div>
                  <span className="text-xs text-muted-foreground block">
                    Rentabilidad neta objetivo de la empresa sobre (CD + CI)
                  </span>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {[6, 10, 12, 15, 20].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() =>
                          updateFinancials({ industrialProfitPercentage: val })
                        }
                        className={cn(
                          'px-2 py-0.5 rounded text-[11px] font-mono border transition-colors',
                          liveFinancials.industrialProfitPercentage === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {val}%
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-28">
                    <NumericInput
                      id="bi-percentage"
                      mode="decimal"
                      min={0}
                      max={200}
                      value={liveFinancials.industrialProfitPercentage}
                      onChange={(val) =>
                        updateFinancials({ industrialProfitPercentage: val })
                      }
                      suffix="%"
                    />
                  </div>
                  <span className="font-mono font-semibold w-28 text-right text-emerald-600 dark:text-emerald-400">
                    +{formatCurrency(liveFinancials.industrialProfitAmount)}
                  </span>
                </div>
              </div>

              {/* Fila 6: Subtotal Venta Bruto */}
              <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-muted/20">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  = Subtotal de Venta (antes de descuento)
                </span>
                <span className="font-mono font-bold text-foreground">
                  {formatCurrency(grossSaleSubtotal)}
                </span>
              </div>

              {/* Fila 7: Descuento Comercial Global */}
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="commercial-discount"
                      className="font-semibold text-foreground"
                    >
                      − Descuento Comercial Global (opcional)
                    </label>
                    <ConceptHelpPopover conceptKey="descuento_comercial_vs_proveedor" />
                  </div>
                  <span className="text-xs text-muted-foreground block">
                    Bonificación transparente sobre el subtotal antes de impuestos
                  </span>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {[0, 3, 5, 10].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() =>
                          updateFinancials({ commercialDiscountPercentage: val })
                        }
                        className={cn(
                          'px-2 py-0.5 rounded text-[11px] font-mono border transition-colors',
                          commercialDiscountPct === val
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {val}%
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-28">
                    <NumericInput
                      id="commercial-discount"
                      mode="decimal"
                      min={0}
                      max={100}
                      value={commercialDiscountPct}
                      onChange={(val) =>
                        updateFinancials({ commercialDiscountPercentage: val })
                      }
                      suffix="%"
                    />
                  </div>
                  <span
                    className={cn(
                      'font-mono font-semibold w-28 text-right',
                      commercialDiscountAmount > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-muted-foreground'
                    )}
                  >
                    −{formatCurrency(commercialDiscountAmount)}
                  </span>
                </div>
              </div>

              {/* Fila 8: Base Imponible */}
              <div className="px-4 py-3.5 flex items-center justify-between gap-3 bg-primary/10">
                <div>
                  <span className="text-sm font-extrabold text-primary block">
                    = BASE IMPONIBLE (Subtotal antes de IVA)
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Importe neto de venta al cliente y referencia para la regla del 40%
                  </span>
                </div>
                <span className="text-lg font-black font-mono text-primary shrink-0">
                  {formatCurrency(liveFinancials.netTaxBase)}
                </span>
              </div>
            </div>
          </div>

          {/* Panel de Rentabilidad Real */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                Margen Bruto sobre Coste Directo
              </span>
              <div className="text-xl font-black font-mono text-foreground">
                {formatCurrency(grossMarginAmount)}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span>
                  s/ Venta:{' '}
                  <strong className="font-mono text-foreground">
                    {formatPct(grossMarginOnSalePct)}
                  </strong>
                </span>
                <span>
                  s/ Coste (CD):{' '}
                  <strong className="font-mono text-foreground">
                    {formatPct(grossMarginOnCostPct)}
                  </strong>
                </span>
              </div>
            </div>

            <div
              className={cn(
                'p-4 rounded-xl border space-y-1.5',
                netProfitAmount >= 0
                  ? 'border-emerald-500/30 bg-emerald-500/5'
                  : 'border-destructive/40 bg-destructive/10'
              )}
            >
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                <span>
                  {hasRetainedDiscount
                    ? 'Beneficio Neto Real (BI + Ahorro distribuidores)'
                    : 'Beneficio Neto Real (tras CI + GG)'}
                </span>
              </div>
              <div
                className={cn(
                  'text-xl font-black font-mono',
                  netProfitAmount >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-destructive'
                )}
              >
                {formatCurrency(netProfitAmount)}
              </div>
              {hasRetainedDiscount && (
                <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                  BI {formatCurrency(liveFinancials.industrialProfitAmount)} + Ahorro{' '}
                  {formatCurrency(materialDiscountSavings)}
                  {commercialDiscountAmount > 0 && ` − Dto. ${formatCurrency(commercialDiscountAmount)}`}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span>
                  s/ Venta:{' '}
                  <strong className="font-mono text-foreground">
                    {formatPct(netProfitOnSalePct)}
                  </strong>
                </span>
                <span>
                  s/ Coste Empresa:{' '}
                  <strong className="font-mono text-foreground">
                    {formatPct(netProfitOnCostPct)}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {netProfitAmount < 0 && (
            <div className="p-3.5 rounded-xl border border-destructive/40 bg-destructive/10 text-destructive text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Atención — Margen negativo:</strong> el descuento comercial ({formatPct(commercialDiscountPct)}) supera el Beneficio Industrial y está reduciendo la cobertura de Costes Indirectos y Gastos Generales.
              </span>
            </div>
          )}

          {/* Comparador de Escenarios: Base vs. Con % de Imprevistos */}
          <div className="p-4 rounded-xl border border-border bg-muted/15 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary shrink-0" />
                <h3 className="text-xs sm:text-sm font-bold text-foreground">
                  Comparador de Escenarios (Base vs. Con Imprevistos)
                </h3>
                <ConceptHelpPopover conceptKey="imprevistos_escenarios" />
              </div>
              {contingencyPct > 0 && (
                <span className="text-[11px] font-mono font-semibold text-primary">
                  Diferencia Base Imponible: +{formatCurrency(scenarioComparison.deltaNetTaxBase)} (+{formatPct(scenarioComparison.deltaPctOnBase)})
                </span>
              )}
            </div>

            {contingencyPct <= 0 ? (
              <p className="text-xs text-muted-foreground">
                Configura un porcentaje de <strong>Imprevistos de Obra</strong> superior a 0% (por ejemplo, <strong>6%</strong>) para comparar al instante la oferta Base frente al escenario protegido con colchón de imprevistos y elegir cuál emitir en PDF.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Tarjeta Escenario Base */}
                <div
                  className={cn(
                    'p-3.5 rounded-xl border space-y-2.5 transition-all',
                    activeScenario === 'base'
                      ? 'border-primary bg-primary/10 ring-1 ring-primary'
                      : 'border-border bg-card'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">
                      Escenario Base (0% Imprevistos)
                    </span>
                    {activeScenario === 'base' && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary text-primary-foreground font-bold">
                        Activo
                      </span>
                    )}
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Base Imponible:</span>
                      <span className="font-mono font-bold text-foreground">
                        {formatCurrency(scenarioComparison.base.netTaxBase)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Beneficio Neto Real:</span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(scenarioComparison.base.netProfitAmount ?? 0)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-border">
                      <span className="font-semibold text-foreground">Total con IVA:</span>
                      <span className="font-mono font-extrabold text-foreground">
                        {formatCurrency(scenarioComparison.base.totalWithTax)}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={activeScenario === 'base'}
                    onClick={() => updateFinancials({ activeScenario: 'base' })}
                    className={cn(
                      'w-full py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors',
                      activeScenario === 'base'
                        ? 'bg-primary/20 text-primary cursor-default'
                        : 'border border-border bg-background hover:bg-muted text-foreground'
                    )}
                  >
                    {activeScenario === 'base'
                      ? 'Escenario Base seleccionado'
                      : 'Activar Escenario Base'}
                  </button>
                </div>

                {/* Tarjeta Escenario con Imprevistos */}
                <div
                  className={cn(
                    'p-3.5 rounded-xl border space-y-2.5 transition-all',
                    activeScenario === 'with_contingency'
                      ? 'border-primary bg-primary/10 ring-1 ring-primary'
                      : 'border-border bg-card'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">
                      Con {formatPct(contingencyPct)} Imprevistos
                    </span>
                    {activeScenario === 'with_contingency' && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary text-primary-foreground font-bold">
                        Activo
                      </span>
                    )}
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Reserva Imprevistos:</span>
                      <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">
                        +{formatCurrency(scenarioComparison.deltaContingencyAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Base Imponible:</span>
                      <span className="font-mono font-bold text-primary">
                        {formatCurrency(scenarioComparison.withContingency.netTaxBase)}{' '}
                        <span className="text-[10px]">
                          (+{formatCurrency(scenarioComparison.deltaNetTaxBase)})
                        </span>
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Beneficio Neto Real:</span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(
                          scenarioComparison.withContingency.netProfitAmount ?? 0
                        )}{' '}
                        <span className="text-[10px]">
                          (+{formatCurrency(scenarioComparison.deltaNetProfit)})
                        </span>
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-border">
                      <span className="font-semibold text-foreground">Total con IVA:</span>
                      <span className="font-mono font-extrabold text-primary">
                        {formatCurrency(scenarioComparison.withContingency.totalWithTax)}{' '}
                        <span className="text-[10px]">
                          (+{formatCurrency(scenarioComparison.deltaTotalWithTax)})
                        </span>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={activeScenario === 'with_contingency'}
                    onClick={() => updateFinancials({ activeScenario: 'with_contingency' })}
                    className={cn(
                      'w-full py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors',
                      activeScenario === 'with_contingency'
                        ? 'bg-primary/20 text-primary cursor-default'
                        : 'border border-border bg-background hover:bg-muted text-foreground'
                    )}
                  >
                    {activeScenario === 'with_contingency'
                      ? 'Escenario con Imprevistos seleccionado'
                      : `Activar Escenario +${formatPct(contingencyPct)}`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ── BLOQUE 2: EVALUADOR FISCAL AEAT — REGLA DEL 40% Y RÉGIMEN IVA (5 COLS) ── */}
        <section className="xl:col-span-5 bg-card border border-border rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <Scale className="w-5 h-5 text-primary" />
              <h2 className="text-base font-bold">
                2. Evaluador Fiscal AEAT (Regla del 40%)
              </h2>
              <ConceptHelpPopover conceptKey="regla_aeat_40" align="right" />
            </div>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold border border-primary/20">
              Art. 91.Uno.2.10º LIVA
            </span>
          </div>

          <p className="text-xs text-muted-foreground">
            Para aplicar el <strong>IVA Reducido del 10%</strong> en obras de renovación y reparación de viviendas en España deben cumplirse simultáneamente estos 3 requisitos legales:
          </p>

          {/* Checklist de Requisitos 1 y 2 + Opción materiales por cliente */}
          <div className="space-y-2.5">
            <label className="flex items-start gap-3 p-3 rounded-lg border border-border bg-background hover:bg-muted/30 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={isNaturalPersonOrCommunity}
                onChange={(e) =>
                  updateFinancials({
                    aeatIsNaturalPersonOrCommunity: e.target.checked,
                  })
                }
                className="mt-0.5 rounded text-primary focus:ring-primary w-4 h-4 shrink-0"
              />
              <div className="space-y-0.5 text-xs">
                <span className="font-semibold text-foreground block">
                  Requisito 1: Destinatario persona física o Comunidad de Propietarios
                </span>
                <span className="text-muted-foreground block">
                  El cliente actúa como particular para uso privado de la vivienda (no como empresario/profesional ni sociedad).
                </span>
                {isClientCompanyCif && isNaturalPersonOrCommunity && (
                  <span className="text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1 pt-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    El NIF/CIF del Paso 1 ({estimate.client.nifCif}) corresponde a una sociedad (CIF). Verifica si procede desmarcar este requisito.
                  </span>
                )}
              </div>
            </label>

            <label className="flex items-start gap-3 p-3 rounded-lg border border-border bg-background hover:bg-muted/30 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={isDwellingOverTwoYears}
                onChange={(e) =>
                  updateFinancials({ aeatDwellingOverTwoYears: e.target.checked })
                }
                className="mt-0.5 rounded text-primary focus:ring-primary w-4 h-4 shrink-0"
              />
              <div className="space-y-0.5 text-xs">
                <span className="font-semibold text-foreground block">
                  Requisito 2: Vivienda construida o rehabilitada hace más de 2 años
                </span>
                <span className="text-muted-foreground block">
                  La construcción o última rehabilitación integral finalizó hace al menos 2 años antes del inicio de esta obra.
                </span>
                {isCommercialBuilding && isDwellingOverTwoYears && (
                  <span className="text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1 pt-1">
                    <Building2 className="w-3.5 h-3.5 shrink-0" />
                    En el Paso 1 seleccionaste &quot;Local / Nave&quot;. Los locales comerciales tributan siempre al 21% (o 0% ISP).
                  </span>
                )}
              </div>
            </label>

            <label className="flex items-start gap-3 p-3 rounded-lg border border-border bg-muted/20 hover:bg-muted/40 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={liveFinancials.clientSuppliedMaterials}
                onChange={(e) =>
                  updateFinancials({ clientSuppliedMaterials: e.target.checked })
                }
                className="mt-0.5 rounded text-primary focus:ring-primary w-4 h-4 shrink-0"
              />
              <div className="space-y-0.5 text-xs">
                <span className="font-semibold text-foreground block">
                  El cliente aporta directamente los materiales
                </span>
                <span className="text-muted-foreground block">
                  El instalador solo aporta mano de obra y pequeño material auxiliar (coste materiales aportados = 0 € a efectos de la regla del 40%).
                </span>
              </div>
            </label>
          </div>

          {/* Requisito 3: Barra de Progreso del Umbral del 40% */}
          <div
            className={cn(
              'p-4 rounded-xl border space-y-3',
              aeatCheck.isMaterialLimitValid
                ? 'border-emerald-500/30 bg-emerald-500/5'
                : 'border-destructive/40 bg-destructive/10'
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <span className="text-xs font-bold uppercase tracking-wider block text-foreground">
                  Requisito 3 (Automático): Peso de Materiales / Base Imponible
                </span>
                <span className="text-[11px] text-muted-foreground block">
                  {formatCurrency(aeatCheck.effectiveMaterialCost)} /{' '}
                  {formatCurrency(liveFinancials.netTaxBase)} × 100
                </span>
              </div>
              <span
                className={cn(
                  'text-lg font-black font-mono shrink-0',
                  aeatCheck.isMaterialLimitValid
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-destructive'
                )}
              >
                {formatPct(aeatCheck.materialRatioPercentage)}
              </span>
            </div>

            {/* Barra visual con marcador exacto del 40% */}
            <div className="space-y-1.5">
              <div className="relative h-3.5 w-full rounded-full bg-muted overflow-hidden border border-border">
                <div
                  className={cn(
                    'h-full transition-all duration-300',
                    aeatCheck.isMaterialLimitValid
                      ? 'bg-emerald-500'
                      : 'bg-destructive'
                  )}
                  style={{ width: `${aeatBarVisualPct}%` }}
                />
                {/* Marcador vertical en el 40% */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-foreground/80 z-10"
                  style={{ left: '40%' }}
                  title="Límite legal AEAT: 40,00%"
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                <span>0%</span>
                <span className="font-bold text-foreground">Límite legal: 40,00%</span>
                <span>100%</span>
              </div>
            </div>

            {/* Detalle exacto en euros */}
            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <div className="p-2 rounded-lg bg-card/80 border border-border">
                <span className="text-[11px] text-muted-foreground block">
                  Máximo legal (40% BI)
                </span>
                <span className="font-mono font-bold text-foreground">
                  {formatCurrency(aeatCheck.maxAllowedMaterialCost)}
                </span>
              </div>

              {aeatCheck.isMaterialLimitValid ? (
                <div className="p-2 rounded-lg bg-card/80 border border-emerald-500/20">
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400 block">
                    Margen disponible
                  </span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    +{formatCurrency(aeatHeadroomAmount)}
                  </span>
                </div>
              ) : (
                <div className="p-2 rounded-lg bg-card/80 border border-destructive/30">
                  <span className="text-[11px] text-destructive block">
                    Exceso sobre el 40%
                  </span>
                  <span className="font-mono font-bold text-destructive">
                    +{formatCurrency(aeatCheck.excessAmount)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Banner de Recomendación Automática AEAT */}
          <div
            className={cn(
              'p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3',
              aeatCheck.isValid
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-300'
            )}
          >
            <div className="flex items-start gap-2.5 text-xs">
              {aeatCheck.isValid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              )}
              <div>
                <span className="font-bold block">
                  {aeatCheck.isValid
                    ? 'Apto para IVA Reducido 10% (Recomendado)'
                    : 'No cumple requisitos para IVA 10% — Recomendado IVA 21%'}
                </span>
                <span className="block mt-0.5 opacity-90">
                  {aeatCheck.isValid
                    ? 'Cumple destinatario, antigüedad (>2 años) y límite de materiales ≤ 40%.'
                    : aeatCheck.warningMessage}
                </span>
              </div>
            </div>

            {liveFinancials.vatType !== aeatCheck.recommendedVatType &&
              liveFinancials.vatType !== 'isp_0' && (
                <button
                  type="button"
                  onClick={() =>
                    updateFinancials({ vatType: aeatCheck.recommendedVatType })
                  }
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 transition-colors',
                    aeatCheck.isValid
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-amber-600 hover:bg-amber-700 text-white'
                  )}
                >
                  {aeatCheck.recommendedVatType === 'reducido_10'
                    ? 'Aplicar IVA 10%'
                    : 'Cambiar a IVA 21%'}
                </button>
              )}
          </div>

          {/* Selector de Régimen Fiscal Final Aplicado */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Régimen Fiscal Aplicado al Presupuesto
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <span>¿Qué es ISP 0%?</span>
                <ConceptHelpPopover conceptKey="isp_0" align="right" />
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {[
                {
                  id: 'general_21' as VatRegimeType,
                  title: 'IVA General 21%',
                  subtitle: 'Tipo estándar aplicable a obras generales, locales o materiales > 40%',
                  rate: '21%',
                },
                {
                  id: 'reducido_10' as VatRegimeType,
                  title: 'IVA Reducido 10% (Vivienda)',
                  subtitle: 'Reformas y renovaciones de vivienda particular > 2 años con materiales ≤ 40%',
                  rate: '10%',
                },
                {
                  id: 'isp_0' as VatRegimeType,
                  title: 'IVA 0% — Inversión del Sujeto Pasivo (ISP)',
                  subtitle: 'Art. 84.Uno.2º.f LIVA: ejecuciones de obra entre promotor/contratista y subcontratista',
                  rate: '0%',
                },
              ].map((option) => {
                const selected = liveFinancials.vatType === option.id;
                const isDisabledWarning =
                  option.id === 'reducido_10' && !aeatCheck.isValid;

                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => updateFinancials({ vatType: option.id })}
                    className={cn(
                      'p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-3',
                      selected
                        ? isDisabledWarning
                          ? 'border-destructive bg-destructive/10 ring-1 ring-destructive'
                          : 'border-primary bg-primary/10 ring-1 ring-primary'
                        : 'border-border bg-background hover:bg-muted/40'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-foreground">
                          {option.title}
                        </span>
                        {option.id === aeatCheck.recommendedVatType && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold">
                            <Sparkles className="w-2.5 h-2.5" />
                            Recomendado
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground block mt-0.5">
                        {option.subtitle}
                      </span>
                    </div>
                    <span
                      className={cn(
                        'px-2.5 py-1 rounded-lg font-mono text-sm font-black shrink-0',
                        selected
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-muted-foreground'
                      )}
                    >
                      {option.rate}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Aviso fuerte si se fuerza el IVA 10% sin cumplir los requisitos */}
          {isForcingReduced10 && (
            <div className="p-3.5 rounded-xl border border-destructive bg-destructive/10 text-destructive text-xs flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block">
                  ¡Advertencia Fiscal AEAT — IVA 10% forzado sin cumplir requisitos!
                </span>
                <ul className="list-disc pl-4 mt-1 space-y-0.5">
                  {aeatCheck.missingRequirements.map((req, idx) => (
                    <li key={idx}>{req}</li>
                  ))}
                </ul>
                <span className="block mt-1 font-medium">
                  La Agencia Tributaria puede requerir la diferencia hasta el 21% más recargo e intereses al emisor de la factura.
                </span>
              </div>
            </div>
          )}

          {/* Nota informativa obligatoria para Inversión del Sujeto Pasivo */}
          {liveFinancials.vatType === 'isp_0' && (
            <div className="p-3.5 rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-900 dark:text-sky-300 text-xs flex items-start gap-2.5">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
              <span>
                <strong>Cláusula obligatoria en factura (ISP):</strong> deberá incluirse la mención{' '}
                <em>&quot;Operación con inversión del sujeto pasivo conforme al Art. 84.Uno.2º.f de la Ley 37/1992 del IVA&quot;</em> y recabar declaración escrita del contratista/promotor.
              </span>
            </div>
          )}
        </section>
      </div>

      {/* ── BLOQUE 3: TABLA RESUMEN DE RENTABILIDAD POR CAPÍTULO Y TOTAL FINAL ── */}
      <section className="bg-card border border-border rounded-xl p-5 sm:p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-primary" />
            <h2 className="text-base font-bold">
              3. Rentabilidad por Capítulo y Resumen Económico Final
            </h2>
          </div>
          <span className="text-xs text-muted-foreground">
            {chapterRows.length} {chapterRows.length === 1 ? 'capítulo' : 'capítulos'} • Cuadre exacto al céntimo con la Base Imponible
          </span>
        </div>

        {/* Tabla Responsive */}
        {chapterRows.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-border text-center text-sm text-muted-foreground">
            No hay capítulos definidos todavía en este presupuesto. Añádelos en el Paso 2 para ver el desglose de rentabilidad por capítulo.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-muted/50 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="py-3 px-3.5 font-bold">Capítulo</th>
                  <th className="py-3 px-3.5 font-bold text-right">Materiales</th>
                  <th className="py-3 px-3.5 font-bold text-right">Mano de Obra</th>
                  <th className="py-3 px-3.5 font-bold text-right">Coste Directo</th>
                  <th className="py-3 px-3.5 font-bold text-right">Base Imponible (PVP)</th>
                  <th className="py-3 px-3.5 font-bold text-right">Margen (€ / %)</th>
                  <th className="py-3 px-3.5 font-bold text-right">Peso %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {chapterRows.map((row) => (
                  <tr
                    key={row.chapterId}
                    className="hover:bg-muted/20 transition-colors"
                  >
                    <td className="py-3 px-3.5 min-w-[190px]">
                      <div className="font-bold text-foreground">
                        {row.code} • {row.name}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {row.itemCount} {row.itemCount === 1 ? 'partida' : 'partidas'} •{' '}
                        <span className="uppercase">{row.discipline}</span>
                        {row.machineryCost > 0 && (
                          <span> • Otros CD: {formatCurrency(row.machineryCost)}</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono text-foreground whitespace-nowrap">
                      {formatCurrency(row.materialCost)}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono text-foreground whitespace-nowrap">
                      <div>{formatCurrency(row.laborCost)}</div>
                      {row.laborHours > 0 && (
                        <div className="text-[11px] text-muted-foreground">
                          {row.laborHours.toLocaleString('es-ES', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          h
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono font-semibold text-foreground whitespace-nowrap">
                      {formatCurrency(row.directCost)}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono font-bold text-primary whitespace-nowrap">
                      {formatCurrency(row.netTaxBase)}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono whitespace-nowrap">
                      <div
                        className={cn(
                          'font-bold',
                          row.marginAmount >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-destructive'
                        )}
                      >
                        {formatCurrency(row.marginAmount)}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {formatPct(row.marginOnSalePercentage)} s/venta
                      </div>
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono font-semibold text-muted-foreground whitespace-nowrap">
                      {formatPct(row.weightPercentage)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-muted/40 border-t-2 border-border font-bold">
                  <td className="py-3 px-3.5 text-foreground">
                    TOTAL CAPÍTULOS ({chapterRows.length})
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono text-foreground whitespace-nowrap">
                    {formatCurrency(costBreakdown.materialCostTotal)}
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono text-foreground whitespace-nowrap">
                    {formatCurrency(costBreakdown.laborCostTotal)}
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono text-foreground whitespace-nowrap">
                    {formatCurrency(liveFinancials.directCost)}
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono text-primary whitespace-nowrap">
                    {formatCurrency(liveFinancials.netTaxBase)}
                  </td>
                  <td
                    className={cn(
                      'py-3 px-3.5 text-right font-mono whitespace-nowrap',
                      grossMarginAmount >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-destructive'
                    )}
                  >
                    {formatCurrency(grossMarginAmount)} ({formatPct(grossMarginOnSalePct)})
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono text-foreground whitespace-nowrap">
                    {liveFinancials.netTaxBase > 0 ? '100,00%' : '0,00%'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* TARJETA RESUMEN FINAL DESTACADA */}
        <div className="rounded-xl border-2 border-primary/30 bg-primary/5 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-primary font-bold text-sm">
                <Receipt className="w-4 h-4" />
                <span>Resumen Fiscal y Total del Presupuesto</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Todos los parámetros de márgenes, descuento comercial y régimen de IVA se guardan automáticamente en IndexedDB.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 lg:min-w-[540px]">
              <div className="p-3.5 rounded-lg bg-card border border-border">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                  Base Imponible
                </span>
                <span className="text-lg font-extrabold font-mono text-foreground">
                  {formatCurrency(liveFinancials.netTaxBase)}
                </span>
              </div>

              <div className="p-3.5 rounded-lg bg-card border border-border">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                  {getVatLabel(liveFinancials.vatType)}
                </span>
                <span className="text-lg font-extrabold font-mono text-foreground">
                  {formatCurrency(liveFinancials.vatAmount)}
                </span>
              </div>

              <div className="p-3.5 rounded-lg bg-primary text-primary-foreground shadow-xs">
                <span className="text-[11px] uppercase tracking-wider opacity-90 font-semibold block">
                  Total Presupuesto
                </span>
                <span className="text-xl font-black font-mono">
                  {formatCurrency(liveFinancials.totalWithTax)}
                </span>
              </div>
            </div>
          </div>

          {/* Botones de navegación inferiores */}
          <div className="pt-4 border-t border-primary/20 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <button
              type="button"
              onClick={onPrevStep}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground font-semibold text-sm transition-colors shadow-2xs"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver a Paso 2: Mediciones</span>
            </button>

            <button
              type="button"
              onClick={onNextStep}
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity shadow-xs"
            >
              <span>Continuar a Paso 4: Auditoría Técnica</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
