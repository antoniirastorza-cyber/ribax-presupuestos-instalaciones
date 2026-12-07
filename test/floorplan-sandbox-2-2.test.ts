import { describe, it, expect } from 'vitest';
import type {
  FloorLevel,
  MepElement2D,
  Opening2D,
  Room2D,
} from '../src/features/floorplan-sandbox/types/floorplan';
import { createRectanglePolygon } from '../src/features/floorplan-sandbox/lib/geometry';
import {
  computeWetZoneVolumes,
  validateFloorplanNormative,
} from '../src/features/floorplan-sandbox/lib/normative-rules';
import { computeFloorplanRouting } from '../src/features/floorplan-sandbox/lib/routing-engine';

const baseFloor: FloorLevel = {
  id: 'floor-pb',
  name: 'Planta Baja',
  elevationOrder: 0,
  defaultCeilingHeightCm: 260,
  routingMode: 'ceiling',
};

describe('Fase 2.2 — Trazado Normativo 2D, ITC-BT-27 y Mediciones', () => {
  describe('Volúmenes de seguridad REBT ITC-BT-27 y alertas en baño', () => {
    const banoRoom: Room2D = {
      id: 'room-bano',
      name: 'Baño',
      floorId: 'floor-pb',
      roomType: 'bano',
      polygon: createRectanglePolygon(300, 240, { x: 0, y: 0 }),
      ceilingHeightCm: 250,
      wallThicknessCm: 10,
      color: '#06b6d4',
    };

    const shower: MepElement2D = {
      id: 'shower-1',
      floorId: 'floor-pb',
      roomId: 'room-bano',
      trade: 'fontaneria',
      type: 'bathtub_shower',
      mount: 'floor',
      heightFromFloorCm: 0,
      x: 70, // huella X: [0, 140]
      y: 40, // huella Y: [2.5, 77.5]
      lengthCm: 140,
      widthCm: 75,
      ip44: true,
    };

    it('detecta alerta crítica si un enchufe está dentro del Volumen 2 (< 60 cm) y valida al sacarlo fuera', () => {
      const volumes = computeWetZoneVolumes([shower]);
      expect(volumes).toHaveLength(1);
      expect(volumes[0].v1Rect).toEqual({ x: 0, y: 2.5, width: 140, height: 75 });
      expect(volumes[0].v2Rect).toEqual({ x: -60, y: -57.5, width: 260, height: 195 });

      const unsafeSocket: MepElement2D = {
        id: 'sock-unsafe',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        trade: 'electricidad',
        type: 'socket_1',
        mount: 'wall',
        wallIndex: 0,
        distanceFromCornerCm: 170,
        heightFromFloorCm: 110,
        x: 170, // 30 cm desde borde derecho de ducha (140) -> dentro de V2 (< 60 cm)
        y: 30,
        ip44: true,
      };

      const cgmp: MepElement2D = {
        id: 'cgmp-1',
        floorId: 'floor-pb',
        trade: 'electricidad',
        type: 'cgmp',
        mount: 'wall',
        heightFromFloorCm: 160,
        x: 290,
        y: 220,
      };
      const jbox: MepElement2D = {
        id: 'jb-1',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        heightFromFloorCm: 230,
        x: 290,
        y: 190,
        ip44: true,
      };

      const reportUnsafe = validateFloorplanNormative(
        baseFloor,
        [banoRoom],
        [],
        [shower, unsafeSocket, cgmp, jbox]
      );
      const crit = reportUnsafe.alerts.find(
        (a) => a.severity === 'critical' && a.elementId === unsafeSocket.id
      );
      expect(crit).toBeDefined();
      expect(crit!.normativeRef).toBe('REBT ITC-BT-27');

      // Mover enchufe a 230 cm (90 cm de distancia respecto a 140 -> fuera de V2)
      const safeSocket: MepElement2D = {
        ...unsafeSocket,
        x: 230,
        distanceFromCornerCm: 230,
      };
      const reportSafe = validateFloorplanNormative(
        baseFloor,
        [banoRoom],
        [],
        [shower, safeSocket, cgmp, jbox]
      );
      expect(
        reportSafe.alerts.some(
          (a) => a.severity === 'critical' && a.elementId === safeSocket.id
        )
      ).toBe(false);
    });

    it('detecta advertencia por falta de IP44 en baño y desaparece al activarlo', () => {
      const switchNoIp44: MepElement2D = {
        id: 'sw-bano',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        trade: 'electricidad',
        type: 'switch_1',
        mount: 'wall',
        heightFromFloorCm: 110,
        x: 260,
        y: 200,
        ip44: false,
      };

      const report1 = validateFloorplanNormative(
        baseFloor,
        [banoRoom],
        [],
        [switchNoIp44]
      );
      const ip44Warning = report1.alerts.find(
        (a) => a.quickAction?.kind === 'enable-ip44' && a.elementId === switchNoIp44.id
      );
      expect(ip44Warning).toBeDefined();
      expect(ip44Warning!.severity).toBe('warning');

      const report2 = validateFloorplanNormative(
        baseFloor,
        [banoRoom],
        [],
        [{ ...switchNoIp44, ip44: true }]
      );
      expect(
        report2.alerts.some(
          (a) => a.quickAction?.kind === 'enable-ip44' && a.elementId === switchNoIp44.id
        )
      ).toBe(false);
    });
  });

  describe('Trazado ortogonal 2D+Z, Decimal.js e Imprevistos', () => {
    const salonRoom: Room2D = {
      id: 'room-salon',
      name: 'Salón',
      floorId: 'floor-pb',
      roomType: 'salon',
      polygon: createRectanglePolygon(600, 400, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#3b82f6',
    };

    const cgmp: MepElement2D = {
      id: 'cgmp-main',
      floorId: 'floor-pb',
      roomId: 'room-salon',
      trade: 'electricidad',
      type: 'cgmp',
      mount: 'wall',
      heightFromFloorCm: 160,
      x: 0,
      y: 0,
    };

    const jbox: MepElement2D = {
      id: 'jb-salon',
      floorId: 'floor-pb',
      roomId: 'room-salon',
      trade: 'electricidad',
      type: 'junction_box',
      mount: 'wall',
      heightFromFloorCm: 230,
      x: 300, // 3.00 m en X
      y: 0,
    };

    const socket: MepElement2D = {
      id: 'sock-salon',
      floorId: 'floor-pb',
      roomId: 'room-salon',
      trade: 'electricidad',
      type: 'socket_2',
      mount: 'wall',
      heightFromFloorCm: 30,
      x: 500, // +2.00 m en X desde jbox
      y: 200, // +2.00 m en Y desde jbox -> 4.00 m horizontal
    };

    it('calcula exactamente horizontal + subidas/bajadas verticales + 12% y 15% de imprevistos con rutas ortogonales', () => {
      // Techo = 260 cm:
      // 1) Troncal C2 (CGMP h=160 -> jbox h=230):
      //    Horizontal = 3.00 m; Vertical = |260-160| + |260-230| = 100 + 30 = 130 cm = 1.30 m
      //    Neto = 4.30 m
      // 2) Derivación C2 (jbox h=230 -> socket h=30):
      //    Horizontal = |500-300| + |200-0| = 400 cm = 4.00 m
      //    Vertical = |260-230| + |260-30| = 30 + 230 = 260 cm = 2.60 m
      //    Neto = 6.60 m
      // Total C2 Neto = 4.30 + 6.60 = 10.90 m
      // Con 12%: 10.90 * 1.12 = 12.208 -> 12.21 m
      // Con 15%: 10.90 * 1.15 = 12.535 -> 12.54 m
      const res12 = computeFloorplanRouting(
        baseFloor,
        [salonRoom],
        [],
        [cgmp, jbox, socket],
        12
      );
      expect(res12.takeoff.totals.elecC2NetM).toBe(10.9);
      expect(res12.takeoff.totals.elecC2GrossM).toBe(12.21);

      const res15 = computeFloorplanRouting(
        baseFloor,
        [salonRoom],
        [],
        [cgmp, jbox, socket],
        15
      );
      expect(res15.takeoff.totals.elecC2NetM).toBe(10.9);
      expect(res15.takeoff.totals.elecC2GrossM).toBe(12.54);

      // Todas las polilíneas deben ser estrictamente ortogonales (sin tramos diagonales)
      for (const seg of res12.segments) {
        for (let i = 0; i < seg.points.length - 1; i += 1) {
          const a = seg.points[i];
          const b = seg.points[i + 1];
          const isOrthogonal = Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01;
          expect(isOrthogonal).toBe(true);
        }
      }

      // En modo Sin falso techo (Rozas), C2 discurre por franja alta reglamentaria (230 cm sobre dinteles) con bajada vertical:
      // 1) Troncal = 3.00 + |230 - 160| + |230 - 230| = 3.00 + 0.70 = 3.70 m
      // 2) Derivación = 4.00 + |230 - 230| + |230 - 30| = 4.00 + 2.00 = 6.00 m -> Total = 9.70 m
      const floorModeRes = computeFloorplanRouting(
        { ...baseFloor, routingMode: 'floor' },
        [salonRoom],
        [],
        [cgmp, jbox, socket],
        12
      );
      expect(floorModeRes.takeoff.totals.elecC2NetM).toBe(9.7);
    });
  });

  describe('Fontanería (Solo AF vs AF+ACS) y Fijaciones por distancia', () => {
    const kitchenRoom: Room2D = {
      id: 'room-kitchen',
      name: 'Cocina',
      floorId: 'floor-pb',
      roomType: 'cocina',
      polygon: createRectanglePolygon(400, 300, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#f59e0b',
    };

    const boiler: MepElement2D = {
      id: 'boiler-1',
      floorId: 'floor-pb',
      roomId: 'room-kitchen',
      trade: 'fontaneria',
      type: 'boiler_heater',
      mount: 'wall',
      heightFromFloorCm: 150,
      x: 0,
      y: 0,
    };

    const soloAfWasher: MepElement2D = {
      id: 'washer-af',
      floorId: 'floor-pb',
      roomId: 'room-kitchen',
      trade: 'fontaneria',
      type: 'water_af_only',
      mount: 'wall',
      heightFromFloorCm: 60,
      x: 200,
      y: 0,
    };

    const afAcsSink: MepElement2D = {
      id: 'sink-af-acs',
      floorId: 'floor-pb',
      roomId: 'room-kitchen',
      trade: 'fontaneria',
      type: 'water_af_acs',
      mount: 'wall',
      heightFromFloorCm: 60,
      x: 300,
      y: 0,
    };

    it('genera 1 sola línea AF para Toma Solo AF (sin ACS) y 2 líneas paralelas AF+ACS para Toma AF+ACS', () => {
      const onlyAfRes = computeFloorplanRouting(
        baseFloor,
        [kitchenRoom],
        [],
        [boiler, soloAfWasher],
        12
      );
      // Horizontal 2.00 m + Vertical |260-150|+|260-60| = 110+200 = 3.10 m => Neto = 5.10 m
      expect(onlyAfRes.segments).toHaveLength(1);
      expect(onlyAfRes.segments[0].kind).toBe('water_af');
      expect(onlyAfRes.takeoff.totals.waterAfNetM).toBe(5.1);
      expect(onlyAfRes.takeoff.totals.waterAcsNetM).toBe(0);

      // Ahora con Toma AF+ACS (horizontal 3.00 m + vertical 3.10 m = 6.10 m en AF y 6.10 m en ACS)
      const bothRes = computeFloorplanRouting(
        baseFloor,
        [kitchenRoom],
        [],
        [boiler, soloAfWasher, afAcsSink],
        12
      );
      expect(bothRes.takeoff.totals.waterAfNetM).toBe(11.2); // 5.10 + 6.10
      expect(bothRes.takeoff.totals.waterAcsNetM).toBe(6.1); // Solo la toma AF+ACS
      // Con 12%: AF gross = 11.20 * 1.12 = 12.54; ACS gross = 6.10 * 1.12 = 6.83; Total = 19.37 m
      // Fijaciones fontanería cada 0.8 m: ceil(19.37 / 0.8) = ceil(24.2125) = 25 ud
      expect(bothRes.takeoff.totals.waterAfGrossM).toBe(12.54);
      expect(bothRes.takeoff.totals.waterAcsGrossM).toBe(6.83);
      expect(bothRes.takeoff.totals.plumbingFixingsCount).toBe(25);
    });

    it('calcula fijaciones de climatización cada 1,0 m sobre metros con imprevistos', () => {
      const outdoor: MepElement2D = {
        id: 'out-1',
        floorId: 'floor-pb',
        trade: 'climatizacion',
        type: 'outdoor_unit',
        mount: 'floor',
        heightFromFloorCm: 30,
        x: 0,
        y: 0,
      };
      const split: MepElement2D = {
        id: 'split-1',
        floorId: 'floor-pb',
        roomId: 'room-kitchen',
        trade: 'climatizacion',
        type: 'split_indoor',
        mount: 'wall',
        heightFromFloorCm: 225,
        x: 300,
        y: 100,
      };
      const openings: Opening2D[] = [];

      // Horizontal = 4.00 m; Vertical = |260-30| + |260-225| = 230 + 35 = 2.65 m; Neto = 6.65 m
      // Con 12%: 6.65 * 1.12 = 7.448 -> 7.45 m -> ceil(7.45 / 1.0) = 8 fijaciones
      const climaRes = computeFloorplanRouting(
        baseFloor,
        [kitchenRoom],
        openings,
        [outdoor, split],
        12
      );
      expect(climaRes.takeoff.totals.climaRefrigNetM).toBe(6.65);
      expect(climaRes.takeoff.totals.climaRefrigGrossM).toBe(7.45);
      expect(climaRes.takeoff.totals.climaFixingsCount).toBe(8);
    });
  });
});
