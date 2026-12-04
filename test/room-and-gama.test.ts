import { describe, it, expect } from 'vitest';
import { calculateHvacCapacity, generateRoomLineItems } from '../src/lib/configurator/room-generator';

describe('HVAC Capacity Calculation & Sizing (RITE standard)', () => {
  it('calculates volume and capacity correctly for standard room height 2.5m', () => {
    // 20 m2, 2.5 m -> 50 m3
    // Standard rule: 100 fg/h per m2 => 2000 fg/h
    // kW: 2000 * 1.163 / 1000 = 2.326 kW -> 2.33 kW
    const est = calculateHvacCapacity(20, 2.5);
    expect(est.areaM2).toBe(20);
    expect(est.heightM).toBe(2.5);
    expect(est.volumeM3).toBe(50);
    expect(est.estimatedFrigorias).toBe(2000);
    expect(est.estimatedKw).toBe(2.33);
  });

  it('calculates volume and capacity correctly for higher ceilings (3.0m)', () => {
    // 30 m2, 3.0 m -> 90 m3
    // For h > 2.5: volume * 40 => 90 * 40 = 3600 fg/h
    // kW: 3600 * 1.163 / 1000 = 4.1868 kW -> 4.19 kW
    const est = calculateHvacCapacity(30, 3.0);
    expect(est.areaM2).toBe(30);
    expect(est.heightM).toBe(3.0);
    expect(est.volumeM3).toBe(90);
    expect(est.estimatedFrigorias).toBe(3600);
    expect(est.estimatedKw).toBe(4.19);
  });

  it('handles zero or missing dimensions gracefully', () => {
    const est = calculateHvacCapacity(0, 0);
    expect(est.volumeM3).toBe(0);
    expect(est.estimatedFrigorias).toBe(0);
    expect(est.estimatedKw).toBe(0);
  });
});

describe('Mechanism Gama Pricing & Line Items Generation', () => {
  it('applies strictly higher material unit costs for media and alta gamas compared to baja', () => {
    const configBaja = {
      zoneName: 'Dormitorio 1',
      isWetZone: false,
      discipline: 'electricidad' as const,
      electrical: {
        simpleSockets: 4,
        simpleSocketsIp44: false,
        doubleSockets: 2,
        doubleSocketsIp44: false,
        lightPoints: 2,
        switchesPerLightPoint: 1,
        metersCableRun: 25,
        mechanismGama: 'baja' as const,
      },
    };

    const configMedia = {
      ...configBaja,
      electrical: {
        ...configBaja.electrical,
        mechanismGama: 'media' as const,
      },
    };

    const configAlta = {
      ...configBaja,
      electrical: {
        ...configBaja.electrical,
        mechanismGama: 'alta' as const,
      },
    };

    const itemsBaja = generateRoomLineItems(configBaja);
    const itemsMedia = generateRoomLineItems(configMedia);
    const itemsAlta = generateRoomLineItems(configAlta);

    // Find socket items
    const socketBaja = itemsBaja.find((i) => i.name.includes('corriente simple'));
    const socketMedia = itemsMedia.find((i) => i.name.includes('corriente simple'));
    const socketAlta = itemsAlta.find((i) => i.name.includes('corriente simple'));

    expect(socketBaja).toBeDefined();
    expect(socketMedia).toBeDefined();
    expect(socketAlta).toBeDefined();

    // Verify cost ladder: baja < media < alta
    expect(socketBaja!.unitCost).toBeLessThan(socketMedia!.unitCost);
    expect(socketMedia!.unitCost).toBeLessThan(socketAlta!.unitCost);

    // Verify double socket cost ladder
    const doubleBaja = itemsBaja.find((i) => i.name.includes('corriente doble'));
    const doubleMedia = itemsMedia.find((i) => i.name.includes('corriente doble'));
    const doubleAlta = itemsAlta.find((i) => i.name.includes('corriente doble'));

    expect(doubleBaja).toBeDefined();
    expect(doubleMedia).toBeDefined();
    expect(doubleAlta).toBeDefined();
    expect(doubleBaja!.unitCost).toBeLessThan(doubleMedia!.unitCost);
    expect(doubleMedia!.unitCost).toBeLessThan(doubleAlta!.unitCost);

    // Total direct cost of the room increases with gama
    const totalBaja = itemsBaja.reduce((sum, i) => sum + i.totalCost, 0);
    const totalMedia = itemsMedia.reduce((sum, i) => sum + i.totalCost, 0);
    const totalAlta = itemsAlta.reduce((sum, i) => sum + i.totalCost, 0);

    expect(totalBaja).toBeLessThan(totalMedia);
    expect(totalMedia).toBeLessThan(totalAlta);
  });

  it('generates plumbing equipment items according to waterHeaterType', () => {
    const configTermo = {
      zoneName: 'Baño Principal',
      isWetZone: true,
      discipline: 'fontaneria' as const,
      plumbing: {
        metersPipeRun: 12,
        waterPointsColdHot: 3,
        drainPoints: 3,
        stopValves: 2,
        waterHeaterType: 'termo_electrico' as const,
      },
    };

    const itemsTermo = generateRoomLineItems(configTermo);
    const termoItem = itemsTermo.find((i) => i.name.toLowerCase().includes('termo'));
    expect(termoItem).toBeDefined();
    expect(termoItem?.unitCost).toBeGreaterThan(0);

    const configAero = {
      ...configTermo,
      plumbing: {
        ...configTermo.plumbing,
        waterHeaterType: 'aerotermia_acs' as const,
      },
    };
    const itemsAero = generateRoomLineItems(configAero);
    const aeroItem = itemsAero.find((i) => i.name.toLowerCase().includes('aerotermia'));
    expect(aeroItem).toBeDefined();
    expect(aeroItem?.unitCost).toBeGreaterThan(termoItem!.unitCost);
  });

  it('generates HVAC equipment items according to hvacEquipmentType and dimensioning', () => {
    const configHvac = {
      zoneName: 'Salón Comedor',
      isWetZone: false,
      discipline: 'climatizacion' as const,
      hvac: {
        splitUnits: 1,
        metersRefrigerantLine: 15,
        grillesCount: 2,
        areaM2: 25,
        heightM: 2.5,
        hvacEquipmentType: 'conductos' as const,
      },
    };

    const itemsHvac = generateRoomLineItems(configHvac);
    const conductoItem = itemsHvac.find((i) => i.name.toLowerCase().includes('conductos'));
    expect(conductoItem).toBeDefined();
    expect(conductoItem?.description).toContain('2500 fg/h');
    expect(conductoItem?.roomDimensions?.areaM2).toBe(25);
    expect(conductoItem?.roomDimensions?.estimatedFrigorias).toBe(2500);
  });
});
