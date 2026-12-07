import { describe, expect, it } from 'vitest';
import { createDemoFloorplanProject } from '../src/features/floorplan-sandbox/lib/importers';
import { syncFloorplanToEstimate } from '../src/lib/integrations/floorplan-to-estimate-bridge';
import {
  BASE_COMPONENTS_CATALOG,
  applyAdminCostsToEstimate,
  calculateSupplierNetCost,
  getEffectiveLaborRate,
  resolveEffectiveComponentCost,
  syncSupplierMatrixToMaterialOverrides,
  toggleEstimateLaborOnlyMode,
} from '../src/lib/catalog/base-catalog';
import {
  buildInternalStudyPdfData,
  buildWorkOrderPdfData,
} from '../src/lib/pdf/pdf-data-builder';
import { generateWorkOrderPdf } from '../src/lib/pdf/pdf-generator';
import { recalculateEstimateFinancials } from '../src/lib/math/pricing-ladder';
import { roundMoney } from '../src/lib/math/money';
import {
  DEFAULT_LABOR_RATES,
  DEFAULT_LEGAL_TERMS,
  type AdminSettings,
} from '../src/services/storage/admin-settings';
import type { Estimate } from '../src/types/domain';

function createBaseEstimate(): Estimate {
  return recalculateEstimateFinancials({
    id: 'est-fix-2-4-2',
    version: 1,
    status: 'draft',
    project: {
      id: 'proj-2-4-2',
      referenceNumber: 'PRE-2026-242',
      title: 'Vivienda Reforma Integral FIX 2.4.2',
      siteAddress: 'Calle Alcalá 45, 3ºA',
      city: 'Madrid',
      postalCode: '28014',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-07T18:00:00.000Z',
      validUntilDays: 30,
      buildingStructure: {
        propertyType: 'single_flat',
        hasBasementGarage: false,
        hasCommonAreas: false,
        levels: [
          {
            id: 'lvl-pb',
            name: 'Planta Baja',
            orderIndex: 0,
            units: [{ id: 'u-pb', name: 'Vivienda', kind: 'dwelling' }],
          },
        ],
      },
    },
    client: {
      id: 'cli-242',
      name: 'María Pérez Gómez',
      nifCif: '12345678Z',
      email: 'maria@example.com',
      phone: '600111222',
      address: 'Calle Alcalá 45',
      city: 'Madrid',
      postalCode: '28014',
    },
    installer: {
      id: 'inst-242',
      companyName: 'Instalaciones RIBAX S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28-9988',
      specialties: ['electricidad', 'fontaneria', 'climatizacion'],
      email: 'info@ribax.es',
      phone: '910000111',
      address: 'Polígono Industrial 4',
      city: 'Madrid',
      postalCode: '28021',
    },
    chapters: [],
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
      isAeatReduced10Valid: false,
      clientSuppliedMaterials: false,
      aeatIsNaturalPersonOrCommunity: true,
      aeatDwellingOverTwoYears: true,
      contingencyPct: 0,
      activeScenario: 'base',
      laborOnlyMode: false,
    },
    legalTerms: DEFAULT_LEGAL_TERMS,
  });
}

