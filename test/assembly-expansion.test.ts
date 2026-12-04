import { describe, it, expect } from 'vitest';
import {
  evaluateSafeExpression,
  expandParametricAssembly,
  BUILTIN_ASSEMBLIES,
} from '../src/lib/math/assembly-expansion';
import type { ParametricAssembly } from '../src/types/domain';

describe('Evaluador Matemático Seguro (sin eval ni new Function)', () => {
  it('evalúa operaciones aritméticas básicas y precedencia de operadores', () => {
    expect(evaluateSafeExpression('2 + 3 * 4', {})).toBe(14);
    expect(evaluateSafeExpression('(2 + 3) * 4', {})).toBe(20);
    expect(evaluateSafeExpression('10 - 4 / 2', {})).toBe(8);
  });

  it('resuelve variables pasadas en el contexto', () => {
    const scope = { length: 15, points: 3 };
    expect(evaluateSafeExpression('length * 1.05 + 2', scope)).toBe(17.75);
    expect(evaluateSafeExpression('points * 2 + 1', scope)).toBe(7);
  });

  it('rechaza de forma segura código malicioso o identificadores desconocidos', () => {
    expect(() => evaluateSafeExpression('alert("hack")', {})).toThrow();
    expect(() => evaluateSafeExpression('process.exit()', {})).toThrow();
    expect(() => evaluateSafeExpression('foo + 1', {})).toThrow(/Variable no definida/);
  });
});

describe('Motor de Expansión de Kits Paramétricos (assembly-expansion.ts)', () => {
  const kitPuntoLuz: ParametricAssembly = {
    id: 'kit-punto-luz',
    code: 'ELEC-KIT-01',
    name: 'Punto de luz conmutado',
    description: 'Instalación completa de punto de luz con 2 conmutadores',
    discipline: 'electricidad',
    parameters: [
      { key: 'metrosTirada', label: 'Metros de tirada', defaultValue: 10, unit: 'm' },
      { key: 'conmutadores', label: 'Nº Conmutadores', defaultValue: 2, unit: 'ud' },
    ],
    components: [
      {
        id: 'c1',
        resource: {
          id: 'res-cable-15',
          code: 'MAT-ELEC-01',
          name: 'Cable H07Z1-K 1.5mm²',
          unit: 'm',
          discipline: 'electricidad',
          kind: 'material',
          costPrice: 0.45,
          supplierDiscount: 10,
          wasteRatio: 1.05,
        },
        // Se necesitan 3 conductores (fase/neutro/vuelta) por cada metro de tirada
        quantityFormula: 'metrosTirada * 3',
      },
      {
        id: 'c2',
        resource: {
          id: 'res-tubo-20',
          code: 'MAT-ELEC-02',
          name: 'Tubo corrugado libre de halógenos M20',
          unit: 'm',
          discipline: 'electricidad',
          kind: 'material',
          costPrice: 0.60,
          supplierDiscount: 15,
          wasteRatio: 1.05,
        },
        quantityFormula: 'metrosTirada * 1.05',
      },
      {
        id: 'c3',
        resource: {
          id: 'res-oficial-1',
          code: 'MO-ELEC-01',
          name: 'Oficial 1ª Electricista',
          unit: 'h',
          discipline: 'electricidad',
          kind: 'labor',
          costPrice: 28.0,
          categoryRole: 'oficial_1',
          hourlyRate: 28.0,
        },
        // 0.5h fijas + 0.05h por cada metro de tirada
        quantityFormula: '0.5 + metrosTirada * 0.05',
      },
    ],
  };

  it('expande un kit con parámetros por defecto', () => {
    const expanded = expandParametricAssembly(kitPuntoLuz);

    expect(expanded.components.length).toBe(3);
    // metrosTirada=10 -> cable = 10 * 3 = 30 m
    const cable = expanded.components.find((c) => c.resourceName.includes('Cable'));
    expect(cable?.yieldQuantity).toBe(30);

    // tubo = 10 * 1.05 = 10.5 m
    const tubo = expanded.components.find((c) => c.resourceName.includes('Tubo'));
    expect(tubo?.yieldQuantity).toBe(10.5);

    // mano de obra = 0.5 + 10 * 0.05 = 1.0 h
    const mo = expanded.components.find((c) => c.resourceName.includes('Oficial'));
    expect(mo?.yieldQuantity).toBe(1.0);
  });

  it('recalcula automáticamente al cambiar parámetros (ej. 20 metros de tirada)', () => {
    const expanded = expandParametricAssembly(kitPuntoLuz, { metrosTirada: 20 });

    const cable = expanded.components.find((c) => c.resourceName.includes('Cable'));
    expect(cable?.yieldQuantity).toBe(60); // 20 * 3

    const mo = expanded.components.find((c) => c.resourceName.includes('Oficial'));
    expect(mo?.yieldQuantity).toBe(1.5); // 0.5 + 20 * 0.05

    expect(expanded.totalUnitCost).toBeGreaterThan(0);
  });

  it('dispone de kits predefinidos esenciales para Electricidad, Fontanería y Clima', () => {
    expect(BUILTIN_ASSEMBLIES.length).toBeGreaterThanOrEqual(3);
    const disciplines = BUILTIN_ASSEMBLIES.map((k) => k.discipline);
    expect(disciplines).toContain('electricidad');
    expect(disciplines).toContain('fontaneria');
    expect(disciplines).toContain('climatizacion');
  });
});
