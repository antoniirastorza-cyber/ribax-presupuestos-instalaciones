import { describe, it, expect } from 'vitest';
import { checkAeatReducedVatEligibility } from '../src/lib/math/aeat-iva';

describe('Regla AEAT del IVA reducido (10% en reformas de vivienda)', () => {
  it('es válido cuando los materiales no superan el 40% de la Base Imponible', () => {
    // Base imponible: 10.000 €, materiales aportados: 3.500 € (35%) -> Válido
    const result = checkAeatReducedVatEligibility({
      netTaxBase: 10000,
      materialCost: 3500,
      clientSuppliedMaterials: false,
    });

    expect(result.isValid).toBe(true);
    expect(result.materialRatioPercentage).toBe(35);
    expect(result.maxAllowedMaterialCost).toBe(4000);
    expect(result.excessAmount).toBe(0);
    expect(result.status).toBe('valid');
  });

  it('comprueba casos límite exactos (39.99% válido, 40.00% válido, 40.01% alerta)', () => {
    // Base: 10.000 € -> Límite 40% = 4.000 €

    // 39.99%: 3.999 € -> Válido
    const result3999 = checkAeatReducedVatEligibility({
      netTaxBase: 10000,
      materialCost: 3999,
      clientSuppliedMaterials: false,
    });
    expect(result3999.isValid).toBe(true);
    expect(result3999.status).toBe('valid');

    // 40.00%: 4.000 € -> Válido (exacto en el límite)
    const result4000 = checkAeatReducedVatEligibility({
      netTaxBase: 10000,
      materialCost: 4000,
      clientSuppliedMaterials: false,
    });
    expect(result4000.isValid).toBe(true);
    expect(result4000.status).toBe('valid');
    expect(result4000.materialRatioPercentage).toBe(40);
    expect(result4000.excessAmount).toBe(0);

    // 40.01%: 4.001 € -> Supera límite
    const result4001 = checkAeatReducedVatEligibility({
      netTaxBase: 10000,
      materialCost: 4001,
      clientSuppliedMaterials: false,
    });
    expect(result4001.isValid).toBe(false);
    expect(result4001.status).toBe('exceeded_40_percent');
    expect(result4001.materialRatioPercentage).toBe(40.01);
    expect(result4001.excessAmount).toBe(1);
    expect(result4001.warningMessage).toContain('supera el 40%');
  });

  it('permite aplicar 10% si los materiales son aportados por el cliente (coste empresa = 0)', () => {
    // Obra con materiales caros (6.000 € sobre 10.000 € = 60%),
    // pero el cliente compra los materiales directamente (la empresa solo factura mano de obra)
    const result = checkAeatReducedVatEligibility({
      netTaxBase: 10000,
      materialCost: 6000,
      clientSuppliedMaterials: true,
    });

    expect(result.isValid).toBe(true);
    expect(result.materialRatioPercentage).toBe(0);
    expect(result.status).toBe('client_supplied_materials');
    expect(result.warningMessage).toBeNull();
  });

  it('maneja presupuestos vacíos o con base 0 sin fallar por división entre cero', () => {
    const resultZero = checkAeatReducedVatEligibility({
      netTaxBase: 0,
      materialCost: 0,
      clientSuppliedMaterials: false,
    });

    expect(resultZero.isValid).toBe(true);
    expect(resultZero.materialRatioPercentage).toBe(0);
    expect(resultZero.maxAllowedMaterialCost).toBe(0);
    expect(resultZero.excessAmount).toBe(0);
  });
});
