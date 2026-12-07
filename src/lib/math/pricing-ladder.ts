import {
  toDecimal,
  roundMoney,
  sumMoney,
  multiplyMoney,
  percentageOf,
  ratioOf,
} from './money';
import { checkAeatReducedVatEligibility } from './aeat-iva';
import type {
  BreakdownComponent,
  Chapter,
  Discipline,
  Estimate,
  FinancialLadder,
  FinancialScenarioId,
  MaterialDiscountPolicy,
  VatRegimeType,
} from '../../types/domain';

export interface DirectCostInput {
  tariffPrice: number;
  supplierDiscount?: number; // 0 a 100
  wasteRatio?: number; // ej. 1.05 para 5% merma
}

/**
 * Calculates net acquisition cost with supplier discount and waste factor:
 * Coste = PVP Tarifa * (1 - dto/100) * km
 */
export function calculateDirectCost(input: DirectCostInput): number {
  const price = toDecimal(input.tariffPrice);
  const discountRate = toDecimal(input.supplierDiscount || 0).dividedBy(100);
  const netDiscountMultiplier = toDecimal(1).minus(discountRate);
  const waste = toDecimal(input.wasteRatio || 1);

  const cost = price.times(netDiscountMultiplier).times(waste);
  return roundMoney(cost);
}

export interface PricingFactors {
  indirectCostPercentage?: number; // default 5%
  contingencyPct?: number; // default 0% (Imprevistos de obra)
  overheadPercentage?: number; // default 13% (Gastos Generales)
  industrialProfitPercentage?: number; // default 6% (Beneficio Industrial)
  materialDiscountPolicy?: MaterialDiscountPolicy; // default 'retain_discount_on_pvp'
}

/**
 * Calculates line item unit cost and unit sell price from breakdown components
 */
export function calculateLineItemTotals(
  components: BreakdownComponent[],
  quantity: number,
  factors: PricingFactors = {}
) {
  const ciPercent = factors.indirectCostPercentage ?? 5;
  const contingencyPercent = factors.contingencyPct ?? 0;
  const ggPercent = factors.overheadPercentage ?? 13;
  const biPercent = factors.industrialProfitPercentage ?? 6;
  const policy: MaterialDiscountPolicy =
    factors.materialDiscountPolicy ?? 'retain_discount_on_pvp';

  // Sum of direct cost (real net) and sale direct cost (PVP on materials when retaining discount) per unit of item
  let unitCostDec = toDecimal(0);
  let saleUnitCostDec = toDecimal(0);
  for (const comp of components) {
    const yieldDec = toDecimal(comp.yieldQuantity);
    const compCost = yieldDec.times(toDecimal(comp.unitCost));
    unitCostDec = unitCostDec.plus(compCost);

    const effectiveSaleRate =
      policy === 'retain_discount_on_pvp' &&
      comp.kind === 'material' &&
      comp.listPrice !== undefined &&
      comp.listPrice > comp.unitCost
        ? comp.listPrice
        : comp.unitCost;
    saleUnitCostDec = saleUnitCostDec.plus(yieldDec.times(toDecimal(effectiveSaleRate)));
  }
  const unitCost = roundMoney(unitCostDec);
  const totalCost = multiplyMoney(unitCost, quantity);
  const saleUnitCost = roundMoney(saleUnitCostDec);

  // Price Build formula standard in Spain:
  // PVU = (CD_venta * (1 + CI%)) * (1 + Imprevistos%) * (1 + GG% + BI%)
  const ciMultiplier = toDecimal(1).plus(toDecimal(ciPercent).dividedBy(100));
  const contingencyMultiplier = toDecimal(1).plus(toDecimal(contingencyPercent).dividedBy(100));
  const marginMultiplier = toDecimal(1).plus(
    toDecimal(ggPercent).plus(toDecimal(biPercent)).dividedBy(100)
  );

  const unitPriceDec = toDecimal(saleUnitCost)
    .times(ciMultiplier)
    .times(contingencyMultiplier)
    .times(marginMultiplier);
  const unitPrice = roundMoney(unitPriceDec);
  const totalPrice = multiplyMoney(unitPrice, quantity);

  return {
    unitCost,
    totalCost,
    unitPrice,
    totalPrice,
  };
}

