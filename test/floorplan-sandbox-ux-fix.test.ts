import { describe, it, expect } from 'vitest';
import {
  SNAP_SCALE_OPTIONS,
  commitNumericInput,
  getAdaptiveGridStepCm,
  parseLiveNumericInput,
  snapPoint,
  snapValue,
} from '../src/features/floorplan-sandbox/lib/geometry';

describe('FIX 2.3.1 — Entrada numérica sin saltos prematuros y escalas de Imán ampliadas', () => {
  describe('Escalas de Imán (SnapSizeCm: 0, 1, 5, 10, 25, 50, 100 cm)', () => {
    it('expone las 7 opciones de escala desde Libre hasta 100 cm (1 m)', () => {
      expect(SNAP_SCALE_OPTIONS.map((o) => o.value)).toEqual([0, 1, 5, 10, 25, 50, 100]);
    });

    it('ajusta coordenadas correctamente a 1 cm, 25 cm, 50 cm y 100 cm', () => {
      expect(snapValue(134.4, 0)).toBe(134.4);
      expect(snapValue(134.4, 1)).toBe(134);
      expect(snapPoint({ x: 113, y: 238 }, 25)).toEqual({ x: 125, y: 250 });
      expect(snapPoint({ x: 124, y: 276 }, 50)).toEqual({ x: 100, y: 300 });
      expect(snapPoint({ x: 149, y: 251 }, 100)).toEqual({ x: 100, y: 300 });
    });

    it('adapta el paso de la rejilla visual para escalas grandes y naves', () => {
      expect(getAdaptiveGridStepCm(10, 1100)).toEqual({ minorCm: 50, majorCm: 100 });
      expect(getAdaptiveGridStepCm(25, 1100)).toEqual({ minorCm: 25, majorCm: 100 });
      expect(getAdaptiveGridStepCm(50, 1100)).toEqual({ minorCm: 50, majorCm: 200 });
      expect(getAdaptiveGridStepCm(100, 1100)).toEqual({ minorCm: 100, majorCm: 500 });
      expect(getAdaptiveGridStepCm(10, 4500)).toEqual({ minorCm: 100, majorCm: 500 });
    });
  });

  describe('Edición numérica fluida sin clamping prematuro (50 / 500 / 5000)', () => {
    it('no fuerza min=50 mientras el usuario escribe dígitos intermedios como "3" o "35"', () => {
      expect(parseLiveNumericInput('', { min: 50, max: 10000 })).toBeNull();
      expect(parseLiveNumericInput('3', { min: 50, max: 10000 })).toBeNull();
      expect(parseLiveNumericInput('35', { min: 50, max: 10000 })).toBeNull();
      expect(parseLiveNumericInput('350,', { min: 50, max: 10000 })).toBeNull();
      expect(parseLiveNumericInput('350', { min: 50, max: 10000 })).toBe(350);
      expect(parseLiveNumericInput('1250', { min: 50, max: 10000 })).toBe(1250);
      expect(parseLiveNumericInput('1250,5', { min: 50, max: 10000 })).toBe(1250.5);
    });

    it('aplica min/max únicamente al confirmar (onBlur / Enter / submit)', () => {
      expect(commitNumericInput('', { min: 50, max: 10000 })).toBe(50);
      expect(commitNumericInput('12', { min: 50, max: 10000 })).toBe(50);
      expect(commitNumericInput('350', { min: 50, max: 10000 })).toBe(350);
      expect(commitNumericInput('1250', { min: 50, max: 10000 })).toBe(1250);
      expect(commitNumericInput('25000', { min: 50, max: 10000 })).toBe(10000);
      expect(commitNumericInput('-250', { min: -5000, max: 5000 })).toBe(-250);
    });
  });
});
