import { describe, expect, it } from 'vitest';
import { BASE_COMPONENTS_CATALOG } from '../src/lib/catalog/base-catalog';
import {
  appendChapterToEstimate,
  buildNewChapter,
  DEFAULT_CHAPTER_NAMES,
} from '../src/lib/chapters/chapter-helpers';
import {
  generateRoomLineItems,
  getDefaultPresetForDiscipline,
} from '../src/lib/configurator/room-generator';
import type { Estimate } from '../src/types/domain';

function createEmptyEstimateFixture(): Estimate {
  return {
    id: 'est-empty-fix-test',
    project: {
      id: 'proj-empty',
      referenceNumber: 'PRE-2026-EMPTY',
      title: 'Presupuesto Nuevo Vacío',
      siteAddress: 'C/ Mayor 1',
      city: 'Madrid',
      postalCode: '28001',
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
      validUntilDays: 30,
    },
    client: {
      id: 'cli-empty',
      name: 'Cliente Demo',
      nifCif: '12345678Z',
      address: 'C/ Mayor 1',
      email: 'cliente@example.com',
      phone: '600111222',
    },
    installer: {
      companyName: 'RIBAX Demo',
      nifCif: 'B12345678',
      address: 'Polígono 1',
      phone: '910000000',
      email: 'info@ribax.example',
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
      isAeatReduced10Valid: true,
      clientSuppliedMaterials: false,
    },
    status: 'draft',
  };
}