export interface PricingLadderInput extends PricingFactors {
  directCostTotal: number;
  materialCostTotal?: number;
  grossMaterialCostTotal?: number;
  laborCostTotal?: number;
  laborHoursTotal?: number;
  machineryCostTotal?: number;
  commercialDiscountPercentage?: number;
  vatType?: VatRegimeType;
  clientSuppliedMaterials?: boolean;
  aeatIsNaturalPersonOrCommunity?: boolean;
  aeatDwellingOverTwoYears?: boolean;
  activeScenario?: FinancialScenarioId;
  laborOnlyMode?: boolean;
  materialDiscountPolicy?: MaterialDiscountPolicy;
}

function clampPercentage(value: number | undefined, fallback: number, max?: number): number {
  const dec = toDecimal(value ?? fallback);
  const clampedLow = dec.lessThan(0) ? toDecimal(0) : dec;
  const clamped = max !== undefined && clampedLow.greaterThan(max) ? toDecimal(max) : clampedLow;
  return clamped.toDecimalPlaces(4).toNumber();
}

/**
 * Builds the complete financial ladder for an estimate using strict Decimal arithmetic.
 */
export function calculatePricingLadder(input: PricingLadderInput): FinancialLadder {
  const cd = roundMoney(input.directCostTotal);
  const matCost = roundMoney(input.materialCostTotal ?? 0);
  const labCost = roundMoney(input.laborCostTotal ?? 0);
  const labHours = roundMoney(input.laborHoursTotal ?? 0);
  const machCost = roundMoney(input.machineryCostTotal ?? 0);

  const ciPct = clampPercentage(input.indirectCostPercentage, 5);
  const contingencyPct = clampPercentage(input.contingencyPct, 0, 100);
  const activeScenario: FinancialScenarioId =
    input.activeScenario ?? (contingencyPct > 0 ? 'with_contingency' : 'base');
  const effectiveContingencyPct = activeScenario === 'with_contingency' ? contingencyPct : 0;
  const ggPct = clampPercentage(input.overheadPercentage, 13);
  const biPct = clampPercentage(input.industrialProfitPercentage, 6);
  const commercialDiscountPct = clampPercentage(input.commercialDiscountPercentage, 0, 100);

  const vatType: VatRegimeType = input.vatType ?? 'general_21';
  const clientSupplied = Boolean(input.clientSuppliedMaterials);
  const laborOnlyMode = Boolean(input.laborOnlyMode);
  const materialDiscountPolicy: MaterialDiscountPolicy =
    input.materialDiscountPolicy ?? 'retain_discount_on_pvp';
  const isNaturalPersonOrCommunity = input.aeatIsNaturalPersonOrCommunity ?? true;
  const isDwellingOverTwoYears = input.aeatDwellingOverTwoYears ?? true;

  const grossMatCost = laborOnlyMode
    ? 0
    : input.grossMaterialCostTotal !== undefined
      ? Math.max(matCost, roundMoney(input.grossMaterialCostTotal))
      : matCost;
  const materialDiscountSavings = laborOnlyMode
    ? 0
    : Math.max(0, roundMoney(toDecimal(grossMatCost).minus(toDecimal(matCost))));
  const averageMaterialDiscountPct =
    grossMatCost > 0 && materialDiscountSavings > 0
      ? roundMoney(
          toDecimal(materialDiscountSavings).dividedBy(toDecimal(grossMatCost)).times(100)
        )
      : 0;

  const saleDirectCost =
    materialDiscountPolicy === 'retain_discount_on_pvp' && !laborOnlyMode
      ? roundMoney(toDecimal(cd).plus(toDecimal(materialDiscountSavings)))
      : cd;

  // CI amount: saleDirectCost * CI%
  const ciAmount = percentageOf(saleDirectCost, ciPct);
  // Execution cost (on sale base): saleDirectCost + CI
  const executionCost = roundMoney(toDecimal(saleDirectCost).plus(toDecimal(ciAmount)));
  // Contingency amount: (saleDirectCost + CI) * effectiveContingencyPct%
  const contingencyAmount =
    effectiveContingencyPct > 0 ? percentageOf(executionCost, effectiveContingencyPct) : 0;
  const executionCostWithContingency = roundMoney(
    toDecimal(executionCost).plus(toDecimal(contingencyAmount))
  );

  // GG amount: (saleDirectCost + CI + Imprevistos) * GG%
  const ggAmount = percentageOf(executionCostWithContingency, ggPct);
  // BI amount: (saleDirectCost + CI + Imprevistos) * BI%
  const biAmount = percentageOf(executionCostWithContingency, biPct);

  // Gross sale subtotal before commercial discount
  const grossSaleSubtotal = roundMoney(
    toDecimal(executionCostWithContingency).plus(toDecimal(ggAmount)).plus(toDecimal(biAmount))
  );

  // Commercial discount on gross sale subtotal
  const commercialDiscountAmount = percentageOf(grossSaleSubtotal, commercialDiscountPct);

  // Net Tax Base (Base Imponible)
  const netTaxBase = roundMoney(
    toDecimal(grossSaleSubtotal).minus(toDecimal(commercialDiscountAmount))
  );

  // VAT (21% General, 10% Reducido, 0% ISP)
  const vatPercentage = vatType === 'isp_0' ? 0 : vatType === 'reducido_10' ? 10 : 21;
  const vatAmount = percentageOf(netTaxBase, vatPercentage);
  const totalWithTax = roundMoney(toDecimal(netTaxBase).plus(toDecimal(vatAmount)));

  // Margin & profitability metrics evaluated against REAL net acquisition cost (cd)
  const grossMarginAmount = roundMoney(toDecimal(netTaxBase).minus(toDecimal(cd)));
  const grossMarginOnSalePercentage =
    netTaxBase > 0
      ? roundMoney(toDecimal(grossMarginAmount).dividedBy(toDecimal(netTaxBase)).times(100))
      : 0;
  const grossMarginOnCostPercentage =
    cd > 0 ? roundMoney(toDecimal(grossMarginAmount).dividedBy(toDecimal(cd)).times(100)) : 0;

  const companyCost = toDecimal(cd)
    .plus(toDecimal(ciAmount))
    .plus(toDecimal(contingencyAmount))
    .plus(toDecimal(ggAmount));
  const netProfitAmount = roundMoney(toDecimal(netTaxBase).minus(companyCost));
  const netProfitOnSalePercentage =
    netTaxBase > 0
      ? roundMoney(toDecimal(netProfitAmount).dividedBy(toDecimal(netTaxBase)).times(100))
      : 0;
  const netProfitOnCostPercentage = companyCost.greaterThan(0)
    ? roundMoney(toDecimal(netProfitAmount).dividedBy(companyCost).times(100))
    : 0;

  // Material cost ratio & AEAT eligibility evaluation (on real net acquisition material cost)
  const effectiveMatCost = clientSupplied ? 0 : matCost;
  const materialCostRatio = ratioOf(effectiveMatCost, netTaxBase);
  const aeatCheck = checkAeatReducedVatEligibility({
    netTaxBase,
    materialCost: matCost,
    clientSuppliedMaterials: clientSupplied,
    isNaturalPersonOrCommunity,
    isDwellingOverTwoYears,
  });

  return {
    directCost: cd,
    indirectCostPercentage: ciPct,
    indirectCostAmount: ciAmount,
    overheadPercentage: ggPct,
    overheadAmount: ggAmount,
    industrialProfitPercentage: biPct,
    industrialProfitAmount: biAmount,
    netTaxBase,
    vatType,
    vatPercentage,
    vatAmount,
    totalWithTax,
    materialCostTotal: matCost,
    materialCostRatio,
    isAeatReduced10Valid: aeatCheck.isValid,
    clientSuppliedMaterials: clientSupplied,
    laborCostTotal: labCost,
    laborHoursTotal: labHours,
    machineryCostTotal: machCost,
    executionCost,
    grossSaleSubtotal,
    commercialDiscountPercentage: commercialDiscountPct,
    commercialDiscountAmount,
    grossMarginAmount,
    grossMarginOnSalePercentage,
    grossMarginOnCostPercentage,
    netProfitAmount,
    netProfitOnSalePercentage,
    netProfitOnCostPercentage,
    aeatIsNaturalPersonOrCommunity: isNaturalPersonOrCommunity,
    aeatDwellingOverTwoYears: isDwellingOverTwoYears,
    contingencyPct,
    contingencyAmount,
    executionCostWithContingency,
    activeScenario,
    laborOnlyMode,
    materialDiscountPolicy,
    grossMaterialCostTotal: grossMatCost,
    materialDiscountSavings,
    averageMaterialDiscountPct,
    saleDirectCost,
  };
}

