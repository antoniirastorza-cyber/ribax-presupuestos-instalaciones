import { beforeEach, describe, expect, it } from 'vitest';
import {
  LocalAdminSettingsService,
  DEFAULT_LABOR_RATES,
  DEFAULT_LEGAL_TERMS,
} from '../src/services/storage/admin-settings';
import {
  calculateContainedSize,
  detectJsPdfImageFormat,
} from '../src/lib/media/logo-processor';
import {
  BASE_COMPONENTS_CATALOG,
  applyAdminCostsToEstimate,
  calculateSupplierNetCost,
  findBestSupplierForComponent,
  resolveEffectiveComponentCost,
  syncSupplierMatrixToMaterialOverrides,
  type SupplierCompany,
  type SupplierPriceMatrix,
} from '../src/lib/catalog/base-catalog';
import {
  FINANCIAL_CONCEPTS_GLOSSARY,
  getFinancialConcept,
  type FinancialConceptKey,
} from '../src/data/glossary/financial-concepts';
import {
  clearGeminiApiKey,
  getConfiguredGeminiApiKey,
  saveGeminiApiKey,
} from '../src/services/ai/audit-assistant';
import { recalculateEstimateFinancials } from '../src/lib/math/pricing-ladder';
import {
  generateClientEstimatePdf,
  generateInternalStudyPdf,
  generateWorkOrderPdf,
} from '../src/lib/pdf/pdf-generator';
import type { Estimate, InstallerAgent } from '../src/types/domain';

// Minimal valid 1x1 transparent PNG in Base64
const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function createBaseEstimate(installer: InstallerAgent): Estimate {
  return recalculateEstimateFinancials({
    id: 'est-admin-test',
    version: 1,
    status: 'reviewed',
    project: {
      id: 'proj-admin',
      referenceNumber: 'PRE-2026-610',
      title: 'Reforma eléctrica y fontanería con logo y tarifa de proveedor',
      siteAddress: 'Calle Serrano 45',
      city: 'Madrid',
      postalCode: '28001',
      createdAt: '2026-12-03T10:00:00.000Z',
      updatedAt: '2026-12-03T10:00:00.000Z',
      validUntilDays: 30,
    },
    client: {
      id: 'cli-admin',
      name: 'Ana Martínez Ruiz',
      nifCif: '12345678Z',
      email: 'ana@ejemplo.es',
      phone: '600112233',
      address: 'Calle Serrano 45',
      city: 'Madrid',
      postalCode: '28001',
    },
    installer,
    chapters: [
      {
        id: 'chap-e',
        code: 'C01',
        name: 'Electricidad',
        discipline: 'electricidad',
        subtotalCost: 0,
        subtotalPrice: 0,
        items: [
          {
            id: 'it-1',
            code: 'C01.01',
            name: 'Base enchufe simple 16A 250V (Gama Media)',
            description: 'Suministro e instalación',
            unit: 'ud',
            quantity: 10,
            unitCost: 0,
            unitPrice: 0,
            totalCost: 0,
            totalPrice: 0,
            discipline: 'electricidad',
            zone: 'Salón',
            components: [
              {
                id: 'comp-1',
                resourceId: 'res-enchufe-std-media',
                resourceName: 'Base enchufe simple 16A 250V (Gama Media)',
                kind: 'material',
                unit: 'ud',
                yieldQuantity: 1,
                unitCost: 7.2,
                totalCost: 7.2,
              },
              {
                id: 'comp-2',
                resourceId: 'res-mo-electricista',
                resourceName: 'Oficial 1ª Electricista',
                kind: 'labor',
                unit: 'h',
                yieldQuantity: 0.35,
                unitCost: 28,
                totalCost: 9.8,
              },
            ],
          },
        ],
      },
    ],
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
  });
}

