import { describe, expect, it } from 'vitest';
import {
  buildClientPdfData,
  buildInternalStudyPdfData,
  buildWorkOrderPdfData,
  getVatLegalClause,
  parseEstimateBackupJson,
  sanitizePdfText,
  serializeEstimateBackupJson,
} from '../src/lib/pdf/pdf-data-builder';
import {
  generateClientEstimatePdf,
  generateInternalStudyPdf,
  generateWorkOrderPdf,
} from '../src/lib/pdf/pdf-generator';
import { recalculateEstimateFinancials } from '../src/lib/math/pricing-ladder';
import { roundMoney, sumMoney, toDecimal } from '../src/lib/math/money';
import {
  DEFAULT_LABOR_RATES,
  DEFAULT_LEGAL_TERMS,
  type AdminSettings,
} from '../src/services/storage/admin-settings';
import type { Chapter, Estimate } from '../src/types/domain';

function createSampleChapters(): Chapter[] {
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
          id: 'e-cgmp',
          code: 'C01.01',
          name: 'Cuadro General de Mando y Protección (CGMP)',
          description: 'IGA 40A, sobretensiones, ID 40A/30mA y PIAs según REBT ITC-BT-17',
          unit: 'ud',
          quantity: 1,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'electricidad',
          zone: 'Pasillo',
          levelId: 'lvl-1',
          levelName: 'Planta 1ª',
          unitId: 'u-1a',
          unitName: 'Vivienda 1ºA',
          locationPath: 'Planta 1ª › Vivienda 1ºA › Pasillo',
          normativeReference: 'REBT ITC-BT-17',
          components: [
            {
              id: 'c-cgmp-mat',
              resourceId: 'res-cgmp',
              resourceName: 'Envolvente y aparamenta modular CGMP',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 145,
              totalCost: 145,
            },
            {
              id: 'c-cgmp-mo',
              resourceId: 'res-mo-elec',
              resourceName: 'Oficial 1ª Electricista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 4,
              unitCost: 28,
              totalCost: 112,
            },
          ],
        },
        {
          id: 'e-salon-enchufes',
          code: 'C01.02',
          name: 'Bases de enchufe 16A en Salón [Gama Media]',
          description: 'Bases 2P+TT 16A con cableado H07Z1-K 2,5mm²',
          unit: 'ud',
          quantity: 5,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'electricidad',
          zone: 'Salón',
          levelId: 'lvl-1',
          levelName: 'Planta 1ª',
          unitId: 'u-1a',
          unitName: 'Vivienda 1ºA',
          locationPath: 'Planta 1ª › Vivienda 1ºA › Salón',
          mechanismGama: 'media',
          normativeReference: 'REBT ITC-BT-25',
          components: [
            {
              id: 'c-sal-base',
              resourceId: 'res-enchufe-std-media',
              resourceName: 'Base de enchufe 2P+TT 16A 250V',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 7.2,
              totalCost: 7.2,
            },
            {
              id: 'c-sal-cable',
              resourceId: 'res-cable-25',
              resourceName: 'Cable H07Z1-K 2,5mm²',
              kind: 'material',
              unit: 'm',
              yieldQuantity: 6,
              unitCost: 0.65,
              totalCost: 3.9,
            },
            {
              id: 'c-sal-mo',
              resourceId: 'res-mo-elec',
              resourceName: 'Oficial 1ª Electricista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 0.4,
              unitCost: 28,
              totalCost: 11.2,
            },
          ],
        },
        {
          id: 'e-bano-enchufes',
          code: 'C01.03',
          name: 'Bases de enchufe IP44 en Baño [Gama Alta]',
          description: 'Bases estancas IP44 con cableado H07Z1-K 2,5mm²',
          unit: 'ud',
          quantity: 2,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'electricidad',
          zone: 'Baño',
          levelId: 'lvl-1',
          levelName: 'Planta 1ª',
          unitId: 'u-1a',
          unitName: 'Vivienda 1ºA',
          locationPath: 'Planta 1ª › Vivienda 1ºA › Baño',
          mechanismGama: 'alta',
          normativeReference: 'REBT ITC-BT-27 (IP44)',
          components: [
            {
              id: 'c-ban-base',
              resourceId: 'res-enchufe-ip44-alta',
              resourceName: 'Base de enchufe 2P+TT 16A 250V estanca IP44',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 22,
              totalCost: 22,
            },
            {
              id: 'c-ban-cable',
              resourceId: 'res-cable-25',
              resourceName: 'Cable H07Z1-K 2,5mm²',
              kind: 'material',
              unit: 'm',
              yieldQuantity: 4,
              unitCost: 0.65,
              totalCost: 2.6,
            },
            {
              id: 'c-ban-mo',
              resourceId: 'res-mo-elec',
              resourceName: 'Oficial 1ª Electricista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 0.5,
              unitCost: 28,
              totalCost: 14,
            },
          ],
        },
      ],
    },
    {
      id: 'chap-font',
      code: 'C02',
      name: 'Fontanería y Saneamiento (CTE)',
      discipline: 'fontaneria',
      subtotalCost: 0,
      subtotalPrice: 0,
      items: [
        {
          id: 'f-bano-tomas',
          code: 'C02.01',
          name: 'Punto de toma de agua fría y caliente sanitaria (AF+ACS)',
          description: 'Tubería multicapa Ø20mm con 2 codos terminales con placa en Baño',
          unit: 'ud',
          quantity: 3,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: 'Baño',
          levelId: 'lvl-1',
          levelName: 'Planta 1ª',
          unitId: 'u-1a',
          unitName: 'Vivienda 1ºA',
          locationPath: 'Planta 1ª › Vivienda 1ºA › Baño',
          normativeReference: 'CTE DB-HS 4',
          components: [
            {
              id: 'c-font-codos',
              resourceId: 'res-font-pt',
              resourceName: 'Codo terminal con placa Ø20mm',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 2,
              unitCost: 11.5,
              totalCost: 23,
            },
            {
              id: 'c-font-tubo',
              resourceId: 'res-pipe-multi',
              resourceName: 'Tubo multicapa aislado Ø20',
              kind: 'material',
              unit: 'm',
              yieldQuantity: 3.5,
              unitCost: 4.8,
              totalCost: 16.8,
            },
            {
              id: 'c-font-mo',
              resourceId: 'res-mo-font',
              resourceName: 'Oficial 1ª Fontanero',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 1,
              unitCost: 27.5,
              totalCost: 27.5,
            },
          ],
        },
        {
          id: 'f-cocina-tomas',
          code: 'C02.02',
          name: 'Punto de toma solo agua fría (Solo AF)',
          description: 'Toma lavadora y lavavajillas con 1 codo terminal en Cocina',
          unit: 'ud',
          quantity: 2,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: 'Cocina',
          levelId: 'lvl-1',
          levelName: 'Planta 1ª',
          unitId: 'u-1a',
          unitName: 'Vivienda 1ºA',
          locationPath: 'Planta 1ª › Vivienda 1ºA › Cocina',
          normativeReference: 'CTE DB-HS 4',
          components: [
            {
              id: 'c-coc-codos',
              resourceId: 'res-font-pt-af',
              resourceName: 'Codo terminal con placa Ø20mm',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 11.5,
              totalCost: 11.5,
            },
            {
              id: 'c-coc-tubo',
              resourceId: 'res-pipe-multi',
              resourceName: 'Tubo multicapa aislado Ø20',
              kind: 'material',
              unit: 'm',
              yieldQuantity: 2.5,
              unitCost: 4.8,
              totalCost: 12,
            },
            {
              id: 'c-coc-mo',
              resourceId: 'res-mo-font',
              resourceName: 'Oficial 1ª Fontanero',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 0.75,
              unitCost: 27.5,
              totalCost: 20.63,
            },
          ],
        },
      ],
    },
    {
      id: 'chap-clima',
      code: 'C03',
      name: 'Climatización RITE',
      discipline: 'climatizacion',
      subtotalCost: 0,
      subtotalPrice: 0,
      items: [
        {
          id: 'h-split',
          code: 'C03.01',
          name: 'Instalación de equipo Split Inverter en Salón',
          description: 'Unidad interior/exterior con línea frigorífica y drenaje de condensados',
          unit: 'ud',
          quantity: 1,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'climatizacion',
          zone: 'Salón',
          levelId: 'lvl-1',
          levelName: 'Planta 1ª',
          unitId: 'u-1a',
          unitName: 'Vivienda 1ºA',
          locationPath: 'Planta 1ª › Vivienda 1ºA › Salón',
          normativeReference: 'RITE IT 1.1',
          roomDimensions: {
            areaM2: 24,
            heightM: 2.6,
            volumeM3: 62.4,
            estimatedFrigorias: 3120,
            estimatedKw: 3.63,
          },
          components: [
            {
              id: 'c-split-mat',
              resourceId: 'res-split-kit',
              resourceName: 'Línea frigorífica bitubo 1/4"-3/8" y soportes',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 145,
              totalCost: 145,
            },
            {
              id: 'c-split-mo',
              resourceId: 'res-mo-frig',
              resourceName: 'Oficial 1ª Climatización / Frigorista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 4,
              unitCost: 32,
              totalCost: 128,
            },
            {
              id: 'c-split-ayud',
              resourceId: 'res-mo-ayud',
              resourceName: 'Ayudante / Peón de obra',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 2,
              unitCost: 22,
              totalCost: 44,
            },
          ],
        },
      ],
    },
  ];
}

