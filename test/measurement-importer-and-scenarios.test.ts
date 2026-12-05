import { describe, expect, it } from 'vitest';
import {
  buildChaptersFromMeasurementRows,
  classifyMeasurementDiscipline,
  parseMeasurementCsv,
  parseMeasurementMatrix,
} from '../src/lib/importers/measurement-document-parser';
import {
  calculateFinancialScenarios,
  extractEstimateCostBreakdown,
  recalculateEstimateFinancials,
} from '../src/lib/math/pricing-ladder';
import { checkAeatReducedVatEligibility } from '../src/lib/math/aeat-iva';
import { roundMoney, sumMoney, toDecimal } from '../src/lib/math/money';
import {
  buildClientPdfData,
  buildInternalStudyPdfData,
  buildWorkOrderPdfData,
} from '../src/lib/pdf/pdf-data-builder';
import {
  generateClientEstimatePdf,
  generateInternalStudyPdf,
  generateWorkOrderPdf,
} from '../src/lib/pdf/pdf-generator';
import type { Estimate } from '../src/types/domain';

function createBaseEstimate(): Estimate {
  return {
    id: 'est-hito7-test',
    project: {
      id: 'proj-hito7',
      referenceNumber: '2026-CLIMA-007',
      title: 'Subcontrata Climatización Edificio Oficinas',
      siteAddress: 'Polígono Industrial Sur 14',
      city: 'Valencia',
      postalCode: '46013',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      validUntilDays: 30,
    },
    client: {
      id: 'cli-contrata',
      name: 'Constructora Levante S.L.',
      nifCif: 'B98765432',
      address: 'Av. del Puerto 100, Valencia',
      email: 'compras@levantec.example',
      phone: '960000111',
    },
    installer: {
      companyName: 'RIBAX Instalaciones Técnicas S.L.',
      nifCif: 'B12345678',
      address: 'C/ Industria 8, Valencia',
      phone: '961111222',
      email: 'presupuestos@ribax.example',
      reaNumber: '17/46/0012345',
      installerLicenseNumber: 'RITE-46-9988',
      defaultVatType: 'isp_0',
    },
    chapters: [],
    financials: {
      directCost: 0,
      indirectCostPercentage: 0,
      indirectCostAmount: 0,
      overheadPercentage: 13,
      overheadAmount: 0,
      industrialProfitPercentage: 6,
      industrialProfitAmount: 0,
      netTaxBase: 0,
      vatType: 'isp_0',
      vatPercentage: 0,
      vatAmount: 0,
      totalWithTax: 0,
      materialCostTotal: 0,
      materialCostRatio: 0,
      isAeatReduced10Valid: false,
      clientSuppliedMaterials: true,
      contingencyPct: 0,
      contingencyAmount: 0,
      activeScenario: 'base',
      laborOnlyMode: true,
    },
    status: 'draft',
  };
}