// ── CHAPTER COST BREAKDOWN & PROFITABILITY ──────────────────────────────────

export interface ChapterCostBreakdown {
  chapterId: string;
  code: string;
  name: string;
  discipline: Discipline;
  itemCount: number;
  materialCost: number;
  grossMaterialCost: number;
  materialDiscountSavings: number;
  laborCost: number;
  laborHours: number;
  machineryCost: number;
  directCost: number;
  saleDirectCost: number;
}

export interface EstimateCostBreakdown {
  chapters: ChapterCostBreakdown[];
  directCostTotal: number;
  saleDirectCostTotal: number;
  materialCostTotal: number;
  grossMaterialCostTotal: number;
  materialDiscountSavings: number;
  laborCostTotal: number;
  laborHoursTotal: number;
  machineryCostTotal: number;
}

/**
 * Extracts exact direct cost breakdown (materials net & PVP, labor + hours, machinery/other)
 * per chapter and globally from the estimate chapters.
 */
export function extractEstimateCostBreakdown(chapters: Chapter[]): EstimateCostBreakdown {
  const chapterBreakdowns: ChapterCostBreakdown[] = chapters.map((chap) => {
    let matSum = toDecimal(0);
    let grossMatSum = toDecimal(0);
    let labSum = toDecimal(0);
    let labHoursSum = toDecimal(0);
    let machSum = toDecimal(0);

    for (const item of chap.items) {
      const qtyDec = toDecimal(item.quantity);

      if (item.components.length > 0) {
        let itemMatUnit = toDecimal(0);
        let itemGrossMatUnit = toDecimal(0);
        let itemLabUnit = toDecimal(0);
        let itemLabHoursUnit = toDecimal(0);
        let itemMachUnit = toDecimal(0);

        for (const comp of item.components) {
          const yieldDec = toDecimal(comp.yieldQuantity);
          const compCostUnit = yieldDec.times(toDecimal(comp.unitCost));

          if (comp.kind === 'material') {
            itemMatUnit = itemMatUnit.plus(compCostUnit);
            const grossUnitRate =
              comp.listPrice !== undefined && comp.listPrice > comp.unitCost
                ? toDecimal(comp.listPrice)
                : toDecimal(comp.unitCost);
            itemGrossMatUnit = itemGrossMatUnit.plus(yieldDec.times(grossUnitRate));
          } else if (comp.kind === 'labor') {
            itemLabUnit = itemLabUnit.plus(compCostUnit);
            itemLabHoursUnit = itemLabHoursUnit.plus(yieldDec);
          } else {
            itemMachUnit = itemMachUnit.plus(compCostUnit);
          }
        }

        const itemMat = roundMoney(itemMatUnit.times(qtyDec));
        const itemGrossMat = roundMoney(itemGrossMatUnit.times(qtyDec));
        const itemLab = roundMoney(itemLabUnit.times(qtyDec));
        const itemMach = roundMoney(itemMachUnit.times(qtyDec));
        const itemLabHours = toDecimal(itemLabHoursUnit.times(qtyDec)).toDecimalPlaces(2);

        matSum = matSum.plus(itemMat);
        grossMatSum = grossMatSum.plus(itemGrossMat);
        labSum = labSum.plus(itemLab);
        machSum = machSum.plus(itemMach);
        labHoursSum = labHoursSum.plus(itemLabHours);
      } else if (item.totalCost > 0) {
        machSum = machSum.plus(roundMoney(item.totalCost));
      }
    }

    const materialCost = roundMoney(matSum);
    const grossMaterialCost = Math.max(materialCost, roundMoney(grossMatSum));
    const materialDiscountSavings = Math.max(
      0,
      roundMoney(toDecimal(grossMaterialCost).minus(toDecimal(materialCost)))
    );
    const laborCost = roundMoney(labSum);
    const machineryCost = roundMoney(machSum);
    const laborHours = roundMoney(labHoursSum);
    const directCost = sumMoney(materialCost, laborCost, machineryCost);
    const saleDirectCost = sumMoney(grossMaterialCost, laborCost, machineryCost);

    return {
      chapterId: chap.id,
      code: chap.code,
      name: chap.name,
      discipline: chap.discipline,
      itemCount: chap.items.length,
      materialCost,
      grossMaterialCost,
      materialDiscountSavings,
      laborCost,
      laborHours,
      machineryCost,
      directCost,
      saleDirectCost,
    };
  });

  const materialCostTotal = sumMoney(...chapterBreakdowns.map((c) => c.materialCost));
  const grossMaterialCostTotal = sumMoney(...chapterBreakdowns.map((c) => c.grossMaterialCost));
  const materialDiscountSavings = Math.max(
    0,
    roundMoney(toDecimal(grossMaterialCostTotal).minus(toDecimal(materialCostTotal)))
  );
  const laborCostTotal = sumMoney(...chapterBreakdowns.map((c) => c.laborCost));
  const laborHoursTotal = sumMoney(...chapterBreakdowns.map((c) => c.laborHours));
  const machineryCostTotal = sumMoney(...chapterBreakdowns.map((c) => c.machineryCost));
  const directCostTotal = sumMoney(...chapterBreakdowns.map((c) => c.directCost));
  const saleDirectCostTotal = sumMoney(...chapterBreakdowns.map((c) => c.saleDirectCost));

  return {
    chapters: chapterBreakdowns,
    directCostTotal,
    saleDirectCostTotal,
    materialCostTotal,
    grossMaterialCostTotal,
    materialDiscountSavings,
    laborCostTotal,
    laborHoursTotal,
    machineryCostTotal,
  };
}