describe('Hito 6.1 — Empresas Instaladoras, Logo en PDFs, Catálogo Multiproveedor, IA y Glosario', () => {
  let adminService: LocalAdminSettingsService;

  beforeEach(async () => {
    adminService = new LocalAdminSettingsService();
    await adminService.reset();
    await clearGeminiApiKey();
  });

  it('gestiona múltiples empresas instaladoras con logo y selección por defecto en Admin', async () => {
    const companyA: InstallerAgent = {
      id: 'co-a',
      companyName: 'RIBAX Electricidad S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28/1111',
      specialties: ['electricidad'],
      email: 'elec@ribax.es',
      phone: '910001122',
      address: 'C/ Industria 1',
      city: 'Madrid',
      postalCode: '28021',
      logoDataUrl: VALID_PNG_DATA_URL,
      logoWidthPx: 240,
      logoHeightPx: 90,
    };

    const companyB: InstallerAgent = {
      id: 'co-b',
      companyName: 'Clima & Fontanería Sur S.L.',
      cif: 'B87654328',
      installerNumber: 'RITE-28/2222',
      specialties: ['fontaneria', 'climatizacion'],
      email: 'clima@sur.es',
      phone: '910003344',
      address: 'Av. Andalucía 10',
      city: 'Getafe',
      postalCode: '28901',
    };

    await adminService.saveInstallerCompany(companyA, true);
    await adminService.saveInstallerCompany(companyB, false);

    let list = await adminService.listInstallerCompanies();
    expect(list).toHaveLength(2);
    expect((await adminService.getDefaultInstallerCompany())?.id).toBe('co-a');
    expect((await adminService.getDefaultInstallerCompany())?.logoDataUrl).toBe(
      VALID_PNG_DATA_URL
    );

    // Cambiar empresa principal por defecto a B
    await adminService.setDefaultInstallerCompany('co-b');
    expect((await adminService.getDefaultInstallerCompany())?.id).toBe('co-b');

    // Eliminar B debe reasignar por defecto a A
    await adminService.deleteInstallerCompany('co-b');
    list = await adminService.listInstallerCompanies();
    expect(list).toHaveLength(1);
    expect((await adminService.getDefaultInstallerCompany())?.id).toBe('co-a');
  });

  it('calcula dimensiones proporcionales de logo sin deformar y detecta formato jsPDF', () => {
    // Logo apaisado 400x100 dentro de caja 34x15 mm -> escala 34/400 = 0.085 -> 34 x 8.5 mm
    const wide = calculateContainedSize(400, 100, 34, 15);
    expect(wide.width).toBe(34);
    expect(wide.height).toBe(8.5);

    // Logo cuadrado 200x200 dentro de caja 34x15 mm -> escala 15/200 = 0.075 -> 15 x 15 mm
    const square = calculateContainedSize(200, 200, 34, 15);
    expect(square.width).toBe(15);
    expect(square.height).toBe(15);

    expect(detectJsPdfImageFormat(VALID_PNG_DATA_URL)).toBe('PNG');
    expect(detectJsPdfImageFormat('data:image/jpeg;base64,/9j/4AAQ')).toBe('JPEG');
    expect(detectJsPdfImageFormat('data:text/plain;base64,SG9sYQ==')).toBeNull();
    expect(detectJsPdfImageFormat(undefined)).toBeNull();
  });

  it('calcula costes netos exactos con decimal.js entre múltiples proveedores y los aplica al presupuesto', () => {
    expect(BASE_COMPONENTS_CATALOG.length).toBeGreaterThanOrEqual(20);

    // Precisión Decimal: 11.45 * (1 - 33.33/100) = 7.633715 -> 7.63
    expect(calculateSupplierNetCost(11.45, 33.33)).toBe(7.63);
    expect(calculateSupplierNetCost(0, 40)).toBe(0);
    expect(calculateSupplierNetCost(100, 120)).toBe(0);

    const suppliers: SupplierCompany[] = [
      { id: 'sup-saltoki', name: 'Saltoki' },
      { id: 'sup-sonepar', name: 'Sonepar' },
      { id: 'sup-rexel', name: 'Rexel' },
    ];

    const matrix: SupplierPriceMatrix = {
      'res-enchufe-std-media': {
        'sup-saltoki': {
          pvpPrice: 12.0,
          discountPercent: 45,
          netCost: calculateSupplierNetCost(12.0, 45), // 6.60
        },
        'sup-sonepar': {
          pvpPrice: 11.5,
          discountPercent: 50,
          netCost: calculateSupplierNetCost(11.5, 50), // 5.75 (mejor)
        },
        'sup-rexel': {
          pvpPrice: 10.0,
          discountPercent: 35,
          netCost: calculateSupplierNetCost(10.0, 35), // 6.50
        },
      },
    };

    const best = findBestSupplierForComponent(
      'res-enchufe-std-media',
      suppliers,
      matrix
    );
    expect(best?.supplierId).toBe('sup-sonepar');
    expect(best?.quote.netCost).toBe(5.75);

    const mediaComp = BASE_COMPONENTS_CATALOG.find(
      (c) => c.resourceId === 'res-enchufe-std-media'
    )!;
    const resolved = resolveEffectiveComponentCost(mediaComp, suppliers, matrix, {
      'res-enchufe-std-media': 'sup-sonepar',
    });
    expect(resolved.sourceType).toBe('supplier');
    expect(resolved.netCost).toBe(5.75);

    const syncedOverrides = syncSupplierMatrixToMaterialOverrides(
      [
        {
          id: 'custom-1',
          resourceId: 'res-custom-manual',
          name: 'Material custom existente',
          pvpPrice: 50,
          discountPercent: 10,
          netCost: 45,
        },
      ],
      suppliers,
      matrix,
      { 'res-enchufe-std-media': 'sup-sonepar' }
    );
    expect(syncedOverrides.some((m) => m.resourceId === 'res-custom-manual')).toBe(
      true
    );
    expect(
      syncedOverrides.find((m) => m.resourceId === 'res-enchufe-std-media')
        ?.netCost
    ).toBe(5.75);

    // Aplicar al presupuesto activo y comprobar recálculo REA
    const company: InstallerAgent = {
      id: 'co-1',
      companyName: 'RIBAX S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28/1',
      specialties: ['electricidad'],
      email: 'info@ribax.es',
      phone: '911223344',
      address: 'C/ A',
      city: 'Madrid',
      postalCode: '28001',
    };
    const estimate = createBaseEstimate(company);
    const oldMaterialCost = estimate.financials.materialCostTotal;
    expect(oldMaterialCost).toBe(72); // 10 * 7.20

    const applied = applyAdminCostsToEstimate(estimate, {
      laborRates: DEFAULT_LABOR_RATES,
      suppliers,
      supplierPriceMatrix: matrix,
      activeSupplierSelections: { 'res-enchufe-std-media': 'sup-sonepar' },
      materialOverrides: syncedOverrides,
    });

    expect(applied.updatedCount).toBe(1);
    expect(applied.estimate.financials.materialCostTotal).toBe(57.5); // 10 * 5.75
    // Política por defecto: retener descuento sobre PVP (11,50 €/ud Sonepar) aumentando el Beneficio Neto Real
    expect(applied.estimate.financials.materialDiscountPolicy).toBe('retain_discount_on_pvp');
    expect(applied.estimate.financials.grossMaterialCostTotal).toBe(115);
    expect(applied.estimate.financials.materialDiscountSavings).toBe(57.5);
    expect(applied.estimate.financials.netProfitAmount).toBeGreaterThan(
      estimate.financials.netProfitAmount ?? 0
    );

    // Conmutar a política "Trasladar descuento al cliente": reduce la Base Imponible frente al presupuesto original
    const passedToClient = recalculateEstimateFinancials(applied.estimate, {
      materialDiscountPolicy: 'pass_discount_to_client',
    });
    expect(passedToClient.financials.netTaxBase).toBeLessThan(
      estimate.financials.netTaxBase
    );
  });

  it('imprime los 3 PDFs (Cliente, Estudio Interno y Hoja de Obra) con logo PNG válido y tolera logos corruptos sin lanzar errores', () => {
    const companyWithLogo: InstallerAgent = {
      id: 'co-logo',
      companyName: 'RIBAX Con Logo S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28/4455',
      specialties: ['electricidad', 'fontaneria'],
      email: 'logo@ribax.es',
      phone: '910112233',
      address: 'Polígono Sur Nave 8',
      city: 'Madrid',
      postalCode: '28021',
      logoDataUrl: VALID_PNG_DATA_URL,
      logoWidthPx: 200,
      logoHeightPx: 100,
    };

    const estimate = createBaseEstimate(companyWithLogo);
    const adminSettings = {
      lockInstallerCompanyData: false,
      legalTermsTemplate: DEFAULT_LEGAL_TERMS,
      customPresets: [],
      laborRates: DEFAULT_LABOR_RATES,
      materialOverrides: [],
    };

    const pdfClient = generateClientEstimatePdf(estimate, {}, adminSettings);
    const pdfInternal = generateInternalStudyPdf(estimate, adminSettings);
    const pdfWorkOrder = generateWorkOrderPdf(estimate);

    for (const res of [pdfClient, pdfInternal, pdfWorkOrder]) {
      expect(res.pageCount).toBeGreaterThanOrEqual(1);
      expect(res.arrayBuffer.byteLength).toBeGreaterThan(1500);
      const header = new TextDecoder('ascii').decode(
        new Uint8Array(res.arrayBuffer.slice(0, 5))
      );
      expect(header).toBe('%PDF-');
    }

    // Logo corrupto no debe romper la generación de PDFs
    const brokenEstimate = createBaseEstimate({
      ...companyWithLogo,
      logoDataUrl: 'data:image/png;base64,NOT_VALID_BASE64!!!',
    });
    expect(() => generateClientEstimatePdf(brokenEstimate)).not.toThrow();
  });

  it('centraliza la clave API de Gemini y expone todos los conceptos de la guía REA/AEAT', async () => {
    expect(await getConfiguredGeminiApiKey()).toBe('');
    await saveGeminiApiKey('  AIzaSyTestKeyCentralizada123  ');
    expect(await getConfiguredGeminiApiKey()).toBe('AIzaSyTestKeyCentralizada123');
    await clearGeminiApiKey();
    expect(await getConfiguredGeminiApiKey()).toBe('');

    const expectedKeys: FinancialConceptKey[] = [
      'coste_directo',
      'costes_indirectos',
      'gastos_generales',
      'beneficio_industrial',
      'descuento_comercial_vs_proveedor',
      'regla_aeat_40',
      'isp_0',
    ];
    expect(FINANCIAL_CONCEPTS_GLOSSARY).toHaveLength(expectedKeys.length);
    for (const key of expectedKeys) {
      const entry = getFinancialConcept(key);
      expect(entry.key).toBe(key);
      expect(entry.plainSummary.length).toBeGreaterThan(20);
      expect(entry.formulaOrRule.length).toBeGreaterThan(10);
    }
  });
});
