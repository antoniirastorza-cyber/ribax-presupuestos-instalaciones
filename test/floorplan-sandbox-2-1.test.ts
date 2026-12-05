import { describe, it, expect } from 'vitest';
import {
  calibrateRoomByWallLength,
  calculatePixelsPerCmFromTwoPoints,
  calculatePolygonAreaM2,
  calculatePolygonPerimeterM,
  createLShapePolygon,
  createRectanglePolygon,
  createUShapePolygon,
  findClosestWallProjection,
  getWallSegments,
  projectOnWall,
} from '../src/features/floorplan-sandbox/lib/geometry';
import {
  createEmptyFloorplanProject,
  parseLidarScanJson,
} from '../src/features/floorplan-sandbox/lib/importers';
import { getDefaultMepHeightCm } from '../src/features/floorplan-sandbox/lib/mep-catalog';

/** Construye una matriz 4x4 column-major (simd_float4x4 de Apple RoomPlan) en metros. */
function makeRoomPlanTransform(
  xMeters: number,
  yElevMeters: number,
  zMeters: number,
  yawRad: number
): number[] {
  const c = Math.cos(yawRad);
  const s = Math.sin(yawRad);
  return [
    c, 0, s, 0,
    0, 1, 0, 0,
    -s, 0, c, 0,
    xMeters, yElevMeters, zMeters, 1,
  ];
}

