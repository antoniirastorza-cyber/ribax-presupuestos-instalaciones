import { beforeEach, describe, expect, it } from 'vitest';
import { gunzipSync, inflateSync } from 'node:zlib';
import Decimal from 'decimal.js';
import {
  LocalAdminSettingsService,
  DEFAULT_LABOR_RATES,
  DEFAULT_LEGAL_TERMS,
  type AdminSettings,
} from '../src/services/storage/admin-settings';
import {
  BASE_COMPONENTS_CATALOG,
  applyAdminCostsToEstimate,
  calculateSupplierNetCost,
  syncSupplierMatrixToMaterialOverrides,
  type BaseMarketOverridesMap,
} from '../src/lib/catalog/base-catalog';
import { createDemoFloorplanProject } from '../src/features/floorplan-sandbox/lib/importers';
import { syncFloorplanToEstimate } from '../src/lib/integrations/floorplan-to-estimate-bridge';
import {
  calculatePricingLadder,
  recalculateEstimateFinancials,
} from '../src/lib/math/pricing-ladder';
import { roundMoney } from '../src/lib/math/money';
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

function decodePdfTextStream(arrayBuffer: ArrayBuffer): string {
  const bytes = Buffer.from(arrayBuffer);
  const raw = bytes.toString('latin1');
  const chunks: string[] = [raw];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(raw)) !== null) {
    const startIdx = match.index + match[0].indexOf(match[1]);
    const endIdx = startIdx + match[1].length;
    const slice = bytes.subarray(startIdx, endIdx);
    for (const fn of [inflateSync, gunzipSync]) {
      try {
        chunks.push(fn(slice).toString('latin1'));
        break;
      } catch {
        // stream may not be zlib-compressed
      }
    }
  }
  return chunks
    .join('\n')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')');
}

