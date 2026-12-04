import { describe, it, expect } from 'vitest';
import { runTechnicalAudit } from '../src/lib/audit/technical-audit';
import { recalculateEstimateFinancials } from '../src/lib/math/pricing-ladder';
import {
  buildAnonymizedAuditPayload,
  requestGeminiAuditReview,
} from '../src/services/ai/audit-assistant';
import type { Chapter, Estimate } from '../src/types/domain';

function createValidEstimate(chapters: Chapter[]): Estimate {
  const base: Estimate = {
    id: 'est-audit-test',
    version: 1,
    status: 'draft',
    project: {
      id: 'proj-audit',
      referenceNumber: 'PRE-2026-404',
      title: 'Reforma integral vivienda en Madrid',
      siteAddress: 'Calle Mayor 15',
      city: 'Madrid',
      postalCode: '28013',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      validUntilDays: 30,
      buildingStructure: {
        propertyType: 'single_flat',
        hasBasementGarage: false,
        hasCommonAreas: false,
        levels: [
          {
            id: 'lvl-1',
            name: 'Planta Única',
            orderIndex: 0,
            units: [{ id: 'u-1', name: 'Vivienda', kind: 'dwelling' }],
          },
        ],
      },
    },
    client: {
      id: 'cli-audit',
      name: 'Carlos García Pérez',
      nifCif: '12345678Z',
      email: 'carlos@example.es',
      phone: '600123456',
      address: 'Calle Mayor 15',
      city: 'Madrid',
      postalCode: '28013',
    },
    installer: {
      id: 'inst-audit',
      companyName: 'RIBAX Instalaciones Técnicas S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28/4321',
      specialties: ['electricidad', 'fontaneria', 'climatizacion'],
      email: 'contacto@ribax.es',
      phone: '910112233',
      address: 'Polígono Sur Nave 8',
      city: 'Madrid',
      postalCode: '28021',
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

  return recalculateEstimateFinancials(base);
}

function createCoherentChapters(): Chapter[] {
  return [
    {
      id: 'chap-e',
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
          description: 'IGA 40A, sobretensiones, ID 40A/30mA y 5 PIAs según REBT ITC-BT-17',
          unit: 'ud',
          quantity: 1,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'electricidad',
          zone: 'Pasillo',
          normativeReference: 'REBT ITC-BT-17',
          components: [
            {
              id: 'comp-cgmp-mat',
              resourceId: 'res-cgmp',
              resourceName: 'Envolvente y aparamenta modular CGMP',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 140,
              totalCost: 140,
            },
            {
              id: 'comp-cgmp-mo',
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
          id: 'e-bano',
          code: 'C01.02',
          name: 'Toma de corriente estanca IP44 16A',
          description: 'Base enchufe con tapa IP44 en baño según REBT ITC-BT-27',
          unit: 'ud',
          quantity: 2,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'electricidad',
          zone: 'Baño Principal',
          normativeReference: 'REBT ITC-BT-27',
          components: [
            {
              id: 'comp-bano-mat',
              resourceId: 'res-enchufe-ip44',
              resourceName: 'Base enchufe IP44',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 12,
              totalCost: 12,
            },
            {
              id: 'comp-bano-mo',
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
        {
          id: 'e-linea',
          code: 'C01.03',
          name: 'Tirada de línea bajo tubo corrugado M20',
          description: 'Conductores H07Z1-K 2,5 mm² libre de halógenos',
          unit: 'm',
          quantity: 30,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'electricidad',
          zone: 'Baño Principal',
          normativeReference: 'REBT ITC-BT-19',
          components: [
            {
              id: 'comp-lin-mat',
              resourceId: 'res-cable-25',
              resourceName: 'Cable H07Z1-K 2,5mm² + tubo M20',
              kind: 'material',
              unit: 'm',
              yieldQuantity: 1,
              unitCost: 1.8,
              totalCost: 1.8,
            },
            {
              id: 'comp-lin-mo',
              resourceId: 'res-mo-elec',
              resourceName: 'Oficial 1ª Electricista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 0.2,
              unitCost: 28,
              totalCost: 5.6,
            },
          ],
        },
      ],
    },
    {
      id: 'chap-f',
      code: 'C02',
      name: 'Fontanería y Saneamiento (CTE DB-HS)',
      discipline: 'fontaneria',
      subtotalCost: 0,
      subtotalPrice: 0,
      items: [
        {
          id: 'f-af-acs',
          code: 'C02.01',
          name: 'Punto de toma de agua fría y caliente sanitaria',
          description: '2 codos terminales con placa (AF + ACS)',
          unit: 'ud',
          quantity: 2,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: 'Baño Principal',
          normativeReference: 'CTE DB-HS 4',
          components: [
            {
              id: 'comp-pt-mat',
              resourceId: 'res-font-pt',
              resourceName: 'Accesorios multicapa y 2 codos terminales con placa',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 2,
              unitCost: 10,
              totalCost: 20,
            },
            {
              id: 'comp-pt-mo',
              resourceId: 'res-mo-font',
              resourceName: 'Oficial 1ª Fontanero',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 2,
              unitCost: 27.5,
              totalCost: 55,
            },
          ],
        },
        {
          id: 'f-af-solo',
          code: 'C02.02',
          name: 'Punto de toma solo agua fría',
          description: 'Cisterna inodoro con 1 codo terminal con placa',
          unit: 'ud',
          quantity: 1,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: 'Baño Principal',
          normativeReference: 'CTE DB-HS 4',
          components: [
            {
              id: 'comp-af-mat',
              resourceId: 'res-font-pt-af',
              resourceName: 'Accesorios multicapa y 1 codo terminal con placa (solo AF)',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 10,
              totalCost: 10,
            },
            {
              id: 'comp-af-mo',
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
          id: 'f-drain',
          code: 'C02.03',
          name: 'Punto de desagüe en PVC',
          description: 'Evacuación PVC Ø40-50mm',
          unit: 'ud',
          quantity: 3,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: 'Baño Principal',
          normativeReference: 'CTE DB-HS 5',
          components: [
            {
              id: 'comp-dr-mat',
              resourceId: 'res-drain-pvc',
              resourceName: 'Tubo y piezas PVC Ø40',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 12,
              totalCost: 12,
            },
            {
              id: 'comp-dr-mo',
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
          id: 'f-valve',
          code: 'C02.04',
          name: 'Llave de corte general de estancia',
          description: 'Válvulas de corte AF y ACS en baño',
          unit: 'ud',
          quantity: 2,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: 'Baño Principal',
          normativeReference: 'CTE DB-HS 4',
          components: [
            {
              id: 'comp-vl-mat',
              resourceId: 'res-valve-esfera',
              resourceName: 'Válvula corte esfera',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 15,
              totalCost: 15,
            },
            {
              id: 'comp-vl-mo',
              resourceId: 'res-mo-font',
              resourceName: 'Oficial 1ª Fontanero',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 0.5,
              unitCost: 27.5,
              totalCost: 13.75,
            },
          ],
        },
        {
          id: 'f-termo',
          code: 'C02.05',
          name: 'Instalación de termo eléctrico 80L',
          description: 'Productor de ACS mural en galería',
          unit: 'ud',
          quantity: 1,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: 'Galería',
          normativeReference: 'CTE DB-HS 4',
          components: [
            {
              id: 'comp-termo-mat',
              resourceId: 'res-termo_electrico',
              resourceName: 'Termo eléctrico 80L',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 180,
              totalCost: 180,
            },
            {
              id: 'comp-termo-mo',
              resourceId: 'res-mo-font',
              resourceName: 'Oficial 1ª Fontanero',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 4,
              unitCost: 27.5,
              totalCost: 110,
            },
          ],
        },
      ],
    },
  ];
}

describe('Paso 4: Motor Determinista de Auditoría Técnica (technical-audit.ts)', () => {
  it('aprueba sin errores críticos (isReadyForPdf === true) un presupuesto completo y coherente', () => {
    const estimate = createValidEstimate(createCoherentChapters());
    const report = runTechnicalAudit(estimate);

    expect(report.criticalCount).toBe(0);
    expect(report.isReadyForPdf).toBe(true);
    expect(report.okCount).toBeGreaterThanOrEqual(5);
    expect(report.findings.some((f) => f.id === 'rebt-wet-zone-ip44-ok')).toBe(true);
    expect(report.findings.some((f) => f.id === 'cte-plumbing-flow-ok')).toBe(true);
  });

  it('emite alerta crítica cuando se fuerza IVA 10% incumpliendo la regla AEAT del 40% o destinatario', () => {
    // Creamos un capítulo donde materiales > 40% de la Base Imponible
    const matHeavyChapter: Chapter = {
      id: 'chap-heavy',
      code: 'C01',
      name: 'Climatización',
      discipline: 'climatizacion',
      subtotalCost: 0,
      subtotalPrice: 0,
      items: [
        {
          id: 'item-heavy',
          code: 'C01.01',
          name: 'Equipo Split 20m² (2000 fg/h)',
          description: 'Con línea frigorífica y drenaje de condensados',
          unit: 'ud',
          quantity: 1,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'climatizacion',
          zone: 'Salón',
          roomDimensions: { areaM2: 20, heightM: 2.5, estimatedFrigorias: 2000, estimatedKw: 2.33 },
          components: [
            {
              id: 'c-mat',
              resourceId: 'res-split',
              resourceName: 'Split Inverter + línea frigorífica bitubo + bomba condensados',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: 800, // 800 € materiales sobre ~1249.50 € base = 64% > 40%
              totalCost: 800,
            },
            {
              id: 'c-mo',
              resourceId: 'res-mo-frig',
              resourceName: 'Oficial 1ª Frigorista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: 6.25,
              unitCost: 32,
              totalCost: 200,
            },
          ],
        },
      ],
    };

    const estimate = recalculateEstimateFinancials(createValidEstimate([matHeavyChapter]), {
      vatType: 'reducido_10',
    });

    const report = runTechnicalAudit(estimate);
    const aeatFinding = report.findings.find((f) => f.id === 'fiscal-aeat-10-invalid');

    expect(aeatFinding).toBeDefined();
    expect(aeatFinding?.severity).toBe('critical');
    expect(aeatFinding?.targetStep).toBe(3);
    expect(report.isReadyForPdf).toBe(false);
    expect(report.criticalCount).toBeGreaterThanOrEqual(1);
  });

  it('detecta enchufes o mecanismos en baño/zona húmeda sin protección IP44 (REBT ITC-BT-27)', () => {
    const chapters = createCoherentChapters();
    // Sustituimos el enchufe IP44 del baño por uno estándar sin IP44
    chapters[0].items[1] = {
      ...chapters[0].items[1],
      name: 'Base de enchufe simple 16A 250V',
      description: 'Toma de corriente estándar serie media',
      normativeReference: 'REBT ITC-BT-25',
      components: [
        {
          id: 'comp-bano-noip',
          resourceId: 'res-enchufe-std',
          resourceName: 'Mecanismo schuko estándar',
          kind: 'material',
          unit: 'ud',
          yieldQuantity: 1,
          unitCost: 8,
          totalCost: 8,
        },
      ],
    };

    const estimate = createValidEstimate(chapters);
    const report = runTechnicalAudit(estimate);
    const wetFinding = report.findings.find((f) =>
      f.id.startsWith('rebt-wet-zone-ip44::')
    );

    expect(wetFinding).toBeDefined();
    expect(wetFinding?.category).toBe('rebt');
    expect(wetFinding?.severity).toBe('warning');
    expect(wetFinding?.normativeRef).toContain('ITC-BT-27');
  });

  it('detecta tomas de fontanería sin desagüe PVC, sin llaves de corte, sin productor ACS y con codos incorrectos (CTE DB-HS)', () => {
    const plumbingOnly: Chapter = {
      id: 'chap-font-bad',
      code: 'C01',
      name: 'Fontanería',
      discipline: 'fontaneria',
      subtotalCost: 0,
      subtotalPrice: 0,
      items: [
        {
          id: 'bad-af-acs',
          code: 'C01.01',
          name: 'Punto de toma de agua fría y caliente sanitaria',
          description: 'Toma AF+ACS con error en rendimiento de codos',
          unit: 'ud',
          quantity: 1,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: 'Cocina',
          components: [
            {
              id: 'bad-codo',
              resourceId: 'res-font-pt',
              resourceName: 'Codo terminal con placa',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1, // Debería ser 2 para AF+ACS
              unitCost: 12,
              totalCost: 12,
            },
          ],
        },
        {
          id: 'bad-solo-af',
          code: 'C01.02',
          name: 'Punto de toma solo agua fría',
          description: 'Toma lavavajillas con 2 codos erróneos',
          unit: 'ud',
          quantity: 1,
          unitCost: 0,
          unitPrice: 0,
          totalCost: 0,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: 'Cocina',
          components: [
            {
              id: 'bad-codo-af',
              resourceId: 'res-font-pt-af',
              resourceName: 'Codo terminal con placa (solo AF)',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 2, // Debería ser 1 para Solo AF
              unitCost: 12,
              totalCost: 12,
            },
          ],
        },
      ],
    };

    const estimate = createValidEstimate([plumbingOnly]);
    const report = runTechnicalAudit(estimate);

    expect(
      report.findings.some((f) => f.id.startsWith('cte-missing-drain::'))
    ).toBe(true);
    expect(
      report.findings.some((f) => f.id.startsWith('cte-missing-stop-valves::'))
    ).toBe(true);
    expect(
      report.findings.some((f) => f.id === 'cte-missing-acs-producer')
    ).toBe(true);
    expect(
      report.findings.some((f) => f.id.startsWith('cte-elbows-af-acs::'))
    ).toBe(true);
    expect(
      report.findings.some((f) => f.id.startsWith('cte-elbows-solo-af::'))
    ).toBe(true);
  });

  it('detecta partidas a 0,00 € / sin descompuesto y margen neto real negativo como hallazgos críticos', () => {
    const chapters = createCoherentChapters();
    chapters[0].items.push({
      id: 'zero-item',
      code: 'C01.99',
      name: 'Partida sin valorar',
      description: '',
      unit: 'ud',
      quantity: 1,
      unitCost: 0,
      unitPrice: 0,
      totalCost: 0,
      totalPrice: 0,
      discipline: 'electricidad',
      components: [],
    });

    const estimate = recalculateEstimateFinancials(createValidEstimate(chapters), {
      commercialDiscountPercentage: 25, // 25% descuento > BI (6%) -> margen neto negativo
    });

    const report = runTechnicalAudit(estimate);

    expect(
      report.findings.some(
        (f) => f.id === 'fiscal-zero-or-empty-items' && f.severity === 'critical'
      )
    ).toBe(true);
    expect(
      report.findings.some(
        (f) => f.id === 'fiscal-negative-net-margin' && f.severity === 'critical'
      )
    ).toBe(true);
    expect(report.isReadyForPdf).toBe(false);
  });

  it('emite recordatorio de cláusula legal cuando está activo IVA 0% (Inversión del Sujeto Pasivo)', () => {
    const estimate = recalculateEstimateFinancials(
      createValidEstimate(createCoherentChapters()),
      { vatType: 'isp_0' }
    );
    const report = runTechnicalAudit(estimate);

    const ispFinding = report.findings.find(
      (f) => f.id === 'fiscal-isp-clause-reminder'
    );
    expect(ispFinding).toBeDefined();
    expect(ispFinding?.severity).toBe('warning');
    expect(ispFinding?.normativeRef).toContain('84.Uno.2º.f');
  });

  it('persiste la justificación de advertencias reduciendo warningCount y manteniendo la trazabilidad', () => {
    const chapters = createCoherentChapters().filter((c) => c.discipline === 'electricidad');
    // Quitamos el CGMP para provocar advertencia REBT ITC-BT-17
    chapters[0].items = chapters[0].items.filter((i) => i.id !== 'e-cgmp');

    const unackedEstimate = createValidEstimate(chapters);
    const reportBefore = runTechnicalAudit(unackedEstimate);
    const cgmpFindingBefore = reportBefore.findings.find(
      (f) => f.id === 'rebt-missing-cgmp'
    );
    expect(cgmpFindingBefore?.acknowledged).toBe(false);

    const ackedEstimate: Estimate = {
      ...unackedEstimate,
      technicalAudit: {
        acknowledgedFindingIds: ['rebt-missing-cgmp'],
        technicalNotes: 'El cliente conserva el cuadro eléctrico existente.',
      },
    };
    const reportAfter = runTechnicalAudit(ackedEstimate);
    const cgmpFindingAfter = reportAfter.findings.find(
      (f) => f.id === 'rebt-missing-cgmp'
    );

    expect(cgmpFindingAfter?.acknowledged).toBe(true);
    expect(reportAfter.acknowledgedCount).toBe(reportBefore.acknowledgedCount + 1);
    expect(reportAfter.warningCount).toBe(reportBefore.warningCount - 1);
  });

  it('anonimiza datos personales antes de enviar a Gemini y degrada con elegancia sin API key', async () => {
    const estimate = createValidEstimate(createCoherentChapters());
    const report = runTechnicalAudit(estimate);

    const payload = buildAnonymizedAuditPayload(estimate, report);
    const serialized = JSON.stringify(payload);

    // No deben existir datos PII en el payload anonimizado
    expect(serialized).not.toContain(estimate.client.name);
    expect(serialized).not.toContain(estimate.client.nifCif);
    expect(serialized).not.toContain(estimate.client.email);
    expect(serialized).not.toContain(estimate.installer.companyName);
    expect(serialized).not.toContain(estimate.installer.cif);
    expect(payload.chapters.length).toBe(2);

    const aiRes = await requestGeminiAuditReview(estimate, report, '');
    expect(aiRes.ok).toBe(false);
    if (!aiRes.ok) {
      expect(aiRes.reason).toBe('no_api_key');
      expect(aiRes.message).toContain('Paso 5');
    }
  });
});
