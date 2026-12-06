import Decimal from 'decimal.js';
import type {
  ComputedRouteSegment,
  FloorLevel,
  FloorplanQuantityTakeoff,
  MepElement2D,
  MepElementType,
  Opening2D,
  Point2D,
  QuantityTakeoffLine,
  Room2D,
  RouteLineKind,
  RoutingMode,
} from '../types/floorplan';
import {
  distanceBetween,
  findClosestWallProjection,
  getPolygonBounds,
  getWallSegments,
  roundCm,
} from './geometry';
import { SWITCH_ROCKER_LABELS } from './mep-catalog';

const C1_LIGHTING_TYPES: ReadonlySet<MepElementType> = new Set([
  'switch_1',
  'switch_2',
  'double_mixed',
  'commutator',
  'pushbutton',
  'light_point',
  'led_strip',
]);

const C2_SOCKET_TYPES: ReadonlySet<MepElementType> = new Set([
  'socket_1',
  'socket_2',
  'socket_3',
  'socket_4',
]);

export interface RoutingEngineResult {
  segments: ComputedRouteSegment[];
  takeoff: FloorplanQuantityTakeoff;
}

export function applyContingencyMeters(
  netMeters: Decimal,
  contingencyPercent: number
): Decimal {
  const safePercent = Math.max(0, Math.min(100, contingencyPercent));
  const multiplier = new Decimal(1).plus(new Decimal(safePercent).div(100));
  return netMeters.times(multiplier).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Construye una polilínea estrictamente ortogonal (solo segmentos horizontales y verticales)
 * con desplazamiento paralelo opcional para distinguir líneas paralelas (AF/ACS, C1/C2, Ida/Retorno).
 */
export function buildOrthogonalPath(
  from: Point2D,
  to: Point2D,
  parallelOffsetCm = 0
): Point2D[] {
  const fx = roundCm(from.x + parallelOffsetCm);
  const fy = roundCm(from.y + parallelOffsetCm);
  const tx = roundCm(to.x + parallelOffsetCm);
  const ty = roundCm(to.y + parallelOffsetCm);

  if (Math.abs(fx - tx) < 0.2 && Math.abs(fy - ty) < 0.2) {
    return [{ x: fx, y: fy }];
  }

  if (Math.abs(fx - tx) < 0.2 || Math.abs(fy - ty) < 0.2) {
    return [
      { x: fx, y: fy },
      { x: tx, y: ty },
    ];
  }

  const midX = roundCm((fx + tx) / 2);
  return [
    { x: fx, y: fy },
    { x: midX, y: fy },
    { x: midX, y: ty },
    { x: tx, y: ty },
  ];
}

function getFloorAnchorFallback(rooms: Room2D[], openings: Opening2D[]): Point2D {
  const door = openings.find((op) => op.kind === 'door' || op.kind === 'passage');
  if (door) return { x: door.x, y: door.y };
  if (rooms.length > 0 && rooms[0].polygon.length > 0) {
    return { x: rooms[0].polygon[0].x, y: rooms[0].polygon[0].y };
  }
  const allPts = rooms.flatMap((r) => r.polygon);
  if (allPts.length > 0) {
    const bounds = getPolygonBounds(allPts);
    return { x: roundCm(bounds.minX), y: roundCm(bounds.minY) };
  }
  return { x: 100, y: 100 };
}

/**
 * Cota reglamentaria de franja alta en pared (REBT ITC-BT-19 / ITC-BT-21) en modo Sin falso techo:
 * 20–30 cm bajo techo, siempre por encima de los dinteles estándar de puertas (203 cm) y pasos (210 cm).
 */
export function getUpperWallBandCm(ceilingHeightCm: number): number {
  const safeCeiling = Math.max(220, ceilingHeightCm);
  return Math.min(safeCeiling - 10, Math.max(220, safeCeiling - 25));
}

function getRoomEntryNode(
  room: Room2D,
  openings: Opening2D[],
  ceilingHeightCm: number
): { point: Point2D; heightCm: number } {
  const door = openings.find(
    (op) => op.roomId === room.id && (op.kind === 'door' || op.kind === 'passage')
  );
  const heightCm = getUpperWallBandCm(ceilingHeightCm);
  if (door) {
    // Anclar junto a la jamba del hueco sobre la pared (evitar centro del vano o centro vacío)
    if (door.wallIndex !== undefined) {
      const seg = getWallSegments(room.polygon)[door.wallIndex];
      if (seg && seg.lengthCm > 0) {
        const dist = door.distanceFromCornerCm ?? seg.lengthCm / 2;
        const jambDist =
          dist - door.widthCm / 2 >= 15
            ? dist - door.widthCm / 2 - 10
            : Math.min(seg.lengthCm - 5, dist + door.widthCm / 2 + 10);
        const t = Math.max(0, Math.min(1, jambDist / seg.lengthCm));
        return {
          point: {
            x: roundCm(seg.start.x + (seg.end.x - seg.start.x) * t),
            y: roundCm(seg.start.y + (seg.end.y - seg.start.y) * t),
          },
          heightCm,
        };
      }
    }
    return { point: { x: door.x, y: door.y }, heightCm };
  }
  // Sin puerta ni caja: usar esquina sobre pared (nunca el centro geométrico vacío)
  const wallCorner = room.polygon[0] ?? { x: 100, y: 100 };
  return { point: { x: wallCorner.x, y: wallCorner.y }, heightCm };
}

function getOpeningVerticalSpanCm(op: Opening2D): { bottomCm: number; topCm: number } {
  const bottomCm = op.kind === 'window' ? (op.sillHeightCm ?? 95) : 0;
  return { bottomCm, topCm: bottomCm + op.heightCm };
}

function doesSpanCrossOpeningAtElevation(
  roomId: string,
  wallIndex: number,
  d1: number,
  d2: number,
  openings: Opening2D[],
  ceilingHeightCm = 260,
  isUpperWallBand = false
): Opening2D | undefined {
  const minD = Math.min(d1, d2);
  const maxD = Math.max(d1, d2);
  for (const op of openings) {
    if (
      op.roomId !== roomId ||
      op.wallIndex !== wallIndex ||
      op.distanceFromCornerCm === undefined
    ) {
      continue;
    }
    if (isUpperWallBand) {
      // En franja alta (20-30 cm bajo techo), puertas (203 cm) y pasos (210 cm) quedan por debajo;
      // solo bloquea el paso horizontal un hueco que suba prácticamente hasta el techo.
      if (op.kind !== 'door' && op.kind !== 'passage' && op.kind !== 'window') {
        continue;
      }
      const { topCm } = getOpeningVerticalSpanCm(op);
      if (topCm < ceilingHeightCm - 10) {
        continue;
      }
    } else if (op.kind !== 'door' && op.kind !== 'passage') {
      continue;
    }
    if (op.distanceFromCornerCm > minD && op.distanceFromCornerCm < maxD) {
      return op;
    }
  }
  return undefined;
}

/**
 * Construye una polilínea pegada al perímetro interior de la estancia cuando origen y destino
 * descansan sobre paredes del mismo recinto, evitando cruzar el centro vacío y optimizando
 * los dinteles en modo 'floor' (Sin falso techo).
 */
export function buildPerimeterRoomPath(
  room: Room2D,
  from: Point2D,
  to: Point2D,
  openings: Opening2D[],
  routingMode: RoutingMode,
  parallelOffsetCm = 0,
  options?: {
    routeZCm?: number;
    ceilingHeightCm?: number;
    isUpperWallBand?: boolean;
  }
): { points: Point2D[]; avoidsFloorVoid: boolean; crossedOpeningTopCm?: number } | null {
  const segments = getWallSegments(room.polygon);
  if (segments.length < 3) return null;

  const pFrom = findClosestWallProjection(from, room.polygon);
  const pTo = findClosestWallProjection(to, room.polygon);
  if (!pFrom || !pTo) return null;
  if (pFrom.distanceToWallCm > 20 || pTo.distanceToWallCm > 20) return null;

  const ceilingHeightCm = options?.ceilingHeightCm ?? room.ceilingHeightCm ?? 260;
  const isUpperWallBand = Boolean(options?.isUpperWallBand);
  const routeZCm = options?.routeZCm ?? (isUpperWallBand ? getUpperWallBandCm(ceilingHeightCm) : 0);

  const insetCm = parallelOffsetCm;
  const offsetOnSeg = (pt: Point2D, wallIndex: number): Point2D => {
    const seg = segments[wallIndex];
    if (!seg || insetCm === 0) return { x: roundCm(pt.x), y: roundCm(pt.y) };
    return {
      x: roundCm(pt.x + seg.normalInward.x * insetCm),
      y: roundCm(pt.y + seg.normalInward.y * insetCm),
    };
  };

  const n = segments.length;

  const buildDirectional = (forward: boolean) => {
    const pts: Point2D[] = [offsetOnSeg(pFrom.projectedPoint, pFrom.wallIndex)];
    let lengthCm = 0;
    let crossesFloorOpening = false;
    let maxCrossedTopCm = 0;

    if (pFrom.wallIndex === pTo.wallIndex) {
      const sameDir = forward
        ? pTo.distanceFromCornerCm >= pFrom.distanceFromCornerCm
        : pTo.distanceFromCornerCm <= pFrom.distanceFromCornerCm;

      if (sameDir) {
        lengthCm = Math.abs(pTo.distanceFromCornerCm - pFrom.distanceFromCornerCm);
        if (routingMode === 'floor') {
          const op = doesSpanCrossOpeningAtElevation(
            room.id,
            pFrom.wallIndex,
            pFrom.distanceFromCornerCm,
            pTo.distanceFromCornerCm,
            openings,
            ceilingHeightCm,
            isUpperWallBand
          );
          if (op) {
            crossesFloorOpening = true;
            maxCrossedTopCm = Math.max(maxCrossedTopCm, getOpeningVerticalSpanCm(op).topCm);
          }
        }
        pts.push(offsetOnSeg(pTo.projectedPoint, pTo.wallIndex));
        return { pts, lengthCm, crossesFloorOpening, maxCrossedTopCm };
      }
    }

    let currWall = pFrom.wallIndex;
    let currDist = pFrom.distanceFromCornerCm;
    let steps = 0;

    while (steps <= n) {
      steps += 1;
      const seg = segments[currWall];
      const targetEndDist = forward ? seg.lengthCm : 0;

      if (currWall === pTo.wallIndex && steps > 1) {
        const segLen = Math.abs(pTo.distanceFromCornerCm - currDist);
        lengthCm += segLen;
        if (routingMode === 'floor') {
          const op = doesSpanCrossOpeningAtElevation(
            room.id,
            currWall,
            currDist,
            pTo.distanceFromCornerCm,
            openings,
            ceilingHeightCm,
            isUpperWallBand
          );
          if (op) {
            crossesFloorOpening = true;
            maxCrossedTopCm = Math.max(maxCrossedTopCm, getOpeningVerticalSpanCm(op).topCm);
          }
        }
        pts.push(offsetOnSeg(pTo.projectedPoint, currWall));
        break;
      }

      lengthCm += Math.abs(targetEndDist - currDist);
      if (routingMode === 'floor') {
        const op = doesSpanCrossOpeningAtElevation(
          room.id,
          currWall,
          currDist,
          targetEndDist,
          openings,
          ceilingHeightCm,
          isUpperWallBand
        );
        if (op) {
          crossesFloorOpening = true;
          maxCrossedTopCm = Math.max(maxCrossedTopCm, getOpeningVerticalSpanCm(op).topCm);
        }
      }

      const cornerPt = forward ? seg.end : seg.start;
      pts.push(offsetOnSeg(cornerPt, currWall));

      currWall = forward ? (currWall + 1) % n : (currWall - 1 + n) % n;
      currDist = forward ? 0 : segments[currWall].lengthCm;

      if (currWall === pTo.wallIndex) {
        const segLen = Math.abs(pTo.distanceFromCornerCm - currDist);
        lengthCm += segLen;
        if (routingMode === 'floor') {
          const op = doesSpanCrossOpeningAtElevation(
            room.id,
            currWall,
            currDist,
            pTo.distanceFromCornerCm,
            openings,
            ceilingHeightCm,
            isUpperWallBand
          );
          if (op) {
            crossesFloorOpening = true;
            maxCrossedTopCm = Math.max(maxCrossedTopCm, getOpeningVerticalSpanCm(op).topCm);
          }
        }
        pts.push(offsetOnSeg(pTo.projectedPoint, currWall));
        break;
      }
    }

    return { pts, lengthCm, crossesFloorOpening, maxCrossedTopCm };
  };

  const fwd = buildDirectional(true);
  const bwd = buildDirectional(false);

  const getEffectiveCostCm = (dir: ReturnType<typeof buildDirectional>): number => {
    if (routingMode !== 'floor' || !dir.crossesFloorOpening) {
      return dir.lengthCm;
    }
    const lintelHeight = dir.maxCrossedTopCm + 10;
    const detourVerticalCm = Math.max(0, lintelHeight - routeZCm) * 2;
    return new Decimal(dir.lengthCm).plus(detourVerticalCm).toNumber();
  };

  let chosen = fwd;
  if (routingMode === 'floor' && !isUpperWallBand) {
    // En zócalo/roza baja, elegir el recorrido con menor longitud total real (evitando vueltas
    // absurdas por el perímetro opuesto si cruzar sobre el dintel resulta más corto).
    chosen = getEffectiveCostCm(bwd) < getEffectiveCostCm(fwd) ? bwd : fwd;
  } else {
    // En falso techo o franja alta de pared (C1 sobre dinteles), elegir el tramo perimetral más corto.
    chosen = bwd.lengthCm < fwd.lengthCm ? bwd : fwd;
  }

  // Limpiar puntos duplicados consecutivos
  const compact: Point2D[] = [];
  for (const pt of chosen.pts) {
    const prev = compact[compact.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.5) {
      compact.push(pt);
    }
  }

  return {
    points: compact.length > 0 ? compact : [from, to],
    avoidsFloorVoid: !chosen.crossesFloorOpening,
    crossedOpeningTopCm:
      chosen.crossesFloorOpening && chosen.maxCrossedTopCm > 0
        ? chosen.maxCrossedTopCm
        : undefined,
  };
}

function computeDetourAndVertical(
  fromPos: Point2D,
  toPos: Point2D,
  fromZCm: number,
  toZCm: number,
  routeZCm: number,
  routingMode: RoutingMode,
  openings: Opening2D[],
  fromEl?: MepElement2D,
  toEl?: MepElement2D
): { verticalCm: Decimal; detourCount: number } {
  let verticalCm = Decimal.abs(new Decimal(routeZCm).minus(fromZCm)).plus(
    Decimal.abs(new Decimal(routeZCm).minus(toZCm))
  );
  let detourCount = 0;

  if (
    fromEl?.roomId &&
    toEl?.roomId &&
    fromEl.roomId === toEl.roomId &&
    fromEl.wallIndex !== undefined &&
    fromEl.wallIndex === toEl.wallIndex &&
    fromEl.distanceFromCornerCm !== undefined &&
    toEl.distanceFromCornerCm !== undefined
  ) {
    const minD = Math.min(fromEl.distanceFromCornerCm, toEl.distanceFromCornerCm);
    const maxD = Math.max(fromEl.distanceFromCornerCm, toEl.distanceFromCornerCm);

    for (const op of openings) {
      if (
        op.roomId !== fromEl.roomId ||
        op.wallIndex !== fromEl.wallIndex ||
        op.distanceFromCornerCm === undefined ||
        (op.kind !== 'door' && op.kind !== 'passage' && op.kind !== 'window')
      ) {
        continue;
      }
      if (op.distanceFromCornerCm > minD && op.distanceFromCornerCm < maxD) {
        const opBottom = op.kind === 'window' ? (op.sillHeightCm ?? 95) : 0;
        const opTop = opBottom + op.heightCm;
        detourCount += 1;

        if (routingMode === 'ceiling' && routeZCm >= opBottom && routeZCm < opTop) {
          const lintelHeight = opTop + 10;
          verticalCm = verticalCm.plus(
            new Decimal(lintelHeight).minus(routeZCm).times(2)
          );
        } else if (routingMode === 'floor' && op.kind === 'window' && routeZCm >= opBottom && routeZCm < opTop) {
          verticalCm = verticalCm.plus(new Decimal(20));
        } else if (routingMode === 'floor' && (op.kind === 'door' || op.kind === 'passage') && routeZCm < opTop) {
          const lintelHeight = opTop + 10;
          verticalCm = verticalCm.plus(
            new Decimal(lintelHeight).minus(routeZCm).times(2)
          );
        }
      }
    }
  } else {
    // Cruces entre puntos distintos: si pasa cerca de una puerta en modo techo y altura de tendido baja
    for (const op of openings) {
      if (op.kind !== 'door' && op.kind !== 'passage' && op.kind !== 'window') continue;
      const dLine =
        Math.hypot(toPos.x - fromPos.x, toPos.y - fromPos.y) > 0
          ? distancePointToSegment(op, fromPos, toPos)
          : Infinity;
      if (dLine < 25) {
        detourCount += 1;
      }
    }
  }

  return { verticalCm, detourCount };
}

function distancePointToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return distanceBetween(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function createRouteSegment(params: {
  id: string;
  trade: ComputedRouteSegment['trade'];
  kind: RouteLineKind;
  label: string;
  fromPos: Point2D;
  toPos: Point2D;
  fromZCm: number;
  toZCm: number;
  routeZCm: number;
  routingMode: RoutingMode;
  contingencyPercent: number;
  parallelOffsetCm?: number;
  openings: Opening2D[];
  room?: Room2D;
  fromEl?: MepElement2D;
  toEl?: MepElement2D;
  usesProvisionalOrigin?: boolean;
}): ComputedRouteSegment {
  const isUpperWallBand =
    params.routingMode === 'floor' && params.kind === 'elec_c1_lighting';
  const roomCeilingCm = params.room?.ceilingHeightCm ?? 260;

  let perimeterCandidate = params.room
    ? buildPerimeterRoomPath(
        params.room,
        params.fromPos,
        params.toPos,
        params.openings,
        params.routingMode,
        params.parallelOffsetCm ?? 0,
        {
          routeZCm: params.routeZCm,
          ceilingHeightCm: roomCeilingCm,
          isUpperWallBand,
        }
      )
    : null;

  let ceilingLegStartIndex: number | undefined;
  let points: Point2D[];

  if (perimeterCandidate) {
    points = perimeterCandidate.points;
  } else if (params.room && isUpperWallBand) {
    const pFrom = findClosestWallProjection(params.fromPos, params.room.polygon);
    const pTo = findClosestWallProjection(params.toPos, params.room.polygon);
    if (pFrom && pTo && pFrom.distanceToWallCm <= 20 && pTo.distanceToWallCm > 20) {
      const wallCandidate = buildPerimeterRoomPath(
        params.room,
        params.fromPos,
        pTo.projectedPoint,
        params.openings,
        params.routingMode,
        params.parallelOffsetCm ?? 0,
        {
          routeZCm: params.routeZCm,
          ceilingHeightCm: roomCeilingCm,
          isUpperWallBand: true,
        }
      );
      if (wallCandidate && wallCandidate.points.length > 0) {
        perimeterCandidate = wallCandidate;
        const pivot = wallCandidate.points[wallCandidate.points.length - 1];
        const ceilingLeg = buildOrthogonalPath(pivot, params.toPos, 0);
        ceilingLegStartIndex = wallCandidate.points.length - 1;
        points = [...wallCandidate.points, ...ceilingLeg.slice(1)];
      } else {
        points = buildOrthogonalPath(
          params.fromPos,
          params.toPos,
          params.parallelOffsetCm ?? 0
        );
      }
    } else {
      points = buildOrthogonalPath(
        params.fromPos,
        params.toPos,
        params.parallelOffsetCm ?? 0
      );
    }
  } else {
    points = buildOrthogonalPath(
      params.fromPos,
      params.toPos,
      params.parallelOffsetCm ?? 0
    );
  }

  let horizCm = new Decimal(0);
  for (let i = 0; i < points.length - 1; i += 1) {
    const dx = Decimal.abs(new Decimal(points[i + 1].x).minus(points[i].x));
    const dy = Decimal.abs(new Decimal(points[i + 1].y).minus(points[i].y));
    horizCm = horizCm.plus(dx).plus(dy);
  }

  let { verticalCm, detourCount } = computeDetourAndVertical(
    params.fromPos,
    params.toPos,
    params.fromZCm,
    params.toZCm,
    params.routeZCm,
    params.routingMode,
    params.openings,
    params.fromEl,
    params.toEl
  );

  // Evitar doble conteo de dintel si ya lo computó computeDetourAndVertical en la misma pared
  if (
    detourCount === 0 &&
    perimeterCandidate &&
    !perimeterCandidate.avoidsFloorVoid &&
    perimeterCandidate.crossedOpeningTopCm
  ) {
    detourCount = Math.max(detourCount, 1);
    const lintelHeight = perimeterCandidate.crossedOpeningTopCm + 10;
    verticalCm = verticalCm.plus(
      new Decimal(Math.max(0, lintelHeight - params.routeZCm)).times(2)
    );
  }

  const horizontalMeters = horizCm.div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const verticalMeters = verticalCm.div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const netMeters = horizCm
    .plus(verticalCm)
    .div(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const grossMeters = applyContingencyMeters(netMeters, params.contingencyPercent);

  return {
    id: params.id,
    trade: params.trade,
    kind: params.kind,
    label: params.label,
    points,
    fromZCm: params.fromZCm,
    toZCm: params.toZCm,
    routeZCm: params.routeZCm,
    ceilingLegStartIndex,
    horizontalMeters: horizontalMeters.toNumber(),
    verticalMeters: verticalMeters.toNumber(),
    netMeters: netMeters.toNumber(),
    grossMeters: grossMeters.toNumber(),
    fromElementId: params.fromEl?.id,
    toElementId: params.toEl?.id,
    usesProvisionalOrigin: params.usesProvisionalOrigin,
    detourCount,
  };
}

function findNearestElement(
  target: Point2D,
  candidates: MepElement2D[]
): MepElement2D | undefined {
  let best: MepElement2D | undefined;
  let bestDist = Infinity;
  for (const cand of candidates) {
    const d = distanceBetween(target, cand);
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return best;
}

/**
 * Motor de Trazado Ortogonal 2D+Z y Mediciones con `decimal.js`.
 */
export function computeFloorplanRouting(
  floor: FloorLevel,
  rooms: Room2D[],
  openings: Opening2D[],
  mepElements: MepElement2D[],
  contingencyPercent = 12
): RoutingEngineResult {
  const routingMode: RoutingMode = floor.routingMode ?? 'floor';
  const safeContingency = Math.max(0, Math.min(100, contingencyPercent));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const fallbackAnchor = getFloorAnchorFallback(rooms, openings);

  const getRouteElevationCm = (roomId?: string, kind?: RouteLineKind): number => {
    const room = roomId ? roomById.get(roomId) : undefined;
    const roomCeilingCm = room?.ceilingHeightCm ?? floor.defaultCeilingHeightCm;
    if (routingMode === 'floor') {
      // En modo Sin falso techo (Rozas), el circuito de alumbrado C1 discurre por la franja alta
      // reglamentaria de la pared (20-30 cm bajo techo, por encima de dinteles de puertas).
      return kind === 'elec_c1_lighting' ? getUpperWallBandCm(roomCeilingCm) : 0;
    }
    if (floor.falseCeilingHeightCm && floor.falseCeilingHeightCm > 0) {
      return floor.falseCeilingHeightCm;
    }
    return roomCeilingCm;
  };

  const segments: ComputedRouteSegment[] = [];

  // ── 1. ELECTRICIDAD (C1 Alumbrado vs C2 Fuerza) ───────────────────────────
  const cgmp = mepElements.find((el) => el.type === 'cgmp');
  const cgmpPos: Point2D = cgmp ? { x: cgmp.x, y: cgmp.y } : fallbackAnchor;
  const cgmpZCm = cgmp ? cgmp.heightFromFloorCm : 160;
  const cgmpProvisional = !cgmp;

  const junctionBoxes = mepElements.filter((el) => el.type === 'junction_box');
  const c1Targets = mepElements.filter((el) => C1_LIGHTING_TYPES.has(el.type));
  const c2Targets = mepElements.filter((el) => C2_SOCKET_TYPES.has(el.type));

  const groupKeys = new Set<string>();
  for (const el of [...c1Targets, ...c2Targets]) {
    groupKeys.add(el.roomId ?? '__unassigned__');
  }

  for (const groupKey of groupKeys) {
    const room = groupKey !== '__unassigned__' ? roomById.get(groupKey) : undefined;
    const roomJBox = junctionBoxes.find((jb) =>
      groupKey === '__unassigned__' ? !jb.roomId : jb.roomId === groupKey
    );

    const routeZCmC1 = getRouteElevationCm(room?.id, 'elec_c1_lighting');
    const routeZCmC2 = getRouteElevationCm(room?.id, 'elec_c2_sockets');
    let hubPos: Point2D;
    let hubZCm: number;
    let hubEl: MepElement2D | undefined;
    let hubProvisional = cgmpProvisional;

    if (roomJBox) {
      hubPos = { x: roomJBox.x, y: roomJBox.y };
      hubZCm = roomJBox.heightFromFloorCm;
      hubEl = roomJBox;
    } else if (room) {
      const virtualNode = getRoomEntryNode(room, openings, room.ceilingHeightCm);
      hubPos = virtualNode.point;
      hubZCm = virtualNode.heightCm;
      hubProvisional = true;
    } else {
      hubPos = cgmpPos;
      hubZCm = cgmpZCm;
    }

    const roomC1 = c1Targets.filter((el) =>
      groupKey === '__unassigned__' ? !el.roomId : el.roomId === groupKey
    );
    const roomC2 = c2Targets.filter((el) =>
      groupKey === '__unassigned__' ? !el.roomId : el.roomId === groupKey
    );

    // Sin CGMP ni Caja de Registro en la estancia: encadenar elementos por el perímetro sin lanzar líneas al centro vacío
    if (!cgmp && !roomJBox && room) {
      if (roomC1.length > 1) {
        for (let i = 0; i < roomC1.length - 1; i += 1) {
          const fromEl = roomC1[i];
          const toEl = roomC1[i + 1];
          segments.push(
            createRouteSegment({
              id: `elec-c1-perim-${fromEl.id}-${toEl.id}`,
              trade: 'electricidad',
              kind: 'elec_c1_lighting',
              label: `C1 Alumbrado (Perímetro ${room.name}) → ${toEl.label || toEl.type}`,
              fromPos: { x: fromEl.x, y: fromEl.y },
              toPos: { x: toEl.x, y: toEl.y },
              fromZCm: fromEl.heightFromFloorCm,
              toZCm: toEl.heightFromFloorCm,
              routeZCm: routeZCmC1,
              routingMode,
              contingencyPercent: safeContingency,
              parallelOffsetCm: -3,
              openings,
              room,
              fromEl,
              toEl,
              usesProvisionalOrigin: true,
            })
          );
        }
      }
      if (roomC2.length > 1) {
        for (let i = 0; i < roomC2.length - 1; i += 1) {
          const fromEl = roomC2[i];
          const toEl = roomC2[i + 1];
          segments.push(
            createRouteSegment({
              id: `elec-c2-perim-${fromEl.id}-${toEl.id}`,
              trade: 'electricidad',
              kind: 'elec_c2_sockets',
              label: `C2 Tomas (Perímetro ${room.name}) → ${toEl.label || toEl.type}`,
              fromPos: { x: fromEl.x, y: fromEl.y },
              toPos: { x: toEl.x, y: toEl.y },
              fromZCm: fromEl.heightFromFloorCm,
              toZCm: toEl.heightFromFloorCm,
              routeZCm: routeZCmC2,
              routingMode,
              contingencyPercent: safeContingency,
              parallelOffsetCm: 3,
              openings,
              room,
              fromEl,
              toEl,
              usesProvisionalOrigin: true,
            })
          );
        }
      }
      continue;
    }

    // Troncales CGMP -> Caja de registro / nodo de estancia
    if (roomC1.length > 0 && distanceBetween(cgmpPos, hubPos) >= 1) {
      segments.push(
        createRouteSegment({
          id: `elec-trunk-c1-${groupKey}`,
          trade: 'electricidad',
          kind: 'elec_c1_lighting',
          label: `Troncal C1 Alumbrado (${room?.name ?? 'General'})`,
          fromPos: cgmpPos,
          toPos: hubPos,
          fromZCm: cgmpZCm,
          toZCm: hubZCm,
          routeZCm: routeZCmC1,
          routingMode,
          contingencyPercent: safeContingency,
          parallelOffsetCm: -4,
          openings,
          room: cgmp?.roomId && cgmp.roomId === room?.id ? room : undefined,
          fromEl: cgmp,
          toEl: hubEl,
          usesProvisionalOrigin: hubProvisional,
        })
      );
    }

    if (roomC2.length > 0 && distanceBetween(cgmpPos, hubPos) >= 1) {
      segments.push(
        createRouteSegment({
          id: `elec-trunk-c2-${groupKey}`,
          trade: 'electricidad',
          kind: 'elec_c2_sockets',
          label: `Troncal C2 Fuerza (${room?.name ?? 'General'})`,
          fromPos: cgmpPos,
          toPos: hubPos,
          fromZCm: cgmpZCm,
          toZCm: hubZCm,
          routeZCm: routeZCmC2,
          routingMode,
          contingencyPercent: safeContingency,
          parallelOffsetCm: 4,
          openings,
          room: cgmp?.roomId && cgmp.roomId === room?.id ? room : undefined,
          fromEl: cgmp,
          toEl: hubEl,
          usesProvisionalOrigin: hubProvisional,
        })
      );
    }

    // Derivaciones individuales a cada punto C1 / C2
    for (const target of roomC1) {
      segments.push(
        createRouteSegment({
          id: `elec-c1-${target.id}`,
          trade: 'electricidad',
          kind: 'elec_c1_lighting',
          label: `C1 Alumbrado → ${target.label || target.type}`,
          fromPos: hubPos,
          toPos: { x: target.x, y: target.y },
          fromZCm: hubZCm,
          toZCm: target.heightFromFloorCm,
          routeZCm: getRouteElevationCm(target.roomId, 'elec_c1_lighting'),
          routingMode,
          contingencyPercent: safeContingency,
          parallelOffsetCm: -3,
          openings,
          room,
          fromEl: hubEl,
          toEl: target,
          usesProvisionalOrigin: hubProvisional,
        })
      );
    }

    for (const target of roomC2) {
      segments.push(
        createRouteSegment({
          id: `elec-c2-${target.id}`,
          trade: 'electricidad',
          kind: 'elec_c2_sockets',
          label: `C2 Tomas → ${target.label || target.type}`,
          fromPos: hubPos,
          toPos: { x: target.x, y: target.y },
          fromZCm: hubZCm,
          toZCm: target.heightFromFloorCm,
          routeZCm: getRouteElevationCm(target.roomId, 'elec_c2_sockets'),
          routingMode,
          contingencyPercent: safeContingency,
          parallelOffsetCm: 3,
          openings,
          room,
          fromEl: hubEl,
          toEl: target,
          usesProvisionalOrigin: hubProvisional,
        })
      );
    }
  }

  // ── 2. FONTANERÍA (AF, ACS y Desagüe PVC) ────────────────────────────────
  const boiler = mepElements.find((el) => el.type === 'boiler_heater');
  const manifold = mepElements.find((el) => el.type === 'manifold');
  const supplyOrigin = manifold ?? boiler;
  const supplyPos: Point2D = supplyOrigin
    ? { x: supplyOrigin.x, y: supplyOrigin.y }
    : fallbackAnchor;
  const supplyZCm = supplyOrigin ? supplyOrigin.heightFromFloorCm : 120;
  const supplyProvisional = !supplyOrigin;

  // Si hay caldera y colector, enlazar caldera -> colector (AF + ACS)
  if (boiler && manifold && boiler.id !== manifold.id) {
    const zCm = getRouteElevationCm(manifold.roomId ?? boiler.roomId);
    segments.push(
      createRouteSegment({
        id: `water-main-af-${boiler.id}-${manifold.id}`,
        trade: 'fontaneria',
        kind: 'water_af',
        label: 'Alimentación AF Caldera → Colector',
        fromPos: { x: boiler.x, y: boiler.y },
        toPos: { x: manifold.x, y: manifold.y },
        fromZCm: boiler.heightFromFloorCm,
        toZCm: manifold.heightFromFloorCm,
        routeZCm: zCm,
        routingMode,
        contingencyPercent: safeContingency,
        parallelOffsetCm: -3,
        openings,
        fromEl: boiler,
        toEl: manifold,
      }),
      createRouteSegment({
        id: `water-main-acs-${boiler.id}-${manifold.id}`,
        trade: 'fontaneria',
        kind: 'water_acs',
        label: 'Alimentación ACS Caldera → Colector',
        fromPos: { x: boiler.x, y: boiler.y },
        toPos: { x: manifold.x, y: manifold.y },
        fromZCm: boiler.heightFromFloorCm,
        toZCm: manifold.heightFromFloorCm,
        routeZCm: zCm,
        routingMode,
        contingencyPercent: safeContingency,
        parallelOffsetCm: 3,
        openings,
        fromEl: boiler,
        toEl: manifold,
      })
    );
  }

  const waterAfAcsTargets = mepElements.filter((el) => el.type === 'water_af_acs');
  const waterAfOnlyTargets = mepElements.filter((el) => el.type === 'water_af_only');

  for (const target of waterAfAcsTargets) {
    const zCm = getRouteElevationCm(target.roomId);
    segments.push(
      createRouteSegment({
        id: `water-af-${target.id}`,
        trade: 'fontaneria',
        kind: 'water_af',
        label: `Agua Fría (AF) → ${target.label || 'Toma AF+ACS'}`,
        fromPos: supplyPos,
        toPos: { x: target.x, y: target.y },
        fromZCm: supplyZCm,
        toZCm: target.heightFromFloorCm,
        routeZCm: zCm,
        routingMode,
        contingencyPercent: safeContingency,
        parallelOffsetCm: -3,
        openings,
        fromEl: supplyOrigin,
        toEl: target,
        usesProvisionalOrigin: supplyProvisional,
      }),
      createRouteSegment({
        id: `water-acs-${target.id}`,
        trade: 'fontaneria',
        kind: 'water_acs',
        label: `Agua Caliente (ACS) → ${target.label || 'Toma AF+ACS'}`,
        fromPos: supplyPos,
        toPos: { x: target.x, y: target.y },
        fromZCm: supplyZCm,
        toZCm: target.heightFromFloorCm,
        routeZCm: zCm,
        routingMode,
        contingencyPercent: safeContingency,
        parallelOffsetCm: 3,
        openings,
        fromEl: supplyOrigin,
        toEl: target,
        usesProvisionalOrigin: supplyProvisional,
      })
    );
  }

  // Toma Solo AF: 1 sola línea AF azul (sin duplicar ACS)
  for (const target of waterAfOnlyTargets) {
    const zCm = getRouteElevationCm(target.roomId);
    segments.push(
      createRouteSegment({
        id: `water-af-only-${target.id}`,
        trade: 'fontaneria',
        kind: 'water_af',
        label: `Solo Agua Fría (AF) → ${target.label || 'Lavadora/Lavav.'}`,
        fromPos: supplyPos,
        toPos: { x: target.x, y: target.y },
        fromZCm: supplyZCm,
        toZCm: target.heightFromFloorCm,
        routeZCm: zCm,
        routingMode,
        contingencyPercent: safeContingency,
        parallelOffsetCm: -3,
        openings,
        fromEl: supplyOrigin,
        toEl: target,
        usesProvisionalOrigin: supplyProvisional,
      })
    );
  }

  // Evacuación Desagüe PVC hacia bajante más cercana
  const downspouts = openings.filter((op) => op.kind === 'downspout');
  const drainTargets = mepElements.filter((el) => el.type === 'drain_pvc');
  for (const drain of drainTargets) {
    let bestDownspout: Opening2D | undefined;
    let bestDist = Infinity;
    for (const ds of downspouts) {
      const d = distanceBetween(drain, ds);
      if (d < bestDist) {
        bestDist = d;
        bestDownspout = ds;
      }
    }
    const sinkPos: Point2D = bestDownspout
      ? { x: bestDownspout.x, y: bestDownspout.y }
      : fallbackAnchor;
    segments.push(
      createRouteSegment({
        id: `drain-pvc-${drain.id}`,
        trade: 'fontaneria',
        kind: 'drain_pvc',
        label: `Desagüe PVC → ${bestDownspout ? 'Bajante' : 'Bajante provisional'}`,
        fromPos: { x: drain.x, y: drain.y },
        toPos: sinkPos,
        fromZCm: drain.heightFromFloorCm,
        toZCm: 0,
        routeZCm: 0,
        routingMode: 'floor',
        contingencyPercent: safeContingency,
        parallelOffsetCm: 0,
        openings,
        fromEl: drain,
        usesProvisionalOrigin: !bestDownspout,
      })
    );
  }

  // ── 3. CLIMATIZACIÓN (RITE) ──────────────────────────────────────────────
  const outdoorUnits = mepElements.filter((el) => el.type === 'outdoor_unit');
  const splitIndoors = mepElements.filter((el) => el.type === 'split_indoor');

  for (const split of splitIndoors) {
    const nearestOutdoor = findNearestElement(split, outdoorUnits);
    const originPos: Point2D = nearestOutdoor
      ? { x: nearestOutdoor.x, y: nearestOutdoor.y }
      : fallbackAnchor;
    const originZ = nearestOutdoor ? nearestOutdoor.heightFromFloorCm : 30;
    segments.push(
      createRouteSegment({
        id: `clima-refrig-${split.id}`,
        trade: 'climatizacion',
        kind: 'clima_refrig',
        label: `Línea frigorífica → ${split.label || 'Split Interior'}`,
        fromPos: originPos,
        toPos: { x: split.x, y: split.y },
        fromZCm: originZ,
        toZCm: split.heightFromFloorCm,
        routeZCm: getRouteElevationCm(split.roomId),
        routingMode,
        contingencyPercent: safeContingency,
        parallelOffsetCm: 0,
        openings,
        fromEl: nearestOutdoor,
        toEl: split,
        usesProvisionalOrigin: !nearestOutdoor,
      })
    );
  }

  const radiators = mepElements.filter((el) => el.type === 'radiator');
  for (const rad of radiators) {
    const originPos: Point2D = boiler ? { x: boiler.x, y: boiler.y } : fallbackAnchor;
    const originZ = boiler ? boiler.heightFromFloorCm : 150;
    const zCm = getRouteElevationCm(rad.roomId);
    segments.push(
      createRouteSegment({
        id: `clima-heat-ida-${rad.id}`,
        trade: 'climatizacion',
        kind: 'clima_heating',
        label: `Calefacción Ida → ${rad.label || 'Radiador'}`,
        fromPos: originPos,
        toPos: { x: rad.x, y: rad.y },
        fromZCm: originZ,
        toZCm: rad.heightFromFloorCm,
        routeZCm: zCm,
        routingMode,
        contingencyPercent: safeContingency,
        parallelOffsetCm: -2,
        openings,
        fromEl: boiler,
        toEl: rad,
        usesProvisionalOrigin: !boiler,
      }),
      createRouteSegment({
        id: `clima-heat-ret-${rad.id}`,
        trade: 'climatizacion',
        kind: 'clima_heating',
        label: `Calefacción Retorno → ${rad.label || 'Radiador'}`,
        fromPos: originPos,
        toPos: { x: rad.x, y: rad.y },
        fromZCm: originZ,
        toZCm: rad.heightFromFloorCm,
        routeZCm: zCm,
        routingMode,
        contingencyPercent: safeContingency,
        parallelOffsetCm: 2,
        openings,
        fromEl: boiler,
        toEl: rad,
        usesProvisionalOrigin: !boiler,
      })
    );
  }

  // ── 4. TOTALES Y MEDICIONES CON DECIMAL.JS ───────────────────────────────
  const sumKind = (kind: RouteLineKind) => {
    let net = new Decimal(0);
    for (const seg of segments) {
      if (seg.kind === kind) {
        net = net.plus(seg.netMeters);
      }
    }
    const netRounded = net.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const grossRounded = applyContingencyMeters(netRounded, safeContingency);
    return { net: netRounded, gross: grossRounded };
  };

  const elecC1 = sumKind('elec_c1_lighting');
  const elecC2 = sumKind('elec_c2_sockets');
  const waterAf = sumKind('water_af');
  const waterAcs = sumKind('water_acs');
  const drainPvc = sumKind('drain_pvc');
  const climaRefrig = sumKind('clima_refrig');
  const climaHeating = sumKind('clima_heating');

  const totalPlumbingGross = waterAf.gross.plus(waterAcs.gross).plus(drainPvc.gross);
  const plumbingFixingsCount = totalPlumbingGross.gt(0)
    ? totalPlumbingGross.div(new Decimal('0.8')).ceil().toNumber()
    : 0;

  const totalClimaGross = climaRefrig.gross.plus(climaHeating.gross);
  const climaFixingsCount = totalClimaGross.gt(0)
    ? totalClimaGross.div(new Decimal('1.0')).ceil().toNumber()
    : 0;

  const doubleMixedUnits = mepElements.filter((el) => el.type === 'double_mixed');
  const doubleMixedSpec =
    doubleMixedUnits.length > 0
      ? `1 caja/marco por unidad: ${doubleMixedUnits
          .map((d) => {
            const r1 = SWITCH_ROCKER_LABELS[d.rocker1Type ?? 'interruptor'];
            const r2 = SWITCH_ROCKER_LABELS[d.rocker2Type ?? 'conmutador'];
            return `${r1} + ${r2}`;
          })
          .join(', ')}`
      : '1 caja/marco con 2 teclas configurables';

  const mechanismsCount = c1Targets.length + c2Targets.length;
  const waterPointsCount = waterAfAcsTargets.length + waterAfOnlyTargets.length;
  const climaUnitsCount = splitIndoors.length + outdoorUnits.length + radiators.length;

  const lines: QuantityTakeoffLine[] = [
    {
      code: 'ELEC-C1',
      trade: 'electricidad',
      label: 'Circuito Alumbrado C1',
      spec: 'Cable 3 × 1,5 mm² + tubo corrugado M16',
      unit: 'm',
      netQuantity: elecC1.net.toNumber(),
      grossQuantity: elecC1.gross.toNumber(),
    },
    {
      code: 'ELEC-C2',
      trade: 'electricidad',
      label: 'Circuito Fuerza / Tomas C2',
      spec: 'Cable 3 × 2,5 mm² + tubo corrugado M20',
      unit: 'm',
      netQuantity: elecC2.net.toNumber(),
      grossQuantity: elecC2.gross.toNumber(),
    },
    {
      code: 'ELEC-MEC',
      trade: 'electricidad',
      label: 'Mecanismos y luminarias (cajas)',
      spec: 'Enchufes, interruptores, dobles mixtos (1 caja) y puntos de luz',
      unit: 'ud',
      netQuantity: mechanismsCount,
      grossQuantity: mechanismsCount,
    },
    ...(doubleMixedUnits.length > 0
      ? [
          {
            code: 'ELEC-DMX',
            trade: 'electricidad' as const,
            label: 'Mecanismos Doble Mixto (2 teclas)',
            spec: doubleMixedSpec,
            unit: 'ud' as const,
            netQuantity: doubleMixedUnits.length,
            grossQuantity: doubleMixedUnits.length,
          },
        ]
      : []),
    {
      code: 'ELEC-REG',
      trade: 'electricidad',
      label: 'Cajas de registro',
      spec: 'Cajas de derivación empotradas',
      unit: 'ud',
      netQuantity: junctionBoxes.length,
      grossQuantity: junctionBoxes.length,
    },
    {
      code: 'FONT-AF',
      trade: 'fontaneria',
      label: 'Tubería Agua Fría (AF)',
      spec: 'Multicapa / PEX Ø16-20 mm aislada',
      unit: 'm',
      netQuantity: waterAf.net.toNumber(),
      grossQuantity: waterAf.gross.toNumber(),
    },
    {
      code: 'FONT-ACS',
      trade: 'fontaneria',
      label: 'Tubería Agua Caliente (ACS)',
      spec: 'Multicapa / PEX Ø16-20 mm coquilla RITE',
      unit: 'm',
      netQuantity: waterAcs.net.toNumber(),
      grossQuantity: waterAcs.gross.toNumber(),
    },
    {
      code: 'FONT-PVC',
      trade: 'fontaneria',
      label: 'Evacuación Desagüe PVC',
      spec: 'Serie B Ø40-50 mm hasta bajante',
      unit: 'm',
      netQuantity: drainPvc.net.toNumber(),
      grossQuantity: drainPvc.gross.toNumber(),
    },
    {
      code: 'FONT-FIJ',
      trade: 'fontaneria',
      label: 'Fijaciones / Abrazaderas fontanería',
      spec: '1 fijación cada 0,8 m (sobre metros con imprevistos)',
      unit: 'ud',
      netQuantity: plumbingFixingsCount,
      grossQuantity: plumbingFixingsCount,
    },
    {
      code: 'CLIM-FRIG',
      trade: 'climatizacion',
      label: 'Línea frigorífica bitubo',
      spec: 'Cobre aislado 1/4"-3/8" + interconexión',
      unit: 'm',
      netQuantity: climaRefrig.net.toNumber(),
      grossQuantity: climaRefrig.gross.toNumber(),
    },
    {
      code: 'CLIM-CAL',
      trade: 'climatizacion',
      label: 'Tubería calefacción (Ida + Retorno)',
      spec: 'Multicapa aislado hasta radiadores',
      unit: 'm',
      netQuantity: climaHeating.net.toNumber(),
      grossQuantity: climaHeating.gross.toNumber(),
    },
    {
      code: 'CLIM-FIJ',
      trade: 'climatizacion',
      label: 'Soportes y fijaciones clima',
      spec: '1 fijación cada 1,0 m (sobre metros con imprevistos)',
      unit: 'ud',
      netQuantity: climaFixingsCount,
      grossQuantity: climaFixingsCount,
    },
  ];

  return {
    segments,
    takeoff: {
      floorId: floor.id,
      routingMode,
      contingencyPercent: safeContingency,
      lines,
      totals: {
        elecC1NetM: elecC1.net.toNumber(),
        elecC1GrossM: elecC1.gross.toNumber(),
        elecC2NetM: elecC2.net.toNumber(),
        elecC2GrossM: elecC2.gross.toNumber(),
        waterAfNetM: waterAf.net.toNumber(),
        waterAfGrossM: waterAf.gross.toNumber(),
        waterAcsNetM: waterAcs.net.toNumber(),
        waterAcsGrossM: waterAcs.gross.toNumber(),
        drainPvcNetM: drainPvc.net.toNumber(),
        drainPvcGrossM: drainPvc.gross.toNumber(),
        climaRefrigNetM: climaRefrig.net.toNumber(),
        climaRefrigGrossM: climaRefrig.gross.toNumber(),
        climaHeatingNetM: climaHeating.net.toNumber(),
        climaHeatingGrossM: climaHeating.gross.toNumber(),
        plumbingFixingsCount,
        climaFixingsCount,
        junctionBoxesCount: junctionBoxes.length,
        mechanismsCount,
        waterPointsCount,
        climaUnitsCount,
      },
    },
  };
}