describe('Fase 2.1 — Visor y Editor 2D Paramétrico Aislado', () => {
  describe('Geometría paramétrica exacta (Rectángulo, L y U)', () => {
    it('calcula área (m²), perímetro (m) y longitudes de pared exactas en Rectángulo 450x320 cm', () => {
      const rect = createRectanglePolygon(450, 320, { x: 100, y: 100 });
      expect(rect).toHaveLength(4);
      expect(calculatePolygonAreaM2(rect)).toBe(14.4);
      expect(calculatePolygonPerimeterM(rect)).toBe(15.4);

      const walls = getWallSegments(rect);
      expect(walls.map((w) => w.lengthCm)).toEqual([450, 320, 450, 320]);
    });

    it('calcula área (m²), perímetro (m) y 6 paredes exactas en Forma en L', () => {
      // Total 500x400 cm menos recorte inferior derecho de (500-200)x(400-180) = 300x220 cm
      // Área esperada = 20.00 - 6.60 = 13.40 m²; Perímetro = 5+1.8+3+2.2+2+4 = 18.00 m
      const lShape = createLShapePolygon({
        totalWidthCm: 500,
        totalHeightCm: 400,
        wingWidthCm: 200,
        wingHeightCm: 180,
        origin: { x: 0, y: 0 },
      });

      expect(lShape).toHaveLength(6);
      expect(calculatePolygonAreaM2(lShape)).toBe(13.4);
      expect(calculatePolygonPerimeterM(lShape)).toBe(18);

      const walls = getWallSegments(lShape);
      expect(walls.map((w) => w.lengthCm)).toEqual([500, 180, 300, 220, 200, 400]);
    });

    it('calcula área exacta en Forma en U (8 vértices)', () => {
      // Total 600x400 = 24 m², muesca central de (600-150-150)x150 = 300x150 = 4.5 m² => 19.5 m²
      const uShape = createUShapePolygon({
        totalWidthCm: 600,
        totalHeightCm: 400,
        leftWingWidthCm: 150,
        rightWingWidthCm: 150,
        notchDepthCm: 150,
        origin: { x: 0, y: 0 },
      });
      expect(uShape).toHaveLength(8);
      expect(calculatePolygonAreaM2(uShape)).toBe(19.5);
    });
  });

  describe('Calibración con metro láser y por 2 puntos', () => {
    it('reescala uniformemente una estancia al introducir medida real de metro láser', () => {
      const rect = createRectanglePolygon(400, 300, { x: 100, y: 100 });
      // La pared 0 pasa de 400 cm a 500 cm (factor 1.25 -> alto pasa a 375 cm)
      const { polygon, scaleFactor } = calibrateRoomByWallLength(rect, 0, 500, 'uniform');
      expect(scaleFactor).toBeCloseTo(1.25, 4);
      const walls = getWallSegments(polygon);
      expect(walls[0].lengthCm).toBe(500);
      expect(walls[1].lengthCm).toBe(375);
      expect(calculatePolygonAreaM2(polygon)).toBe(18.75);
    });

    it('ajusta solo la pared indicada manteniendo ortogonalidad en modo wall-only', () => {
      const rect = createRectanglePolygon(400, 300, { x: 100, y: 100 });
      const { polygon, scaleFactor } = calibrateRoomByWallLength(rect, 0, 460, 'wall-only');
      expect(scaleFactor).toBe(1);
      const walls = getWallSegments(polygon);
      expect(walls[0].lengthCm).toBe(460);
      expect(walls[1].lengthCm).toBe(300);
      expect(calculatePolygonAreaM2(polygon)).toBe(13.8);
    });

    it('calcula correctamente pixelsPerCm desde 2 puntos sobre imagen de plano', () => {
      const pxPerCm = calculatePixelsPerCmFromTwoPoints(
        { x: 100, y: 200 },
        { x: 500, y: 200 },
        200
      );
      expect(pxPerCm).toBe(2);
    });
  });

  describe('Posicionamiento MEP sobre pared y reconstrucción inversa', () => {
    it('proyecta un elemento MEP en (wallIndex, distanceFromCornerCm) y lo reconstruye al arrastrar', () => {
      const poly = createRectanglePolygon(500, 350, { x: 100, y: 100 });
      // Pared 1 va de (600, 100) a (600, 450). A 135 cm desde esquina -> (600, 235)
      const projected = projectOnWall(poly, 1, 135, 0);
      expect(projected.x).toBe(600);
      expect(projected.y).toBe(235);
      expect(projected.clampedDistanceCm).toBe(135);

      const heightFromFloorCm = getDefaultMepHeightCm('socket_2', 'cocina', 260);
      expect(heightFromFloorCm).toBe(110);

      // Reconstrucción inversa con pequeño desplazamiento lateral
      const inverse = findClosestWallProjection({ x: 594, y: 235 }, poly);
      expect(inverse).not.toBeNull();
      expect(inverse!.wallIndex).toBe(1);
      expect(inverse!.distanceFromCornerCm).toBe(135);
      expect(inverse!.distanceToWallCm).toBe(6);
    });

    it('proyecta y reconstruye correctamente sobre pared diagonal inclinada', () => {
      const triangle = [
        { x: 0, y: 0 },
        { x: 300, y: 400 }, // longitud exacta 500 cm
        { x: 0, y: 400 },
      ];
      const proj = projectOnWall(triangle, 0, 250, 0);
      expect(proj.x).toBe(150);
      expect(proj.y).toBe(200);

      const inv = findClosestWallProjection({ x: 150, y: 200 }, triangle);
      expect(inv!.wallIndex).toBe(0);
      expect(inv!.distanceFromCornerCm).toBe(250);
    });
  });

  describe('Importador LiDAR Apple RoomPlan JSON y estado limpio', () => {
    it('inicia el proyecto sandbox completamente vacío sin datos falsos precargados', () => {
      const empty = createEmptyFloorplanProject();
      expect(empty.floors).toHaveLength(1);
      expect(empty.rooms).toHaveLength(0);
      expect(empty.openings).toHaveLength(0);
      expect(empty.mepElements).toHaveLength(0);
    });

    it('convierte un JSON de muestra Apple RoomPlan (CapturedRoom) a polígono 2D en cm con puerta y ventana', () => {
      // Habitación de 5.0 m x 4.0 m centrada alrededor de (0, 0) en metros
      const roomPlanSample = {
        version: 2,
        category: { livingRoom: {} },
        walls: [
          {
            identifier: 'w1',
            dimensions: [5.0, 2.7, 0.12],
            transform: makeRoomPlanTransform(0, 1.35, -2.0, 0),
          },
          {
            identifier: 'w2',
            dimensions: [4.0, 2.7, 0.12],
            transform: makeRoomPlanTransform(2.5, 1.35, 0, Math.PI / 2),
          },
          {
            identifier: 'w3',
            dimensions: [5.0, 2.7, 0.12],
            transform: makeRoomPlanTransform(0, 1.35, 2.0, Math.PI),
          },
          {
            identifier: 'w4',
            dimensions: [4.0, 2.7, 0.12],
            transform: makeRoomPlanTransform(-2.5, 1.35, 0, -Math.PI / 2),
          },
        ],
        doors: [
          {
            identifier: 'd1',
            dimensions: [0.85, 2.05, 0.12],
            transform: makeRoomPlanTransform(0, 1.025, 2.0, Math.PI),
          },
        ],
        windows: [
          {
            identifier: 'win1',
            dimensions: [1.5, 1.2, 0.15],
            transform: makeRoomPlanTransform(0, 1.55, -2.0, 0),
          },
        ],
      };

      const res = parseLidarScanJson(JSON.stringify(roomPlanSample), 'floor-pb');
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.format).toBe('roomplan');
      expect(res.rooms).toHaveLength(1);
      expect(res.rooms[0].roomType).toBe('salon');
      expect(res.rooms[0].ceilingHeightCm).toBe(270);
      expect(calculatePolygonAreaM2(res.rooms[0].polygon)).toBe(20);
      expect(calculatePolygonPerimeterM(res.rooms[0].polygon)).toBe(18);

      expect(res.openings).toHaveLength(2);
      const door = res.openings.find((o) => o.kind === 'door')!;
      const win = res.openings.find((o) => o.kind === 'window')!;
      expect(door.widthCm).toBe(85);
      expect(door.wallIndex).toBeDefined();
      expect(win.widthCm).toBe(150);
      expect(win.sillHeightCm).toBe(95);
    });

    it('rechaza JSON inválido o esquema desconocido con mensaje claro', () => {
      const invalid = parseLidarScanJson('{ broken json', 'floor-pb');
      expect(invalid.ok).toBe(false);

      const unknown = parseLidarScanJson(JSON.stringify({ foo: 'bar' }), 'floor-pb');
      expect(unknown.ok).toBe(false);
    });
  });
});
