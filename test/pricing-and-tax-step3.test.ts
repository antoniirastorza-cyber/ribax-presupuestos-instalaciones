import { describe, it, expect } from 'vitest';
import Decimal from 'decimal.js';
import {
  calculatePricingLadder,
  extractEstimateCostBreakdown,
  calculateChapterProfitability,
  recalculateEstimateFinancials,
} from '../src/lib/math/pricing-ladder';
import { checkAeatReducedVatEligibility } from '../src/lib/math/aeat-iva';
import { sumMoney } from '../src/lib/math/money';
import type { Chapter, Estimate } from '../src/types/domain';

function buildSampleChapters(): Chapter[] {
  return [
    {
      id: 'chap-elec',
      code: 'C01',
      name: 'Instalación Eléctrica (REBT)',
      discipline: 'electricidad',
      subtotalCost: 0,
      subtotalPrice: 0,
      items: [
        {
          id: 'item-1',
          code: 'C01.01',
          name: 'Circuito enchufes 2,5 mm²',
          description: 'Toma 16A con cableado libre de halógenos',
          unit: 'ud',
          quantity: 10,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'electricidad',
          components: [
            {
              id: 'c1',
              resourceId: 'mat-cable',
              resourceName: 'Cable H07Z1-K 2,5 mm²',
              kind: 'material',
              unit: 'm',
              yieldQuantity: 15,
              unitCost: 0.77, // 15 * 0.77 = 11.55 € / ud -> 115.50 € total
              totalCost: 11.55,
            },
            {
              id: 'c2',
              resourceId: 'mo-elec',
              resourceName: 'Oficial 1ª Electricista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 0.75,
              unitCost: 28, // 0.75 * 28 = 21.00 € / ud -> 210.00 € total (7.5h)
              totalCost: 21,
            },
          ],
        },
      ],
    },
    {
      id: 'chap-font',
      code: 'C02',
      name: 'Fontanería y ACS (CTE DB-HS 4)',
      discipline: 'fontaneria',
      subtotalCost: 0,
      subtotalPrice: 0,
      items: [
        {
          id: 'item-2',
          code: 'C02.01',
          name: 'Punto de agua baño completo',
          description: 'Red multicapa aislado AF/ACS',
          unit: 'ud',
          quantity: 3,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          components: [
            {
              id: 'c3',
              resourceId: 'mat-tubo',
              resourceName: 'Tubo multicapa 20mm + accesorios',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 42.33, // 3 * 42.33 = 126.99 €
              totalCost: 42.33,
            },
            {
              id: 'c4',
              resourceId: 'mo-font',
              resourceName: 'Oficial 1ª Fontanero',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 2.5,
              unitCost: 27.5, // 2.5 * 27.5 = 68.75 € / ud -> 206.25 € total (7.5h)
              totalCost: 68.75,
            },
            {
              id: 'c5',
              resourceId: 'maq-prensa',
              resourceName: 'Prensa multicapa / medios aux.',
              kind: 'machinery',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 4.5, // 3 * 4.5 = 13.50 €
              totalCost: 4.5,
            },
          ],
        },
      ],
    },
    {
      id: 'chap-clima',
      code: 'C03',
      name: 'Climatización (RITE)',
      discipline: 'climatizacion',
      subtotalCost: 0,
      subtotalPrice: 0,
      items: [
        {
          id: 'item-3',
          code: 'C03.01',
          name: 'Split Inverter 3000 frig',
          description: 'Suministro e instalación split pared',
          unit: 'ud',
          quantity: 2,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'climatizacion',
          components: [
            {
              id: 'c6',
              resourceId: 'mat-split',
              resourceName: 'Unidad Split Inverter A+++',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 410.15, // 2 * 410.15 = 820.30 €
              totalCost: 410.15,
            },
            {
              id: 'c7',
              resourceId: 'mo-frig',
              resourceName: 'Oficial 1ª Frigorista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 4,
              unitCost: 32, // 4 * 32 = 128.00 € / ud -> 256.00 € total (8h)
              totalCost: 128,
            },
          ],
        },
      ],
    },
  ];
}