describe('FIX Paso 2 + Catálogo Admin — Alta de capítulos y catálogo completo por oficios', () => {
  it('incluye catálogo completo sin IDs/códigos duplicados para electricidad, fontanería (multicapa/PVC) y climatización (splits/calderas/aerotermia)', () => {
    const resourceIds = BASE_COMPONENTS_CATALOG.map((c) => c.resourceId);
    const codes = BASE_COMPONENTS_CATALOG.map((c) => c.code);
    expect(new Set(resourceIds).size).toBe(BASE_COMPONENTS_CATALOG.length);
    expect(new Set(codes).size).toBe(BASE_COMPONENTS_CATALOG.length);

    const byDiscipline = {
      electricidad: BASE_COMPONENTS_CATALOG.filter((c) => c.discipline === 'electricidad'),
      fontaneria: BASE_COMPONENTS_CATALOG.filter((c) => c.discipline === 'fontaneria'),
      climatizacion: BASE_COMPONENTS_CATALOG.filter((c) => c.discipline === 'climatizacion'),
      general: BASE_COMPONENTS_CATALOG.filter((c) => c.discipline === 'general'),
    };

    expect(byDiscipline.electricidad.length).toBeGreaterThanOrEqual(50);
    expect(byDiscipline.fontaneria.length).toBeGreaterThanOrEqual(20);
    expect(byDiscipline.climatizacion.length).toBeGreaterThanOrEqual(15);
    expect(byDiscipline.general.length).toBeGreaterThanOrEqual(5);

    const idSet = new Set(resourceIds);
    // Electricidad: cables 1.5/2.5/4/6, mangueras 3G, tubos M16/20/25, mecanismos, protecciones CGMP
    expect(idSet.has('res-cable-15')).toBe(true);
    expect(idSet.has('res-cable-25')).toBe(true);
    expect(idSet.has('res-cable-40')).toBe(true);
    expect(idSet.has('res-cable-60')).toBe(true);
    expect(idSet.has('res-manguera-3g15')).toBe(true);
    expect(idSet.has('res-manguera-3g25')).toBe(true);
    expect(idSet.has('res-mec-simple')).toBe(true);
    expect(idSet.has('res-mec-cruzamiento')).toBe(true);
    expect(idSet.has('res-cgmp-iga')).toBe(true);
    expect(idSet.has('res-cgmp-id')).toBe(true);
    expect(idSet.has('res-cgmp-pia')).toBe(true);
    expect(idSet.has('res-cgmp-sobretensiones')).toBe(true);

    // Fontanería y Agua Sanitaria: multicapa 16/20/25, colectores, llaves, PVC 32/40/50/110, sifones
    expect(idSet.has('res-tubo-multi-16')).toBe(true);
    expect(idSet.has('res-pipe-multi')).toBe(true);
    expect(idSet.has('res-tubo-multi-25')).toBe(true);
    expect(idSet.has('res-colector-font')).toBe(true);
    expect(idSet.has('res-pvc-32')).toBe(true);
    expect(idSet.has('res-pvc-40')).toBe(true);
    expect(idSet.has('res-pvc-50')).toBe(true);
    expect(idSet.has('res-pvc-110-bajante')).toBe(true);
    expect(idSet.has('res-bote-sifonico')).toBe(true);
    expect(idSet.has('res-sifon-sanitario')).toBe(true);

    // Climatización / RITE: split, unidad exterior, conductos, aerotermia, caldera condensación, radiador, termostato
    expect(idSet.has('res-clima-split-pared')).toBe(true);
    expect(idSet.has('res-clima-unidad-exterior')).toBe(true);
    expect(idSet.has('res-clima-maquina-conductos')).toBe(true);
    expect(idSet.has('res-clima-aerotermia')).toBe(true);
    expect(idSet.has('res-clima-caldera-condensacion')).toBe(true);
    expect(idSet.has('res-clima-radiador')).toBe(true);
    expect(idSet.has('res-clima-termostato')).toBe(true);
    expect(idSet.has('res-clima-conducto-chapa')).toBe(true);
    expect(idSet.has('res-clima-drenaje-condensados')).toBe(true);
  });

  it('crea capítulos predefinidos (Electricidad, Fontanería, Climatización) y capítulos manuales personalizados sobre un presupuesto vacío sin duplicar códigos', () => {
    let est = createEmptyEstimateFixture();

    // Alta secuencial desde presupuesto vacío
    const r1 = appendChapterToEstimate(est, { discipline: 'electricidad' });
    est = r1.estimate;
    expect(r1.chapter.code).toBe('C01');
    expect(r1.chapter.name).toBe(DEFAULT_CHAPTER_NAMES.electricidad);

    const r2 = appendChapterToEstimate(est, { discipline: 'fontaneria' });
    est = r2.estimate;
    expect(r2.chapter.code).toBe('C02');
    expect(r2.chapter.discipline).toBe('fontaneria');

    const r3 = appendChapterToEstimate(est, { discipline: 'climatizacion' });
    est = r3.estimate;
    expect(r3.chapter.code).toBe('C03');
    expect(r3.chapter.discipline).toBe('climatizacion');

    // Alta de capítulo manual / personalizado ("Albañilería auxiliar", "Domótica", "Gas")
    const rCustom1 = appendChapterToEstimate(est, {
      discipline: 'general',
      customName: '  Albañilería auxiliar y rozas  ',
    });
    est = rCustom1.estimate;
    expect(rCustom1.chapter.code).toBe('C04');
    expect(rCustom1.chapter.name).toBe('Albañilería auxiliar y rozas');
    expect(rCustom1.chapter.discipline).toBe('general');

    const rCustom2 = appendChapterToEstimate(est, {
      discipline: 'electricidad',
      customName: 'Domótica KNX',
    });
    est = rCustom2.estimate;
    expect(est.chapters).toHaveLength(5);
    expect(rCustom2.chapter.code).toBe('C05');
    expect(rCustom2.chapter.name).toBe('Domótica KNX');
    expect(rCustom2.chapter.discipline).toBe('electricidad');

    // Si se elimina C02, el siguiente capítulo no colisiona con C05
    const afterDelete = est.chapters.filter((c) => c.code !== 'C02');
    const nextAfterDelete = buildNewChapter(afterDelete, {
      discipline: 'climatizacion',
      customName: 'Instalación de Gas',
    });
    expect(nextAfterDelete.code).toBe('C06');
    expect(new Set([...afterDelete.map((c) => c.id), nextAfterDelete.id]).size).toBe(5);
  });

  it('inicializa presets con partidas válidas (> 0) desde el primer instante en electricidad, fontanería y climatización', () => {
    for (const discipline of ['electricidad', 'fontaneria', 'climatizacion'] as const) {
      const preset = getDefaultPresetForDiscipline(discipline);
      const totalCable = preset.defaultElectrical.metersCableRun;
      const lightingM = Math.round(totalCable * 0.35);
      const powerM = Math.max(0, totalCable - lightingM);

      const items = generateRoomLineItems({
        discipline,
        zoneName: preset.name,
        isWetZone: preset.isWetZone,
        prefixCode: 'C01',
        electrical: {
          simpleSockets: preset.defaultElectrical.simpleSockets,
          simpleSocketsIp44: preset.isWetZone,
          doubleSockets: preset.defaultElectrical.doubleSockets,
          doubleSocketsIp44: preset.isWetZone,
          tripleSockets: 0,
          tripleSocketsIp44: preset.isWetZone,
          quadSockets: 0,
          quadSocketsIp44: preset.isWetZone,
          lightPoints: preset.defaultElectrical.lightPoints,
          switchesPerLightPoint: preset.defaultElectrical.switchesPerLightPoint,
          metersCableRun: totalCable,
          lightingCableMeters: lightingM,
          powerCableMeters: powerM,
          junctionBoxes: 1,
        },
        plumbing: {
          waterPointsColdHot: preset.defaultPlumbing.waterPointsColdHot,
          waterPointsColdOnly: preset.defaultPlumbing.waterPointsColdOnly ?? 0,
          drainPoints: preset.defaultPlumbing.drainPoints,
          stopValves: preset.defaultPlumbing.stopValves,
          metersPipeRun: preset.defaultPlumbing.metersPipeRun,
        },
        hvac: {
          splitUnits: preset.defaultHvac.splitUnits,
          metersRefrigerantLine: preset.defaultHvac.metersRefrigerantLine,
          grillesCount: preset.defaultHvac.grillesCount,
        },
      });

      expect(items.length).toBeGreaterThan(0);
      expect(items.some((it) => it.totalCost > 0)).toBe(true);
    }
  });
});
