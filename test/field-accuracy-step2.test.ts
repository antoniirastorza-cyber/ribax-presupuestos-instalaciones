import { describe, expect, it } from 'vitest';
import {
  calculateFixingsByDistance,
  generateRoomLineItems,
  recommendLightingByArea,
} from '../src/lib/configurator/room-generator';
import { BASE_COMPONENTS_CATALOG } from '../src/lib/catalog/base-catalog';
import {
  CGMP_PRESETS,
  MACHINERY_PRESETS,
  createCgmpLineItem,
  createMachineryLineItem,
} from '../src/lib/catalog/machinery-and-cgmp';
import {
  extractEstimateCostBreakdown,
  recalculateEstimateFinancials,
} from '../src/lib/math/pricing-ladder';
import { runTechnicalAudit } from '../src/lib/audit/technical-audit';
import { roundMoney, toDecimal } from '../src/lib/math/money';
import type { Chapter, Estimate } from '../src/types/domain';

function createEstimateWithChapters(chapters: Chapter[]): Estimate {
  return recalculateEstimateFinancials({
    id: 'est-hito62-test',
    version: 1,
    status: 'draft',
    project: {
      id: 'proj-62',
      referenceNumber: 'PRE-2026-620',
      title: 'Prueba técnica Paso 2 precisión en obra',
      siteAddress: 'C/ Velázquez 10',
      city: 'Madrid',
      postalCode: '28001',
      createdAt: '2026-12-03T10:00:00.000Z',
      updatedAt: '2026-12-03T10:00:00.000Z',
      validUntilDays: 30,
    },
    client: {
      id: 'cli-62',
      name: 'Juan Pérez García',
      nifCif: '12345678Z',
      email: 'juan@ejemplo.es',
      phone: '600123456',
      address: 'C/ Velázquez 10',
      city: 'Madrid',
      postalCode: '28001',
    },
    installer: {
      id: 'inst-62',
      companyName: 'RIBAX Instalaciones S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28/1234',
      specialties: ['electricidad', 'fontaneria', 'climatizacion'],
      email: 'info@ribax.es',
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
  });
}

describe('Hito 6.2 — Precisión Técnica de Obra en Paso 2', () => {
  it('genera enchufes triples (3) y cuádruples (4) respetando gama e IP44', () => {
    const itemsMedia = generateRoomLineItems({
      discipline: 'electricidad',
      zoneName: 'Salón',
      isWetZone: false,
      prefixCode: 'C01',
      electrical: {
        simpleSockets: 1,
        simpleSocketsIp44: false,
        doubleSockets: 1,
        doubleSocketsIp44: false,
        tripleSockets: 2,
        tripleSocketsIp44: false,
        quadSockets: 1,
        quadSocketsIp44: false,
        lightPoints: 1,
        switchesPerLightPoint: 2,
        metersCableRun: 15,
        mechanismGama: 'media',
      },
    });

    const triple = itemsMedia.find((i) => i.name.includes('triple (3 tomas)'));
    const quad = itemsMedia.find((i) => i.name.includes('cuádruple (4 tomas)'));

    expect(triple).toBeDefined();
    expect(triple?.quantity).toBe(2);
    expect(triple?.components[0].resourceId).toBe('res-enchufe3-std-media');

    expect(quad).toBeDefined();
    expect(quad?.quantity).toBe(1);
    expect(quad?.components[0].resourceId).toBe('res-enchufe4-std-media');

    // En zona húmeda se fuerza IP44 en triples y cuádruples
    const itemsWet = generateRoomLineItems({
      discipline: 'electricidad',
      zoneName: 'Baño',
      isWetZone: true,
      prefixCode: 'C01',
      electrical: {
        simpleSockets: 0,
        simpleSocketsIp44: false,
        doubleSockets: 0,
        doubleSocketsIp44: false,
        tripleSockets: 1,
        quadSockets: 1,
        lightPoints: 1,
        switchesPerLightPoint: 1,
        metersCableRun: 10,
        mechanismGama: 'alta',
      },
    });

    const tripleWet = itemsWet.find((i) => i.name.includes('triple (3 tomas)'));
    const quadWet = itemsWet.find((i) => i.name.includes('cuádruple (4 tomas)'));
    expect(tripleWet?.name).toContain('IP44');
    expect(tripleWet?.normativeReference).toContain('ITC-BT-27');
    expect(quadWet?.name).toContain('IP44');
    expect(quadWet!.unitCost).toBeGreaterThan(quad!.unitCost);
  });

  it('recomienda puntos de luz/downlights por m² y genera luminarias directas + tira LED indirecta con perfil y driver', () => {
    const recCocina = recommendLightingByArea(12, 'Cocina');
    expect(recCocina.recommendedDownlights).toBe(4); // ceil(12 / 3.5) = 4
    expect(recCocina.recommendedMainPoints).toBeGreaterThanOrEqual(1);

    const recSalon = recommendLightingByArea(26, 'Salón-Comedor');
    expect(recSalon.recommendedMainPoints).toBe(2);

    const items = generateRoomLineItems({
      discipline: 'electricidad',
      zoneName: 'Salón',
      isWetZone: false,
      prefixCode: 'C01',
      electrical: {
        simpleSockets: 2,
        simpleSocketsIp44: false,
        doubleSockets: 0,
        doubleSocketsIp44: false,
        lightPoints: 2,
        switchesPerLightPoint: 2,
        metersCableRun: 20,
        luminaires: {
          downlightsLed: 4,
          ceilingLamps: 1,
          linearLedFixtures: 2,
          indirectLedStripMeters: 12,
        },
      },
    });

    expect(items.find((i) => i.name.includes('Downlight LED'))?.quantity).toBe(4);
    expect(items.find((i) => i.name.includes('Plafón'))?.quantity).toBe(1);
    expect(items.find((i) => i.name.includes('Pantalla / Tubo LED'))?.quantity).toBe(2);

    const stripItem = items.find((i) => i.name.includes('Iluminación indirecta con tira LED'));
    expect(stripItem).toBeDefined();
    expect(stripItem?.quantity).toBe(12);
    expect(stripItem?.components.some((c) => c.resourceId === 'res-tira-led')).toBe(true);
    expect(stripItem?.components.some((c) => c.resourceId === 'res-perfil-led-alu')).toBe(true);
    const driverComp = stripItem?.components.find((c) => c.resourceId === 'res-driver-led');
    expect(driverComp).toBeDefined();
    // 12 m -> ceil(12/10) = 2 drivers -> total drivers = 12 * yieldQuantity ≈ 2
    expect(
      roundMoney(toDecimal(stripItem!.quantity).times(driverComp!.yieldQuantity))
    ).toBe(2);
  });

  it('desglosa secciones 3×1,5 mm² y 3×2,5 mm² (3m hilo/m tubo) frente a manguera multipolar (1m/m), más caja de registro y regletas', () => {
    // Modo tubo + 3 hilos unipolares
    const itemsUnipolar = generateRoomLineItems({
      discipline: 'electricidad',
      zoneName: 'Cocina',
      isWetZone: false,
      prefixCode: 'C01',
      electrical: {
        simpleSockets: 4,
        simpleSocketsIp44: false,
        doubleSockets: 2,
        doubleSocketsIp44: false,
        lightPoints: 2,
        switchesPerLightPoint: 1,
        metersCableRun: 30,
        lightingCableMeters: 10,
        powerCableMeters: 20,
        powerCableSection: '2.5',
        wiringMode: 'tubo_unipolar',
        junctionBoxes: 1,
      },
    });

    const c1Line = itemsUnipolar.find((i) => i.name.includes('alumbrado C1'));
    const c2Line = itemsUnipolar.find((i) => i.name.includes('fuerza y tomas C2'));
    const jbox = itemsUnipolar.find((i) => i.name.includes('Caja de registro'));

    expect(c1Line).toBeDefined();
    expect(c1Line?.quantity).toBe(10);
    expect(c1Line?.components[0].resourceId).toBe('res-cable-15');
    expect(c1Line?.components[0].yieldQuantity).toBe(3); // 3 hilos F+N+TT
    expect(c1Line?.components[1].resourceId).toBe('res-tubo-m16');

    expect(c2Line).toBeDefined();
    expect(c2Line?.quantity).toBe(20);
    expect(c2Line?.components[0].resourceId).toBe('res-cable-25');
    expect(c2Line?.components[0].yieldQuantity).toBe(3);
    expect(c2Line?.components[1].resourceId).toBe('res-tubo-m20');

    expect(jbox).toBeDefined();
    expect(jbox?.quantity).toBe(1);
    expect(jbox?.components.some((c) => c.resourceId === 'res-caja-reg-160')).toBe(true);
    expect(jbox?.components.some((c) => c.resourceId === 'res-regleta-conex')).toBe(true);

    // Verificar que la línea de alumbrado C1 (1,5 mm²) NO dispara falsa alerta en Auditoría Técnica
    const chap: Chapter = {
      id: 'chap-e',
      code: 'C01',
      name: 'Electricidad',
      discipline: 'electricidad',
      items: itemsUnipolar,
      subtotalCost: 0,
      subtotalPrice: 0,
    };
    const est = createEstimateWithChapters([chap]);
    const audit = runTechnicalAudit(est);
    expect(
      audit.findings.some((f) => f.id === 'rebt-undersized-section')
    ).toBe(false);

    // Modo manguera multipolar (1 m por 1 m)
    const itemsHose = generateRoomLineItems({
      discipline: 'electricidad',
      zoneName: 'Garaje',
      isWetZone: true,
      prefixCode: 'C01',
      electrical: {
        simpleSockets: 2,
        simpleSocketsIp44: true,
        doubleSockets: 0,
        doubleSocketsIp44: false,
        lightPoints: 2,
        switchesPerLightPoint: 1,
        metersCableRun: 25,
        lightingCableMeters: 10,
        powerCableMeters: 15,
        powerCableSection: '4',
        wiringMode: 'manguera_multipolar',
      },
    });

    const hoseC1 = itemsHose.find((i) => i.name.includes('alumbrado C1 en manguera'));
    const hoseC2 = itemsHose.find((i) => i.name.includes('fuerza/tomas C2 en manguera'));
    expect(hoseC1?.components[0].resourceId).toBe('res-manguera-3g15');
    expect(hoseC1?.components[0].yieldQuantity).toBe(1);
    expect(hoseC2?.components[0].resourceId).toBe('res-manguera-3g4');
    expect(hoseC2?.components[0].yieldQuantity).toBe(1);
  });

  it('calcula fijaciones y abrazaderas por distancia en fontanería (0,8 m) y climatización (1,0 m)', () => {
    expect(calculateFixingsByDistance(0, 0.8)).toBe(0);
    expect(calculateFixingsByDistance(1, 0.8)).toBe(2); // mínimo 2 ud
    expect(calculateFixingsByDistance(24, 0.8)).toBe(30); // 24 / 0.8 = 30
    expect(calculateFixingsByDistance(6, 1.0)).toBe(6);

    const plumbingItems = generateRoomLineItems({
      discipline: 'fontaneria',
      zoneName: 'Baño',
      isWetZone: true,
      prefixCode: 'C02',
      plumbing: {
        waterPointsColdHot: 2,
        drainPoints: 2,
        stopValves: 1,
        metersPipeRun: 12,
        pipeRunType: 'af_acs', // 12 * 2 = 24 m efectivos
      },
    });

    const pipeRun = plumbingItems.find((i) => i.id.startsWith('item-pipe-run-'));
    const pipeFix = pipeRun?.components.find((c) => c.resourceId === 'res-fijacion-font');
    expect(pipeFix).toBeDefined();
    expect(
      Math.round(toDecimal(pipeRun!.quantity).times(pipeFix!.yieldQuantity).toNumber())
    ).toBe(30);

    const drain = plumbingItems.find((i) => i.id.startsWith('item-drain-'));
    expect(drain?.components.some((c) => c.resourceId === 'res-fijacion-pvc')).toBe(true);

    const hvacItems = generateRoomLineItems({
      discipline: 'climatizacion',
      zoneName: 'Salón',
      isWetZone: false,
      prefixCode: 'C03',
      hvac: {
        splitUnits: 1,
        metersRefrigerantLine: 7,
        grillesCount: 0,
      },
    });

    const climaRun = hvacItems.find((i) => i.id.startsWith('item-clima-run-'));
    const climaFix = climaRun?.components.find((c) => c.resourceId === 'res-fijacion-clima');
    expect(climaFix).toBeDefined();
    expect(
      Math.round(toDecimal(climaRun!.quantity).times(climaFix!.yieldQuantity).toNumber())
    ).toBe(7);
  });

  it('imputa Maquinaria y Medios Auxiliares como kind="machinery" en Equipos / Otros del Paso 3', () => {
    expect(MACHINERY_PRESETS.length).toBeGreaterThanOrEqual(5);

    const maqItem = createMachineryLineItem({
      code: 'C04.01',
      name: MACHINERY_PRESETS[0].name,
      description: MACHINERY_PRESETS[0].description,
      unit: 'jornada',
      quantity: 2,
      unitCost: 95,
      resourceId: MACHINERY_PRESETS[0].resourceId,
    });

    expect(maqItem.components[0].kind).toBe('machinery');
    expect(maqItem.totalCost).toBe(190);

    const breakdown = extractEstimateCostBreakdown([
      {
        id: 'chap-gen',
        code: 'C04',
        name: 'Medios Auxiliares',
        discipline: 'general',
        items: [maqItem],
        subtotalCost: 190,
        subtotalPrice: 0,
      },
    ]);

    expect(breakdown.machineryCostTotal).toBe(190);
    expect(breakdown.directCostTotal).toBe(190);
    expect(breakdown.materialCostTotal).toBe(0);
  });

  it('inserta Cuadro General CGMP en 1 clic y elimina la advertencia en runTechnicalAudit', () => {
    expect(CGMP_PRESETS).toHaveLength(3);

    const salonItems = generateRoomLineItems({
      discipline: 'electricidad',
      zoneName: 'Salón',
      isWetZone: false,
      prefixCode: 'C01',
      electrical: {
        simpleSockets: 4,
        simpleSocketsIp44: false,
        doubleSockets: 1,
        doubleSocketsIp44: false,
        lightPoints: 1,
        switchesPerLightPoint: 2,
        metersCableRun: 20,
      },
    });

    // Sin CGMP -> existe advertencia rebt-missing-cgmp
    const estWithoutCgmp = createEstimateWithChapters([
      {
        id: 'chap-e',
        code: 'C01',
        name: 'Electricidad',
        discipline: 'electricidad',
        items: salonItems,
        subtotalCost: 0,
        subtotalPrice: 0,
      },
    ]);
    const auditBefore = runTechnicalAudit(estWithoutCgmp);
    expect(
      auditBefore.findings.some((f) => f.id === 'rebt-missing-cgmp')
    ).toBe(true);

    // Con CGMP insertado -> desaparece la advertencia y aparece rebt-cgmp-ok
    const cgmpItem = createCgmpLineItem('cgmp_elevada', { code: 'C01.05' });
    const estWithCgmp = createEstimateWithChapters([
      {
        id: 'chap-e',
        code: 'C01',
        name: 'Electricidad',
        discipline: 'electricidad',
        items: [...salonItems, cgmpItem],
        subtotalCost: 0,
        subtotalPrice: 0,
      },
    ]);
    const auditAfter = runTechnicalAudit(estWithCgmp);
    expect(
      auditAfter.findings.some((f) => f.id === 'rebt-missing-cgmp')
    ).toBe(false);
    expect(
      auditAfter.findings.some(
        (f) => f.id === 'rebt-cgmp-ok' && f.severity === 'ok'
      )
    ).toBe(true);
  });

  it('expone todos los nuevos componentes estándar en BASE_COMPONENTS_CATALOG para Admin', () => {
    const ids = new Set(BASE_COMPONENTS_CATALOG.map((c) => c.resourceId));
    const requiredIds = [
      'res-enchufe3-std-media',
      'res-enchufe4-std-media',
      'res-lum-downlight',
      'res-tira-led',
      'res-perfil-led-alu',
      'res-driver-led',
      'res-cable-25',
      'res-manguera-3g25',
      'res-caja-reg-100',
      'res-regleta-conex',
      'res-fijacion-font',
      'res-fijacion-pvc',
      'res-fijacion-clima',
      'res-cgmp-basica',
      'res-maq-corona',
    ];
    for (const reqId of requiredIds) {
      expect(ids.has(reqId)).toBe(true);
    }
  });
});