function buildSampleEstimate(chapters: Chapter[]): Estimate {
  return {
    id: 'est-step3-test',
    version: 1,
    status: 'draft',
    project: {
      id: 'proj-step3',
      referenceNumber: 'PRE-2026-303',
      title: 'Reforma integral instalaciones vivienda',
      siteAddress: 'Calle Serrano 45',
      city: 'Madrid',
      postalCode: '28001',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      validUntilDays: 30,
    },
    client: {
      id: 'cli-step3',
      name: 'María López',
      nifCif: '12345678Z',
      email: 'maria@example.es',
      phone: '600112233',
      address: 'Calle Serrano 45',
      city: 'Madrid',
      postalCode: '28001',
    },
    installer: {
      id: 'inst-step3',
      companyName: 'RIBAX Instalaciones S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28/1234',
      specialties: ['electricidad', 'fontaneria', 'climatizacion'],
      email: 'info@ribax.es',
      phone: '910000000',
      address: 'Av. Industria 10',
      city: 'Madrid',
      postalCode: '28001',
    },
    chapters,
    financials: {
      directCost: 0,
      indirectCostPercentage: 5,
      indirectCostAmount: 0,
      overheadPercentage: 13,
      overheadAmount: 0,
      industrialProfitPercentage: 6,
      industrialProfitAmount: 0,
      netTaxBase: 0,
      vatType: 'general_21',
      vatPercentage: 21,
      vatAmount: 0,
      totalWithTax: 0,
      materialCostTotal: 0,
      materialCostRatio: 0,
      isAeatReduced10Valid: true,
      clientSuppliedMaterials: false,
      commercialDiscountPercentage: 0,
      aeatIsNaturalPersonOrCommunity: true,
      aeatDwellingOverTwoYears: true,
    },
  };
}

