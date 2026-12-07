import { describe, expect, it } from 'vitest';
import { createDemoFloorplanProject } from '../src/features/floorplan-sandbox/lib/importers';
import type {
  FloorplanProject,
  MepElement2D,
  Room2D,
} from '../src/features/floorplan-sandbox/types/floorplan';
import { syncFloorplanToEstimate } from '../src/lib/integrations/floorplan-to-estimate-bridge';
import { recalculateEstimateFinancials } from '../src/lib/math/pricing-ladder';
import { buildWorkOrderPdfData } from '../src/lib/pdf/pdf-data-builder';
import { generateWorkOrderPdf } from '../src/lib/pdf/pdf-generator';
import { DEFAULT_LEGAL_TERMS } from '../src/services/storage/admin-settings';
import type { Estimate } from '../src/types/domain';

function createBaseEstimate(): Estimate {
  return recalculateEstimateFinancials({
    id: 'est-fix-2-4-3',
    version: 1,
    status: 'draft',
    project: {
      id: 'proj-2-4-3',
      referenceNumber: 'PRE-2026-243',
      title: 'Vivienda 7 Estancias Vector PDF',
      siteAddress: 'Paseo de la Castellana 100',
      city: 'Madrid',
      postalCode: '28046',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-07T23:00:00.000Z',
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
      id: 'cli-243',
      name: 'Antonio Ruiz Sánchez',
      nifCif: '12345678Z',
      email: 'antonio@example.com',
      phone: '600111222',
      address: 'Paseo de la Castellana 100',
      city: 'Madrid',
      postalCode: '28046',
    },
    installer: {
      id: 'inst-243',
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

function buildSevenRoomMultiMepProject(): FloorplanProject {
  const demo = createDemoFloorplanProject();
  const floorId = demo.floors[0].id;

  const extraRooms: Room2D[] = [
    {
      id: 'room-dorm2',
      name: 'Dormitorio 2',
      floorId,
      roomType: 'dormitorio',
      ceilingHeightCm: 260,
      wallThicknessCm: 10,
      hasFalseCeiling: false,
      color: '#8b5cf6',
      polygon: [
        { x: 960, y: 100 },
        { x: 1300, y: 100 },
        { x: 1300, y: 400 },
        { x: 960, y: 400 },
      ],
    },
    {
      id: 'room-vestidor',
      name: 'Vestidor',
      floorId,
      roomType: 'otro',
      ceilingHeightCm: 260,
      wallThicknessCm: 10,
      hasFalseCeiling: true,
      falseCeilingHeightCm: 240,
      color: '#6366f1',
      polygon: [
        { x: 960, y: 400 },
        { x: 1300, y: 400 },
        { x: 1300, y: 650 },
        { x: 960, y: 650 },
      ],
    },
    {
      id: 'room-aseo',
      name: 'Aseo Secundario',
      floorId,
      roomType: 'bano',
      ceilingHeightCm: 250,
      wallThicknessCm: 10,
      hasFalseCeiling: true,
      falseCeilingHeightCm: 230,
      color: '#06b6d4',
      polygon: [
        { x: 520, y: 400 },
        { x: 740, y: 400 },
        { x: 740, y: 650 },
        { x: 520, y: 650 },
      ],
    },
    {
      id: 'room-pasillo2',
      name: 'Pasillo Distribuidor',
      floorId,
      roomType: 'pasillo',
      ceilingHeightCm: 260,
      wallThicknessCm: 10,
      hasFalseCeiling: true,
      falseCeilingHeightCm: 235,
      color: '#64748b',
      polygon: [
        { x: 740, y: 400 },
        { x: 960, y: 400 },
        { x: 960, y: 650 },
        { x: 740, y: 650 },
      ],
    },
  ];

  const extraMep: MepElement2D[] = [
    {
      id: 'd2-reg',
      floorId,
      roomId: 'room-dorm2',
      trade: 'electricidad',
      type: 'junction_box',
      mount: 'wall',
      wallIndex: 0,
      distanceFromCornerCm: 60,
      heightFromFloorCm: 230,
      x: 1020,
      y: 100,
    },
    {
      id: 'd2-sw',
      floorId,
      roomId: 'room-dorm2',
      trade: 'electricidad',
      type: 'commutator',
      mount: 'wall',
      wallIndex: 3,
      distanceFromCornerCm: 70,
      heightFromFloorCm: 110,
      x: 960,
      y: 330,
    },
    {
      id: 'd2-s1',
      floorId,
      roomId: 'room-dorm2',
      trade: 'electricidad',
      type: 'socket_2',
      mount: 'wall',
      wallIndex: 1,
      distanceFromCornerCm: 120,
      heightFromFloorCm: 30,
      x: 1300,
      y: 220,
    },
    {
      id: 'd2-lp',
      floorId,
      roomId: 'room-dorm2',
      trade: 'electricidad',
      type: 'light_point',
      mount: 'ceiling',
      heightFromFloorCm: 260,
      x: 1130,
      y: 250,
    },
    {
      id: 'ves-lp',
      floorId,
      roomId: 'room-vestidor',
      trade: 'electricidad',
      type: 'light_point',
      mount: 'ceiling',
      heightFromFloorCm: 240,
      x: 1130,
      y: 520,
    },
    {
      id: 'ves-s1',
      floorId,
      roomId: 'room-vestidor',
      trade: 'electricidad',
      type: 'socket_1',
      mount: 'wall',
      wallIndex: 0,
      distanceFromCornerCm: 100,
      heightFromFloorCm: 30,
      x: 1060,
      y: 400,
    },
    {
      id: 'aseo-af',
      floorId,
      roomId: 'room-aseo',
      trade: 'fontaneria',
      type: 'water_af_acs',
      mount: 'wall',
      wallIndex: 0,
      distanceFromCornerCm: 110,
      heightFromFloorCm: 60,
      x: 630,
      y: 400,
    },
    {
      id: 'aseo-des',
      floorId,
      roomId: 'room-aseo',
      trade: 'fontaneria',
      type: 'drain_pvc',
      mount: 'wall',
      wallIndex: 0,
      distanceFromCornerCm: 110,
      heightFromFloorCm: 50,
      drainDiameterMm: 40,
      x: 630,
      y: 400,
    },
  ];

  const mergedRooms = [...demo.rooms, ...extraRooms];
  const mergedMep = [...demo.mepElements, ...extraMep];

  return {
    ...demo,
    rooms: mergedRooms,
    mepElements: mergedMep,
    snapshots: [], // Estrictamente 0 capturas PNG manuales
  };
}

function collectPdfPageStreams(doc: unknown): string[] {
  const internal = (doc as { internal?: { pages?: Record<number, unknown> } }).internal;
  const pages = internal?.pages ?? {};
  return Object.values(pages)
    .filter((entry): entry is string[] => Array.isArray(entry))
    .map((lines) => lines.join('\n'));
}

describe('FIX 2.4.3: Dibujo vectorial real de Plano 2D y Alzados en stream jsPDF de _Hoja_Obra.pdf', () => {
  it('genera jsPDF multipágina con bloques vectoriales reales de Plano 2D y Alzados sin capturas PNG ni símbolos €', () => {
    const baseEst = createBaseEstimate();
    // Simular también una partida legacy de Medición Global para verificar limpieza idempotente
    const estWithLegacyGlobal: Estimate = {
      ...baseEst,
      chapters: [
        {
          id: 'chap-fp-electricidad',
          code: 'C01',
          name: 'Electricidad',
          discipline: 'electricidad',
          subtotalCost: 10,
          subtotalPrice: 12,
          items: [
            {
              id: 'legacy-global',
              code: 'PL-EL-01',
              name: 'Legacy Medición Global',
              description: '',
              unit: 'm',
              quantity: 5,
              unitCost: 2,
              unitPrice: 2.4,
              totalCost: 10,
              totalPrice: 12,
              discipline: 'electricidad',
              zone: 'Medición de Plano',
              locationPath: 'Plano 2D/3D › Medición Global',
              components: [],
            },
          ],
        },
      ],
    };

    const fp = buildSevenRoomMultiMepProject();
    expect(fp.rooms.length).toBeGreaterThanOrEqual(7);
    expect(fp.snapshots?.length ?? 0).toBe(0);

    const synced = syncFloorplanToEstimate(estWithLegacyGlobal, fp);
    expect(synced.summary.roomsTouched).toBeGreaterThanOrEqual(6);

    const allItems = synced.estimate.chapters.flatMap((c) => c.items);
    expect(
      allItems.some((it) => it.locationPath === 'Plano 2D/3D › Medición Global')
    ).toBe(false);

    const workDataFiltered = buildWorkOrderPdfData(synced.estimate, undefined, {
      includePassThroughWalls: false,
    });
    const workDataAll = buildWorkOrderPdfData(synced.estimate, undefined, {
      includePassThroughWalls: true,
    });

    expect(workDataFiltered.locationGroups.length).toBeGreaterThanOrEqual(6);
    expect(workDataFiltered.floorplanAnnex).toBeDefined();
    expect(workDataFiltered.floorplanAnnex?.vectorFloorPlans.length).toBe(1);
    expect(
      workDataFiltered.floorplanAnnex!.totalElevationsAllCount
    ).toBeGreaterThanOrEqual(
      workDataFiltered.floorplanAnnex!.totalElevationsWithItemsCount
    );
    expect(workDataAll.floorplanAnnex!.vectorElevations.length).toBe(
      workDataAll.floorplanAnnex!.totalElevationsAllCount
    );

    const pdfFiltered = generateWorkOrderPdf(synced.estimate, undefined, {
      includePassThroughWalls: false,
    });
    const pdfAll = generateWorkOrderPdf(synced.estimate, undefined, {
      includePassThroughWalls: true,
    });

    const filteredPageCount = pdfFiltered.doc.getNumberOfPages();
    const allPageCount = pdfAll.doc.getNumberOfPages();
    expect(pdfFiltered.pageCount).toBe(filteredPageCount);
    expect(filteredPageCount).toBeGreaterThanOrEqual(5);
    expect(allPageCount).toBeGreaterThanOrEqual(filteredPageCount);

    const pageStreams = collectPdfPageStreams(pdfFiltered.doc);
    const fullStream = pageStreams.join('\n');

    // Presencia explícita de bloques vectoriales del Plano 2D y Alzados de Pared + comandos PDF (l/re)
    const planPageIdx = pageStreams.findIndex((p) => p.includes('PLANO 2D VECTORIAL'));
    const firstElevPageIdx = pageStreams.findIndex((p) => p.includes('ALZADO:'));
    expect(planPageIdx).toBeGreaterThanOrEqual(1);
    expect(firstElevPageIdx).toBeGreaterThan(planPageIdx);

    expect(fullStream).toContain('Alzados Gr');
    expect(fullStream).toContain('FT = Falso Techo');
    expect(fullStream).toMatch(/-?\d+(?:\.\d+)? -?\d+(?:\.\d+)? l/);
    expect(fullStream).toMatch(
      /-?\d+(?:\.\d+)? -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? re/
    );

    // Integridad del stream (cero NaN ni euros)
    expect(fullStream).not.toContain('NaN');
    expect(fullStream).not.toContain('€');
    expect(JSON.stringify(workDataFiltered)).not.toContain('€');
    expect(JSON.stringify(workDataAll)).not.toContain('€');
  });
});
