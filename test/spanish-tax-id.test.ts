import { describe, it, expect } from 'vitest';
import { validateSpanishTaxId } from '../src/lib/validation/spanish-tax-id';

describe('Validador de NIF/CIF/NIE Español (spanish-tax-id.ts)', () => {
  it('valida NIFs válidos de personas físicas', () => {
    // Casos reales con letra de control correcta
    const res1 = validateSpanishTaxId('12345678Z');
    expect(res1.isValid).toBe(true);
    expect(res1.type).toBe('NIF');
    expect(res1.formatted).toBe('12345678Z');

    // Con espacios o guiones intermedios y minúsculas
    const res2 = validateSpanishTaxId(' 12345678-z ');
    expect(res2.isValid).toBe(true);
    expect(res2.type).toBe('NIF');
    expect(res2.formatted).toBe('12345678Z');
  });

  it('detecta NIFs con letra de control errónea', () => {
    // 12345678 corresponde a Z, si ponemos A debe fallar
    const res = validateSpanishTaxId('12345678A');
    expect(res.isValid).toBe(false);
    expect(res.errorMessage).toContain('Letra de control de NIF incorrecta');
  });

  it('valida NIEs válidos de residentes extranjeros (X, Y, Z)', () => {
    // NIE X1234567L -> X=0 -> 01234567 % 23 = 11 -> L
    const resX = validateSpanishTaxId('X1234567L');
    expect(resX.isValid).toBe(true);
    expect(resX.type).toBe('NIE');

    // NIE Y1234567X -> Y=1 -> 11234567 % 23 = 9 -> X
    const resY = validateSpanishTaxId('Y1234567X');
    expect(resY.isValid).toBe(true);
    expect(resY.type).toBe('NIE');
  });

  it('valida CIFs de sociedades y personas jurídicas', () => {
    // B12345674: B (Sociedad Limitada), dígitos 1234567, control 4
    const resCif = validateSpanishTaxId('B12345674');
    expect(resCif.isValid).toBe(true);
    expect(resCif.type).toBe('CIF');

    // CIF con control letra o número: A58818501
    const resCif2 = validateSpanishTaxId('A58818501');
    expect(resCif2.isValid).toBe(true);
    expect(resCif2.type).toBe('CIF');
  });

  it('rechaza CIFs con dígito de control incorrecto', () => {
    const resBad = validateSpanishTaxId('B12345679');
    expect(resBad.isValid).toBe(false);
    expect(resBad.errorMessage).toContain('Dígito de control de CIF incorrecto');
  });

  it('rechaza formatos vacíos o con longitudes inválidas', () => {
    expect(validateSpanishTaxId('').isValid).toBe(false);
    expect(validateSpanishTaxId('123').isValid).toBe(false);
    expect(validateSpanishTaxId('ABCDEFGHIJK').isValid).toBe(false);
  });
});
