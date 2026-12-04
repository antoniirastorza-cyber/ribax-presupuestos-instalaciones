import { describe, it, expect } from 'vitest';
import Decimal from 'decimal.js';
import {
  generateRoomLineItems,
  estimateCableMeters,
  estimatePipeMeters,
} from '../src/lib/configurator/room-generator';
import { DEFAULT_LABOR_RATES } from '../src/services/storage/admin-settings';

describe('Fontanería: precisión de codos terminales y tiradas de tubería', () => {
  const baseConfig = {
    discipline: 'fontaneria' as const,
    zoneName: 'Baño',
    isWetZone: true,
    prefixCode: 'TST',
  };

  it('genera 2 codos terminales por toma AF+ACS (pipeRunType = af_acs)', () => {
    const items = generateRoomLineItems({
      ...baseConfig,
      plumbing: {
        waterPointsColdHot: 3,
        drainPoints: 0,
        stopValves: 0,
        metersPipeRun: 0,
        pipeRunType: 'af_acs',
      },
    });

    const waterItem = items.find((i) => i.id.startsWith('item-water-'));
    expect(waterItem).toBeDefined();

    // The material component should have yieldQuantity = 2 (2 elbows: 1 AF + 1 ACS)
    const matComp = waterItem!.components.find((c) => c.kind === 'material');
    expect(matComp).toBeDefined();
    expect(matComp!.yieldQuantity).toBe(2);
    expect(matComp!.unitCost).toBe(12.25);
    // totalCost = 2 × 12.25 = 24.50
    expect(matComp!.totalCost).toBe(24.5);

    // Name should mention AF + ACS
    expect(waterItem!.name).toContain('fría y caliente');
  });

  it('genera 1 codo terminal por toma solo AF (pipeRunType = solo_af)', () => {
    const items = generateRoomLineItems({
      ...baseConfig,
      plumbing: {
        waterPointsColdHot: 2,
        drainPoints: 0,
        stopValves: 0,
        metersPipeRun: 0,
        pipeRunType: 'solo_af',
      },
    });

    const waterItem = items.find((i) => i.id.startsWith('item-water-'));
    expect(waterItem).toBeDefined();

    const matComp = waterItem!.components.find((c) => c.kind === 'material');
    expect(matComp).toBeDefined();
    expect(matComp!.yieldQuantity).toBe(1);
    expect(matComp!.unitCost).toBe(12.25);
    expect(matComp!.totalCost).toBe(12.25);

    // Name should mention only "fría"
    expect(waterItem!.name).toContain('fría');
    expect(waterItem!.name).not.toContain('caliente');
  });

  it('tirada solo_af NO dobla los metros de tubería', () => {
    const items = generateRoomLineItems({
      ...baseConfig,
      plumbing: {
        waterPointsColdHot: 0,
        drainPoints: 0,
        stopValves: 0,
        metersPipeRun: 10,
        pipeRunType: 'solo_af',
      },
    });

    const pipeItem = items.find((i) => i.id.startsWith('item-pipe-run-'));
    expect(pipeItem).toBeDefined();
    expect(pipeItem!.quantity).toBe(10); // sin multiplicar
  });

  it('tirada af_acs dobla los metros de tubería (2 líneas paralelas)', () => {
    const items = generateRoomLineItems({
      ...baseConfig,
      plumbing: {
        waterPointsColdHot: 0,
        drainPoints: 0,
        stopValves: 0,
        metersPipeRun: 12,
        pipeRunType: 'af_acs',
      },
    });

    const pipeItem = items.find((i) => i.id.startsWith('item-pipe-run-'));
    expect(pipeItem).toBeDefined();
    expect(pipeItem!.quantity).toBe(24); // 12 × 2
  });

  it('Tomas Solo Agua Fría (waterPointsColdOnly) genera partida específica con 1 codo por punto junto a AF+ACS', () => {
    const items = generateRoomLineItems({
      ...baseConfig,
      zoneName: 'Cocina',
      plumbing: {
        waterPointsColdHot: 1, // Fregadero AF+ACS
        waterPointsColdOnly: 2, // Lavadora + Lavavajillas solo AF
        drainPoints: 3,
        stopValves: 2,
        metersPipeRun: 0,
        pipeRunType: 'af_acs',
      },
    });

    const dualWaterItem = items.find((i) => i.id.startsWith('item-water-') && !i.id.startsWith('item-water-cold-'));
    const coldOnlyItem = items.find((i) => i.id.startsWith('item-water-cold-'));

    expect(dualWaterItem).toBeDefined();
    expect(dualWaterItem!.quantity).toBe(1);
    expect(dualWaterItem!.components.find((c) => c.kind === 'material')?.yieldQuantity).toBe(2);

    expect(coldOnlyItem).toBeDefined();
    expect(coldOnlyItem!.name).toBe('Punto de toma solo agua fría');
    expect(coldOnlyItem!.quantity).toBe(2);

    const coldMat = coldOnlyItem!.components.find((c) => c.kind === 'material');
    const coldMo = coldOnlyItem!.components.find((c) => c.kind === 'labor');
    expect(coldMat).toBeDefined();
    expect(coldMat!.yieldQuantity).toBe(1);
    expect(coldMat!.unitCost).toBe(12.25);
    expect(coldMo).toBeDefined();
    expect(coldMo!.kind).toBe('labor');
  });
});

