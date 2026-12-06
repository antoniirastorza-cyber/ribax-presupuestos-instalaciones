import { describe, expect, it } from 'vitest';
import {
  calculatePolygonAreaM2,
  getPolygonBounds,
} from '../src/features/floorplan-sandbox/lib/geometry';
import { parseLidarScanJson } from '../src/features/floorplan-sandbox/lib/importers';

/**
 * Construye una matriz 4x4 column-major (Apple RoomPlan / OpenPlan3D v2) en metros:
 * - centro en (xMeters, yElevMeters, zMeters) en m[12..14]
 * - dirección local X = (cos(yaw), sin(yaw)) en (m[0], m[2])
 */
function makeOpenPlanTransform(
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

function makeWallFromEndpoints(
  identifier: string,
  x1M: number,
  z1M: number,
  x2M: number,
  z2M: number,
  heightM = 2.65,
  thicknessM = 0.12
) {
  const cx = (x1M + x2M) / 2;
  const cz = (z1M + z2M) / 2;
  const dx = x2M - x1M;
  const dz = z2M - z1M;
  const length = Math.hypot(dx, dz);
  const yaw = Math.atan2(dz, dx);

  return {
    identifier,
    dimensions: [length, heightM, thicknessM],
    transform: makeOpenPlanTransform(cx, heightM / 2, cz, yaw),
  };
}

describe('OpenPlan3D v2 — Reconstrucción multi-estancia desde grafo planar de paredes', () => {
  it('reconstruye múltiples estancias cerradas con uniones en T, tolerancia LiDAR, clasificación por objetos y aberturas sin duplicados', () => {
    // Distribución multiestancia:
    //   Salón-Comedor: X=[0..4.5], Z=[0..3.6] -> 16.20 m²
    //   Dormitorio:    X=[4.5..7.9], Z=[0..2.4] -> 8.16 m² (con tabique compartido en X=4.5)
    //   Baño:          X=[4.5..6.7], Z=[2.4..4.4] -> 4.40 m² (más tabique suelto/mocheta que debe podarse)
    // Con micro-desviaciones LiDAR de 2–3 cm en esquinas y sin sections[] ni floors[]
    const openPlanV2Sample = {
      version: 2,
      defaults: {
        ceilingHeight: 2.65,
        interiorWallThickness: 0.12,
      },
      floors: [],
      sections: [],
      walls: [
        // Salón-Comedor
        makeWallFromEndpoints('w-salon-top', 0.0, 0.0, 4.52, 0.01),
        makeWallFromEndpoints('w-shared-mid', 4.5, -0.02, 4.51, 3.62),
        makeWallFromEndpoints('w-salon-bot', 4.49, 3.6, -0.02, 3.59),
        makeWallFromEndpoints('w-salon-left', 0.01, 3.6, 0.0, 0.02),
        // Dormitorio (a la derecha del salón, Z=[0..2.4])
        makeWallFromEndpoints('w-dorm-top', 4.51, 0.0, 7.9, 0.0),
        makeWallFromEndpoints('w-dorm-right', 7.91, -0.01, 7.89, 2.41),
        makeWallFromEndpoints('w-dorm-bot', 7.9, 2.4, 4.49, 2.39),
        // Baño (debajo del dormitorio, X=[4.5..6.7], Z=[2.4..4.4]) -> unión en T sobre w-shared-mid en Z=4.4? Extendemos pared izquierda baño de 3.6 a 4.4
        makeWallFromEndpoints('w-bano-left-ext', 4.5, 3.6, 4.5, 4.4),
        makeWallFromEndpoints('w-bano-right', 6.7, 2.4, 6.71, 4.41),
        makeWallFromEndpoints('w-bano-bot', 6.7, 4.4, 4.51, 4.39),
        // Tabique suelto abierto (spur / mocheta de 0.8 m dentro del salón) que no forma ciclo
        makeWallFromEndpoints('w-spur-open', 1.2, 0.0, 1.2, 0.8),
      ],
      doors: [
        // Puerta compartida entre Salón y Dormitorio sobre w-shared-mid (parentIdentifier)
        {
          identifier: 'door-salon-dorm',
          parentIdentifier: 'w-shared-mid',
          dimensions: [0.82, 2.03, 0.12],
          opensInward: true,
          hingeLeft: false,
          transform: makeOpenPlanTransform(4.5, 1.015, 1.2, Math.PI / 2),
        },
        // Puerta entre Dormitorio y Baño sobre w-dorm-bot
        {
          identifier: 'door-dorm-bano',
          parentIdentifier: 'w-dorm-bot',
          dimensions: [0.72, 2.03, 0.12],
          opensInward: false,
          hingeLeft: false,
          transform: makeOpenPlanTransform(5.6, 1.015, 2.4, 0),
        },
      ],
      windows: [
        {
          identifier: 'win-salon',
          parentIdentifier: 'w-salon-top',
          dimensions: [1.6, 1.25, 0.15],
          sillHeight: 0.92,
          transform: makeOpenPlanTransform(2.2, 1.545, 0.0, 0),
        },
      ],
      openings: [
        {
          identifier: 'pass-salon-ext',
          parentIdentifier: 'w-salon-bot',
          dimensions: [1.1, 2.1, 0.12],
          transform: makeOpenPlanTransform(2.0, 1.05, 3.6, Math.PI),
        },
      ],
      objects: [
        {
          identifier: 'obj-sofa',
          category: 'sofa',
          transform: makeOpenPlanTransform(2.1, 0.4, 1.8, 0),
        },
        {
          identifier: 'obj-bed',
          category: { bed: {} },
          transform: makeOpenPlanTransform(6.2, 0.35, 1.1, 0),
        },
        {
          identifier: 'obj-toilet',
          category: { toilet: {} },
          transform: makeOpenPlanTransform(5.2, 0.35, 3.8, 0),
        },
        {
          identifier: 'obj-sink',
          category: 'sink',
          transform: makeOpenPlanTransform(6.1, 0.45, 3.8, 0),
        },
      ],
    };

    const res = parseLidarScanJson(JSON.stringify(openPlanV2Sample), 'floor-pb');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.format).toBe('openplan3d');
    expect(res.stats?.reconstructedFromWallGraph).toBe(true);
    expect(res.stats?.ceilingHeightCm).toBe(265);
    expect(res.reviewHint).toBeTruthy();

    // Debe reconstruir exactamente las 3 estancias individuales y podar la mocheta suelta
    expect(res.rooms).toHaveLength(3);

    const salon = res.rooms.find((r) => r.roomType === 'salon');
    const dorm = res.rooms.find((r) => r.roomType === 'dormitorio');
    const bano = res.rooms.find((r) => r.roomType === 'bano');

    expect(salon).toBeDefined();
    expect(dorm).toBeDefined();
    expect(bano).toBeDefined();

    // Áreas individuales coherentes (aprox 16.20, 8.16 y 4.40 m²)
    expect(calculatePolygonAreaM2(salon!.polygon)).toBeGreaterThan(15.5);
    expect(calculatePolygonAreaM2(salon!.polygon)).toBeLessThan(16.9);
    expect(calculatePolygonAreaM2(dorm!.polygon)).toBeGreaterThan(7.7);
    expect(calculatePolygonAreaM2(dorm!.polygon)).toBeLessThan(8.6);
    expect(calculatePolygonAreaM2(bano!.polygon)).toBeGreaterThan(4.0);
    expect(calculatePolygonAreaM2(bano!.polygon)).toBeLessThan(4.9);

    // Techo y grosor tomados de defaults y todas las coordenadas normalizadas positivas >= 100 cm
    for (const r of res.rooms) {
      expect(r.ceilingHeightCm).toBe(265);
      expect(r.wallThicknessCm).toBe(12);
      const b = getPolygonBounds(r.polygon);
      expect(b.minX).toBeGreaterThanOrEqual(100);
      expect(b.minY).toBeGreaterThanOrEqual(100);
    }

    // Sin duplicar puertas entre estancias adyacentes + traducción exacta de opensInward/hingeLeft y sillHeight
    const doors = res.openings.filter((o) => o.kind === 'door');
    const windows = res.openings.filter((o) => o.kind === 'window');
    const passages = res.openings.filter((o) => o.kind === 'passage');

    expect(doors).toHaveLength(2);
    expect(windows).toHaveLength(1);
    expect(passages).toHaveLength(1);

    const dSalonDorm = doors.find((d) => d.widthCm === 82)!;
    const dDormBano = doors.find((d) => d.widthCm === 72)!;
    expect(dSalonDorm.doorSwing).toBe('inward-right');
    expect(dDormBano.doorSwing).toBe('outward-right');
    expect(dSalonDorm.roomId).toBeDefined();
    expect(dSalonDorm.wallIndex).toBeDefined();

    expect(windows[0].sillHeightCm).toBe(92);
    expect(windows[0].roomId).toBe(salon!.id);
    expect(passages[0].widthCm).toBe(110);
  });

  it('auto-clasifica Cocina (stove/refrigerator) y Pasillo estrecho al reconstruir desde walls[]', () => {
    const scanWithKitchenAndHall = {
      version: 2,
      defaults: { ceilingHeight: 2.5, interiorWallThickness: 0.1 },
      floors: [],
      sections: [],
      walls: [
        // Pasillo estrecho arriba: X=[0..4.0], Z=[0..1.1] (ancho 1.10 m < 1.35 m)
        makeWallFromEndpoints('h-top', 0.0, 0.0, 4.0, 0.0),
        makeWallFromEndpoints('h-right', 4.0, 0.0, 4.0, 1.1),
        makeWallFromEndpoints('h-bot', 4.0, 1.1, 0.0, 1.1),
        makeWallFromEndpoints('h-left', 0.0, 1.1, 0.0, 0.0),
        // Cocina debajo: X=[0..3.2], Z=[1.1..4.1]
        makeWallFromEndpoints('k-right', 3.2, 1.1, 3.2, 4.1),
        makeWallFromEndpoints('k-bot', 3.2, 4.1, 0.0, 4.1),
        makeWallFromEndpoints('k-left', 0.0, 4.1, 0.0, 1.1),
      ],
      objects: [
        {
          identifier: 'obj-fridge',
          category: 'refrigerator',
          transform: makeOpenPlanTransform(0.6, 0.9, 2.0, 0),
        },
        {
          identifier: 'obj-stove',
          category: { stove: {} },
          transform: makeOpenPlanTransform(2.4, 0.45, 3.2, 0),
        },
      ],
    };

    const res = parseLidarScanJson(JSON.stringify(scanWithKitchenAndHall), 'floor-pb');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.rooms).toHaveLength(2);
    expect(res.rooms.some((r) => r.roomType === 'pasillo')).toBe(true);
    expect(res.rooms.some((r) => r.roomType === 'cocina')).toBe(true);
  });

  it('recurre sin errores al respaldo clásico cuando un escaneo parcial no cierra ciclos', () => {
    const partialScan = {
      walls: [
        makeWallFromEndpoints('w1', 0, 0, 3.0, 0),
        makeWallFromEndpoints('w2', 3.0, 0, 3.0, 2.5),
      ],
    };

    const res = parseLidarScanJson(JSON.stringify(partialScan), 'floor-pb');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rooms).toHaveLength(1);
    expect(res.stats?.reconstructedFromWallGraph).toBe(false);
  });
});