function createSampleEstimate(overrides?: {
  commercialDiscountPercentage?: number;
  vatType?: 'general_21' | 'reducido_10' | 'isp_0';
}): Estimate {
  const base: Estimate = {
    id: 'est-step5-test',
    version: 1,
    status: 'reviewed',
    project: {
      id: 'proj-step5',
      referenceNumber: 'PRE-2026-505',
      title: 'Instalación integral electricidad, fontanería y clima en Vivienda 1ºA',
      description: 'Renovación completa según REBT, CTE DB-HS 4/5 y RITE',
      siteAddress: 'C/ Alcalá 120, 1ºA',
      city: 'Madrid',
      postalCode: '28009',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T12:00:00.000Z',
      validUntilDays: 30,
      buildingStructure: {
        propertyType: 'single_flat',
        hasBasementGarage: false,
        hasCommonAreas: false,
        levels: [
          {
            id: 'lvl-1',
            name: 'Planta 1ª',
            orderIndex: 1,
            units: [{ id: 'u-1a', name: 'Vivienda 1ºA', kind: 'dwelling' }],
          },
        ],
      },
    },
    client: {
      id: 'cli-step5',
      name: 'María López Núñez',
      nifCif: '12345678Z',
      email: 'maria.lopez@ejemplo.es',
      phone: '611223344',
      address: 'C/ Alcalá 120, 1ºA',
      city: 'Madrid',
      postalCode: '28009',
    },
    installer: {
      id: 'inst-step5',
      companyName: 'RIBAX Instalaciones Técnicas S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28/9988',
      specialties: ['electricidad', 'fontaneria', 'climatizacion'],
      email: 'presupuestos@ribax.es',
      phone: '915554433',
      address: 'Avda. de la Industria 14',
      city: 'Alcobendas',
      postalCode: '28108',
      bankAccount: 'ES91 2100 0418 4502 0005 1332',
    },
    chapters: createSampleChapters(),
    financials: {
      directCost: 0,
      indirectCostPercentage: 5,
      indirectCostAmount: 0,
      overheadPercentage: 13,
      overheadAmount: 0,
      industrialProfitPercentage: 6,
      industrialProfitAmount: 0,
      netTaxBase: 0,
      vatType: overrides?.vatType ?? 'general_21',
      vatPercentage: 21,
      vatAmount: 0,
      totalWithTax: 0,
      materialCostTotal: 0,
      materialCostRatio: 0,
      isAeatReduced10Valid: true,
      clientSuppliedMaterials: false,
      commercialDiscountPercentage: overrides?.commercialDiscountPercentage ?? 0,
      aeatIsNaturalPersonOrCommunity: true,
      aeatDwellingOverTwoYears: true,
    },
    technicalAudit: {
      acknowledgedFindingIds: [],
      technicalNotes: 'Confirmado acceso por patinillo de comunidad. Termo existente en galería.',
    },
  };

  return recalculateEstimateFinancials(base);
}

