import type {
  DoorSwing,
  MepElement2D,
  Opening2D,
  Point2D,
  Room2D,
  SnapMode,
  SnapSizeCm,
} from '../types/floorplan';

export interface WallSegment {
  wallIndex: number;
  start: Point2D;
  end: Point2D;
  lengthCm: number;
  angleRad: number;
  midPoint: Point2D;
  normalOutward: Point2D;
  normalInward: Point2D;
}

export interface WallProjection {
  wallIndex: number;
  distanceFromCornerCm: number;
  distanceToWallCm: number;
  projectedPoint: Point2D;
  wallLengthCm: number;
  angleRad: number;
}

export const SNAP_SCALE_OPTIONS: ReadonlyArray<{
  value: SnapSizeCm;
  label: string;
}> = [
  { value: 0, label: 'Libre' },
  { value: 1, label: '1 cm' },
  { value: 5, label: '5 cm' },
  { value: 10, label: '10 cm' },
  { value: 25, label: '25 cm' },
  { value: 50, label: '50 cm' },
  { value: 100, label: '100 cm (1 m)' },
];

export function getAdaptiveGridStepCm(
  snapCm: SnapSizeCm,
  viewBoxWidthCm = 1100
): { minorCm: number; majorCm: number } {
  let minorCm = 50;
  let majorCm = 100;

  if (snapCm === 100) {
    minorCm = 100;
    majorCm = 500;
  } else if (snapCm === 50) {
    minorCm = 50;
    majorCm = 200;
  } else if (snapCm === 25) {
    minorCm = 25;
    majorCm = 100;
  }

  // Mantener fluidez visual en vistas muy alejadas (locales/naves grandes)
  if (viewBoxWidthCm > 3200) {
    minorCm = Math.max(minorCm, 100);
    majorCm = Math.max(majorCm, 500);
  }

  return { minorCm, majorCm };
}

export function parseLiveNumericInput(
  raw: string,
  opts: { min?: number; max?: number; mode?: 'decimal' | 'integer' } = {}
): number | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed.endsWith('.') || trimmed.endsWith(',')) {
    return null;
  }
  const normalized = trimmed.replace(',', '.');
  const parsed =
    opts.mode === 'integer' ? parseInt(normalized, 10) : parseFloat(normalized);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) return null;
  if (opts.min !== undefined && parsed < opts.min) return null;
  if (opts.max !== undefined && parsed > opts.max) return null;
  return parsed;
}

export function commitNumericInput(
  raw: string,
  opts: { min?: number; max?: number; mode?: 'decimal' | 'integer'; fallback?: number } = {}
): number {
  const clamp = (val: number) => {
    let next = val;
    if (opts.min !== undefined && next < opts.min) next = opts.min;
    if (opts.max !== undefined && next > opts.max) next = opts.max;
    return next;
  };
  const trimmed = raw.trim();
  if (!trimmed) {
    return clamp(opts.fallback ?? 0);
  }
  const normalized = trimmed.replace(',', '.');
  const parsed =
    opts.mode === 'integer' ? parseInt(normalized, 10) : parseFloat(normalized);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    return clamp(opts.fallback ?? 0);
  }
  return clamp(parsed);
}

export function roundCm(value: number): number {
  return Math.round(value * 10) / 10;
}

export function roundM2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function snapValue(valueCm: number, snapCm: SnapMode): number {
  if (!snapCm || snapCm <= 0) return roundCm(valueCm);
  return roundCm(Math.round(valueCm / snapCm) * snapCm);
}

export function snapPoint(point: Point2D, snapCm: SnapMode): Point2D {
  return {
    x: snapValue(point.x, snapCm),
    y: snapValue(point.y, snapCm),
  };
}

export function formatMeters(cm: number): string {
  const meters = cm / 100;
  return `${meters.toFixed(2).replace('.', ',')} m`;
}