function createSampleEstimate(): Estimate {
  return recalculateEstimateFinancials({
    id: 'est-fix-2-4-4',
    version: 1,
    status: 'reviewed',
    project: {
      id: 'proj-244',
      referenceNumber: 'PRE-2026-244',
      title: 'Reforma integral vivienda FIX 2.4.4',
      siteAddress: 'Calle Velázquez 80',
      city: 'Madrid',
      postalCode: '28006',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-08T00:00:00.000Z',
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
      id: 'cli-244',
      name: 'Carlos Navarro',
      nifCif: '12345678Z',
      email: 'carlos@example.com',
      phone: '600222333',
      address: 'Calle Velázquez 80',
      city: 'Madrid',
      postalCode: '28006',
    },
    installer: {
      id: 'inst-244',
      companyName: 'RIBAX Instalaciones S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28-4455',
      specialties: ['electricidad', 'fontaneria', 'climatizacion'],
      email: 'info@ribax.es',
      phone: '910001122',
      address: 'Polígono Sur 4',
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

describe('FIX 2.4.4: Persistencia Admin Base Mercado 30%, Retención PVP para Instalador y Pulido Hoja de Obra', () => {
  let adminService: LocalAdminSettingsService;

  beforeEach(async () => {
    adminService = new LocalAdminSettingsService();
    await adminService.reset();
  });

  it('1. Persiste baseMarketOverrides (30% en los componentes base) tras guardar y recargar Admin', async () => {
    const baseMarketOverrides: BaseMarketOverridesMap = {};
    for (const comp of BASE_COMPONENTS_CATALOG) {
      baseMarketOverrides[comp.resourceId] = { discountPct: 30 };
    }

    const syncedOverrides = syncSupplierMatrixToMaterialOverrides(
      [],
      [],
      {},
      {},
      baseMarketOverrides
    );

    const toSave: AdminSettings = {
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

    await adminService.saveAdminSettings(toSave);

    // Nueva instancia leyendo del storage persistido
    const freshService = new LocalAdminSettingsService();
    const reloaded = await freshService.getAdminSettings();

    expect(Object.keys(reloaded.baseMarketOverrides ?? {}).length).toBe(
      BASE_COMPONENTS_CATALOG.length
    );
    expect(reloaded.baseMarketOverrides?.['res-tubo-m20']?.discountPct).toBe(30);
    expect(reloaded.materialOverrides.length).toBe(BASE_COMPONENTS_CATALOG.length);

    const tuboM20 = BASE_COMPONENTS_CATALOG.find(
      (c) => c.resourceId === 'res-tubo-m20'
    )!;
    const expectedNet = calculateSupplierNetCost(tuboM20.baseMarketPrice, 30);
    expect(
      reloaded.materialOverrides.find((m) => m.resourceId === 'res-tubo-m20')?.netCost
    ).toBe(expectedNet);
  });

  it('2. Modo B genera MAT 100% enlazados al Catálogo Base y aplica 30% de descuento manteniendo intacta la Base Imponible sobre PVP', () => {
    const est = createSampleEstimate();
    const fp = createDemoFloorplanProject();
    const synced = syncFloorplanToEstimate(est, fp).estimate;

    const catalogIds = new Set(BASE_COMPONENTS_CATALOG.map((c) => c.resourceId));
    const matComponentsBefore = synced.chapters
      .flatMap((c) => c.items)
      .flatMap((i) => i.components)
      .filter((c) => c.kind === 'material');

    expect(matComponentsBefore.length).toBeGreaterThan(0);
    for (const comp of matComponentsBefore) {
      expect(catalogIds.has(comp.resourceId)).toBe(true);
      expect(comp.listPrice).toBeGreaterThan(0);
      expect(comp.discountPct).toBe(0);
      expect(comp.priceSource).toBe('Base Mercado');
    }

    const baseNetTaxBase = synced.financials.netTaxBase;
    const baseMaterialCost = synced.financials.materialCostTotal;
    const baseNetProfit = synced.financials.netProfitAmount ?? 0;

    // Configurar 30% general en Base Mercado
    const baseMarketOverrides: BaseMarketOverridesMap = {};
    for (const comp of BASE_COMPONENTS_CATALOG) {
      baseMarketOverrides[comp.resourceId] = { discountPct: 30 };
    }
    const adminCtx: AdminSettings = {
      lockInstallerCompanyData: false,
      legalTermsTemplate: DEFAULT_LEGAL_TERMS,
      customPresets: [],
      laborRates: DEFAULT_LABOR_RATES,
      suppliers: [],
      supplierPriceMatrix: {},
      activeSupplierSelections: {},
      baseMarketOverrides,
      materialOverrides: syncSupplierMatrixToMaterialOverrides(
        [],
        [],
        {},
        {},
        baseMarketOverrides
      ),
    };

    const applied = applyAdminCostsToEstimate(synced, adminCtx, {
      restoreBaseCatalogPrices: true,
    });

    expect(applied.updatedCount).toBeGreaterThan(0);
    expect(applied.updatedComponentCount).toBe(matComponentsBefore.length);
    expect(applied.averageDiscountPct).toBe(30);

    const estRetained = applied.estimate;
    expect(estRetained.financials.materialDiscountPolicy).toBe('retain_discount_on_pvp');

    // Regla clave del modelo profesional de instalador:
    // La oferta al cliente (Base Imponible y Total Cliente) NO baja al conseguir un 30% en almacén
    expect(estRetained.financials.netTaxBase).toBe(baseNetTaxBase);
    expect(estRetained.financials.totalWithTax).toBe(synced.financials.totalWithTax);
    expect(estRetained.financials.grossMaterialCostTotal).toBe(baseMaterialCost);

    // El coste neto real de adquisición de materiales sí baja ~30%
    expect(estRetained.financials.materialCostTotal).toBeLessThan(baseMaterialCost);
    const savings = estRetained.financials.materialDiscountSavings ?? 0;
    expect(savings).toBeGreaterThan(0);
    expect(
      roundMoney(
        new Decimal(baseMaterialCost)
          .minus(estRetained.financials.materialCostTotal)
      )
    ).toBe(savings);

    // El Beneficio Neto Real sube exactamente en el ahorro de distribuidores retenido
    expect(estRetained.financials.netProfitAmount).toBe(
      roundMoney(new Decimal(baseNetProfit).plus(savings))
    );

    // Y si el instalador conmuta a "Trasladar descuento al cliente", entonces sí rebaja la Base Imponible
    const estPassed = recalculateEstimateFinancials(estRetained, {
      materialDiscountPolicy: 'pass_discount_to_client',
    });
    expect(estPassed.financials.materialDiscountPolicy).toBe('pass_discount_to_client');
    expect(estPassed.financials.netTaxBase).toBeLessThan(baseNetTaxBase);
  });

  it('3. Regla AEAT 40% evalúa sobre coste neto real de adquisición mientras la venta sigue sobre PVP', () => {
    const ladder = calculatePricingLadder({
      directCostTotal: 7000, // 2000 MO + 5000 Mat neto (con dto)
      materialCostTotal: 5000,
      grossMaterialCostTotal: 8000, // PVP antes de dto -> 3000 € ahorro
      laborCostTotal: 2000,
      indirectCostPercentage: 5,
      overheadPercentage: 13,
      industrialProfitPercentage: 6,
      materialDiscountPolicy: 'retain_discount_on_pvp',
    });

    // Base oferta sobre PVP: CD venta = 10000 -> CI = 500 -> Ej = 10500 -> GG = 1365 -> BI = 630 -> Base = 12495
    expect(ladder.saleDirectCost).toBe(10000);
    expect(ladder.netTaxBase).toBe(12495);
    expect(ladder.materialDiscountSavings).toBe(3000);
    // Beneficio Neto Real = 630 (BI) + 3000 (Ahorro) = 3630
    expect(ladder.netProfitAmount).toBe(3630);
    // AEAT 40%: 5000 (neto real) / 12495 = 0.40016... (> 40% -> ratio usa coste real neto, no 8000)
    expect(ladder.materialCostRatio).toBe(
      new Decimal(5000).div(12495).toDecimalPlaces(4).toNumber()
    );
  });

  it('4. _Estudio_Interno.pdf expone PVP vs Neto y Base Mercado (-30%), y _Cliente.pdf no filtra datos internos ni descuentos', () => {
    const baseMarketOverrides: BaseMarketOverridesMap = {};
    for (const comp of BASE_COMPONENTS_CATALOG) {
      baseMarketOverrides[comp.resourceId] = { discountPct: 30 };
    }
    const adminSettings: AdminSettings = {
      lockInstallerCompanyData: false,
      legalTermsTemplate: DEFAULT_LEGAL_TERMS,
      customPresets: [],
      laborRates: DEFAULT_LABOR_RATES,
      suppliers: [],
      supplierPriceMatrix: {},
      activeSupplierSelections: {},
      baseMarketOverrides,
      materialOverrides: syncSupplierMatrixToMaterialOverrides(
        [],
        [],
        {},
        {},
        baseMarketOverrides
      ),
    };

    const est = createSampleEstimate();
    const fp = createDemoFloorplanProject();
    const synced = syncFloorplanToEstimate(est, fp).estimate;
    const estWithDiscount = applyAdminCostsToEstimate(synced, adminSettings, {
      restoreBaseCatalogPrices: true,
    }).estimate;

    const clientData = buildClientPdfData(estWithDiscount, {}, adminSettings);
    expect(clientData.totals.netTaxBase).toBe(synced.financials.netTaxBase);
    const clientJson = JSON.stringify(clientData);
    expect(clientJson).not.toContain('Base Mercado');
    expect(clientJson).not.toContain('materialDiscountSavings');
    expect(clientJson).not.toContain('unitNetCost');

    const internalData = buildInternalStudyPdfData(estWithDiscount, adminSettings);
    expect(internalData.financials.materialDiscountSavings).toBeGreaterThan(0);
    const anyMatRow = internalData.chapters
      .flatMap((c) => c.items)
      .flatMap((i) => i.components)
      .find((c) => c.kind === 'material');
    expect(anyMatRow?.supplierDiscountPercent).toBe(30);
    expect(anyMatRow?.priceSourceLabel).toBe('Base Mercado');

    const clientPdf = generateClientEstimatePdf(estWithDiscount, {}, adminSettings);
    const internalPdf = generateInternalStudyPdf(estWithDiscount, adminSettings);
    const internalStream = decodePdfTextStream(internalPdf.arrayBuffer);
    const clientStream = decodePdfTextStream(clientPdf.arrayBuffer);

    expect(internalStream).toContain('Materiales directos (valor PVP tarifa cliente)');
    expect(internalStream).toContain('Descuento comercial distribuidores / Base Mercado');
    expect(internalStream).toContain('BENEFICIO NETO REAL (BI + Ahorro Distribuidores)');
    expect(internalStream).toContain('Base Mercado');

    expect(clientStream).not.toContain('Base Mercado');
    expect(clientStream).not.toContain('Ahorro Distribuidores');
  });

  it('5. _Hoja_Obra.pdf gestiona estancias con LUZ centrado y paredes densas (CGMP+REG / AF+ACS+DES) con 0 € estricto', () => {
    const est = createSampleEstimate();
    const fp = createDemoFloorplanProject();

    // Añadir en Salón un punto de luz justo en el centroide y CGMP + REG muy juntos en la misma pared alta
    const salon = fp.rooms.find((r) => r.name.toLowerCase().includes('sal')) ?? fp.rooms[0];
    const cx = salon.polygon.reduce((acc, p) => acc + p.x, 0) / salon.polygon.length;
    const cy = salon.polygon.reduce((acc, p) => acc + p.y, 0) / salon.polygon.length;

    fp.mepElements.push(
      {
        id: 'dense-luz',
        floorId: salon.floorId,
        roomId: salon.id,
        trade: 'electricidad',
        type: 'light_point',
        mount: 'ceiling',
        label: 'Luz Centro',
        x: cx,
        y: cy,
        heightFromFloorCm: 260,
      },
      {
        id: 'dense-cgmp',
        floorId: salon.floorId,
        roomId: salon.id,
        trade: 'electricidad',
        type: 'cgmp',
        mount: 'wall',
        label: 'CGMP Denso',
        x: salon.polygon[0].x + 35,
        y: salon.polygon[0].y,
        heightFromFloorCm: 175,
        wallIndex: 0,
        distanceFromCornerCm: 35,
      },
      {
        id: 'dense-reg',
        floorId: salon.floorId,
        roomId: salon.id,
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        label: 'REG Densa Techo',
        x: salon.polygon[0].x + 42,
        y: salon.polygon[0].y,
        heightFromFloorCm: 235,
        wallIndex: 0,
        distanceFromCornerCm: 42,
      },
      {
        id: 'dense-af',
        floorId: salon.floorId,
        roomId: salon.id,
        trade: 'fontaneria',
        type: 'water_af_acs',
        mount: 'wall',
        label: 'Toma AF+ACS Densa',
        x: salon.polygon[0].x + 85,
        y: salon.polygon[0].y,
        heightFromFloorCm: 55,
        wallIndex: 0,
        distanceFromCornerCm: 85,
      },
      {
        id: 'dense-des',
        floorId: salon.floorId,
        roomId: salon.id,
        trade: 'fontaneria',
        type: 'drain_pvc',
        mount: 'wall',
        label: 'Desague Denso',
        x: salon.polygon[0].x + 92,
        y: salon.polygon[0].y,
        heightFromFloorCm: 48,
        wallIndex: 0,
        distanceFromCornerCm: 92,
        drainMount: 'wall',
        drainDiameterMm: 40,
      }
    );

    const synced = syncFloorplanToEstimate(est, fp).estimate;
    const workData = buildWorkOrderPdfData(synced);
    expect(JSON.stringify(workData)).not.toContain('€');

    const workPdf = generateWorkOrderPdf(synced);
    expect(workPdf.pageCount).toBeGreaterThanOrEqual(3);
    const workStream = decodePdfTextStream(workPdf.arrayBuffer);
    expect(workStream).not.toContain('€');
  });
});
