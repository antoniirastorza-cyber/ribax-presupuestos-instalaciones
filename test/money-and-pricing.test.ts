import { describe, it, expect } from 'vitest';
import {
  toDecimal,
  roundMoney,
  sumMoney,
  multiplyMoney,
  formatCurrency,
  percentageOf,
} from '../src/lib/math/money';
import {
  calculateDirectCost,
  calculatePricingLadder,
  calculateLineItemTotals,
} from '../src/lib/math/pricing-ladder';
import type { BreakdownComponent } from '../src/types/domain';

describe('Aritmética Financiera Exacta (money.ts)', () => {
  it('evita la deriva de coma flotante de JS (0.1 + 0.2 = 0.3)', () => {
    const nativeJsSum = 0.1 + 0.2; // 0.30000000000000004
    expect(nativeJsSum).not.toBe(0.3);

    const safeSum = sumMoney(0.1, 0.2);
    expect(safeSum).toBe(0.3);
  });

  it('redondea con precisión bancaria / contable a céntimos exactos', () => {
    expect(roundMoney(10.555)).toBe(10.56);
    expect(roundMoney(10.554)).toBe(10.55);
    expect(roundMoney(10.5)).toBe(10.5);
    expect(roundMoney(0.004)).toBe(0);
    expect(roundMoney(0.005)).toBe(0.01);
  });

  it('multiplica cantidades con factores decimales sin desvíos', () => {
    // 33.33 euros * 3 unidades = 99.99
    expect(multiplyMoney(33.33, 3)).toBe(99.99);
    // 12.345 euros * 1.05 (merma 5%)
    expect(multiplyMoney(12.345, 1.05)).toBe(12.96);
  });

  it('calcula porcentajes exactos', () => {
    // 21% de 1000 euros = 210
    expect(percentageOf(1000, 21)).toBe(210);
    // 13% de 550 euros = 71.5
    expect(percentageOf(550, 13)).toBe(71.5);
  });

  it('formatea en euros estándar español es-ES', () => {
    const formatted = formatCurrency(1234.5);
    expect(formatted).toContain('1.234,50');
    expect(formatted).toContain('€');
  });
});

describe('Escalera de Precios de Edificación en España (pricing-ladder.ts)', () => {
  it('calcula el coste directo con descuento de proveedor y merma', () => {
    // Material PVP 100 €, 20% descuento, 5% merma (km = 1.05)
    // Coste neto = 100 * (1 - 0.20) * 1.05 = 80 * 1.05 = 84.00 €
    const cd = calculateDirectCost({
      tariffPrice: 100,
      supplierDiscount: 20,
      wasteRatio: 1.05,
    });
    expect(cd).toBe(84);
  });

  it('calcula los descompuestos de una partida (Material + Mano de Obra + Medios)', () => {
    const components: BreakdownComponent[] = [
      {
        id: '1',
        resourceId: 'm1',
        resourceName: 'Cable 2.5 mm²',
        kind: 'material',
        unit: 'm',
        yieldQuantity: 15,
        unitCost: 0.8, // 15 * 0.8 = 12.00 €
        totalCost: 12.0,
      },
      {
        id: '2',
        resourceId: 'mo1',
        resourceName: 'Oficial 1ª Electricista',
        kind: 'labor',
        unit: 'h',
        yieldQuantity: 0.5,
        unitCost: 26.0, // 0.5 * 26 = 13.00 €
        totalCost: 13.0,
      },
    ];

    const totals = calculateLineItemTotals(components, 10, {
      indirectCostPercentage: 5,
      overheadPercentage: 13,
      industrialProfitPercentage: 6,
    });

    // Coste unitario = 12 + 13 = 25.00 €
    expect(totals.unitCost).toBe(25);
    // Total coste para 10 unidades = 250.00 €
    expect(totals.totalCost).toBe(250);

    // Con CI 5%, GG 13%, BI 6%:
    // Base unitaria con CI = 25 * 1.05 = 26.25 €
    // PVU = 26.25 * (1 + 0.13 + 0.06) = 26.25 * 1.19 = 31.2375 -> 31.24 €
    expect(totals.unitPrice).toBe(31.24);
    expect(totals.totalPrice).toBe(312.4);
  });

  it('construye la escalera financiera global con desglose legal', () => {
    // Supongamos un presupuesto con:
    // Coste Directo Total = 10.000 € (de los cuales 3.000 € son materiales)
    // CI = 5% (500 €)
    // Subtotal Ejecución Material = 10.500 €
    // GG = 13% sobre 10.500 = 1.365 €
    // BI = 6% sobre 10.500 = 630 €
    // Base Imponible = 10.500 + 1.365 + 630 = 12.495 €
    // IVA 21% = 2.623,95 €
    // Total con IVA = 15.118,95 €
    const ladder = calculatePricingLadder({
      directCostTotal: 10000,
      materialCostTotal: 3000,
      indirectCostPercentage: 5,
      overheadPercentage: 13,
      industrialProfitPercentage: 6,
      vatType: 'general_21',
    });

    expect(ladder.directCost).toBe(10000);
    expect(ladder.indirectCostAmount).toBe(500);
    expect(ladder.overheadAmount).toBe(1365);
    expect(ladder.industrialProfitAmount).toBe(630);
    expect(ladder.netTaxBase).toBe(12495);
    expect(ladder.vatAmount).toBe(2623.95);
    expect(ladder.totalWithTax).toBe(15118.95);
  });
});