export interface ChapterProfitabilityRow extends ChapterCostBreakdown {
  netTaxBase: number;
  marginAmount: number;
  marginOnSalePercentage: number;
  marginOnCostPercentage: number;
  weightPercentage: number;
}

/**
 * Allocates the global Net Tax Base (after CI, GG, BI and commercial discount) across
 * chapters proportionally to their direct cost, reconciling rounding cents on the
 * largest chapter so the chapter sum matches `financials.netTaxBase` to the exact cent.
 */
export function calculateChapterProfitability(
  chapters: Chapter[],
  financials: FinancialLadder
): ChapterProfitabilityRow[] {
  const breakdown = extractEstimateCostBreakdown(chapters);
  if (breakdown.chapters.length === 0) return [];

  const policy: MaterialDiscountPolicy =
    financials.materialDiscountPolicy ?? 'retain_discount_on_pvp';
  const useSaleDirect = policy === 'retain_discount_on_pvp' && !financials.laborOnlyMode;

  const totalAllocationWeight = toDecimal(
    useSaleDirect ? breakdown.saleDirectCostTotal : breakdown.directCostTotal
  );
  const totalNetBase = roundMoney(financials.netTaxBase);
  const totalNetBaseDec = toDecimal(totalNetBase);

  const allocatedBases = breakdown.chapters.map((ch) => {
    const chWeight = useSaleDirect ? ch.saleDirectCost : ch.directCost;
    if (totalAllocationWeight.isZero() || totalNetBaseDec.isZero()) return 0;
    return roundMoney(
      totalNetBaseDec.times(toDecimal(chWeight)).dividedBy(totalAllocationWeight)
    );
  });

  // Reconcile any penny rounding difference onto the chapter with the largest allocation weight
  if (totalAllocationWeight.greaterThan(0) && totalNetBaseDec.greaterThan(0)) {
    const sumAllocated = sumMoney(...allocatedBases);
    const residual = roundMoney(totalNetBaseDec.minus(toDecimal(sumAllocated)));

    if (residual !== 0) {
      let maxIdx = 0;
      for (let i = 1; i < breakdown.chapters.length; i++) {
        const wI = useSaleDirect
          ? breakdown.chapters[i].saleDirectCost
          : breakdown.chapters[i].directCost;
        const wMax = useSaleDirect
          ? breakdown.chapters[maxIdx].saleDirectCost
          : breakdown.chapters[maxIdx].directCost;
        if (wI > wMax) {
          maxIdx = i;
        }
      }
      allocatedBases[maxIdx] = roundMoney(toDecimal(allocatedBases[maxIdx]).plus(residual));
    }
  }

  return breakdown.chapters.map((ch, idx) => {
    const netTaxBase = allocatedBases[idx];
    const marginAmount = roundMoney(toDecimal(netTaxBase).minus(toDecimal(ch.directCost)));
    const marginOnSalePercentage =
      netTaxBase > 0
        ? roundMoney(toDecimal(marginAmount).dividedBy(toDecimal(netTaxBase)).times(100))
        : 0;
    const marginOnCostPercentage =
      ch.directCost > 0
        ? roundMoney(toDecimal(marginAmount).dividedBy(toDecimal(ch.directCost)).times(100))
        : 0;
    const weightPercentage =
      totalNetBase > 0
        ? roundMoney(toDecimal(netTaxBase).dividedBy(totalNetBaseDec).times(100))
        : 0;

    return {
      ...ch,
      netTaxBase,
      marginAmount,
      marginOnSalePercentage,
      marginOnCostPercentage,
      weightPercentage,
    };
  });
}