export function distanceBetween(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function createRectanglePolygon(
  widthCm: number,
  heightCm: number,
  origin: Point2D = { x: 100, y: 100 }
): Point2D[] {
  const w = Math.max(30, roundCm(widthCm));
  const h = Math.max(30, roundCm(heightCm));
  const ox = roundCm(origin.x);
  const oy = roundCm(origin.y);

  return [
    { x: ox, y: oy },
    { x: roundCm(ox + w), y: oy },
    { x: roundCm(ox + w), y: roundCm(oy + h) },
    { x: ox, y: roundCm(oy + h) },
  ];
}

export interface LShapeDimensions {
  totalWidthCm: number;
  totalHeightCm: number;
  wingWidthCm: number;
  wingHeightCm: number;
  origin?: Point2D;
}

/**
 * Genera una estancia en forma de L con 6 vértices exactos:
 * brazo vertical a la izquierda (wingWidthCm x totalHeightCm)
 * y brazo horizontal abajo/arriba (totalWidthCm x wingHeightCm).
 */
export function createLShapePolygon({
  totalWidthCm,
  totalHeightCm,
  wingWidthCm,
  wingHeightCm,
  origin = { x: 100, y: 100 },
}: LShapeDimensions): Point2D[] {
  const tw = Math.max(80, roundCm(totalWidthCm));
  const th = Math.max(80, roundCm(totalHeightCm));
  const ww = Math.min(tw - 20, Math.max(40, roundCm(wingWidthCm)));
  const wh = Math.min(th - 20, Math.max(40, roundCm(wingHeightCm)));
  const ox = roundCm(origin.x);
  const oy = roundCm(origin.y);

  return [
    { x: ox, y: oy },
    { x: roundCm(ox + tw), y: oy },
    { x: roundCm(ox + tw), y: roundCm(oy + wh) },
    { x: roundCm(ox + ww), y: roundCm(oy + wh) },
    { x: roundCm(ox + ww), y: roundCm(oy + th) },
    { x: ox, y: roundCm(oy + th) },
  ];
}

export interface UShapeDimensions {
  totalWidthCm: number;
  totalHeightCm: number;
  leftWingWidthCm: number;
  rightWingWidthCm: number;
  notchDepthCm: number;
  origin?: Point2D;
}

/**
 * Genera una estancia en forma de U con 8 vértices exactos.
 */
export function createUShapePolygon({
  totalWidthCm,
  totalHeightCm,
  leftWingWidthCm,
  rightWingWidthCm,
  notchDepthCm,
  origin = { x: 100, y: 100 },
}: UShapeDimensions): Point2D[] {
  const tw = Math.max(120, roundCm(totalWidthCm));
  const th = Math.max(100, roundCm(totalHeightCm));
  const lw = Math.max(30, Math.min(tw * 0.45, roundCm(leftWingWidthCm)));
  const rw = Math.max(30, Math.min(tw * 0.45, roundCm(rightWingWidthCm)));
  const nd = Math.max(30, Math.min(th - 30, roundCm(notchDepthCm)));
  const ox = roundCm(origin.x);
  const oy = roundCm(origin.y);

  return [
    { x: ox, y: oy },
    { x: roundCm(ox + lw), y: oy },
    { x: roundCm(ox + lw), y: roundCm(oy + nd) },
    { x: roundCm(ox + tw - rw), y: roundCm(oy + nd) },
    { x: roundCm(ox + tw - rw), y: oy },
    { x: roundCm(ox + tw), y: oy },
    { x: roundCm(ox + tw), y: roundCm(oy + th) },
    { x: ox, y: roundCm(oy + th) },
  ];
}

export function createFreePolygon(points: Point2D[]): Point2D[] {
  const cleaned: Point2D[] = [];
  for (const pt of points) {
    const rounded = { x: roundCm(pt.x), y: roundCm(pt.y) };
    const prev = cleaned[cleaned.length - 1];
    if (!prev || distanceBetween(prev, rounded) >= 5) {
      cleaned.push(rounded);
    }
  }
  if (
    cleaned.length > 2 &&
    distanceBetween(cleaned[0], cleaned[cleaned.length - 1]) < 5
  ) {
    cleaned.pop();
  }
  return cleaned;
}

export function calculateSignedPolygonAreaCm2(polygon: Point2D[]): number {
  if (polygon.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const curr = polygon[i];
    const next = polygon[(i + 1) % polygon.length];
    sum += curr.x * next.y - next.x * curr.y;
  }
  return sum / 2;
}

export function calculatePolygonAreaCm2(polygon: Point2D[]): number {
  return Math.abs(calculateSignedPolygonAreaCm2(polygon));
}

export function calculatePolygonAreaM2(polygon: Point2D[]): number {
  return roundM2(calculatePolygonAreaCm2(polygon) / 10000);
}

export function calculatePolygonPerimeterCm(polygon: Point2D[]): number {
  if (polygon.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const curr = polygon[i];
    const next = polygon[(i + 1) % polygon.length];
    total += distanceBetween(curr, next);
  }
  return roundCm(total);
}

export function calculatePolygonPerimeterM(polygon: Point2D[]): number {
  return roundM2(calculatePolygonPerimeterCm(polygon) / 100);
}

export function getWallSegments(polygon: Point2D[]): WallSegment[] {
  if (polygon.length < 2) return [];
  const signedArea = calculateSignedPolygonAreaCm2(polygon);
  // En coordenadas SVG (+X derecha, +Y abajo), un polígono horario tiene signedArea > 0.
  const isClockwiseInSvg = signedArea >= 0;

  const segments: WallSegment[] = [];
  for (let i = 0; i < polygon.length; i += 1) {
    const start = polygon[i];
    const end = polygon[(i + 1) % polygon.length];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthCm = roundCm(Math.hypot(dx, dy));
    const safeLen = lengthCm > 0 ? lengthCm : 1;
    const ux = dx / safeLen;
    const uy = dy / safeLen;

    // Para horario en SVG (+X der, +Y abajo), la normal hacia afuera es (uy, -ux)
    const outX = isClockwiseInSvg ? uy : -uy;
    const outY = isClockwiseInSvg ? -ux : ux;

    segments.push({
      wallIndex: i,
      start,
      end,
      lengthCm,
      angleRad: Math.atan2(dy, dx),
      midPoint: {
        x: roundCm((start.x + end.x) / 2),
        y: roundCm((start.y + end.y) / 2),
      },
      normalOutward: { x: outX, y: outY },
      normalInward: { x: -outX, y: -outY },
    });
  }
  return segments;
}

export function getPolygonCentroid(polygon: Point2D[]): Point2D {
  if (polygon.length === 0) return { x: 0, y: 0 };
  let sumX = 0;
  let sumY = 0;
  for (const p of polygon) {
    sumX += p.x;
    sumY += p.y;
  }
  return {
    x: roundCm(sumX / polygon.length),
    y: roundCm(sumY / polygon.length),
  };
}

export function getPolygonBounds(polygon: Point2D[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  widthCm: number;
  heightCm: number;
} {
  if (polygon.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, widthCm: 0, heightCm: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    widthCm: roundCm(maxX - minX),
    heightCm: roundCm(maxY - minY),
  };
}

export function isPointInPolygon(point: Point2D, polygon: Point2D[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isAxisAlignedRectangle(polygon: Point2D[]): boolean {
  if (polygon.length !== 4) return false;
  for (let i = 0; i < 4; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % 4];
    const isHoriz = Math.abs(a.y - b.y) < 0.2;
    const isVert = Math.abs(a.x - b.x) < 0.2;
    if (!isHoriz && !isVert) return false;
  }
  return true;
}

/**
 * Calibración con metro láser:
 * - 'uniform': reescala proporcionalmente toda la estancia en base a la medida real de esa pared.
 * - 'wall-only': ajusta la longitud exacta de la pared manteniendo el rectángulo ortogonal si aplica.
 */
export function calibrateRoomByWallLength(
  polygon: Point2D[],
  wallIndex: number,
  targetLengthCm: number,
  mode: 'uniform' | 'wall-only' = 'uniform'
): { polygon: Point2D[]; scaleFactor: number } {
  if (polygon.length < 3 || wallIndex < 0 || wallIndex >= polygon.length) {
    return { polygon, scaleFactor: 1 };
  }
  const safeTarget = Math.max(20, roundCm(targetLengthCm));
  const startIdx = wallIndex;
  const endIdx = (wallIndex + 1) % polygon.length;
  const start = polygon[startIdx];
  const end = polygon[endIdx];
  const currentLength = distanceBetween(start, end);
  if (currentLength < 1e-3) {
    return { polygon, scaleFactor: 1 };
  }

  const ratio = safeTarget / currentLength;

  if (mode === 'uniform') {
    const nextPolygon = polygon.map((pt) => ({
      x: roundCm(start.x + (pt.x - start.x) * ratio),
      y: roundCm(start.y + (pt.y - start.y) * ratio),
    }));
    return { polygon: nextPolygon, scaleFactor: ratio };
  }

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const deltaX = (dx / currentLength) * (safeTarget - currentLength);
  const deltaY = (dy / currentLength) * (safeTarget - currentLength);

  if (isAxisAlignedRectangle(polygon)) {
    const nextEndIdx = (endIdx + 1) % 4;
    const nextPolygon = polygon.map((pt, idx) => {
      if (idx === endIdx || idx === nextEndIdx) {
        return {
          x: roundCm(pt.x + deltaX),
          y: roundCm(pt.y + deltaY),
        };
      }
      return { ...pt };
    });
    return { polygon: nextPolygon, scaleFactor: 1 };
  }

  const nextPolygon = polygon.map((pt, idx) =>
    idx === endIdx
      ? {
          x: roundCm(pt.x + deltaX),
          y: roundCm(pt.y + deltaY),
        }
      : { ...pt }
  );
  return { polygon: nextPolygon, scaleFactor: 1 };
}

/**
 * Calcula la escala píxeles/cm a partir de 2 puntos marcados sobre la imagen y su cota real.
 */
export function calculatePixelsPerCmFromTwoPoints(
  p1Px: Point2D,
  p2Px: Point2D,
  realDistanceCm: number
): number {
  const pixelDist = Math.hypot(p2Px.x - p1Px.x, p2Px.y - p1Px.y);
  if (pixelDist <= 0 || realDistanceCm <= 0) {
    throw new Error('La distancia en píxeles y la medida real deben ser mayores que cero.');
  }
  return Math.round((pixelDist / realDistanceCm) * 10000) / 10000;
}

/**
 * Proyecta un punto sobre la pared indicada a `distanceFromCornerCm` de la esquina inicial.
 * `insetCm` positivo desplaza hacia el interior de la estancia.
 */
export function projectOnWall(
  polygon: Point2D[],
  wallIndex: number,
  distanceFromCornerCm: number,
  insetCm = 0
): {
  x: number;
  y: number;
  clampedDistanceCm: number;
  wallLengthCm: number;
  angleRad: number;
} {
  const segments = getWallSegments(polygon);
  const seg = segments[wallIndex];
  if (!seg) {
    return { x: 0, y: 0, clampedDistanceCm: 0, wallLengthCm: 0, angleRad: 0 };
  }

  const clamped = Math.max(0, Math.min(seg.lengthCm, roundCm(distanceFromCornerCm)));
  const safeLen = seg.lengthCm > 0 ? seg.lengthCm : 1;
  const t = clamped / safeLen;
  const baseX = seg.start.x + (seg.end.x - seg.start.x) * t;
  const baseY = seg.start.y + (seg.end.y - seg.start.y) * t;

  return {
    x: roundCm(baseX + seg.normalInward.x * insetCm),
    y: roundCm(baseY + seg.normalInward.y * insetCm),
    clampedDistanceCm: clamped,
    wallLengthCm: seg.lengthCm,
    angleRad: seg.angleRad,
  };
}

export function findClosestWallProjection(
  point: Point2D,
  polygon: Point2D[]
): WallProjection | null {
  const segments = getWallSegments(polygon);
  if (segments.length === 0) return null;

  let best: WallProjection | null = null;

  for (const seg of segments) {
    const dx = seg.end.x - seg.start.x;
    const dy = seg.end.y - seg.start.y;
    const lenSq = dx * dx + dy * dy;
    const tRaw =
      lenSq > 0 ? ((point.x - seg.start.x) * dx + (point.y - seg.start.y) * dy) / lenSq : 0;
    const t = Math.max(0, Math.min(1, tRaw));
    const projX = seg.start.x + t * dx;
    const projY = seg.start.y + t * dy;
    const distToWall = Math.hypot(point.x - projX, point.y - projY);
    const distFromCorner = roundCm(t * seg.lengthCm);

    if (!best || distToWall < best.distanceToWallCm) {
      best = {
        wallIndex: seg.wallIndex,
        distanceFromCornerCm: distFromCorner,
        distanceToWallCm: roundCm(distToWall),
        projectedPoint: { x: roundCm(projX), y: roundCm(projY) },
        wallLengthCm: seg.lengthCm,
        angleRad: seg.angleRad,
      };
    }
  }

  return best;
}

export function findClosestRoomAndWall(
  point: Point2D,
  rooms: Room2D[],
  maxSnapDistanceCm = 90
): { room: Room2D; projection: WallProjection } | null {
  // 1. Priorizar estancias cuyo polígono contiene explícitamente el puntero (ej. tabique compartido Baño vs Cocina)
  const containingRooms = rooms.filter((r) => isPointInPolygon(point, r.polygon));
  if (containingRooms.length > 0) {
    let bestInside: { room: Room2D; projection: WallProjection } | null = null;
    for (const room of containingRooms) {
      const proj = findClosestWallProjection(point, room.polygon);
      if (!proj) continue;
      if (proj.distanceToWallCm <= maxSnapDistanceCm) {
        if (!bestInside || proj.distanceToWallCm < bestInside.projection.distanceToWallCm) {
          bestInside = { room, projection: proj };
        }
      }
    }
    if (bestInside) return bestInside;
  }

  // 2. Si está fuera de cualquier polígono (o lejos de las paredes internas), buscar globalmente
  let best: { room: Room2D; projection: WallProjection } | null = null;
  for (const room of rooms) {
    const proj = findClosestWallProjection(point, room.polygon);
    if (!proj) continue;
    if (proj.distanceToWallCm <= maxSnapDistanceCm) {
      if (!best || proj.distanceToWallCm < best.projection.distanceToWallCm) {
        best = { room, projection: proj };
      }
    }
  }
  return best;
}

export function getRoomInwardSignY(polygon: Point2D[]): 1 | -1 {
  return calculateSignedPolygonAreaCm2(polygon) >= 0 ? 1 : -1;
}

export interface DoorLeafGeometry {
  isSliding: boolean;
  isRightHinge: boolean;
  swingSignY: 1 | -1;
  hingeX: number;
  hingeY: number;
  tipX: number;
  tipY: number;
  latchX: number;
  latchY: number;
  sweepFlag: 0 | 1;
  arcPath: string;
}

/**
 * Calcula las coordenadas locales de la hoja de puerta y su arco de 90° en SVG (+X derecha, +Y abajo),
 * teniendo en cuenta bisagra (izquierda/derecha) y lado de apertura (interior/exterior).
 */
export function computeDoorLeafGeometry(
  widthCm: number,
  doorSwing: DoorSwing = 'inward-left',
  inwardSignY: 1 | -1 = 1
): DoorLeafGeometry {
  const halfW = roundCm(widthCm / 2);
  if (doorSwing === 'sliding') {
    return {
      isSliding: true,
      isRightHinge: false,
      swingSignY: inwardSignY,
      hingeX: -halfW,
      hingeY: 0,
      tipX: halfW,
      tipY: 0,
      latchX: halfW,
      latchY: 0,
      sweepFlag: 0,
      arcPath: '',
    };
  }

  const isRightHinge = doorSwing === 'inward-right' || doorSwing === 'outward-right';
  const isOutward = doorSwing === 'outward-left' || doorSwing === 'outward-right';
  const swingSignY: 1 | -1 = isOutward ? (inwardSignY === 1 ? -1 : 1) : inwardSignY;

  const hingeX = isRightHinge ? halfW : -halfW;
  const latchX = isRightHinge ? -halfW : halfW;
  const tipX = hingeX;
  const tipY = roundCm(swingSignY * widthCm);
  const sweepFlag = ((isRightHinge ? 1 : 0) ^ (swingSignY < 0 ? 1 : 0)) as 0 | 1;
  const arcPath = `M ${tipX} ${tipY} A ${widthCm} ${widthCm} 0 0 ${sweepFlag} ${latchX} 0`;

  return {
    isSliding: false,
    isRightHinge,
    swingSignY,
    hingeX,
    hingeY: 0,
    tipX,
    tipY,
    latchX,
    latchY: 0,
    sweepFlag,
    arcPath,
  };
}

export function flipDoorSwingSide(swing: DoorSwing = 'inward-left'): DoorSwing {
  if (swing === 'inward-left') return 'outward-left';
  if (swing === 'outward-left') return 'inward-left';
  if (swing === 'inward-right') return 'outward-right';
  if (swing === 'outward-right') return 'inward-right';
  return 'sliding';
}

export function flipDoorHinge(swing: DoorSwing = 'inward-left'): DoorSwing {
  if (swing === 'inward-left') return 'inward-right';
  if (swing === 'inward-right') return 'inward-left';
  if (swing === 'outward-left') return 'outward-right';
  if (swing === 'outward-right') return 'outward-left';
  return 'sliding';
}

export function clampOpeningDistanceCm(
  distanceFromCornerCm: number,
  wallLengthCm: number,
  widthCm: number
): number {
  if (wallLengthCm <= 0) return 0;
  if (wallLengthCm <= widthCm) {
    return roundCm(wallLengthCm / 2);
  }
  const halfW = widthCm / 2;
  return roundCm(
    Math.max(halfW, Math.min(wallLengthCm - halfW, distanceFromCornerCm))
  );
}

/**
 * Proyecta un hueco (puerta, paso abierto o ventana) durante el arrastre sobre su pared actual
 * o hacia una nueva pared si se acerca claramente a ella, respetando límites y Snap.
 */
export function projectOpeningOnRooms(
  point: Point2D,
  opening: Pick<Opening2D, 'roomId' | 'wallIndex' | 'widthCm'>,
  rooms: Room2D[],
  snapCm: SnapMode,
  maxSnapDistanceCm = 140
): {
  roomId: string;
  wallIndex: number;
  distanceFromCornerCm: number;
  x: number;
  y: number;
} | null {
  const globalMatch = findClosestRoomAndWall(point, rooms, maxSnapDistanceCm);

  let currentProj: { room: Room2D; proj: WallProjection } | null = null;
  if (opening.roomId && opening.wallIndex !== undefined) {
    const currRoom = rooms.find((r) => r.id === opening.roomId);
    const seg = currRoom ? getWallSegments(currRoom.polygon)[opening.wallIndex] : undefined;
    if (currRoom && seg && seg.lengthCm > 0) {
      const dx = seg.end.x - seg.start.x;
      const dy = seg.end.y - seg.start.y;
      const lenSq = dx * dx + dy * dy;
      const tRaw = lenSq > 0 ? ((point.x - seg.start.x) * dx + (point.y - seg.start.y) * dy) / lenSq : 0;
      const t = Math.max(0, Math.min(1, tRaw));
      const px = seg.start.x + t * dx;
      const py = seg.start.y + t * dy;
      const distToWall = roundCm(Math.hypot(point.x - px, point.y - py));
      currentProj = {
        room: currRoom,
        proj: {
          wallIndex: seg.wallIndex,
          distanceFromCornerCm: roundCm(t * seg.lengthCm),
          distanceToWallCm: distToWall,
          projectedPoint: { x: roundCm(px), y: roundCm(py) },
          wallLengthCm: seg.lengthCm,
          angleRad: seg.angleRad,
        },
      };
    }
  }

  let chosenRoom: Room2D | null = null;
  let chosenWallIndex = 0;
  let chosenRawDist = 0;
  let chosenWallLength = 0;

  if (
    currentProj &&
    currentProj.proj.distanceToWallCm <= 45 &&
    (!globalMatch ||
      (globalMatch.room.id === currentProj.room.id &&
        globalMatch.projection.wallIndex === currentProj.proj.wallIndex) ||
      globalMatch.projection.distanceToWallCm > currentProj.proj.distanceToWallCm - 18)
  ) {
    chosenRoom = currentProj.room;
    chosenWallIndex = currentProj.proj.wallIndex;
    chosenRawDist = currentProj.proj.distanceFromCornerCm;
    chosenWallLength = currentProj.proj.wallLengthCm;
  } else if (globalMatch) {
    chosenRoom = globalMatch.room;
    chosenWallIndex = globalMatch.projection.wallIndex;
    chosenRawDist = globalMatch.projection.distanceFromCornerCm;
    chosenWallLength = globalMatch.projection.wallLengthCm;
  } else if (currentProj) {
    chosenRoom = currentProj.room;
    chosenWallIndex = currentProj.proj.wallIndex;
    chosenRawDist = currentProj.proj.distanceFromCornerCm;
    chosenWallLength = currentProj.proj.wallLengthCm;
  }

  if (!chosenRoom) return null;

  const snappedDist = snapCm > 0 ? snapValue(chosenRawDist, snapCm) : chosenRawDist;
  const clampedDist = clampOpeningDistanceCm(
    snappedDist,
    chosenWallLength,
    opening.widthCm
  );
  const projected = projectOnWall(chosenRoom.polygon, chosenWallIndex, clampedDist, 0);

  return {
    roomId: chosenRoom.id,
    wallIndex: chosenWallIndex,
    distanceFromCornerCm: clampedDist,
    x: projected.x,
    y: projected.y,
  };
}

/**
 * Busca otra estancia que comparta el mismo tabique paralelo junto al punto dado
 * para poder cambiar un elemento MEP a la cara opuesta en 1 clic.
 */
export function findSharedWallAdjacentRoom(
  currentRoomId: string | undefined,
  currentWallIndex: number | undefined,
  point: Point2D,
  rooms: Room2D[],
  maxPartitionThicknessCm = 28
): {
  room: Room2D;
  wallIndex: number;
  distanceFromCornerCm: number;
  projectedPoint: Point2D;
} | null {
  if (!currentRoomId || currentWallIndex === undefined) return null;
  const currentRoom = rooms.find((r) => r.id === currentRoomId);
  if (!currentRoom) return null;
  const currentSeg = getWallSegments(currentRoom.polygon)[currentWallIndex];
  if (!currentSeg) return null;

  let best: {
    room: Room2D;
    wallIndex: number;
    distanceFromCornerCm: number;
    distanceToWallCm: number;
    projectedPoint: Point2D;
  } | null = null;

  for (const other of rooms) {
    if (other.id === currentRoom.id) continue;
    const otherSegs = getWallSegments(other.polygon);
    for (const seg of otherSegs) {
      const cosDiff = Math.abs(Math.cos(seg.angleRad - currentSeg.angleRad));
      if (cosDiff < 0.92) continue;

      const dx = seg.end.x - seg.start.x;
      const dy = seg.end.y - seg.start.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq <= 0) continue;
      const tRaw = ((point.x - seg.start.x) * dx + (point.y - seg.start.y) * dy) / lenSq;
      if (tRaw < -0.05 || tRaw > 1.05) continue;
      const t = Math.max(0, Math.min(1, tRaw));
      const px = seg.start.x + t * dx;
      const py = seg.start.y + t * dy;
      const dist = roundCm(Math.hypot(point.x - px, point.y - py));

      if (dist <= maxPartitionThicknessCm && (!best || dist < best.distanceToWallCm)) {
        best = {
          room: other,
          wallIndex: seg.wallIndex,
          distanceFromCornerCm: roundCm(t * seg.lengthCm),
          distanceToWallCm: dist,
          projectedPoint: { x: roundCm(px), y: roundCm(py) },
        };
      }
    }
  }

  return best
    ? {
        room: best.room,
        wallIndex: best.wallIndex,
        distanceFromCornerCm: best.distanceFromCornerCm,
        projectedPoint: best.projectedPoint,
      }
    : null;
}

export function syncAnchoredItemsToRoom(
  room: Room2D,
  openings: Opening2D[],
  mepElements: MepElement2D[],
  scaleFactor = 1
): { openings: Opening2D[]; mepElements: MepElement2D[] } {
  const nextOpenings = openings.map((op) => {
    if (op.roomId !== room.id || op.wallIndex === undefined) return op;
    const rawDist = (op.distanceFromCornerCm ?? 0) * scaleFactor;
    const proj = projectOnWall(room.polygon, op.wallIndex, rawDist, 0);
    return {
      ...op,
      distanceFromCornerCm: proj.clampedDistanceCm,
      x: proj.x,
      y: proj.y,
    };
  });

  const nextMep = mepElements.map((el) => {
    if (el.roomId !== room.id || el.mount !== 'wall' || el.wallIndex === undefined) {
      return el;
    }
    const rawDist = (el.distanceFromCornerCm ?? 0) * scaleFactor;
    const proj = projectOnWall(room.polygon, el.wallIndex, rawDist, 0);
    return {
      ...el,
      distanceFromCornerCm: proj.clampedDistanceCm,
      x: proj.x,
      y: proj.y,
    };
  });

  return { openings: nextOpenings, mepElements: nextMep };
}