describe('Electricidad: mecanismos adicionales / mixtos', () => {
  it('genera partidas independientes para Interruptor Doble y Mando / Interruptor extra respetando gama', () => {
    const items = generateRoomLineItems({
      discipline: 'electricidad',
      zoneName: 'Pasillo',
      isWetZone: false,
      prefixCode: 'EL',
      electrical: {
        simpleSockets: 1,
        simpleSocketsIp44: false,
        doubleSockets: 0,
        doubleSocketsIp44: false,
        lightPoints: 1,
        switchesPerLightPoint: 2,
        doubleSwitches: 2,
        extraSwitches: 1,
        metersCableRun: 15,
        mechanismGama: 'alta',
      },
    });

    const doubleSwItem = items.find((i) => i.id.startsWith('item-double-sw-'));
    const extraSwItem = items.find((i) => i.id.startsWith('item-extra-sw-'));

    expect(doubleSwItem).toBeDefined();
    expect(doubleSwItem!.name).toContain('Interruptor doble (2 teclas)');
    expect(doubleSwItem!.name).toContain('Gama Alta');
    expect(doubleSwItem!.quantity).toBe(2);
    expect(doubleSwItem!.components.some((c) => c.kind === 'material')).toBe(true);
    expect(doubleSwItem!.components.some((c) => c.kind === 'labor')).toBe(true);

    expect(extraSwItem).toBeDefined();
    expect(extraSwItem!.name).toContain('Mando / interruptor o pulsador adicional');
    expect(extraSwItem!.name).toContain('Gama Alta');
    expect(extraSwItem!.quantity).toBe(1);
    expect(extraSwItem!.components.some((c) => c.kind === 'material')).toBe(true);
    expect(extraSwItem!.components.some((c) => c.kind === 'labor')).toBe(true);
  });
});

describe('Admin: tarifas de mano de obra por defecto', () => {
  it('contiene las 4 categorías profesionales estándar', () => {
    expect(DEFAULT_LABOR_RATES).toHaveLength(4);
    const roles = DEFAULT_LABOR_RATES.map((r) => r.role);
    expect(roles).toContain('Oficial 1ª Electricista');
    expect(roles).toContain('Oficial 1ª Fontanero');
    expect(roles).toContain('Oficial 1ª Frigorista / Climatización');
    expect(roles).toContain('Ayudante / Peón');
  });

  it('calcula coste neto con PVP y descuento usando Decimal.js', () => {
    const pvp = 100;
    const discount = 35;
    const netCost = new Decimal(pvp)
      .times(new Decimal(1).minus(new Decimal(discount).div(100)))
      .toDecimalPlaces(2)
      .toNumber();
    expect(netCost).toBe(65);

    // Edge: 0% discount
    const net0 = new Decimal(50)
      .times(new Decimal(1).minus(new Decimal(0).div(100)))
      .toDecimalPlaces(2)
      .toNumber();
    expect(net0).toBe(50);

    // Edge: 100% discount
    const net100 = new Decimal(50)
      .times(new Decimal(1).minus(new Decimal(100).div(100)))
      .toDecimalPlaces(2)
      .toNumber();
    expect(net100).toBe(0);
  });
});

describe('Estimación geométrica de metros de cable y tubo', () => {
  it('estimateCableMeters calcula correctamente para habitación 4×3×2.5 con 8 puntos', () => {
    const result = estimateCableMeters({
      lengthM: 4,
      widthM: 3,
      heightM: 2.5,
      totalPoints: 8,
    });
    // perimeter = 2*(4+3) = 14
    // verticalRuns = 8 * 2.5 * 0.7 = 14
    // slack = 8 * 0.5 = 4
    // total = ceil(14 + 14 + 4) = 32
    expect(result).toBe(32);
  });

  it('estimatePipeMeters calcula correctamente para baño 2.5×2×2.5 con 3 tomas', () => {
    const result = estimatePipeMeters({
      lengthM: 2.5,
      widthM: 2,
      heightM: 2.5,
      waterPoints: 3,
    });
    // halfPerimeter = 2.5 + 2 = 4.5
    // verticalRuns = 3 * 2.5 * 0.5 = 3.75
    // slack = 3 * 0.3 = 0.9
    // total = ceil(4.5 + 3.75 + 0.9) = ceil(9.15) = 10
    expect(result).toBe(10);
  });

  it('devuelve 0 si las dimensiones son 0', () => {
    expect(estimateCableMeters({ lengthM: 0, widthM: 3, heightM: 2.5, totalPoints: 5 })).toBe(0);
    expect(estimatePipeMeters({ lengthM: 4, widthM: 0, heightM: 2.5, waterPoints: 3 })).toBe(0);
  });
});
