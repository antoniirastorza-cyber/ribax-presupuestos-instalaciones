import { describe, it, expect } from 'vitest';
import {
  calculateRebtCableSection,
  REBT_COMMERCIAL_SECTIONS,
} from '../src/data/normativa/rebt-calc';
import {
  calculateCtePlumbingFlow,
  CTE_APPARATUS_FLOW_RATES,
} from '../src/data/normativa/cte-hs4-calc';

describe('Cálculo Determinista REBT (ITC-BT-19): Secciones y Caída de Tensión', () => {
  it('calcula la sección para circuito monofásico (230V, factor 2)', () => {
    // Línea de fuerza (lavadora/termo): 3000W, 230V, cos phi = 1, longitud = 25m
    // Caída máxima permitida = 3% (6.9V)
    // Conductor H07Z1-K (temperatura 90 °C, gamma = 44)
    const result = calculateRebtCableSection({
      systemType: 'monofasica',
      voltage: 230,
      powerWatts: 3000,
      lengthMeters: 25,
      powerFactor: 1.0,
      insulation: 'XLPE_90C', // gamma = 44
      maxVoltageDropPercent: 3,
    });

    // Intensidad: 3000 / 230 = 13.04 A
    expect(result.currentAmperes).toBeCloseTo(13.04, 1);
    expect(result.recommendedSection).toBeGreaterThanOrEqual(2.5);
    expect(result.voltageDropPercent).toBeLessThanOrEqual(3.0);
    expect(['ok', 'section_increased_for_voltage_drop']).toContain(result.complianceStatus);
  });

  it('calcula la sección para circuito trifásico (400V, factor 1)', () => {
    // Línea trifásica para climatización industrial / bomba de calor: 15.000W, 400V, cos phi = 0.85, longitud = 40m
    // Caída máxima permitida = 5%
    const result = calculateRebtCableSection({
      systemType: 'trifasica',
      voltage: 400,
      powerWatts: 15000,
      lengthMeters: 40,
      powerFactor: 0.85,
      insulation: 'PVC_70C', // gamma = 48
      maxVoltageDropPercent: 5,
    });

    // Intensidad: 15000 / (sqrt(3) * 400 * 0.85) = 25.47 A
    expect(result.currentAmperes).toBeCloseTo(25.47, 1);
    expect(result.recommendedSection).toBeGreaterThanOrEqual(6.0);
    expect(result.voltageDropPercent).toBeLessThanOrEqual(5.0);
  });

  it('aumenta de sección automáticamente si la distancia provoca caída excesiva', () => {
    // Pequeña potencia (1000W alumbrado) a gran distancia (80 metros)
    // Con 1.5mm² superaría el 3% de caída, por lo que debe prescribir 2.5mm² o 4mm²
    const resultLong = calculateRebtCableSection({
      systemType: 'monofasica',
      voltage: 230,
      powerWatts: 1000,
      lengthMeters: 80,
      powerFactor: 1.0,
      insulation: 'XLPE_90C',
      maxVoltageDropPercent: 3,
    });

    expect(resultLong.recommendedSection).toBeGreaterThanOrEqual(2.5);
    expect(resultLong.voltageDropPercent).toBeLessThanOrEqual(3.0);
  });

  it('verifica las secciones comerciales estándar normalizadas en España', () => {
    expect(REBT_COMMERCIAL_SECTIONS).toEqual([1.5, 2.5, 4, 6, 10, 16, 25, 35, 50]);
  });
});

describe('Cálculo Determinista CTE DB-HS 4: Caudal Simultáneo y Diámetro de Tubería', () => {
  it('calcula el caudal instalado sumando los aparatos según Tabla 2.1 CTE', () => {
    // Baño completo: 1 Lavabo (0.05), 1 Inodoro (0.10), 1 Ducha (0.20), 1 Bidé (0.06)
    // Total instalado = 0.41 l/s
    const apparatus = [
      { type: 'lavabo', count: 1 },
      { type: 'inodoro', count: 1 },
      { type: 'ducha', count: 1 },
      { type: 'bide', count: 1 },
    ];

    const result = calculateCtePlumbingFlow({ apparatus, pipeMaterial: 'multicapa' });

    expect(result.installedFlowLitersPerSec).toBeCloseTo(0.41, 2);
    expect(result.apparatusCount).toBe(4);
  });

  it('aplica el coeficiente de simultaneidad Ksim = 1 / sqrt(n - 1)', () => {
    // 5 aparatos: Ksim = 1 / sqrt(4) = 0.5
    const apparatus = [
      { type: 'lavabo', count: 2 },
      { type: 'inodoro', count: 1 },
      { type: 'ducha', count: 1 },
      { type: 'fregadero', count: 1 },
    ];

    const result = calculateCtePlumbingFlow({ apparatus, pipeMaterial: 'multicapa' });

    expect(result.simultaneityFactor).toBeCloseTo(0.5, 2);
    expect(result.designFlowLitersPerSec).toBeLessThan(result.installedFlowLitersPerSec);
    expect(result.recommendedInnerDiameterMm).toBeGreaterThanOrEqual(12);
  });

  it('recomienda diámetro comercial interior según velocidad de diseño', () => {
    // Vivienda completa: 10 aparatos
    const apparatus = [
      { type: 'fregadero', count: 2 },
      { type: 'lavavajillas', count: 1 },
      { type: 'lavadora', count: 1 },
      { type: 'inodoro', count: 2 },
      { type: 'lavabo', count: 2 },
      { type: 'ducha', count: 2 },
    ];

    const result = calculateCtePlumbingFlow({ apparatus, pipeMaterial: 'multicapa' });

    expect(result.recommendedCommercialSize).toBeDefined();
    expect(result.estimatedVelocityMPerSec).toBeLessThanOrEqual(2.5); // Límite CTE termoplásticos
  });
});