describe('Hito 6 (Paso 5) — Datos de PDFs, Acopio, Cláusulas AEAT, Respaldo JSON y Generación PDF', () => {
  it('cuadra al céntimo la suma de capítulos y estancias del PDF Cliente con la Base Imponible del Paso 3 (sin descuento)', () => {
    const estimate = createSampleEstimate({ commercialDiscountPercentage: 0 });

    const byChapter = buildClientPdfData(estimate, {
      groupBy: 'chapter',
      priceDetail: 'detailed',
    });
    const byRoom = buildClientPdfData(estimate, {
      groupBy: 'room',
      priceDetail: 'chapter_subtotals',
    });

    const sumChapters = sumMoney(...byChapter.sections.map((s) => s.subtotalPrice));
    const sumRooms = sumMoney(...byRoom.sections.map((s) => s.subtotalPrice));

    expect(sumChapters).toBe(estimate.financials.netTaxBase);
    expect(sumRooms).toBe(estimate.financials.netTaxBase);
    expect(byChapter.totals.netTaxBase).toBe(estimate.financials.netTaxBase);
    expect(byChapter.totals.vatAmount).toBe(estimate.financials.vatAmount);
    expect(byChapter.totals.totalWithTax).toBe(estimate.financials.totalWithTax);

    // La suma de partidas internas de cada capítulo debe coincidir exactamente con el subtotal del capítulo
    for (const sec of byChapter.sections) {
      const itemsSum = sumMoney(...sec.items.map((it) => it.totalPrice));
      expect(itemsSum).toBe(sec.subtotalPrice);
    }
  });

  it('cuadra al céntimo con descuento comercial global aplicado en Paso 3', () => {
    const estimate = createSampleEstimate({ commercialDiscountPercentage: 7.5 });

    const clientData = buildClientPdfData(estimate, {
      groupBy: 'chapter',
      priceDetail: 'detailed',
    });

    const sumChapters = sumMoney(...clientData.sections.map((s) => s.subtotalPrice));
    expect(sumChapters).toBe(estimate.financials.grossSaleSubtotal);

    const netAfterDiscount = roundMoney(
      toDecimal(sumChapters).minus(toDecimal(clientData.totals.commercialDiscountAmount))
    );
    expect(netAfterDiscount).toBe(estimate.financials.netTaxBase);
    expect(clientData.totals.netTaxBase).toBe(estimate.financials.netTaxBase);
    expect(clientData.totals.totalWithTax).toBe(estimate.financials.totalWithTax);
  });

  it('consolida correctamente materiales repetidos y horas totales por oficio en la Hoja de Obra', () => {
    const estimate = createSampleEstimate();
    const workOrder = buildWorkOrderPdfData(estimate);

    // Cable H07Z1-K 2,5mm²: 5 * 6m (Salón) + 2 * 4m (Baño) = 38m
    const cableRow = workOrder.consolidatedMaterials.find((m) =>
      m.name.includes('Cable H07Z1-K 2,5mm²')
    );
    expect(cableRow).toBeDefined();
    expect(cableRow?.totalQuantity).toBe(38);
    expect(cableRow?.unit).toBe('m');
    expect(cableRow?.locations.length).toBe(2);

    // Codos terminales con placa Ø20mm: 3 * 2 (Baño AF+ACS) + 2 * 1 (Cocina Solo AF) = 8 ud
    const elbowsRow = workOrder.consolidatedMaterials.find((m) =>
      m.name.includes('Codo terminal con placa')
    );
    expect(elbowsRow).toBeDefined();
    expect(elbowsRow?.totalQuantity).toBe(8);

    // Tubo multicapa Ø20: 3 * 3.5m + 2 * 2.5m = 10.5 + 5 = 15.5m
    const pipeRow = workOrder.consolidatedMaterials.find((m) =>
      m.name.includes('Tubo multicapa aislado')
    );
    expect(pipeRow).toBeDefined();
    expect(pipeRow?.totalQuantity).toBe(15.5);

    // Horas por oficio:
    // Electricista: 1*4 + 5*0.4 + 2*0.5 = 4 + 2 + 1 = 7 h
    // Fontanero: 3*1 + 2*0.75 = 3 + 1.5 = 4.5 h
    // Frigorista: 1*4 = 4 h
    // Ayudante: 1*2 = 2 h
    const byTrade = new Map(
      workOrder.laborByTrade.map((row) => [row.tradeCategory, row.totalHours])
    );
    expect(byTrade.get('Electricista')).toBe(7);
    expect(byTrade.get('Fontanero')).toBe(4.5);
    expect(byTrade.get('Frigorista / Climatización')).toBe(4);
    expect(byTrade.get('Ayudante / Peón')).toBe(2);
    expect(workOrder.totalLaborHours).toBe(17.5);
  });

  it('garantiza ausencia total de precios, costes o símbolo € en la Hoja de Obra', () => {
    // Forzamos además IVA 10% inválido para que exista un hallazgo fiscal con importes en €
    const estimate = createSampleEstimate({ vatType: 'reducido_10' });
    estimate.technicalAudit = {
      acknowledgedFindingIds: [],
      technicalNotes: 'Revisar cuadro en pasillo; evitar mencionar 150 € aquí.',
    };

    const workOrder = buildWorkOrderPdfData(estimate);
    const serialized = JSON.stringify(workOrder);

    expect(serialized).not.toContain('€');
    expect(serialized).not.toMatch(/unitPrice|totalPrice|unitCost|totalCost|netTaxBase|vatAmount/i);
    // Los hallazgos de fiscal_coherence no deben filtrarse a la Hoja de Obra
    expect(workOrder.auditAlerts.every((a) => a.category !== ('fiscal_coherence' as never))).toBe(
      true
    );
  });

  it('aplica las cláusulas fiscales AEAT correctas (10%, ISP 0%, 21%) y lee condiciones y garantías de Admin', () => {
    const clause10 = getVatLegalClause('reducido_10', false);
    expect(clause10.legalClause).toContain('Art. 91.Uno.2.10º');
    expect(clause10.legalClause).toContain('40%');

    const clauseIsp = getVatLegalClause('isp_0');
    expect(clauseIsp.legalClause).toContain(
      'Operación con Inversión del Sujeto Pasivo conforme al Art. 84.Uno.2º.f de la Ley 37/1992 del IVA'
    );

    const clause21 = getVatLegalClause('general_21');
    expect(clause21.legalClause).toContain('21%');

    const customAdminSettings: AdminSettings = {
      lockInstallerCompanyData: true,
      legalTermsTemplate: {
        ...DEFAULT_LEGAL_TERMS,
        validityDays: 15,
        equipmentWarrantyMonths: 48,
        workmanshipWarrantyMonths: 36,
        paymentTerms: '50% al inicio y 50% al finalizar.',
        customClauses: ['Cláusula especial de prueba en Admin.'],
      },
      customPresets: [],
      laborRates: DEFAULT_LABOR_RATES,
      materialOverrides: [
        {
          id: 'ov-1',
          resourceId: 'res-cgmp',
          name: 'Envolvente y aparamenta modular CGMP',
          pvpPrice: 200,
          discountPercent: 27.5,
          netCost: 145,
        },
      ],
    };

    const estimate = createSampleEstimate({ vatType: 'isp_0' });
    const clientData = buildClientPdfData(estimate, {}, customAdminSettings);
    const internalData = buildInternalStudyPdfData(estimate, customAdminSettings);

    expect(clientData.legalTerms.validityDays).toBe(15);
    expect(clientData.legalTerms.equipmentWarrantyMonths).toBe(48);
    expect(clientData.legalTerms.workmanshipWarrantyMonths).toBe(36);
    expect(clientData.legalTerms.customClauses).toContain(
      'Cláusula especial de prueba en Admin.'
    );
    expect(clientData.vatClause.legalClause).toContain('Art. 84.Uno.2º.f');

    expect(internalData.confidentialBanner).toBe(
      'DOCUMENTO CONFIDENCIAL — USO INTERNO (NO ENTREGAR AL CLIENTE)'
    );
    const cgmpComp = internalData.chapters[0].items[0].components[0];
    expect(cgmpComp.supplierPvpPrice).toBe(200);
    expect(cgmpComp.supplierDiscountPercent).toBe(27.5);
  });

  it('exporta e importa copias JSON válidas de presupuesto y rechaza JSON corrupto', () => {
    const estimate = createSampleEstimate({ commercialDiscountPercentage: 5 });
    const rawJson = serializeEstimateBackupJson(estimate);
    const restored = parseEstimateBackupJson(rawJson);

    expect(restored.id).toBe(estimate.id);
    expect(restored.project.referenceNumber).toBe(estimate.project.referenceNumber);
    expect(restored.financials.netTaxBase).toBe(estimate.financials.netTaxBase);
    expect(restored.chapters.length).toBe(estimate.chapters.length);

    expect(() => parseEstimateBackupJson('{"foo":"bar"}')).toThrow();
    expect(() => parseEstimateBackupJson('no-es-json')).toThrow();
  });

  it('genera los 3 documentos PDF sin excepciones con ArrayBuffer/Blob válidos y soporte de caracteres españoles', () => {
    const estimate = createSampleEstimate({
      commercialDiscountPercentage: 5,
      vatType: 'isp_0',
    });

    const sanitized = sanitizePdfText('Baño 1ºA · Tubo Ø20mm · 125,50 € · 2,5mm²');
    expect(sanitized).toContain('ñ');
    expect(sanitized).toContain('º');
    expect(sanitized).toContain('Ø');
    expect(sanitized).toContain('€');
    expect(sanitized).toContain('²');

    const pdfClientDetailed = generateClientEstimatePdf(estimate, {
      groupBy: 'chapter',
      priceDetail: 'detailed',
    });
    const pdfClientClosed = generateClientEstimatePdf(estimate, {
      groupBy: 'room',
      priceDetail: 'chapter_subtotals',
    });
    const pdfInternal = generateInternalStudyPdf(estimate);
    const pdfWorkOrder = generateWorkOrderPdf(estimate);

    for (const res of [pdfClientDetailed, pdfClientClosed, pdfInternal, pdfWorkOrder]) {
      expect(res.pageCount).toBeGreaterThanOrEqual(1);
      expect(res.arrayBuffer.byteLength).toBeGreaterThan(1500);
      expect(res.blob.size).toBe(res.arrayBuffer.byteLength);
      const header = new TextDecoder('ascii').decode(
        new Uint8Array(res.arrayBuffer.slice(0, 5))
      );
      expect(header).toBe('%PDF-');
    }

    expect(pdfClientDetailed.filename).toBe('PRE-2026-505_Cliente.pdf');
    expect(pdfInternal.filename).toBe('PRE-2026-505_Estudio_Interno.pdf');
    expect(pdfWorkOrder.filename).toBe('PRE-2026-505_Hoja_Obra.pdf');
  });
});