describe('FIX 2.4.2: Alzados vectoriales en Hoja de Obra, Modo B->A por estancias, Doble tarifa MO y Base Mercado editable', () => {
  it('1. _Hoja_Obra.pdf dibuja automáticamente planos 2D y alzados de pared con 0 capturas PNG y 0 € estrictos', () => {
    const est = createBaseEstimate();
    const fp = createDemoFloorplanProject();
    fp.snapshots = []; // 0 capturas PNG manuales

    const synced = syncFloorplanToEstimate(est, fp).estimate;
    const workData = buildWorkOrderPdfData(synced);

    expect(workData.floorplanAnnex).toBeDefined();
    expect(workData.floorplanAnnex?.snapshots.length).toBe(0);
    expect(workData.floorplanAnnex?.vectorFloorPlans.length).toBe(fp.floors.length);
    expect(workData.floorplanAnnex?.vectorElevations.length).toBeGreaterThan(0);

    // Garantía 0 € estricta en todo el payload de Hoja de Obra (incluyendo vectores y replanteo)
    const serialized = JSON.stringify(workData);
    expect(serialized).not.toContain('€');

    const workPdf = generateWorkOrderPdf(synced);
    expect(workPdf.filename).toContain('_Hoja_Obra.pdf');
    expect(workPdf.pageCount).toBeGreaterThanOrEqual(3);
    expect(workPdf.arrayBuffer.byteLength).toBeGreaterThan(2500);
  });

  it('2. syncFloorplanToEstimate puebla capítulos editables de Modo A conservando múltiples Estancias / Zonas reales del plano', () => {
    const est = createBaseEstimate();
    const fp = createDemoFloorplanProject();

    const syncRes = syncFloorplanToEstimate(est, fp);
    expect(syncRes.summary.roomsTouched).toBeGreaterThan(1);
    expect(syncRes.estimate.chapters.length).toBeGreaterThanOrEqual(2);

    const allItems = syncRes.estimate.chapters.flatMap((c) => c.items);
    const distinctZones = new Set(allItems.map((it) => it.zone).filter(Boolean));
    expect(distinctZones.size).toBeGreaterThan(1);
    expect(allItems.every((it) => it.sourceOrigin === 'floorplan')).toBe(true);
    expect(allItems.every((it) => Boolean(it.locationPath))).toBe(true);

    // Hoja de Obra refleja todas las estancias reales en lugar de "Zonas / Estancias: 1"
    const workData = buildWorkOrderPdfData(syncRes.estimate);
    expect(workData.locationGroups.length).toBeGreaterThan(1);
  });

  it('3. Doble tarifa €/h (Obra+Mat vs Solo MO) + toggleEstimateLaborOnlyMode recalcula al céntimo con decimal.js', () => {
    const adminSettings: AdminSettings = {
      lockInstallerCompanyData: false,
      legalTermsTemplate: DEFAULT_LEGAL_TERMS,
      customPresets: [],
      laborRates: [
        {
          id: 'lr-elec',
          role: 'Oficial 1ª Electricista',
          hourlyRate: 29,
          rateWithMaterials: 29,
          rateLaborOnly: 39,
        },
        {
          id: 'lr-font',
          role: 'Oficial 1ª Fontanero',
          hourlyRate: 28,
          rateWithMaterials: 28,
          rateLaborOnly: 38,
        },
        {
          id: 'lr-frig',
          role: 'Oficial 1ª Frigorista / Climatización',
          hourlyRate: 33,
          rateWithMaterials: 33,
          rateLaborOnly: 44,
        },
        {
          id: 'lr-ayud',
          role: 'Ayudante / Peón',
          hourlyRate: 22,
          rateWithMaterials: 22,
          rateLaborOnly: 30,
        },
      ],
      materialOverrides: [],
    };

    expect(getEffectiveLaborRate(adminSettings, 'lr-elec', false)).toBe(29);
    expect(getEffectiveLaborRate(adminSettings, 'lr-elec', true)).toBe(39);
    expect(getEffectiveLaborRate(adminSettings, 'Oficial 1ª Fontanero', true)).toBe(38);
    expect(getEffectiveLaborRate(adminSettings, 'climatizacion', false)).toBe(33);

    const est = createBaseEstimate();
    const fp = createDemoFloorplanProject();
    const syncedComplete = syncFloorplanToEstimate(est, fp, {
      adminContext: adminSettings,
    }).estimate;

    expect(syncedComplete.financials.laborOnlyMode).toBe(false);
    expect(syncedComplete.financials.materialCostTotal).toBeGreaterThan(0);

    const elecCompComplete = syncedComplete.chapters
      .flatMap((c) => c.items)
      .flatMap((i) => i.components)
      .find((c) => c.resourceId === 'lr-elec');
    expect(elecCompComplete?.unitCost).toBe(29);

    // Conmutar a Solo Mano de Obra -> materiales = 0 € y tarifa MO = 39 €/h
    const laborOnlyEst = toggleEstimateLaborOnlyMode(
      syncedComplete,
      true,
      adminSettings
    );
    expect(laborOnlyEst.financials.laborOnlyMode).toBe(true);
    expect(roundMoney(laborOnlyEst.financials.materialCostTotal)).toBe(0);
    const elecCompLaborOnly = laborOnlyEst.chapters
      .flatMap((c) => c.items)
      .flatMap((i) => i.components)
      .find((c) => c.resourceId === 'lr-elec');
    expect(elecCompLaborOnly?.unitCost).toBe(39);
    expect(laborOnlyEst.financials.laborCostTotal).toBeGreaterThan(
      syncedComplete.financials.laborCostTotal ?? 0
    );

    // Volver a Completo (Mat. + MO) -> restaura materiales y vuelve a 29 €/h
    const restoredComplete = toggleEstimateLaborOnlyMode(
      laborOnlyEst,
      false,
      adminSettings
    );
    expect(restoredComplete.financials.laborOnlyMode).toBe(false);
    expect(roundMoney(restoredComplete.financials.materialCostTotal)).toBe(
      roundMoney(syncedComplete.financials.materialCostTotal)
    );
    const elecCompRestored = restoredComplete.chapters
      .flatMap((c) => c.items)
      .flatMap((i) => i.components)
      .find((c) => c.resourceId === 'lr-elec');
    expect(elecCompRestored?.unitCost).toBe(29);
  });

  it('4. Base Mercado editable (PVP + Dto%) sin proveedores calcula coste neto con decimal.js y se aplica al presupuesto y Estudio Interno', () => {
    const tuboM16 = BASE_COMPONENTS_CATALOG.find(
      (c) => c.resourceId === 'res-tubo-m16'
    )!;
    expect(tuboM16).toBeDefined();

    const baseMarketOverrides = {
      'res-tubo-m16': {
        pvp: 1.2,
        discountPct: 25,
      },
    };

    const resolved = resolveEffectiveComponentCost(
      tuboM16,
      [], // 0 casas comerciales
      {},
      {},
      baseMarketOverrides
    );
    expect(resolved.sourceType).toBe('base');
    expect(resolved.pvpPrice).toBe(1.2);
    expect(resolved.discountPercent).toBe(25);
    expect(resolved.netCost).toBe(calculateSupplierNetCost(1.2, 25));
    expect(resolved.netCost).toBe(0.9);

    const syncedOverrides = syncSupplierMatrixToMaterialOverrides(
      [],
      [],
      {},
      {},
      baseMarketOverrides
    );
    expect(syncedOverrides.some((ov) => ov.resourceId === 'res-tubo-m16' && ov.netCost === 0.9)).toBe(
      true
    );

    const adminSettings: AdminSettings = {
      lockInstallerCompanyData: false,
      legalTermsTemplate: DEFAULT_LEGAL_TERMS,
      customPresets: [],
      laborRates: DEFAULT_LABOR_RATES,
      suppliers: [],
      supplierPriceMatrix: {},
      activeSupplierSelections: {},
      baseMarketOverrides,
      materialOverrides: syncedOverrides,
    };

    const est = createBaseEstimate();
    const fp = createDemoFloorplanProject();
    const synced = syncFloorplanToEstimate(est, fp).estimate;
    const applied = applyAdminCostsToEstimate(synced, adminSettings).estimate;

    const tuboComps = applied.chapters
      .flatMap((c) => c.items)
      .flatMap((i) => i.components)
      .filter((c) => c.resourceId === 'res-tubo-m16');
    expect(tuboComps.length).toBeGreaterThan(0);
    expect(tuboComps.every((c) => c.unitCost === 0.9)).toBe(true);

    // Estudio Interno refleja el PVP y % descuento comercial de Base Mercado
    const internalData = buildInternalStudyPdfData(applied, adminSettings);
    const tuboStudyRow = internalData.chapters
      .flatMap((c) => c.items)
      .flatMap((i) => i.components)
      .find((c) => c.resourceId === 'res-tubo-m16');
    expect(tuboStudyRow?.supplierPvpPrice).toBe(1.2);
    expect(tuboStudyRow?.supplierDiscountPercent).toBe(25);
    expect(tuboStudyRow?.unitNetCost).toBe(0.9);
  });
});