describe('HITO 7: Importador de Mediciones (Excel/CSV), Solo Mano de Obra y Escenarios', () => {
  it('parsea CSV/matriz por capítulos (Equipos, Desagües, Líneas frigoríficas), filtra subtotales/vacías y calcula exactamente 507,56 h × 37,00 €/h = 18.779,72 €', () => {
    const csvSample = [
      'Código;Descripción;Ud;Cantidad;Horas',
      ';;;',
      'CAPÍTULO 1: Equipos;;;',
      'EQ.01;Montaje unidad exterior VRV 16CV en cubierta;ud;2;60',
      'EQ.02;Montaje unidades interiores conductos media presión;ud;12;14,63',
      'SUBTOTAL CAPÍTULO 1 Equipos;;;180,00;',
      '',
      'Código;Descripción;Ud;Cantidad;Horas',
      '02 Desagües;;;',
      'DES.01;Tendido red de desagüe condensados PVC Ø32 mm;m;180;0,45',
      'TOTAL CAPÍTULO 2;;;81,00;',
      '03 Líneas frigoríficas;;;',
      'FRIG.01;Tendido línea frigorífica bitubo cobre aislado;m;220;0,505',
      'FRIG.02;Prueba de estanqueidad con nitrógeno y puesta en marcha;pa;1;19,90',
      'TOTAL PRESUPUESTO;;;507,56;',
    ].join('\n');

    const parsed = parseMeasurementCsv(csvSample, { fileName: 'medicion_clima.csv' });

    expect(parsed.rows).toHaveLength(5);
    expect(parsed.rows.map((r) => r.chapterName)).toEqual([
      'Equipos',
      'Equipos',
      'Desagües',
      'Líneas frigoríficas',
      'Líneas frigoríficas',
    ]);
    expect(classifyMeasurementDiscipline('Desagües PVC Ø32')).toBe('fontaneria');
    expect(classifyMeasurementDiscipline('Líneas frigoríficas cobre')).toBe('climatizacion');
    expect(classifyMeasurementDiscipline('Cuadro General REBT')).toBe('electricidad');

    const totalHours = parsed.rows.reduce(
      (acc, r) => toDecimal(acc).plus(toDecimal(r.totalHours)).toNumber(),
      0
    );
    // 120 + 175.56 + 81 + 111.10 + 19.90 = 507.56 h exactas
    expect(totalHours).toBe(507.56);

    const builtCsv = buildChaptersFromMeasurementRows(parsed.rows, {
      mode: 'labor_only',
      rateMode: 'single',
      singleHourlyRate: 37,
    });
    expect(builtCsv.totalHours).toBe(507.56);
    expect(builtCsv.totalLaborCost).toBe(18779.72);
    expect(builtCsv.totalMaterialCost).toBe(0);
  });

  it('calcula con precisión Decimal.js exactamente 507,56 h × 37,00 €/h = 18.779,72 € en modo Solo Mano de Obra (materiales = 0 € y AEAT = 0%)', () => {
    const matrix: Array<Array<unknown>> = [
      ['Capítulo', 'Código', 'Descripción', 'Ud', 'Cantidad', 'Horas Totales', 'Coste Material Ud'],
      ['Equipos', 'EQ.01', 'Montaje unidad exterior VRV en cubierta', 'ud', 2, 120, 4500],
      ['Equipos', 'EQ.02', 'Montaje evaporadoras conductos', 'ud', 12, 175.56, 850],
      ['Desagües', 'DES.01', 'Red evacuación condensados PVC Ø32', 'm', 180, 81, 4.5],
      ['Líneas frigoríficas', 'FRIG.01', 'Línea frigorífica bitubo cobre aislado', 'm', 220, 111, 18.2],
      ['Líneas frigoríficas', 'FRIG.02', 'Prueba de nitrógeno, vacío y puesta en marcha', 'pa', 1, 20, 0],
      ['', '', 'TOTAL PRESUPUESTO', '', '', 507.56, ''],
    ];

    const parsedMatrix = parseMeasurementMatrix(matrix);
    expect(parsedMatrix.rows).toHaveLength(5);

    const built = buildChaptersFromMeasurementRows(parsedMatrix.rows, {
      mode: 'labor_only',
      rateMode: 'single',
      singleHourlyRate: 37,
    });

    expect(built.chapters).toHaveLength(3);
    expect(built.totalHours).toBe(507.56);
    expect(built.totalLaborCost).toBe(18779.72);
    expect(built.totalMaterialCost).toBe(0);

    const baseEst = createBaseEstimate();
    const updated = recalculateEstimateFinancials(
      {
        ...baseEst,
        chapters: built.chapters,
      },
      {
        indirectCostPercentage: 0,
        overheadPercentage: 13,
        industrialProfitPercentage: 6,
        contingencyPct: 0,
        activeScenario: 'base',
        clientSuppliedMaterials: true,
        laborOnlyMode: true,
      }
    );

    const breakdown = extractEstimateCostBreakdown(updated.chapters);
    expect(breakdown.materialCostTotal).toBe(0);
    expect(breakdown.laborHoursTotal).toBe(507.56);
    expect(breakdown.laborCostTotal).toBe(18779.72);
    expect(updated.financials.directCost).toBe(18779.72);

    const aeat = checkAeatReducedVatEligibility({
      netTaxBase: updated.financials.netTaxBase,
      materialCost: breakdown.materialCostTotal,
      clientSuppliedMaterials: updated.financials.clientSuppliedMaterials,
      isNaturalPersonOrCommunity: true,
      isDwellingOverTwoYears: true,
    });
    expect(aeat.effectiveMaterialCost).toBe(0);
    expect(aeat.materialRatioPercentage).toBe(0);
    expect(aeat.isMaterialLimitValid).toBe(true);
  });

  it('compara Escenario Base (GG 13% + BI 6%) frente a Escenario con 6% Imprevistos y cuadra al céntimo todos los PDFs (Hoja de Obra con 0 €)', () => {
    const matrix: Array<Array<unknown>> = [
      ['Capítulo', 'Código', 'Descripción', 'Ud', 'Cantidad', 'Horas Totales'],
      ['Equipos', 'EQ.01', 'Instalación máquinas climatización', 'ud', 10, 295.56],
      ['Desagües', 'DES.01', 'Desagües PVC condensados', 'm', 180, 81],
      ['Líneas frigoríficas', 'FRIG.01', 'Líneas frigoríficas cobre aislado', 'm', 220, 131],
    ];

    const parsed = parseMeasurementMatrix(matrix);
    const built = buildChaptersFromMeasurementRows(parsed.rows, {
      mode: 'labor_only',
      rateMode: 'single',
      singleHourlyRate: 37,
    });

    const estimate = recalculateEstimateFinancials(
      {
        ...createBaseEstimate(),
        chapters: built.chapters,
      },
      {
        indirectCostPercentage: 0,
        overheadPercentage: 13,
        industrialProfitPercentage: 6,
        contingencyPct: 6,
        activeScenario: 'with_contingency',
        vatType: 'isp_0',
        clientSuppliedMaterials: true,
        laborOnlyMode: true,
      }
    );

    const cmp = calculateFinancialScenarios(estimate);

    // Base: CD = 18779.72, CI = 0, GG 13% = 2441.36, BI 6% = 1126.78 -> Base = 22347.86
    expect(cmp.base.directCost).toBe(18779.72);
    expect(cmp.base.contingencyAmount).toBe(0);
    expect(cmp.base.overheadAmount).toBe(2441.36);
    expect(cmp.base.industrialProfitAmount).toBe(1126.78);
    expect(cmp.base.netTaxBase).toBe(22347.86);

    // Con 6% Imprevistos: Imp = 1126.78, EjecAjust = 19906.50, GG 13% = 2587.85, BI 6% = 1194.39 -> Base = 23688.74
    expect(cmp.withContingency.contingencyAmount).toBe(1126.78);
    expect(cmp.withContingency.executionCostWithContingency).toBe(19906.5);
    expect(cmp.withContingency.overheadAmount).toBe(2587.85);
    expect(cmp.withContingency.industrialProfitAmount).toBe(1194.39);
    expect(cmp.withContingency.netTaxBase).toBe(23688.74);
    expect(cmp.deltaNetTaxBase).toBe(roundMoney(23688.74 - 22347.86));

    // Reconciliación al céntimo en PDF Cliente (Base y Con Imprevistos)
    const clientBase = buildClientPdfData(estimate, { scenarioOverride: 'base' });
    const clientCont = buildClientPdfData(estimate, { scenarioOverride: 'with_contingency' });

    expect(clientBase.isLaborOnlyMode).toBe(true);
    expect(clientCont.isLaborOnlyMode).toBe(true);
    expect(sumMoney(...clientBase.sections.map((s) => s.subtotalPrice))).toBe(
      clientBase.totals.netTaxBase
    );
    expect(clientBase.totals.netTaxBase).toBe(22347.86);
    expect(sumMoney(...clientCont.sections.map((s) => s.subtotalPrice))).toBe(
      clientCont.totals.netTaxBase
    );
    expect(clientCont.totals.netTaxBase).toBe(23688.74);

    // Estudio Interno también refleja ambos escenarios y la comparativa
    const internalCont = buildInternalStudyPdfData(estimate, undefined, undefined, {
      scenarioOverride: 'with_contingency',
    });
    expect(internalCont.isLaborOnlyMode).toBe(true);
    expect(internalCont.financials.contingencyAmount).toBe(1126.78);
    expect(internalCont.scenarioComparison.deltaNetTaxBase).toBe(1340.88);

    // Generación real de los 3 PDFs sin errores
    const pdfClient = generateClientEstimatePdf(estimate, { scenarioOverride: 'with_contingency' });
    const pdfInternal = generateInternalStudyPdf(estimate, undefined, undefined, {
      scenarioOverride: 'with_contingency',
    });
    const pdfWorkOrder = generateWorkOrderPdf(estimate);

    expect(pdfClient.pageCount).toBeGreaterThanOrEqual(1);
    expect(pdfInternal.pageCount).toBeGreaterThanOrEqual(1);
    expect(pdfWorkOrder.pageCount).toBeGreaterThanOrEqual(1);

    // Hoja de Obra: estrictamente 0 € y horas por capítulo exactas
    const woData = buildWorkOrderPdfData(estimate);
    expect(woData.isLaborOnlyMode).toBe(true);
    expect(woData.totalLaborHours).toBe(507.56);
    expect(woData.laborByChapter).toHaveLength(3);
    expect(JSON.stringify(woData)).not.toContain('€');
  });
});
