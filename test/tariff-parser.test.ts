import { describe, it, expect } from 'vitest';
import {
  parseSpanishNumber,
  parseCsvTariff,
  detectColumnMapping,
  generateTariffCsvTemplate,
} from '../src/lib/import/tariff-parser';

describe('Parser Seguro de Tarifas Españolas (tariff-parser.ts)', () => {
  describe('parseSpanishNumber', () => {
    it('convierte importes con formato español de coma y separador de miles', () => {
      expect(parseSpanishNumber('1.250,50 €')).toBe(1250.5);
      expect(parseSpanishNumber('12,50')).toBe(12.5);
      expect(parseSpanishNumber(' 45,99 € ')).toBe(45.99);
      expect(parseSpanishNumber('0,85')).toBe(0.85);
    });

    it('convierte porcentajes con símbolo %', () => {
      expect(parseSpanishNumber('25%')).toBe(25);
      expect(parseSpanishNumber('15,5 %')).toBe(15.5);
    });

    it('soporta números estándar con punto decimal', () => {
      expect(parseSpanishNumber('1250.50')).toBe(1250.5);
      expect(parseSpanishNumber(42.5)).toBe(42.5);
    });

    it('sanea valores vacíos o inválidos devolviendo 0', () => {
      expect(parseSpanishNumber('')).toBe(0);
      expect(parseSpanishNumber('-')).toBe(0);
      expect(parseSpanishNumber(null as unknown as string)).toBe(0);
    });
  });

  describe('detectColumnMapping', () => {
    it('detecta automáticamente las columnas habituales de distribuidores (Rexel/Escoda)', () => {
      const headers = ['Ref Proveedor', 'Descripción Artículo', 'Fabricante', 'PVP Tarifa', 'Dto %', 'Ud'];
      const mapping = detectColumnMapping(headers);

      expect(mapping.referenceCol).toBe('Ref Proveedor');
      expect(mapping.descriptionCol).toBe('Descripción Artículo');
      expect(mapping.brandCol).toBe('Fabricante');
      expect(mapping.costPriceCol).toBe('PVP Tarifa');
      expect(mapping.discountCol).toBe('Dto %');
      expect(mapping.unitCol).toBe('Ud');
    });
  });

  describe('parseCsvTariff', () => {
    it('parsea CSV delimitado por punto y coma (;) con importes españoles', () => {
      const csv = `Referencia;Descripcion;Marca;PVP;Descuento;Unidad
TUB-20;Tubo corrugado M20;Aiscan;0,65 €;15%;m
CAB-15;Cable H07Z1-K 1,5mm²;Top Cable;1.250,00 €;20%;bobina`;

      const result = parseCsvTariff(csv);

      expect(result.items.length).toBe(2);

      const item1 = result.items[0];
      expect(item1.code).toBe('TUB-20');
      expect(item1.name).toBe('Tubo corrugado M20');
      expect(item1.brand).toBe('Aiscan');
      expect(item1.costPrice).toBe(0.65);
      expect(item1.supplierDiscount).toBe(15);
      // Coste neto = 0.65 * (1 - 0.15) = 0.5525 -> 0.55 €
      expect(item1.netCost).toBe(0.55);
      expect(item1.unit).toBe('m');

      const item2 = result.items[1];
      expect(item2.costPrice).toBe(1250.0);
      expect(item2.supplierDiscount).toBe(20);
      // Coste neto = 1250 * 0.80 = 1000.00 €
      expect(item2.netCost).toBe(1000.0);
    });

    it('ignora filas incompletas o sin descripción ni precio', () => {
      const csv = `Referencia;Descripcion;PVP
REF-01;Material válido;10,00
;;
REF-02;;15,00
;Sin referencia ni pvp;`;

      const result = parseCsvTariff(csv);
      // Solo REF-01 es válida
      expect(result.items.length).toBe(1);
      expect(result.items[0].code).toBe('REF-01');
    });

    it('genera la plantilla CSV limpia oficial', () => {
      const template = generateTariffCsvTemplate();
      expect(template).toContain('Referencia;Descripcion;Marca;PVP;Descuento;Unidad');
    });
  });
});
