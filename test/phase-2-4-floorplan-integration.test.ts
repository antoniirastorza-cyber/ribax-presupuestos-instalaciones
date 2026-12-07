import { describe, expect, it } from 'vitest';
import { createDemoFloorplanProject } from '../src/features/floorplan-sandbox/lib/importers';
import { syncBuildingLevelsToFloorplan } from '../src/lib/integrations/floorplan-level-sync';
import { syncFloorplanToEstimate } from '../src/lib/integrations/floorplan-to-estimate-bridge';
import { runTechnicalAudit } from '../src/lib/audit/technical-audit';
import { recalculateEstimateFinancials } from '../src/lib/math/pricing-ladder';
import { roundMoney } from '../src/lib/math/money';
import {
  buildClientPdfData,
  buildInternalStudyPdfData,
  buildWorkOrderPdfData,
  parseEstimateBackupJson,
  serializeEstimateBackupJson,
} from '../src/lib/pdf/pdf-data-builder';
import {
  generateClientEstimatePdf,
  generateInternalStudyPdf,
  generateWorkOrderPdf,
} from '../src/lib/pdf/pdf-generator';
import { LocalEstimateRepository } from '../src/services/storage/local-repository';
import {
  DEFAULT_LABOR_RATES,
  DEFAULT_LEGAL_TERMS,
  type AdminSettings,
} from '../src/services/storage/admin-settings';
import type { Estimate } from '../src/types/domain';
import type { FloorplanSnapshot } from '../src/features/floorplan-sandbox/types/floorplan';