/**
 * Recalculates all line items, chapters, and financial ladder for an Estimate
 * while preserving existing margin/discount/tax configuration unless overridden.
 */
export function recalculateEstimateFinancials(
  estimate: Estimate,
  overrides: Partial<PricingLadderInput> = {}
): Estimate {
  const ciPct = overrides.indirectCostPercentage ?? estimate.financials.indirectCostPercentage;
  const prevContingencyPct = estimate.financials.contingencyPct ?? 0;
  const contingencyPct = overrides.contingencyPct ?? prevContingencyPct;
  let activeScenario: FinancialScenarioId;
  if (overrides.activeScenario !== undefined) {
    activeScenario = overrides.activeScenario;
  } else if (overrides.contingencyPct !== undefined) {
    if (contingencyPct > 0 && prevContingencyPct === 0) {
      activeScenario = 'with_contingency';
    } else if (contingencyPct === 0) {
      activeScenario = 'base';
    } else {
      activeScenario = estimate.financials.activeScenario ?? 'with_contingency';
    }
  } else {
    activeScenario =
      estimate.financials.activeScenario ?? (contingencyPct > 0 ? 'with_contingency' : 'base');
  }
  const effectiveContingencyPct = activeScenario === 'with_contingency' ? contingencyPct : 0;

  const ggPct = overrides.overheadPercentage ?? estimate.financials.overheadPercentage;
  const biPct = overrides.industrialProfitPercentage ?? estimate.financials.industrialProfitPercentage;
  const commercialDiscountPct =
    overrides.commercialDiscountPercentage ??
    estimate.financials.commercialDiscountPercentage ??
    0;
  const vatType = overrides.vatType ?? estimate.financials.vatType;
  const clientSuppliedMaterials =
    overrides.clientSuppliedMaterials ?? estimate.financials.clientSuppliedMaterials;
  const laborOnlyMode =
    overrides.laborOnlyMode ?? Boolean(estimate.financials.laborOnlyMode);
  const materialDiscountPolicy: MaterialDiscountPolicy =
    overrides.materialDiscountPolicy ??
    estimate.financials.materialDiscountPolicy ??
    'retain_discount_on_pvp';
  const aeatIsNaturalPersonOrCommunity =
    overrides.aeatIsNaturalPersonOrCommunity ??
    estimate.financials.aeatIsNaturalPersonOrCommunity ??
    true;
  const aeatDwellingOverTwoYears =
    overrides.aeatDwellingOverTwoYears ??
    estimate.financials.aeatDwellingOverTwoYears ??
    true;

  const updatedChapters = estimate.chapters.map((chap) => {
    const updatedItems = chap.items.map((item) => {
      if (item.components.length === 0) {
        const unitCost = roundMoney(item.unitCost);
        const totalCost = multiplyMoney(unitCost, item.quantity);
        const ciMult = toDecimal(1).plus(toDecimal(ciPct).dividedBy(100));
        const contMult = toDecimal(1).plus(toDecimal(effectiveContingencyPct).dividedBy(100));
        const marginMult = toDecimal(1).plus(toDecimal(ggPct).plus(biPct).dividedBy(100));
        const unitPrice = roundMoney(
          toDecimal(unitCost).times(ciMult).times(contMult).times(marginMult)
        );
        const totalPrice = multiplyMoney(unitPrice, item.quantity);
        return {
          ...item,
          unitCost,
          totalCost,
          unitPrice,
          totalPrice,
        };
      }

      const totals = calculateLineItemTotals(item.components, item.quantity, {
        indirectCostPercentage: ciPct,
        contingencyPct: effectiveContingencyPct,
        overheadPercentage: ggPct,
        industrialProfitPercentage: biPct,
        materialDiscountPolicy,
      });

      return {
        ...item,
        unitCost: totals.unitCost,
        totalCost: totals.totalCost,
        unitPrice: totals.unitPrice,
        totalPrice: totals.totalPrice,
      };
    });

    const subtotalCost = sumMoney(...updatedItems.map((it) => it.totalCost));
    const subtotalPrice = sumMoney(...updatedItems.map((it) => it.totalPrice));

    return {
      ...chap,
      items: updatedItems,
      subtotalCost,
      subtotalPrice,
    };
  });

  const breakdown = extractEstimateCostBreakdown(updatedChapters);

  const updatedFinancials = calculatePricingLadder({
    directCostTotal: breakdown.directCostTotal,
    materialCostTotal: breakdown.materialCostTotal,
    grossMaterialCostTotal: breakdown.grossMaterialCostTotal,
    laborCostTotal: breakdown.laborCostTotal,
    laborHoursTotal: breakdown.laborHoursTotal,
    machineryCostTotal: breakdown.machineryCostTotal,
    indirectCostPercentage: ciPct,
    contingencyPct,
    activeScenario,
    laborOnlyMode,
    materialDiscountPolicy,
    overheadPercentage: ggPct,
    industrialProfitPercentage: biPct,
    commercialDiscountPercentage: commercialDiscountPct,
    vatType,
    clientSuppliedMaterials,
    aeatIsNaturalPersonOrCommunity,
    aeatDwellingOverTwoYears,
  });

  return {
    ...estimate,
    chapters: updatedChapters,
    financials: updatedFinancials,
  };
}