describe('Paso 3: Escalera Financiera REA, Rentabilidad y Regla Fiscal AEAT', () => {
  it('calcula la escalera completa CD -> CI -> GG -> BI -> Descuento -> Base Imponible -> IVA -> Total sin errores de redondeo', () => {
    // CD = 1.234,57 €; CI = 5,5%; GG = 13,25%; BI = 7,5%; Descuento = 4,25%; IVA = 10%
    // Verificación manual con Decimal:
    // CI = round(1234.57 * 0.055) = round(67.90135) = 67.90
    // Ejecución = 1234.57 + 67.90 = 1302.47
    // GG = round(1302.47 * 0.1325) = round(172.577275) = 172.58
    // BI = round(1302.47 * 0.075) = round(97.68525) = 97.69
    // Subtotal Venta Bruto = 1302.47 + 172.58 + 97.69 = 1572.74
    // Descuento 4,25% = round(1572.74 * 0.0425) = round(66.84145) = 66.84
    // Base Imponible = 1572.74 - 66.84 = 1505.90
    // IVA 10% = round(1505.90 * 0.10) = 150.59
    // Total = 1505.90 + 150.59 = 1656.49
    const ladder = calculatePricingLadder({
      directCostTotal: 1234.57,
      materialCostTotal: 500,
      laborCostTotal: 734.57,
      laborHoursTotal: 25,
      indirectCostPercentage: 5.5,
      overheadPercentage: 13.25,
      industrialProfitPercentage: 7.5,
      commercialDiscountPercentage: 4.25,
      vatType: 'reducido_10',
    });

    expect(ladder.directCost).toBe(1234.57);
    expect(ladder.indirectCostAmount).toBe(67.9);
    expect(ladder.executionCost).toBe(1302.47);
    expect(ladder.overheadAmount).toBe(172.58);
    expect(ladder.industrialProfitAmount).toBe(97.69);
    expect(ladder.grossSaleSubtotal).toBe(1572.74);
    expect(ladder.commercialDiscountAmount).toBe(66.84);
    expect(ladder.netTaxBase).toBe(1505.9);
    expect(ladder.vatPercentage).toBe(10);
    expect(ladder.vatAmount).toBe(150.59);
    expect(ladder.totalWithTax).toBe(1656.49);

    // Margen bruto = 1505.90 - 1234.57 = 271.33 €
    // Beneficio neto tras CI + GG = 1505.90 - (1234.57 + 67.90 + 172.58) = 1505.90 - 1475.05 = 30.85 €
    expect(ladder.grossMarginAmount).toBe(271.33);
    expect(ladder.netProfitAmount).toBe(30.85);
    expect(ladder.grossMarginOnSalePercentage).toBe(
      new Decimal(271.33).div(1505.9).times(100).toDecimalPlaces(2).toNumber()
    );
    expect(ladder.grossMarginOnCostPercentage).toBe(
      new Decimal(271.33).div(1234.57).times(100).toDecimalPlaces(2).toNumber()
    );
  });

  it('detecta beneficio neto negativo cuando el descuento comercial supera el BI', () => {
    const ladder = calculatePricingLadder({
      directCostTotal: 1000,
      indirectCostPercentage: 5,
      overheadPercentage: 13,
      industrialProfitPercentage: 6,
      commercialDiscountPercentage: 15,
      vatType: 'general_21',
    });

    // Ejecución = 1050; GG = 136.50; BI = 63; Bruto = 1249.50
    // Descuento 15% = 187.43 -> Base Imponible = 1062.07
    // Coste empresa = 1000 + 50 + 136.50 = 1186.50 -> Neto = 1062.07 - 1186.50 = -124.43 €
    expect(ladder.netTaxBase).toBe(1062.07);
    expect(ladder.netProfitAmount).toBe(-124.43);
    expect(ladder.grossMarginAmount).toBe(62.07);
  });

  it('evalúa la regla AEAT del 40%: límite exacto 40,00% apto (10%), exceso 40,01% (21% + cálculo exacto en €)', () => {
    // Caso límite exacto: Base 10.000,00 €, Materiales 4.000,00 € -> 40,00% -> Apto 10%
    const exactBoundary = checkAeatReducedVatEligibility({
      netTaxBase: 10000,
      materialCost: 4000,
      clientSuppliedMaterials: false,
      isNaturalPersonOrCommunity: true,
      isDwellingOverTwoYears: true,
    });

    expect(exactBoundary.isValid).toBe(true);
    expect(exactBoundary.isMaterialLimitValid).toBe(true);
    expect(exactBoundary.materialRatioPercentage).toBe(40);
    expect(exactBoundary.excessAmount).toBe(0);
    expect(exactBoundary.recommendedVatType).toBe('reducido_10');
    expect(exactBoundary.status).toBe('valid');

    // Caso que excede: Base 10.000,00 €, Materiales 4.001,00 € -> 40,01% -> Recomienda 21% y exceso 1,00 €
    const exceeded = checkAeatReducedVatEligibility({
      netTaxBase: 10000,
      materialCost: 4001,
      clientSuppliedMaterials: false,
      isNaturalPersonOrCommunity: true,
      isDwellingOverTwoYears: true,
    });

    expect(exceeded.isValid).toBe(false);
    expect(exceeded.isMaterialLimitValid).toBe(false);
    expect(exceeded.materialRatioPercentage).toBe(40.01);
    expect(exceeded.maxAllowedMaterialCost).toBe(4000);
    expect(exceeded.excessAmount).toBe(1);
    expect(exceeded.recommendedVatType).toBe('general_21');
    expect(exceeded.status).toBe('exceeded_40_percent');

    // Caso con decimales no exactos: Base 1.234,57 € -> 40% exacto = 493,828 € (roundMoney = 493,83 €)
    // Si materiales = 493,83 € -> excede el 40% exacto (493,828 €) en 0,002 € -> mínimo 0,01 €
    const fractionalExceeded = checkAeatReducedVatEligibility({
      netTaxBase: 1234.57,
      materialCost: 493.83,
      clientSuppliedMaterials: false,
      isNaturalPersonOrCommunity: true,
      isDwellingOverTwoYears: true,
    });
    expect(fractionalExceeded.isValid).toBe(false);
    expect(fractionalExceeded.excessAmount).toBe(0.01);
    expect(fractionalExceeded.recommendedVatType).toBe('general_21');
  });

  it('deniega IVA 10% aunque materiales <= 40% si faltan los requisitos de destinatario o antigüedad (>2 años)', () => {
    const companyClient = checkAeatReducedVatEligibility({
      netTaxBase: 10000,
      materialCost: 2500, // 25% <= 40%
      isNaturalPersonOrCommunity: false,
      isDwellingOverTwoYears: true,
    });

    expect(companyClient.isMaterialLimitValid).toBe(true);
    expect(companyClient.isValid).toBe(false);
    expect(companyClient.status).toBe('missing_legal_requirements');
    expect(companyClient.recommendedVatType).toBe('general_21');
    expect(companyClient.missingRequirements.length).toBe(1);

    const newDwelling = checkAeatReducedVatEligibility({
      netTaxBase: 10000,
      materialCost: 2500,
      isNaturalPersonOrCommunity: true,
      isDwellingOverTwoYears: false,
    });

    expect(newDwelling.isValid).toBe(false);
    expect(newDwelling.status).toBe('missing_legal_requirements');
    expect(newDwelling.recommendedVatType).toBe('general_21');
  });

  it('soporta el régimen de Inversión del Sujeto Pasivo (ISP 0% — Art. 84.Uno.2º.f LIVA)', () => {
    const ispLadder = calculatePricingLadder({
      directCostTotal: 5000,
      materialCostTotal: 3000, // 60% del CD, irrelevante en ISP
      indirectCostPercentage: 5,
      overheadPercentage: 13,
      industrialProfitPercentage: 6,
      vatType: 'isp_0',
    });

    expect(ispLadder.vatType).toBe('isp_0');
    expect(ispLadder.vatPercentage).toBe(0);
    expect(ispLadder.vatAmount).toBe(0);
    expect(ispLadder.netTaxBase).toBe(6247.5);
    expect(ispLadder.totalWithTax).toBe(6247.5);
  });

  it('garantiza consistencia exacta al céntimo entre la suma de capítulos y el total global (con descuento comercial incluido)', () => {
    const baseEstimate = buildSampleEstimate(buildSampleChapters());

    const recalculated = recalculateEstimateFinancials(baseEstimate, {
      indirectCostPercentage: 5.5,
      overheadPercentage: 11.75,
      industrialProfitPercentage: 8.25,
      commercialDiscountPercentage: 3.33,
      vatType: 'reducido_10',
    });

    const breakdown = extractEstimateCostBreakdown(recalculated.chapters);
    const rows = calculateChapterProfitability(
      recalculated.chapters,
      recalculated.financials
    );

    expect(rows.length).toBe(3);

    // Suma de desgloses por capítulo === totales globales exactos
    expect(sumMoney(...rows.map((r) => r.materialCost))).toBe(
      breakdown.materialCostTotal
    );
    expect(sumMoney(...rows.map((r) => r.laborCost))).toBe(breakdown.laborCostTotal);
    expect(sumMoney(...rows.map((r) => r.laborHours))).toBe(breakdown.laborHoursTotal);
    expect(sumMoney(...rows.map((r) => r.machineryCost))).toBe(
      breakdown.machineryCostTotal
    );
    expect(sumMoney(...rows.map((r) => r.directCost))).toBe(
      recalculated.financials.directCost
    );

    // Suma de Base Imponible de los 3 capítulos === Base Imponible global (cuadre al céntimo)
    const sumChapterNetBase = sumMoney(...rows.map((r) => r.netTaxBase));
    expect(sumChapterNetBase).toBe(recalculated.financials.netTaxBase);

    // Suma de Margen Bruto de los 3 capítulos === Margen Bruto global
    const sumChapterMargin = sumMoney(...rows.map((r) => r.marginAmount));
    expect(sumChapterMargin).toBe(recalculated.financials.grossMarginAmount);

    // Verificar horas totales imputadas: 7.5 + 7.5 + 8 = 23 h
    expect(breakdown.laborHoursTotal).toBe(23);
  });

  it('preserva los parámetros fiscales y de descuento del Paso 3 cuando se recalculan capítulos en Paso 2', () => {
    const initial = recalculateEstimateFinancials(
      buildSampleEstimate(buildSampleChapters()),
      {
        indirectCostPercentage: 4,
        overheadPercentage: 10,
        industrialProfitPercentage: 12,
        commercialDiscountPercentage: 5,
        vatType: 'isp_0',
        clientSuppliedMaterials: true,
        aeatIsNaturalPersonOrCommunity: false,
        aeatDwellingOverTwoYears: false,
      }
    );

    // Simulamos una edición de cantidad en el Paso 2 llamando a recalculateEstimateFinancials sin overrides
    const updatedChapters = initial.chapters.map((ch, idx) =>
      idx === 0
        ? {
            ...ch,
            items: ch.items.map((it) => ({ ...it, quantity: it.quantity + 5 })),
          }
        : ch
    );

    const afterStep2Edit = recalculateEstimateFinancials({
      ...initial,
      chapters: updatedChapters,
    });

    expect(afterStep2Edit.financials.indirectCostPercentage).toBe(4);
    expect(afterStep2Edit.financials.overheadPercentage).toBe(10);
    expect(afterStep2Edit.financials.industrialProfitPercentage).toBe(12);
    expect(afterStep2Edit.financials.commercialDiscountPercentage).toBe(5);
    expect(afterStep2Edit.financials.vatType).toBe('isp_0');
    expect(afterStep2Edit.financials.vatPercentage).toBe(0);
    expect(afterStep2Edit.financials.clientSuppliedMaterials).toBe(true);
    expect(afterStep2Edit.financials.aeatIsNaturalPersonOrCommunity).toBe(false);
    expect(afterStep2Edit.financials.aeatDwellingOverTwoYears).toBe(false);
  });
});