// Valid 1x1 PNG pixel data URL for jsPDF embedding tests in Node
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function createBaseEstimate(): Estimate {
  return recalculateEstimateFinancials({
    id: 'est-fase-2-4',
    version: 1,
    status: 'draft',
    project: {
      id: 'proj-2-4',
      referenceNumber: 'PRE-2026-240',
      title: 'Reforma integral vivienda con Plano 2D/3D',
      siteAddress: 'Calle Mayor 12, 2ºB',
      city: 'Madrid',
      postalCode: '28013',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-06T18:00:00.000Z',
      validUntilDays: 30,
      buildingStructure: {
        propertyType: 'duplex',
        hasBasementGarage: false,
        hasCommonAreas: false,
        levels: [
          {
            id: 'lvl-pb',
            name: 'Planta Baja',
            orderIndex: 0,
            units: [{ id: 'u-pb', name: 'Vivienda Baja', kind: 'dwelling' }],
          },
          {
            id: 'lvl-p1',
            name: 'Planta 1ª',
            orderIndex: 1,
            units: [{ id: 'u-p1', name: 'Vivienda 1ª', kind: 'dwelling' }],
          },
        ],
      },
    },
    client: {
      id: 'cli-1',
      name: 'Carlos García López',
      nifCif: '12345678Z',
      email: 'carlos@example.com',
      phone: '600111222',
      address: 'Calle Mayor 12',
      city: 'Madrid',
      postalCode: '28013',
    },
    installer: {
      id: 'inst-1',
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

function createSampleSnapshots(floorId: string, floorName: string): FloorplanSnapshot[] {
  return [
    {
      id: 'snap-2d',
      floorId,
      floorName,
      mode: '2d',
      label: 'Planta 2D Acotada',
      dataUrl: SAMPLE_PNG_DATA_URL,
      createdAt: '2026-12-06T18:10:00.000Z',
    },
    {
      id: 'snap-3d',
      floorId,
      floorName,
      mode: '3d',
      label: 'Vista 3D Rayos X',
      dataUrl: SAMPLE_PNG_DATA_URL,
      createdAt: '2026-12-06T18:11:00.000Z',
    },
    {
      id: 'snap-elev',
      floorId,
      floorName,
      mode: 'elevation',
      label: 'Alzado Cocina Pared Norte',
      dataUrl: SAMPLE_PNG_DATA_URL,
      createdAt: '2026-12-06T18:12:00.000Z',
    },
  ];
}

describe('Fase 2.4: Integración de Punta a Punta del Editor 2D/3D (Modo B)', () => {
  it('Puente 1: Persistencia por presupuesto en Repository y Backup JSON con retrocompatibilidad', async () => {
    const base = createBaseEstimate();
    const demoFp = createDemoFloorplanProject();
    demoFp.snapshots = createSampleSnapshots(demoFp.floors[0].id, demoFp.floors[0].name);

    const enriched: Estimate = {
      ...base,
      activeMeasurementMode: 'modeB',
      floorplanProject: demoFp,
      floorplanLastSyncedAt: '2026-12-06T18:30:00.000Z',
    };

    // Round-trip en repositorio IndexedDB (in-memory fallback en Node)
    const repo = new LocalEstimateRepository();
    await repo.save(enriched);
    const loaded = await repo.getById(enriched.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.activeMeasurementMode).toBe('modeB');
    expect(loaded?.floorplanProject?.rooms.length).toBe(demoFp.rooms.length);
    expect(loaded?.floorplanProject?.snapshots?.length).toBe(3);

    // Round-trip en Backup JSON
    const rawBackup = serializeEstimateBackupJson(enriched);
    const restored = parseEstimateBackupJson(rawBackup);
    expect(restored.activeMeasurementMode).toBe('modeB');
    expect(restored.floorplanLastSyncedAt).toBe('2026-12-06T18:30:00.000Z');
    expect(restored.floorplanProject?.mepElements.length).toBe(demoFp.mepElements.length);
    expect(restored.floorplanProject?.snapshots?.length).toBe(3);

    // Retrocompatibilidad con JSON V1.0 sin floorplanProject
    const legacyBackup = serializeEstimateBackupJson(base);
    const restoredLegacy = parseEstimateBackupJson(legacyBackup);
    expect(restoredLegacy.floorplanProject).toBeUndefined();
    expect(restoredLegacy.activeMeasurementMode).toBeUndefined();
  });

  it('Puente 2: Sincronización Paso 1 -> Plantas del Plano sin destruir estancias ni MEP existentes', () => {
    const est = createBaseEstimate();
    const initialized = syncBuildingLevelsToFloorplan(est);

    expect(initialized.floors.map((f) => f.name)).toEqual(['Planta Baja', 'Planta 1ª']);
    expect(initialized.activeFloorId).toBe('lvl-pb');

    // Metemos estancias del plano demo en las plantas sincronizadas
    const demo = createDemoFloorplanProject();
    const withRooms = {
      ...initialized,
      rooms: demo.rooms.map((r) => ({ ...r, floorId: 'lvl-pb' })),
      openings: demo.openings.map((o) => ({ ...o, floorId: 'lvl-pb' })),
      mepElements: demo.mepElements.map((m) => ({ ...m, floorId: 'lvl-pb' })),
    };

    // Añadimos una 3ª planta en Paso 1
    const estUpdated: Estimate = {
      ...est,
      project: {
        ...est.project,
        buildingStructure: {
          ...est.project.buildingStructure!,
          levels: [
            ...est.project.buildingStructure!.levels,
            {
              id: 'lvl-atico',
              name: 'Ático',
              orderIndex: 2,
              units: [{ id: 'u-at', name: 'Ático', kind: 'dwelling' }],
            },
          ],
        },
      },
    };

    const synced = syncBuildingLevelsToFloorplan(estUpdated, withRooms);
    expect(synced.floors.map((f) => f.name)).toEqual([
      'Planta Baja',
      'Planta 1ª',
      'Ático',
    ]);
    // No borra nada de lo ya dibujado
    expect(synced.rooms.length).toBe(withRooms.rooms.length);
    expect(synced.mepElements.length).toBe(withRooms.mepElements.length);
  });

  it('Puente 3: Volcado al catálogo oficial con tarifas Admin, idempotencia y modo Solo Mano de Obra', () => {
    const est = createBaseEstimate();
    const fp = createDemoFloorplanProject();

    // Partida manual previa en Modo A que NO debe desaparecer al re-volcar el plano
    const manualEst: Estimate = {
      ...est,
      chapters: [
        {
          id: 'chap-manual-elec',
          code: 'C01',
          name: 'Electricidad Manual',
          discipline: 'electricidad',
          subtotalCost: 100,
          subtotalPrice: 120,
          items: [
            {
              id: 'manual-item-1',
              code: 'M01',
              name: 'Boletín eléctrico oficial (CIE) y tasas',
              description: 'Tramitación y certificado CIE',
              unit: 'ud',
              quantity: 1,
              unitCost: 100,
              unitPrice: 120,
              totalCost: 100,
              totalPrice: 120,
              discipline: 'electricidad',
              sourceOrigin: 'manual',
              components: [],
            },
          ],
        },
      ],
    };

    const adminSettings: AdminSettings = {
      lockInstallerCompanyData: false,
      legalTermsTemplate: DEFAULT_LEGAL_TERMS,
      customPresets: [],
      laborRates: DEFAULT_LABOR_RATES.map((lr) =>
        lr.id === 'lr-elec' ? { ...lr, hourlyRate: 35 } : lr
      ),
      materialOverrides: [],
      suppliers: [{ id: 'sup-a', name: 'Suministros Norte' }],
      supplierPriceMatrix: {
        'res-tubo-m16': {
          'sup-a': { pvpPrice: 1.0, discountPercent: 40, netCost: 0.6 },
        },
      },
      activeSupplierSelections: {
        'res-tubo-m16': 'sup-a',
      },
    };

    const firstSync = syncFloorplanToEstimate(manualEst, fp, {
      mode: 'replace_floorplan_items',
      adminContext: adminSettings,
    });

    expect(firstSync.summary.itemsGenerated).toBeGreaterThan(5);
    expect(firstSync.summary.totalAreaM2).toBeGreaterThan(0);
    expect(firstSync.estimate.floorplanLastSyncedAt).toBeTruthy();

    // Verifica que todas las nuevas partidas tienen sourceOrigin === 'floorplan' y la manual sigue intacta
    const allItems = firstSync.estimate.chapters.flatMap((c) => c.items);
    expect(allItems.some((it) => it.id === 'manual-item-1')).toBe(true);
    const fpItems = allItems.filter((it) => it.sourceOrigin === 'floorplan');
    expect(fpItems.length).toBe(firstSync.summary.itemsGenerated);

    // Verifica que se aplicó la tarifa Admin (35 €/h electricista y 0,60 € neto en tubo M16)
    const c1Item = fpItems.find((it) => it.code === 'PL-EL-01');
    expect(c1Item).toBeDefined();
    const tuboComp = c1Item?.components.find((c) => c.resourceId === 'res-tubo-m16');
    const elecLaborComp = c1Item?.components.find((c) => c.resourceId === 'lr-elec');
    expect(tuboComp?.unitCost).toBe(0.6);
    expect(elecLaborComp?.unitCost).toBe(35);

    // Verifica diámetros CTE DB-HS 5 generados
    const drainItems = fpItems.filter((it) => it.code.startsWith('PL-FO-0'));
    expect(drainItems.length).toBeGreaterThan(0);

    // Idempotencia: segundo volcado reemplaza SOLO partidas floorplan sin duplicar
    const secondSync = syncFloorplanToEstimate(firstSync.estimate, fp, {
      mode: 'replace_floorplan_items',
      adminContext: adminSettings,
    });
    expect(secondSync.summary.replacedFloorplanItems).toBe(fpItems.length);
    const allItemsAfterSecond = secondSync.estimate.chapters.flatMap((c) => c.items);
    expect(allItemsAfterSecond.filter((it) => it.id === 'manual-item-1').length).toBe(1);
    expect(allItemsAfterSecond.filter((it) => it.sourceOrigin === 'floorplan').length).toBe(
      secondSync.summary.itemsGenerated
    );

    // Modalidad Solo Mano de Obra: materiales a 0 € manteniendo cantidades de acopio
    const laborOnlyBase: Estimate = {
      ...manualEst,
      financials: {
        ...manualEst.financials,
        laborOnlyMode: true,
        clientSuppliedMaterials: true,
      },
    };
    const laborOnlySync = syncFloorplanToEstimate(laborOnlyBase, fp, {
      adminContext: adminSettings,
    });
    const fpLaborOnlyItems = laborOnlySync.estimate.chapters
      .flatMap((c) => c.items)
      .filter((it) => it.sourceOrigin === 'floorplan');
    for (const item of fpLaborOnlyItems) {
      for (const comp of item.components) {
        if (comp.kind === 'material') {
          expect(comp.unitCost).toBe(0);
          expect(comp.totalCost).toBe(0);
        }
      }
    }
    expect(roundMoney(laborOnlySync.estimate.financials.materialCostTotal)).toBe(0);
    expect(laborOnlySync.estimate.financials.directCost).toBeGreaterThan(0);
  });

  it('Puente 4: Auditoría Espacial 2D/3D integrada en semáforo técnico del Paso 4', () => {
    const est = createBaseEstimate();
    const fp = createDemoFloorplanProject();
    const bathRoom = fp.rooms.find((r) => r.roomType === 'bano');
    const bathTub = fp.mepElements.find((m) => m.type === 'bathtub_shower');
    expect(bathRoom).toBeDefined();
    expect(bathTub).toBeDefined();

    // Colocamos un enchufe sin IP44 dentro del Volumen 1 de la ducha -> debe disparar CRÍTICO
    const fpWithViolation = {
      ...fp,
      mepElements: [
        ...fp.mepElements,
        {
          id: 'bad-bath-socket',
          floorId: bathRoom!.floorId,
          roomId: bathRoom!.id,
          trade: 'electricidad' as const,
          type: 'socket_1' as const,
          mount: 'wall' as const,
          x: bathTub!.x,
          y: bathTub!.y,
          heightFromFloorCm: 30,
          ip44: false,
          label: 'Enchufe prohibido en ducha',
        },
      ],
    };

    const syncedViolation = syncFloorplanToEstimate(est, fpWithViolation);
    const auditBad = runTechnicalAudit(syncedViolation.estimate);

    const spatialCritical = auditBad.findings.find(
      (f) => f.source === 'floorplan' && f.severity === 'critical'
    );
    expect(spatialCritical).toBeDefined();
    expect(spatialCritical?.targetStep).toBe(2);
    expect(auditBad.isReadyForPdf).toBe(false);

    // Al retirar el enchufe prohibido, el semáforo espacial pasa sin críticos
    const syncedClean = syncFloorplanToEstimate(est, fp);
    const auditClean = runTechnicalAudit(syncedClean.estimate);
    const anySpatialCritical = auditClean.findings.some(
      (f) => f.source === 'floorplan' && f.severity === 'critical'
    );
    expect(anySpatialCritical).toBe(false);
    expect(auditClean.isReadyForPdf).toBe(true);
  });

  it('Puente 5: Anexo Técnico y Replanteo en Hoja de Obra (0 € estricto), Cliente y Estudio Interno', () => {
    const est = createBaseEstimate();
    const fp = createDemoFloorplanProject();
    fp.snapshots = createSampleSnapshots(fp.floors[0].id, fp.floors[0].name);

    const synced = syncFloorplanToEstimate(est, fp).estimate;
    const audit = runTechnicalAudit(synced);

    // 1. Hoja de Obra: incluye capturas + tabla de replanteo y CERO símbolos €
    const workData = buildWorkOrderPdfData(synced, audit);
    expect(workData.floorplanAnnex).toBeDefined();
    expect(workData.floorplanAnnex?.snapshots.length).toBe(3);
    expect(workData.floorplanAnnex?.wallStakeoutRows.length).toBeGreaterThan(0);

    const workSerialized = JSON.stringify({
      ...workData,
      floorplanAnnex: {
        ...workData.floorplanAnnex,
        // Excluimos dataUrl base64 puro para validar texto legible sin falsos positivos binarios
        snapshots: workData.floorplanAnnex?.snapshots.map((s) => ({
          ...s,
          dataUrl: '[png]',
        })),
      },
    });
    expect(workSerialized).not.toContain('€');

    const workPdf = generateWorkOrderPdf(synced, audit);
    expect(workPdf.filename).toContain('_Hoja_Obra.pdf');
    expect(workPdf.pageCount).toBeGreaterThanOrEqual(2);
    expect(workPdf.arrayBuffer.byteLength).toBeGreaterThan(1500);

    // 2. PDF Cliente: filtra alzados por defecto si includeFloorplanViews = true
    const clientData2d3d = buildClientPdfData(
      synced,
      { includeFloorplanViews: true, includeElevationViewsInClient: false },
      undefined,
      audit
    );
    expect(clientData2d3d.floorplanViews.length).toBe(2);
    expect(clientData2d3d.floorplanViews.every((v) => v.mode !== 'elevation')).toBe(true);

    const clientDataNoViews = buildClientPdfData(
      synced,
      { includeFloorplanViews: false },
      undefined,
      audit
    );
    expect(clientDataNoViews.floorplanViews.length).toBe(0);

    const clientPdf = generateClientEstimatePdf(
      synced,
      { includeFloorplanViews: true },
      undefined,
      audit
    );
    expect(clientPdf.pageCount).toBeGreaterThanOrEqual(2);

    // 3. Estudio Interno: resumen vinculado de plano + cuadre intacto
    const internalData = buildInternalStudyPdfData(synced, undefined, audit);
    expect(internalData.floorplanSummary).toBeDefined();
    expect(internalData.floorplanSummary?.roomCount).toBe(fp.rooms.length);
    expect(internalData.floorplanSummary?.totalAreaM2).toBeGreaterThan(0);
    expect(
      (internalData.floorplanSummary?.falseCeilingRooms ?? 0) +
        (internalData.floorplanSummary?.chaseRooms ?? 0)
    ).toBe(fp.rooms.length);

    const internalPdf = generateInternalStudyPdf(synced, undefined, audit);
    expect(internalPdf.filename).toContain('_Estudio_Interno.pdf');
    expect(internalPdf.pageCount).toBeGreaterThanOrEqual(2);
  });
});