export interface FinancialScenarioComparison {
  contingencyPct: number;
  activeScenario: FinancialScenarioId;
  base: FinancialLadder;
  withContingency: FinancialLadder;
  deltaContingencyAmount: number;
  deltaNetTaxBase: number;
  deltaNetProfit: number;
  deltaTotalWithTax: number;
  deltaPctOnBase: number;
}

/**
 * Compares the Base scenario (0% contingency) against the With-Contingency scenario
 * using strict Decimal.js arithmetic without mutating the estimate.
 */
export function calculateFinancialScenarios(
  estimate: Estimate,
  contingencyPctOverride?: number
): FinancialScenarioComparison {
  const breakdown = extractEstimateCostBreakdown(estimate.chapters);
  const contingencyPct = clampPercentage(
    contingencyPctOverride ?? estimate.financials.contingencyPct,
    0,
    100
  );
  const activeScenario: FinancialScenarioId =
    estimate.financials.activeScenario ?? (contingencyPct > 0 ? 'with_contingency' : 'base');

  const commonInput: PricingLadderInput = {
    directCostTotal: breakdown.directCostTotal,
    materialCostTotal: breakdown.materialCostTotal,
    grossMaterialCostTotal: breakdown.grossMaterialCostTotal,
    laborCostTotal: breakdown.laborCostTotal,
    laborHoursTotal: breakdown.laborHoursTotal,
    machineryCostTotal: breakdown.machineryCostTotal,
    indirectCostPercentage: estimate.financials.indirectCostPercentage,
    overheadPercentage: estimate.financials.overheadPercentage,
    industrialProfitPercentage: estimate.financials.industrialProfitPercentage,
    commercialDiscountPercentage: estimate.financials.commercialDiscountPercentage ?? 0,
    vatType: estimate.financials.vatType,
    clientSuppliedMaterials: estimate.financials.clientSuppliedMaterials,
    laborOnlyMode: Boolean(estimate.financials.laborOnlyMode),
    materialDiscountPolicy:
      estimate.financials.materialDiscountPolicy ?? 'retain_discount_on_pvp',
    aeatIsNaturalPersonOrCommunity:
      estimate.financials.aeatIsNaturalPersonOrCommunity ?? true,
    aeatDwellingOverTwoYears: estimate.financials.aeatDwellingOverTwoYears ?? true,
    contingencyPct,
  };

  const base = calculatePricingLadder({
    ...commonInput,
    activeScenario: 'base',
  });

  const withContingency = calculatePricingLadder({
    ...commonInput,
    activeScenario: 'with_contingency',
  });

  const deltaContingencyAmount = roundMoney(withContingency.contingencyAmount ?? 0);
  const deltaNetTaxBase = roundMoney(
    toDecimal(withContingency.netTaxBase).minus(toDecimal(base.netTaxBase))
  );
  const deltaNetProfit = roundMoney(
    toDecimal(withContingency.netProfitAmount ?? 0).minus(toDecimal(base.netProfitAmount ?? 0))
  );
  const deltaTotalWithTax = roundMoney(
    toDecimal(withContingency.totalWithTax).minus(toDecimal(base.totalWithTax))
  );
  const deltaPctOnBase =
    base.netTaxBase > 0
      ? roundMoney(toDecimal(deltaNetTaxBase).dividedBy(toDecimal(base.netTaxBase)).times(100))
      : 0;

  return {
    contingencyPct,
    activeScenario,
    base,
    withContingency,
    deltaContingencyAmount,
    deltaNetTaxBase,
    deltaNetProfit,
    deltaTotalWithTax,
    deltaPctOnBase,
  };
}
