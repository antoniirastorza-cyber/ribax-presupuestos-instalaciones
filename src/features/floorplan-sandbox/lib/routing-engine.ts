import Decimal from 'decimal.js';
import type {
  ComputedRouteSegment,
  DrainDiameterMm,
  FloorLevel,
  FloorplanQuantityTakeoff,
  MepElement2D,
  MepElementType,
  Opening2D,
  Point2D,
  QuantityTakeoffLine,
  Room2D,
  RoomType,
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
import {
  SWITCH_ROCKER_LABELS,
  isDownspoutMepElement,
  isDrainElementType,
  resolveElementDrainDiameterMm,
  resolveElementDrainMount,
  resolveRoomFalseCeilingHeightCm,
  resolveRoomHasFalseCeiling,
} from './mep-catalog';
import {
  buildWallGraph,
  findWallGraphPath,
  type WallGraph,
} from './wall-graph';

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
 * Separa en cota 3D Alumbrado C1 (~235 cm) de Fuerza/Tomas C2 (~230 cm).
 */
export function getUpperWallBandCm(
  ceilingHeightCm: number,
  kind?: RouteLineKind
): number {
  const safeCeiling = Math.max(220, ceilingHeightCm);
  if (kind === 'elec_c2_sockets') {
    return Math.min(safeCeiling - 15, Math.max(215, safeCeiling - 30));
  }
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
      const nextWallIdx = forward ? (currWall + 1) % n : (currWall - 1 + n) % n;
      const nextSeg = segments[nextWallIdx];
      const dotNormals = nextSeg
        ? seg.normalInward.x * nextSeg.normalInward.x +
          seg.normalInward.y * nextSeg.normalInward.y
        : 1;
      if (insetCm !== 0 && nextSeg && Math.abs(dotNormals) < 0.2) {
        pts.push({
          x: roundCm(
            cornerPt.x + (seg.normalInward.x + nextSeg.normalInward.x) * insetCm
          ),
          y: roundCm(
            cornerPt.y + (seg.normalInward.y + nextSeg.normalInward.y) * insetCm
          ),
        });
      } else {
        pts.push(offsetOnSeg(cornerPt, currWall));
      }

      currWall = nextWallIdx;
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

        if (routingMode === 'ceiling' && routeZCm >= opBottom && routeZCm < opTop) {
          detourCount += 1;
          const lintelHeight = opTop + 10;
          verticalCm = verticalCm.plus(
            new Decimal(lintelHeight).minus(routeZCm).times(2)
          );
        } else if (routingMode === 'floor' && op.kind === 'window' && routeZCm >= opBottom && routeZCm < opTop) {
          detourCount += 1;
          verticalCm = verticalCm.plus(new Decimal(20));
        } else if (routingMode === 'floor' && (op.kind === 'door' || op.kind === 'passage') && routeZCm < opTop) {
          detourCount += 1;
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

function shiftPolylineParallel(
  points: Point2D[],
  parallelOffsetCm = 0
): Point2D[] {
  if (!parallelOffsetCm) return points;
  return points.map((p) => ({
    x: roundCm(p.x + parallelOffsetCm),
    y: roundCm(p.y + parallelOffsetCm),
  }));
}

function resolveWetCoreDownspoutAnchor(
  rooms: Room2D[],
  drainElements: MepElement2D[],
  wallGraph: WallGraph,
  fallbackAnchor: Point2D
): Point2D {
  const firstWc = drainElements.find((el) => el.type === 'wc_drain');
  if (firstWc) {
    const wcRoom = firstWc.roomId
      ? rooms.find((r) => r.id === firstWc.roomId)
      : undefined;
    if (wcRoom && wcRoom.polygon.length > 0) {
      let bestCorner: Point2D | undefined;
      let bestDist = Infinity;
      for (const corner of wcRoom.polygon) {
        const d = distanceBetween(firstWc, corner);
        if (d >= 30 && d < bestDist) {
          bestDist = d;
          bestCorner = corner;
        }
      }
      if (bestCorner) {
        return { x: roundCm(bestCorner.x), y: roundCm(bestCorner.y) };
      }
      const proj = findClosestWallProjection(firstWc, wcRoom.polygon);
      if (proj) {
        const seg = getWallSegments(wcRoom.polygon)[proj.wallIndex];
        if (seg) {
          const dStart = distanceBetween(firstWc, seg.start);
          const dEnd = distanceBetween(firstWc, seg.end);
          const target = dStart >= 30 ? seg.start : dEnd >= 30 ? seg.end : seg.start;
          return { x: roundCm(target.x), y: roundCm(target.y) };
        }
      }
    }
    return { x: roundCm(firstWc.x + 35), y: roundCm(firstWc.y) };
  }

  const bathKitchenWall = wallGraph.sharedWalls.find(
    (sw) =>
      (sw.roomA.roomType === 'bano' && sw.roomB.roomType === 'cocina') ||
      (sw.roomA.roomType === 'cocina' && sw.roomB.roomType === 'bano')
  );
  if (bathKitchenWall) {
    const isBathA = bathKitchenWall.roomA.roomType === 'bano';
    const [ovStart, ovEnd] = isBathA
      ? bathKitchenWall.overlapSpanA
      : bathKitchenWall.overlapSpanB;
    const seg = isBathA ? bathKitchenWall.segA : bathKitchenWall.segB;
    const midT = (ovStart + ovEnd) / 2;
    const ux = (seg.end.x - seg.start.x) / (seg.lengthCm || 1);
    const uy = (seg.end.y - seg.start.y) / (seg.lengthCm || 1);
    return {
      x: roundCm(seg.start.x + ux * midT),
      y: roundCm(seg.start.y + uy * midT),
    };
  }

  const firstBath = rooms.find((r) => r.roomType === 'bano');
  if (firstBath && firstBath.polygon.length > 0) {
    return {
      x: roundCm(firstBath.polygon[0].x),
      y: roundCm(firstBath.polygon[0].y),
    };
  }

  const firstDrain = drainElements[0];
  if (firstDrain) {
    const drainRoom = firstDrain.roomId
      ? rooms.find((r) => r.id === firstDrain.roomId)
      : undefined;
    if (drainRoom && drainRoom.polygon.length > 0) {
      return {
        x: roundCm(drainRoom.polygon[0].x),
        y: roundCm(drainRoom.polygon[0].y),
      };
    }
    return { x: roundCm(firstDrain.x + 40), y: roundCm(firstDrain.y) };
  }

  return fallbackAnchor;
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
  roomHasFalseCeiling?: boolean;
  isHorizontalWallBridge?: boolean;
  sharedVerticalChannelCm?: number;
  wallRef?: { roomId: string; wallIndex: number };
  wallGraph?: WallGraph;
  useWallGraph?: boolean;
  avoidRoomTypes?: RoomType[];
  allowWallProject?: boolean;
  forceDirectFloor?: boolean;
  diameterMm?: DrainDiameterMm;
  fromEl?: MepElement2D;
  toEl?: MepElement2D;
  usesProvisionalOrigin?: boolean;
}): ComputedRouteSegment {
  const effectiveRoomHasFT = params.isHorizontalWallBridge
    ? false
    : (params.roomHasFalseCeiling ?? (params.routingMode === 'ceiling'));
  const isUpperWallBand =
    !params.isHorizontalWallBridge &&
    !effectiveRoomHasFT &&
    (params.kind === 'elec_c1_lighting' || params.kind === 'elec_c2_sockets');
  const roomCeilingCm = params.room?.ceilingHeightCm ?? 260;

  let perimeterCandidate =
    !params.forceDirectFloor && params.room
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
  let wallGraphCrossedOpeningTopCm: number | undefined;
  let points: Point2D[] | null = null;

  if (params.forceDirectFloor) {
    points = buildOrthogonalPath(
      params.fromPos,
      params.toPos,
      params.parallelOffsetCm ?? 0
    );
  } else if (perimeterCandidate) {
    points = perimeterCandidate.points;
  } else if (
    params.room &&
    isUpperWallBand &&
    params.toEl?.type === 'light_point'
  ) {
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
      }
    }
  }

  if (!points && params.useWallGraph && params.wallGraph) {
    const isLightCeilingTarget =
      isUpperWallBand && params.toEl?.type === 'light_point';
    const wgResult = findWallGraphPath(
      params.wallGraph,
      params.fromPos,
      params.toPos,
      {
        fromRoomId: params.fromEl?.roomId,
        toRoomId: params.toEl?.roomId,
        maxWallSnapCm: 35,
        avoidOpeningsBelowCm: params.routeZCm,
        avoidRoomTypes: params.avoidRoomTypes,
        allowProjectToWall: params.allowWallProject ?? isLightCeilingTarget,
      }
    );

    if (wgResult && wgResult.points.length > 0) {
      if (!isUpperWallBand && wgResult.crossedOpeningTopCm) {
        wallGraphCrossedOpeningTopCm = wgResult.crossedOpeningTopCm;
      }
      if (
        isLightCeilingTarget &&
        distanceBetween(wgResult.toWallPoint, params.toPos) > 15
      ) {
        const wallOnlyRes = findWallGraphPath(
          params.wallGraph,
          params.fromPos,
          wgResult.toWallPoint,
          {
            fromRoomId: params.fromEl?.roomId,
            toRoomId: params.toEl?.roomId,
            maxWallSnapCm: 35,
            avoidOpeningsBelowCm: params.routeZCm,
            avoidRoomTypes: params.avoidRoomTypes,
            allowProjectToWall: true,
          }
        );
        const wallPts = shiftPolylineParallel(
          wallOnlyRes?.points ?? [wgResult.fromWallPoint, wgResult.toWallPoint],
          params.parallelOffsetCm ?? 0
        );
        const pivot = wallPts[wallPts.length - 1];
        const ceilingLeg = buildOrthogonalPath(pivot, params.toPos, 0);
        ceilingLegStartIndex = wallPts.length - 1;
        points = [...wallPts, ...ceilingLeg.slice(1)];
      } else {
        points = shiftPolylineParallel(
          wgResult.points,
          params.parallelOffsetCm ?? 0
        );
      }
    }
  }

  if (!points) {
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
  const effectiveCrossedTopCm =
    perimeterCandidate && !perimeterCandidate.avoidsFloorVoid
      ? perimeterCandidate.crossedOpeningTopCm
      : wallGraphCrossedOpeningTopCm;

  if (detourCount === 0 && effectiveCrossedTopCm) {
    detourCount = Math.max(detourCount, 1);
    const lintelHeight = effectiveCrossedTopCm + 10;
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
    isUpperWallBand,
    roomHasFalseCeiling: effectiveRoomHasFT,
    isHorizontalWallBridge: params.isHorizontalWallBridge,
    sharedVerticalChannelCm: params.sharedVerticalChannelCm,
    wallRef: params.wallRef,
    diameterMm: params.diameterMm,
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

const BRIDGEABLE_C1_WALL_TYPES: ReadonlySet<MepElementType> = new Set([
  'switch_1',
  'switch_2',
  'double_mixed',
  'commutator',
  'pushbutton',
]);

function resolveElementWallPosition(
  el: MepElement2D,
  room?: Room2D
): { wallIndex: number; distCm: number } | null {
  if (el.mount !== 'wall') return null;
  if (el.wallIndex !== undefined && el.distanceFromCornerCm !== undefined) {
    return { wallIndex: el.wallIndex, distCm: el.distanceFromCornerCm };
  }
  if (!room) return null;
  const proj = findClosestWallProjection(el, room.polygon);
  if (proj && proj.distanceToWallCm <= 20) {
    return { wallIndex: proj.wallIndex, distCm: proj.distanceFromCornerCm };
  }
  return null;
}

/**
 * Valida si dos puntos de la misma pared pueden puentearse en horizontal a la cota `bridgeZCm`
 * según REBT: puertas/pasos bloquean por debajo de su dintel; ventanas permiten paso por debajo del antepecho.
 */
export function canBridgeHorizontallyOnWall(
  roomId: string,
  wallIndex: number,
  distACm: number,
  distBCm: number,
  bridgeZCm: number,
  openings: Opening2D[]
): boolean {
  const minD = Math.min(distACm, distBCm);
  const maxD = Math.max(distACm, distBCm);
  for (const op of openings) {
    if (
      op.roomId !== roomId ||
      op.wallIndex !== wallIndex ||
      op.distanceFromCornerCm === undefined
    ) {
      continue;
    }
    const halfW = op.widthCm / 2;
    const opStart = op.distanceFromCornerCm - halfW;
    const opEnd = op.distanceFromCornerCm + halfW;
    if (opEnd <= minD + 2 || opStart >= maxD - 2) continue;

    if (op.kind === 'door' || op.kind === 'passage') {
      if (bridgeZCm < op.heightCm + 5) return false;
    } else if (op.kind === 'window') {
      const sill = op.sillHeightCm ?? 95;
      const top = sill + op.heightCm;
      if (bridgeZCm >= sill - 5 && bridgeZCm <= top + 5) {
        return false;
      }
    }
  }
  return true;
}

export interface WallBridgeLink {
  target: MepElement2D;
  fromEl?: MepElement2D;
  isHorizontalBridge: boolean;
  wallRef?: { roomId: string; wallIndex: number };
}

/**
 * Optimiza las derivaciones en pared (enchufes C2 o mecanismos C1 a igual altura sin puertas)
 * calculando con `Decimal` el árbol mínimo más corto: una única bajada desde franja alta / falso techo
 * + puenteo horizontal directo entre elementos consecutivos del mismo paño sin obstáculos.
 */
export function chainWallMechanismsByShortestPath(params: {
  targets: MepElement2D[];
  kind: 'elec_c1_lighting' | 'elec_c2_sockets';
  hubPos: Point2D;
  hubZCm: number;
  hubEl?: MepElement2D;
  room?: Room2D;
  routeZCm: number;
  openings: Opening2D[];
}): WallBridgeLink[] {
  const links: WallBridgeLink[] = [];
  const { room, kind } = params;
  if (!room || params.targets.length === 0) {
    return params.targets.map((target) => ({
      target,
      fromEl: params.hubEl,
      isHorizontalBridge: false,
      wallRef:
        target.roomId && target.wallIndex !== undefined
          ? { roomId: target.roomId, wallIndex: target.wallIndex }
          : undefined,
    }));
  }

  const eligibleSet = kind === 'elec_c2_sockets' ? C2_SOCKET_TYPES : BRIDGEABLE_C1_WALL_TYPES;
  const byWall = new Map<number, Array<{ el: MepElement2D; distCm: number }>>();

  for (const el of params.targets) {
    const pos = resolveElementWallPosition(el, room);
    if (!eligibleSet.has(el.type) || el.roomId !== room.id || !pos) {
      links.push({
        target: el,
        fromEl: params.hubEl,
        isHorizontalBridge: false,
        wallRef:
          el.roomId && pos ? { roomId: el.roomId, wallIndex: pos.wallIndex } : undefined,
      });
      continue;
    }
    const list = byWall.get(pos.wallIndex) ?? [];
    list.push({ el, distCm: pos.distCm });
    byWall.set(pos.wallIndex, list);
  }

  const computeHubDropCostCm = (el: MepElement2D): Decimal => {
    const horiz = Decimal.abs(new Decimal(el.x).minus(params.hubPos.x)).plus(
      Decimal.abs(new Decimal(el.y).minus(params.hubPos.y))
    );
    const vert = Decimal.abs(new Decimal(params.routeZCm).minus(params.hubZCm)).plus(
      Decimal.abs(new Decimal(params.routeZCm).minus(el.heightFromFloorCm))
    );
    return horiz.plus(vert);
  };

  for (const [wallIndex, items] of byWall.entries()) {
    const wallRef = { roomId: room.id, wallIndex };
    if (items.length < 2) {
      for (const item of items) {
        links.push({
          target: item.el,
          fromEl: params.hubEl,
          isHorizontalBridge: false,
          wallRef,
        });
      }
      continue;
    }

    // Agrupar por banda de altura (diferencia <= 15 cm, ej. franja 30 cm / encimera 110 cm / 70 cm)
    const sortedByH = items
      .slice()
      .sort((a, b) => a.el.heightFromFloorCm - b.el.heightFromFloorCm);
    const heightBands: Array<Array<{ el: MepElement2D; distCm: number }>> = [];
    for (const item of sortedByH) {
      const currentBand = heightBands[heightBands.length - 1];
      if (
        !currentBand ||
        Math.abs(item.el.heightFromFloorCm - currentBand[0].el.heightFromFloorCm) > 15
      ) {
        heightBands.push([item]);
      } else {
        currentBand.push(item);
      }
    }

    for (const band of heightBands) {
      if (band.length < 2) {
        links.push({
          target: band[0].el,
          fromEl: params.hubEl,
          isHorizontalBridge: false,
          wallRef,
        });
        continue;
      }

      // Ordenar por distancia en pared y partir en segmentos continuos sin huecos bloqueantes
      const along = band.slice().sort((a, b) => a.distCm - b.distCm);
      const unobstructedGroups: Array<Array<{ el: MepElement2D; distCm: number }>> = [[along[0]]];
      for (let i = 1; i < along.length; i += 1) {
        const prev = along[i - 1];
        const curr = along[i];
        const bridgeZ = Math.min(prev.el.heightFromFloorCm, curr.el.heightFromFloorCm);
        if (
          canBridgeHorizontallyOnWall(
            room.id,
            wallIndex,
            prev.distCm,
            curr.distCm,
            bridgeZ,
            params.openings
          )
        ) {
          unobstructedGroups[unobstructedGroups.length - 1].push(curr);
        } else {
          unobstructedGroups.push([curr]);
        }
      }

      for (const group of unobstructedGroups) {
        if (group.length < 2) {
          links.push({
            target: group[0].el,
            fromEl: params.hubEl,
            isHorizontalBridge: false,
            wallRef,
          });
          continue;
        }

        // Árbol mínimo de recubrimiento (Prim con Decimal) sobre { HUB } ∪ group
        const inTree = new Array<boolean>(group.length).fill(false);
        let treeCount = 0;

        while (treeCount < group.length) {
          let bestIdx = -1;
          let bestFromIdx = -1; // -1 => desde HUB
          let bestCost = new Decimal(Infinity);

          for (let i = 0; i < group.length; i += 1) {
            if (inTree[i]) continue;
            const hubCost = computeHubDropCostCm(group[i].el);
            if (hubCost.lt(bestCost)) {
              bestCost = hubCost;
              bestIdx = i;
              bestFromIdx = -1;
            }
            for (let j = 0; j < group.length; j += 1) {
              if (!inTree[j]) continue;
              const bridgeZ = Math.min(
                group[i].el.heightFromFloorCm,
                group[j].el.heightFromFloorCm
              );
              if (
                !canBridgeHorizontallyOnWall(
                  room.id,
                  wallIndex,
                  group[j].distCm,
                  group[i].distCm,
                  bridgeZ,
                  params.openings
                )
              ) {
                continue;
              }
              const bridgeCost = Decimal.abs(
                new Decimal(group[i].distCm).minus(group[j].distCm)
              ).plus(
                Decimal.abs(
                  new Decimal(group[i].el.heightFromFloorCm).minus(
                    group[j].el.heightFromFloorCm
                  )
                )
              );
              if (bridgeCost.lt(bestCost)) {
                bestCost = bridgeCost;
                bestIdx = i;
                bestFromIdx = j;
              }
            }
          }

          if (bestIdx === -1) break;
          inTree[bestIdx] = true;
          treeCount += 1;

          if (bestFromIdx === -1) {
            links.push({
              target: group[bestIdx].el,
              fromEl: params.hubEl,
              isHorizontalBridge: false,
              wallRef,
            });
          } else {
            links.push({
              target: group[bestIdx].el,
              fromEl: group[bestFromIdx].el,
              isHorizontalBridge: true,
              wallRef,
            });
          }
        }
      }
    }
  }

  return links;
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
  const wallGraph = buildWallGraph(rooms, openings);

  const getRouteElevationCm = (roomId?: string, kind?: RouteLineKind): number => {
    const room = roomId ? roomById.get(roomId) : undefined;
    const roomCeilingCm = room?.ceilingHeightCm ?? floor.defaultCeilingHeightCm;
    const roomHasFT = resolveRoomHasFalseCeiling(room, floor);
    if (!roomHasFT) {
      // En estancia Sin falso techo (Rozas), tanto C1 (alumbrado) como C2 (fuerza/enchufes) discurren
      // por la franja alta reglamentaria sobre dinteles (235 cm C1 / 230 cm C2) con bajada vertical,
      // evitando cruzar suelos delante de puertas (REBT ITC-BT-21).
      if (kind === 'elec_c1_lighting' || kind === 'elec_c2_sockets') {
        return getUpperWallBandCm(roomCeilingCm, kind);
      }
      return 0;
    }
    return resolveRoomFalseCeilingHeightCm(room, floor);
  };

  const segments: ComputedRouteSegment[] = [];

  // ── 1. ELECTRICIDAD (Todas las REG en MST + Estrella por estancia) ─────────
  const cgmp = mepElements.find((el) => el.type === 'cgmp');
  const cgmpPos: Point2D = cgmp ? { x: cgmp.x, y: cgmp.y } : fallbackAnchor;
  const cgmpZCm = cgmp ? cgmp.heightFromFloorCm : 160;
  const cgmpProvisional = !cgmp;

  const junctionBoxes = mepElements.filter((el) => el.type === 'junction_box');
  const c1Targets = mepElements.filter((el) => C1_LIGHTING_TYPES.has(el.type));
  const c2Targets = mepElements.filter((el) => C2_SOCKET_TYPES.has(el.type));

  // Detectar pares Interruptor C1 + Enchufe C2 en la misma columna de pared (<= 25 cm) para roza vertical compartida
  const findSharedVerticalChannelCm = (el: MepElement2D): number | undefined => {
    const elRoom = el.roomId ? roomById.get(el.roomId) : undefined;
    const pos = resolveElementWallPosition(el, elRoom);
    if (!pos || !el.roomId) return undefined;
    const oppositePool = C1_LIGHTING_TYPES.has(el.type) ? c2Targets : c1Targets;
    for (const other of oppositePool) {
      if (other.roomId !== el.roomId) continue;
      const otherPos = resolveElementWallPosition(other, elRoom);
      if (
        otherPos &&
        otherPos.wallIndex === pos.wallIndex &&
        Math.abs(otherPos.distCm - pos.distCm) <= 25
      ) {
        return roundCm(pos.distCm);
      }
    }
    return undefined;
  };

  const getElecGraphDist = (
    aPos: Point2D,
    aRoomId: string | undefined,
    bPos: Point2D,
    bRoomId: string | undefined,
    preferCeiling: boolean
  ): number => {
    if (!preferCeiling) {
      const wg = findWallGraphPath(wallGraph, aPos, bPos, {
        fromRoomId: aRoomId,
        toRoomId: bRoomId,
        maxWallSnapCm: 35,
        allowProjectToWall: true,
      });
      if (wg) return wg.totalWallCm;
    }
    return Math.abs(aPos.x - bPos.x) + Math.abs(aPos.y - bPos.y);
  };

  if (junctionBoxes.length > 0) {
    // 1A. Asignar cada mecanismo/luminaria a su REG más cercana (priorizando su propia estancia)
    const regC1Loads = new Map<string, MepElement2D[]>();
    const regC2Loads = new Map<string, MepElement2D[]>();
    for (const jb of junctionBoxes) {
      regC1Loads.set(jb.id, []);
      regC2Loads.set(jb.id, []);
    }

    const pickClosestRegForTarget = (el: MepElement2D): MepElement2D => {
      const sameRoomRegs = junctionBoxes.filter((jb) =>
        el.roomId ? jb.roomId === el.roomId : !jb.roomId
      );
      const pool = sameRoomRegs.length > 0 ? sameRoomRegs : junctionBoxes;
      if (pool.length === 1) return pool[0];

      const elRoom = el.roomId ? roomById.get(el.roomId) : undefined;
      const elRoomHasFT = resolveRoomHasFalseCeiling(elRoom, floor);
      let bestReg = pool[0];
      let bestCost = Infinity;

      for (const candidate of pool) {
        let cost: number;
        if (el.type === 'light_point') {
          cost = distanceBetween(candidate, el);
        } else if (
          elRoom &&
          sameRoomRegs.length > 0 &&
          !elRoomHasFT
        ) {
          const perim = buildPerimeterRoomPath(
            elRoom,
            { x: candidate.x, y: candidate.y },
            { x: el.x, y: el.y },
            openings,
            'floor',
            0,
            { isUpperWallBand: true }
          );
          if (perim) {
            let len = 0;
            for (let i = 0; i < perim.points.length - 1; i += 1) {
              len +=
                Math.abs(perim.points[i + 1].x - perim.points[i].x) +
                Math.abs(perim.points[i + 1].y - perim.points[i].y);
            }
            cost = len;
          } else {
            cost = getElecGraphDist(
              candidate,
              candidate.roomId,
              el,
              el.roomId,
              elRoomHasFT
            );
          }
        } else {
          cost = getElecGraphDist(
            candidate,
            candidate.roomId,
            el,
            el.roomId,
            elRoomHasFT
          );
        }

        if (cost < bestCost) {
          bestCost = cost;
          bestReg = candidate;
        }
      }
      return bestReg;
    };

    for (const el of c1Targets) {
      const assigned = pickClosestRegForTarget(el);
      regC1Loads.get(assigned.id)?.push(el);
    }
    for (const el of c2Targets) {
      const assigned = pickClosestRegForTarget(el);
      regC2Loads.get(assigned.id)?.push(el);
    }

    // 1B. Construir MST (Prim) desde CGMP conectando TODAS las REG sin dejar ninguna huérfana
    interface MstNode {
      id: string;
      pos: Point2D;
      zCm: number;
      roomId?: string;
      el?: MepElement2D;
      isRoot: boolean;
    }

    const mstNodes: MstNode[] = [
      {
        id: '__cgmp_root__',
        pos: cgmpPos,
        zCm: cgmpZCm,
        roomId: cgmp?.roomId,
        el: cgmp,
        isRoot: true,
      },
      ...junctionBoxes.map((jb) => ({
        id: jb.id,
        pos: { x: jb.x, y: jb.y },
        zCm: jb.heightFromFloorCm,
        roomId: jb.roomId,
        el: jb,
        isRoot: false,
      })),
    ];

    const visited = new Set<string>(['__cgmp_root__']);
    const parentOf = new Map<string, string>();
    const childrenOf = new Map<string, string[]>();
    for (const n of mstNodes) childrenOf.set(n.id, []);

    while (visited.size < mstNodes.length) {
      let bestFrom: MstNode | undefined;
      let bestTo: MstNode | undefined;
      let bestCost = Infinity;

      for (const u of mstNodes) {
        if (!visited.has(u.id)) continue;
        const uRoom = u.roomId ? roomById.get(u.roomId) : undefined;
        const uHasFT = resolveRoomHasFalseCeiling(uRoom, floor);

        for (const v of mstNodes) {
          if (visited.has(v.id)) continue;
          const vRoom = v.roomId ? roomById.get(v.roomId) : undefined;
          const vHasFT = resolveRoomHasFalseCeiling(vRoom, floor);
          const bothCeiling = uHasFT && vHasFT;
          const cost = getElecGraphDist(
            u.pos,
            u.roomId,
            v.pos,
            v.roomId,
            bothCeiling
          );
          if (cost < bestCost) {
            bestCost = cost;
            bestFrom = u;
            bestTo = v;
          }
        }
      }

      if (!bestFrom || !bestTo) break;
      visited.add(bestTo.id);
      parentOf.set(bestTo.id, bestFrom.id);
      childrenOf.get(bestFrom.id)?.push(bestTo.id);
    }

    const subtreeHasC1 = new Map<string, boolean>();
    const subtreeHasC2 = new Map<string, boolean>();
    const computeSubtreeLoads = (nodeId: string): { c1: boolean; c2: boolean } => {
      let hasC1 = (regC1Loads.get(nodeId)?.length ?? 0) > 0;
      let hasC2 = (regC2Loads.get(nodeId)?.length ?? 0) > 0;
      for (const childId of childrenOf.get(nodeId) ?? []) {
        const sub = computeSubtreeLoads(childId);
        if (sub.c1) hasC1 = true;
        if (sub.c2) hasC2 = true;
      }
      subtreeHasC1.set(nodeId, hasC1);
      subtreeHasC2.set(nodeId, hasC2);
      return { c1: hasC1, c2: hasC2 };
    };
    computeSubtreeLoads('__cgmp_root__');

    const regCountByRoom = new Map<string, number>();
    for (const jb of junctionBoxes) {
      const k = jb.roomId ?? '__unassigned__';
      regCountByRoom.set(k, (regCountByRoom.get(k) ?? 0) + 1);
    }

    const mstNodeById = new Map(mstNodes.map((n) => [n.id, n]));
    for (const jb of junctionBoxes) {
      const parentId = parentOf.get(jb.id) ?? '__cgmp_root__';
      const parentNode = mstNodeById.get(parentId)!;
      const jbRoom = jb.roomId ? roomById.get(jb.roomId) : undefined;
      const parentRoom = parentNode.roomId
        ? roomById.get(parentNode.roomId)
        : undefined;
      const sameRoom =
        parentNode.roomId && parentNode.roomId === jb.roomId
          ? jbRoom
          : undefined;
      const parentHasFT = resolveRoomHasFalseCeiling(parentRoom, floor);
      const jbHasFT = resolveRoomHasFalseCeiling(jbRoom, floor);
      const trunkHasFT = Boolean(
        parentHasFT && jbHasFT && (parentNode.roomId === jb.roomId || !cgmpProvisional)
      );
      const trunkEffectiveHasFT = parentNode.roomId && jb.roomId && parentNode.roomId !== jb.roomId
        ? parentHasFT && jbHasFT
        : jbHasFT;
      const isSoleInRoom = (regCountByRoom.get(jb.roomId ?? '__unassigned__') ?? 0) === 1;
      const legacyGroupKey = jb.roomId ?? '__unassigned__';
      const useLegacyTrunkId = isSoleInRoom;

      const hasC1 = subtreeHasC1.get(jb.id) ?? false;
      const hasC2 = subtreeHasC2.get(jb.id) ?? false;
      const emitC1 = hasC1 || !hasC2;

      const trunkRouteZCmC1 = trunkEffectiveHasFT
        ? resolveRoomFalseCeilingHeightCm(jbRoom ?? parentRoom, floor)
        : getUpperWallBandCm(
            jbRoom?.ceilingHeightCm ??
              parentRoom?.ceilingHeightCm ??
              floor.defaultCeilingHeightCm,
            'elec_c1_lighting'
          );
      const trunkRouteZCmC2 = trunkEffectiveHasFT
        ? resolveRoomFalseCeilingHeightCm(jbRoom ?? parentRoom, floor)
        : getUpperWallBandCm(
            jbRoom?.ceilingHeightCm ??
              parentRoom?.ceilingHeightCm ??
              floor.defaultCeilingHeightCm,
            'elec_c2_sockets'
          );

      const isInterRoomTrunk = parentNode.roomId !== jb.roomId;
      const shouldUseWallGraphTrunk =
        !trunkEffectiveHasFT && (isInterRoomTrunk || !sameRoom);

      if (emitC1 && distanceBetween(parentNode.pos, { x: jb.x, y: jb.y }) >= 1) {
        segments.push(
          createRouteSegment({
            id: useLegacyTrunkId
              ? `elec-trunk-c1-${legacyGroupKey}`
              : `elec-trunk-c1-${jb.id}`,
            trade: 'electricidad',
            kind: 'elec_c1_lighting',
            label: `Troncal C1 Alumbrado (${jbRoom?.name ?? 'General'})`,
            fromPos: parentNode.pos,
            toPos: { x: jb.x, y: jb.y },
            fromZCm: parentNode.zCm,
            toZCm: jb.heightFromFloorCm,
            routeZCm: trunkRouteZCmC1,
            routingMode: trunkEffectiveHasFT ? 'ceiling' : 'floor',
            roomHasFalseCeiling: trunkEffectiveHasFT,
            contingencyPercent: safeContingency,
            parallelOffsetCm: sameRoom ? 4 : -4,
            openings,
            room: sameRoom,
            wallGraph,
            useWallGraph: shouldUseWallGraphTrunk,
            allowWallProject: isInterRoomTrunk || trunkHasFT,
            fromEl: parentNode.el,
            toEl: jb,
            usesProvisionalOrigin: parentNode.isRoot && cgmpProvisional,
          })
        );
      }

      if (hasC2 && distanceBetween(parentNode.pos, { x: jb.x, y: jb.y }) >= 1) {
        segments.push(
          createRouteSegment({
            id: useLegacyTrunkId
              ? `elec-trunk-c2-${legacyGroupKey}`
              : `elec-trunk-c2-${jb.id}`,
            trade: 'electricidad',
            kind: 'elec_c2_sockets',
            label: `Troncal C2 Fuerza (${jbRoom?.name ?? 'General'})`,
            fromPos: parentNode.pos,
            toPos: { x: jb.x, y: jb.y },
            fromZCm: parentNode.zCm,
            toZCm: jb.heightFromFloorCm,
            routeZCm: trunkRouteZCmC2,
            routingMode: trunkEffectiveHasFT ? 'ceiling' : 'floor',
            roomHasFalseCeiling: trunkEffectiveHasFT,
            contingencyPercent: safeContingency,
            parallelOffsetCm: sameRoom ? 5 : 4,
            openings,
            room: sameRoom,
            wallGraph,
            useWallGraph: shouldUseWallGraphTrunk,
            allowWallProject: isInterRoomTrunk || trunkHasFT,
            fromEl: parentNode.el,
            toEl: jb,
            usesProvisionalOrigin: parentNode.isRoot && cgmpProvisional,
          })
        );
      }

      // 1C. Derivaciones optimizadas (camino más corto REBT con puenteo horizontal cuando ahorra bajadas)
      const c1GroupList = regC1Loads.get(jb.id) ?? [];
      const c1ByRoom = new Map<string, MepElement2D[]>();
      for (const t of c1GroupList) {
        const rk = t.roomId ?? '__none__';
        const arr = c1ByRoom.get(rk) ?? [];
        arr.push(t);
        c1ByRoom.set(rk, arr);
      }
      for (const [rk, rTargets] of c1ByRoom.entries()) {
        const targetRoom = rk !== '__none__' ? roomById.get(rk) : undefined;
        const targetRoomHasFT = resolveRoomHasFalseCeiling(targetRoom, floor);
        const sameTargetRoom =
          jb.roomId && jb.roomId === targetRoom?.id ? targetRoom : undefined;
        const routeZC1 = getRouteElevationCm(targetRoom?.id, 'elec_c1_lighting');
        const c1Links = chainWallMechanismsByShortestPath({
          targets: rTargets,
          kind: 'elec_c1_lighting',
          hubPos: { x: jb.x, y: jb.y },
          hubZCm: jb.heightFromFloorCm,
          hubEl: jb,
          room: sameTargetRoom,
          routeZCm: routeZC1,
          openings,
        });

        for (const link of c1Links) {
          const { target, fromEl, isHorizontalBridge, wallRef } = link;
          const originEl = fromEl ?? jb;
          const bridgeZ = Math.min(originEl.heightFromFloorCm, target.heightFromFloorCm);
          segments.push(
            createRouteSegment({
              id: `elec-c1-${target.id}`,
              trade: 'electricidad',
              kind: 'elec_c1_lighting',
              label: isHorizontalBridge
                ? `C1 Puenteo pared → ${target.label || target.type}`
                : `C1 Alumbrado → ${target.label || target.type}`,
              fromPos: { x: originEl.x, y: originEl.y },
              toPos: { x: target.x, y: target.y },
              fromZCm: originEl.heightFromFloorCm,
              toZCm: target.heightFromFloorCm,
              routeZCm: isHorizontalBridge ? bridgeZ : routeZC1,
              routingMode: isHorizontalBridge
                ? 'floor'
                : targetRoomHasFT
                  ? 'ceiling'
                  : 'floor',
              roomHasFalseCeiling: isHorizontalBridge ? false : targetRoomHasFT,
              isHorizontalWallBridge: isHorizontalBridge,
              sharedVerticalChannelCm: isHorizontalBridge
                ? undefined
                : findSharedVerticalChannelCm(target),
              wallRef,
              contingencyPercent: safeContingency,
              parallelOffsetCm: sameTargetRoom ? 3 : -3,
              openings,
              room: sameTargetRoom,
              wallGraph,
              useWallGraph: !isHorizontalBridge && !targetRoomHasFT,
              fromEl: originEl,
              toEl: target,
              usesProvisionalOrigin: cgmpProvisional,
            })
          );
        }
      }

      const c2GroupList = regC2Loads.get(jb.id) ?? [];
      const c2ByRoom = new Map<string, MepElement2D[]>();
      for (const t of c2GroupList) {
        const rk = t.roomId ?? '__none__';
        const arr = c2ByRoom.get(rk) ?? [];
        arr.push(t);
        c2ByRoom.set(rk, arr);
      }
      for (const [rk, rTargets] of c2ByRoom.entries()) {
        const targetRoom = rk !== '__none__' ? roomById.get(rk) : undefined;
        const targetRoomHasFT = resolveRoomHasFalseCeiling(targetRoom, floor);
        const sameTargetRoom =
          jb.roomId && jb.roomId === targetRoom?.id ? targetRoom : undefined;
        const routeZC2 = getRouteElevationCm(targetRoom?.id, 'elec_c2_sockets');
        const c2Links = chainWallMechanismsByShortestPath({
          targets: rTargets,
          kind: 'elec_c2_sockets',
          hubPos: { x: jb.x, y: jb.y },
          hubZCm: jb.heightFromFloorCm,
          hubEl: jb,
          room: sameTargetRoom,
          routeZCm: routeZC2,
          openings,
        });

        for (const link of c2Links) {
          const { target, fromEl, isHorizontalBridge, wallRef } = link;
          const originEl = fromEl ?? jb;
          const bridgeZ = Math.min(originEl.heightFromFloorCm, target.heightFromFloorCm);
          segments.push(
            createRouteSegment({
              id: `elec-c2-${target.id}`,
              trade: 'electricidad',
              kind: 'elec_c2_sockets',
              label: isHorizontalBridge
                ? `C2 Puenteo pared → ${target.label || target.type}`
                : `C2 Tomas → ${target.label || target.type}`,
              fromPos: { x: originEl.x, y: originEl.y },
              toPos: { x: target.x, y: target.y },
              fromZCm: originEl.heightFromFloorCm,
              toZCm: target.heightFromFloorCm,
              routeZCm: isHorizontalBridge ? bridgeZ : routeZC2,
              routingMode: isHorizontalBridge
                ? 'floor'
                : targetRoomHasFT
                  ? 'ceiling'
                  : 'floor',
              roomHasFalseCeiling: isHorizontalBridge ? false : targetRoomHasFT,
              isHorizontalWallBridge: isHorizontalBridge,
              sharedVerticalChannelCm: isHorizontalBridge
                ? undefined
                : findSharedVerticalChannelCm(target),
              wallRef,
              contingencyPercent: safeContingency,
              parallelOffsetCm: sameTargetRoom ? 5 : 3,
              openings,
              room: sameTargetRoom,
              wallGraph,
              useWallGraph: !isHorizontalBridge && !targetRoomHasFT,
              fromEl: originEl,
              toEl: target,
              usesProvisionalOrigin: cgmpProvisional,
            })
          );
        }
      }
    }
  } else {
    // Sin cajas de registro en la planta: mantener trazado perimetral o nodo virtual junto a puerta
    const groupKeys = new Set<string>();
    for (const el of [...c1Targets, ...c2Targets]) {
      groupKeys.add(el.roomId ?? '__unassigned__');
    }

    for (const groupKey of groupKeys) {
      const room = groupKey !== '__unassigned__' ? roomById.get(groupKey) : undefined;
      const roomHasFT = resolveRoomHasFalseCeiling(room, floor);
      const effectiveMode: RoutingMode = roomHasFT ? 'ceiling' : 'floor';
      const routeZCmC1 = getRouteElevationCm(room?.id, 'elec_c1_lighting');
      const routeZCmC2 = getRouteElevationCm(room?.id, 'elec_c2_sockets');

      let hubPos: Point2D;
      let hubZCm: number;
      let hubProvisional = cgmpProvisional;

      if (room) {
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

      if (!cgmp && room) {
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
                routingMode: effectiveMode,
                roomHasFalseCeiling: roomHasFT,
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
                routingMode: effectiveMode,
                roomHasFalseCeiling: roomHasFT,
                contingencyPercent: safeContingency,
                parallelOffsetCm: 5,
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

      const isInterRoomTrunk = Boolean(cgmp && room && cgmp.roomId !== room.id);
      const cgmpRoom = cgmp?.roomId ? roomById.get(cgmp.roomId) : undefined;
      const trunkHasFT =
        isInterRoomTrunk
          ? resolveRoomHasFalseCeiling(cgmpRoom, floor) && roomHasFT
          : roomHasFT;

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
            routingMode: trunkHasFT ? 'ceiling' : 'floor',
            roomHasFalseCeiling: trunkHasFT,
            contingencyPercent: safeContingency,
            parallelOffsetCm: cgmp?.roomId && cgmp.roomId === room?.id ? 4 : -4,
            openings,
            room: cgmp?.roomId && cgmp.roomId === room?.id ? room : undefined,
            wallGraph,
            useWallGraph: !trunkHasFT && isInterRoomTrunk,
            allowWallProject: isInterRoomTrunk,
            fromEl: cgmp,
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
            routingMode: trunkHasFT ? 'ceiling' : 'floor',
            roomHasFalseCeiling: trunkHasFT,
            contingencyPercent: safeContingency,
            parallelOffsetCm: 5,
            openings,
            room: cgmp?.roomId && cgmp.roomId === room?.id ? room : undefined,
            wallGraph,
            useWallGraph: !trunkHasFT && isInterRoomTrunk,
            allowWallProject: isInterRoomTrunk,
            fromEl: cgmp,
            usesProvisionalOrigin: hubProvisional,
          })
        );
      }

      const c1Links = chainWallMechanismsByShortestPath({
        targets: roomC1,
        kind: 'elec_c1_lighting',
        hubPos,
        hubZCm,
        room,
        routeZCm: routeZCmC1,
        openings,
      });

      for (const link of c1Links) {
        const { target, fromEl, isHorizontalBridge, wallRef } = link;
        const originPos = fromEl ? { x: fromEl.x, y: fromEl.y } : hubPos;
        const originZCm = fromEl ? fromEl.heightFromFloorCm : hubZCm;
        const bridgeZ = Math.min(originZCm, target.heightFromFloorCm);
        segments.push(
          createRouteSegment({
            id: `elec-c1-${target.id}`,
            trade: 'electricidad',
            kind: 'elec_c1_lighting',
            label: isHorizontalBridge
              ? `C1 Puenteo pared → ${target.label || target.type}`
              : `C1 Alumbrado → ${target.label || target.type}`,
            fromPos: originPos,
            toPos: { x: target.x, y: target.y },
            fromZCm: originZCm,
            toZCm: target.heightFromFloorCm,
            routeZCm: isHorizontalBridge ? bridgeZ : routeZCmC1,
            routingMode: isHorizontalBridge ? 'floor' : effectiveMode,
            roomHasFalseCeiling: isHorizontalBridge ? false : roomHasFT,
            isHorizontalWallBridge: isHorizontalBridge,
            sharedVerticalChannelCm: isHorizontalBridge
              ? undefined
              : findSharedVerticalChannelCm(target),
            wallRef,
            contingencyPercent: safeContingency,
            parallelOffsetCm: room ? 3 : -3,
            openings,
            room,
            wallGraph,
            useWallGraph: !isHorizontalBridge && !roomHasFT,
            fromEl,
            toEl: target,
            usesProvisionalOrigin: hubProvisional,
          })
        );
      }

      const c2Links = chainWallMechanismsByShortestPath({
        targets: roomC2,
        kind: 'elec_c2_sockets',
        hubPos,
        hubZCm,
        room,
        routeZCm: routeZCmC2,
        openings,
      });

      for (const link of c2Links) {
        const { target, fromEl, isHorizontalBridge, wallRef } = link;
        const originPos = fromEl ? { x: fromEl.x, y: fromEl.y } : hubPos;
        const originZCm = fromEl ? fromEl.heightFromFloorCm : hubZCm;
        const bridgeZ = Math.min(originZCm, target.heightFromFloorCm);
        segments.push(
          createRouteSegment({
            id: `elec-c2-${target.id}`,
            trade: 'electricidad',
            kind: 'elec_c2_sockets',
            label: isHorizontalBridge
              ? `C2 Puenteo pared → ${target.label || target.type}`
              : `C2 Tomas → ${target.label || target.type}`,
            fromPos: originPos,
            toPos: { x: target.x, y: target.y },
            fromZCm: originZCm,
            toZCm: target.heightFromFloorCm,
            routeZCm: isHorizontalBridge ? bridgeZ : routeZCmC2,
            routingMode: isHorizontalBridge ? 'floor' : effectiveMode,
            roomHasFalseCeiling: isHorizontalBridge ? false : roomHasFT,
            isHorizontalWallBridge: isHorizontalBridge,
            sharedVerticalChannelCm: isHorizontalBridge
              ? undefined
              : findSharedVerticalChannelCm(target),
            wallRef,
            contingencyPercent: safeContingency,
            parallelOffsetCm: room ? 5 : 3,
            openings,
            room,
            wallGraph,
            useWallGraph: !isHorizontalBridge && !roomHasFT,
            fromEl,
            toEl: target,
            usesProvisionalOrigin: hubProvisional,
          })
        );
      }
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
    const sameWaterRoom =
      boiler.roomId && boiler.roomId === manifold.roomId
        ? roomById.get(boiler.roomId)
        : undefined;
    const targetWaterRoom = manifold.roomId
      ? roomById.get(manifold.roomId)
      : boiler.roomId
        ? roomById.get(boiler.roomId)
        : undefined;
    const waterMainHasFT = resolveRoomHasFalseCeiling(targetWaterRoom, floor);
    const useWgWaterMain =
      !waterMainHasFT ||
      (rooms.length >= 2 && boiler.roomId !== manifold.roomId);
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
        routingMode: waterMainHasFT ? 'ceiling' : 'floor',
        roomHasFalseCeiling: waterMainHasFT,
        contingencyPercent: safeContingency,
        parallelOffsetCm: sameWaterRoom ? 3 : -3,
        openings,
        room: sameWaterRoom,
        wallGraph,
        useWallGraph: useWgWaterMain,
        avoidRoomTypes: ['salon', 'dormitorio'],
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
        routingMode: waterMainHasFT ? 'ceiling' : 'floor',
        roomHasFalseCeiling: waterMainHasFT,
        contingencyPercent: safeContingency,
        parallelOffsetCm: sameWaterRoom ? 5 : 3,
        openings,
        room: sameWaterRoom,
        wallGraph,
        useWallGraph: useWgWaterMain,
        avoidRoomTypes: ['salon', 'dormitorio'],
        fromEl: boiler,
        toEl: manifold,
      })
    );
  }

  const waterAfAcsTargets = mepElements.filter((el) => el.type === 'water_af_acs');
  const waterAfOnlyTargets = mepElements.filter((el) => el.type === 'water_af_only');

  for (const target of waterAfAcsTargets) {
    const zCm = getRouteElevationCm(target.roomId);
    const targetRoom = target.roomId ? roomById.get(target.roomId) : undefined;
    const supplyRoom = supplyOrigin?.roomId ? roomById.get(supplyOrigin.roomId) : undefined;
    const targetHasFT = resolveRoomHasFalseCeiling(targetRoom, floor);
    const supplyHasFT = resolveRoomHasFalseCeiling(supplyRoom, floor);
    const sameRoom =
      supplyOrigin?.roomId && supplyOrigin.roomId === target.roomId && rooms.length >= 2
        ? roomById.get(target.roomId)
        : undefined;
    const isInterRoomWater =
      rooms.length >= 2 &&
      Boolean(supplyOrigin?.roomId) &&
      Boolean(target.roomId) &&
      supplyOrigin?.roomId !== target.roomId;
    const segHasFT = isInterRoomWater ? supplyHasFT && targetHasFT : targetHasFT;
    const useWgWater =
      !segHasFT || isInterRoomWater;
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
        routingMode: segHasFT ? 'ceiling' : 'floor',
        roomHasFalseCeiling: segHasFT,
        contingencyPercent: safeContingency,
        parallelOffsetCm: sameRoom ? 3 : -3,
        openings,
        room: sameRoom,
        wallGraph,
        useWallGraph: useWgWater,
        avoidRoomTypes: ['salon', 'dormitorio'],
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
        routingMode: segHasFT ? 'ceiling' : 'floor',
        roomHasFalseCeiling: segHasFT,
        contingencyPercent: safeContingency,
        parallelOffsetCm: sameRoom ? 5 : 3,
        openings,
        room: sameRoom,
        wallGraph,
        useWallGraph: useWgWater,
        avoidRoomTypes: ['salon', 'dormitorio'],
        fromEl: supplyOrigin,
        toEl: target,
        usesProvisionalOrigin: supplyProvisional,
      })
    );
  }

  // Toma Solo AF: 1 sola línea AF azul (sin duplicar ACS)
  for (const target of waterAfOnlyTargets) {
    const zCm = getRouteElevationCm(target.roomId);
    const targetRoom = target.roomId ? roomById.get(target.roomId) : undefined;
    const supplyRoom = supplyOrigin?.roomId ? roomById.get(supplyOrigin.roomId) : undefined;
    const targetHasFT = resolveRoomHasFalseCeiling(targetRoom, floor);
    const supplyHasFT = resolveRoomHasFalseCeiling(supplyRoom, floor);
    const sameRoom =
      supplyOrigin?.roomId && supplyOrigin.roomId === target.roomId && rooms.length >= 2
        ? roomById.get(target.roomId)
        : undefined;
    const isInterRoomWater =
      rooms.length >= 2 &&
      Boolean(supplyOrigin?.roomId) &&
      Boolean(target.roomId) &&
      supplyOrigin?.roomId !== target.roomId;
    const segHasFT = isInterRoomWater ? supplyHasFT && targetHasFT : targetHasFT;
    const useWgWater =
      !segHasFT || isInterRoomWater;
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
        routingMode: segHasFT ? 'ceiling' : 'floor',
        roomHasFalseCeiling: segHasFT,
        contingencyPercent: safeContingency,
        parallelOffsetCm: sameRoom ? 3 : -3,
        openings,
        room: sameRoom,
        wallGraph,
        useWallGraph: useWgWater,
        avoidRoomTypes: ['salon', 'dormitorio'],
        fromEl: supplyOrigin,
        toEl: target,
        usesProvisionalOrigin: supplyProvisional,
      })
    );
  }

  // Evacuación Desagüe PVC en Árbol Ramificado por Diámetros (CTE DB-HS 5)
  const holeDownspouts = openings.filter((op) => op.kind === 'downspout');
  const mepDownspouts = mepElements.filter((el) => isDownspoutMepElement(el));
  const downspouts: Array<{ x: number; y: number; roomId?: string }> = [
    ...holeDownspouts.map((op) => ({ x: op.x, y: op.y, roomId: op.roomId })),
    ...mepDownspouts.map((el) => ({ x: el.x, y: el.y, roomId: el.roomId })),
  ];
  const drainElements = mepElements.filter((el) => isDrainElementType(el.type));
  const siphonBoxes = mepElements.filter((el) => el.type === 'siphon_box');

  if (drainElements.length > 0) {
    const wetCoreAnchor = resolveWetCoreDownspoutAnchor(
      rooms,
      drainElements,
      wallGraph,
      fallbackAnchor
    );

    const resolveDownspoutForPoint = (
      pt: Point2D
    ): { pos: Point2D; roomId?: string; isProvisional: boolean } => {
      let bestDs: { x: number; y: number; roomId?: string } | undefined;
      let bestDist = Infinity;
      for (const ds of downspouts) {
        const d = distanceBetween(pt, ds);
        if (d < bestDist) {
          bestDist = d;
          bestDs = ds;
        }
      }
      if (bestDs) {
        return {
          pos: { x: bestDs.x, y: bestDs.y },
          roomId: bestDs.roomId,
          isProvisional: false,
        };
      }
      return { pos: wetCoreAnchor, roomId: undefined, isProvisional: true };
    };

    const isDownspoutInsideOrOnRoom = (
      dsTarget: { pos: Point2D; roomId?: string; isProvisional: boolean },
      room?: Room2D
    ): boolean => {
      if (!room) return false;
      if (dsTarget.isProvisional) return true;
      if (dsTarget.roomId && dsTarget.roomId === room.id) return true;
      const proj = findClosestWallProjection(dsTarget.pos, room.polygon);
      return Boolean(proj && proj.distanceToWallCm <= 20);
    };

    const drainGroups = new Map<string, MepElement2D[]>();
    for (const el of drainElements) {
      const key = el.roomId ?? '__unassigned__';
      const list = drainGroups.get(key) ?? [];
      list.push(el);
      drainGroups.set(key, list);
    }

    for (const [groupKey, groupItems] of drainGroups.entries()) {
      const room = groupKey !== '__unassigned__' ? roomById.get(groupKey) : undefined;
      const isBathroomGroup =
        room?.roomType === 'bano' ||
        groupItems.some(
          (el) =>
            el.type === 'wc_drain' ||
            el.type === 'siphon_box' ||
            el.type === 'bathtub_shower' ||
            el.type === 'bidet_drain'
        );

      if (isBathroomGroup) {
        const wcs = groupItems.filter((el) => el.type === 'wc_drain');
        const siphons = groupItems.filter((el) => el.type === 'siphon_box');
        const secondaries = groupItems.filter(
          (el) => el.type !== 'wc_drain' && el.type !== 'siphon_box'
        );
        const primaryWc = wcs[0];
        const dsAnchorPt = primaryWc
          ? { x: primaryWc.x, y: primaryWc.y }
          : { x: groupItems[0].x, y: groupItems[0].y };
        const dsTarget = resolveDownspoutForPoint(dsAnchorPt);
        const dsLabel = dsTarget.isProvisional ? 'Bajante núcleo húmedo' : 'Bajante';

        const siphonTargetPos: Point2D = primaryWc
          ? { x: primaryWc.x, y: primaryWc.y }
          : dsTarget.pos;
        const siphonTargetEl = primaryWc;

        // Ramales secundarios (Ducha/Bañera Ø40 suelo, Bidé Ø40 suelo, Lavabo Ø40/32 pared)
        if (siphons.length > 0) {
          for (const sec of secondaries) {
            const targetSiphon = findNearestElement(sec, siphons) ?? siphons[0];
            const secMount = resolveElementDrainMount(sec);
            const secDiam = resolveElementDrainDiameterMm(sec, room?.roomType);
            const fromZCm = secMount === 'wall' ? sec.heightFromFloorCm : 0;
            segments.push(
              createRouteSegment({
                id: `drain-pvc-${sec.id}`,
                trade: 'fontaneria',
                kind: 'drain_pvc',
                label: `Ramal PVC Ø${secDiam} (${sec.label || sec.type}) → Bote Sifónico`,
                fromPos: { x: sec.x, y: sec.y },
                toPos: { x: targetSiphon.x, y: targetSiphon.y },
                fromZCm,
                toZCm: 0,
                routeZCm: 0,
                routingMode: 'floor',
                contingencyPercent: safeContingency,
                openings,
                diameterMm: secDiam,
                forceDirectFloor: true,
                fromEl: sec,
                toEl: targetSiphon,
              })
            );
          }

          for (const siphon of siphons) {
            const sameRoomOut =
              Boolean(primaryWc) ||
              isDownspoutInsideOrOnRoom(dsTarget, room);
            segments.push(
              createRouteSegment({
                id: `drain-pvc-siphon-${siphon.id}`,
                trade: 'fontaneria',
                kind: 'drain_pvc',
                label: `Colector Bote Sifónico Ø50 → ${primaryWc ? 'Colector WC' : dsLabel}`,
                fromPos: { x: siphon.x, y: siphon.y },
                toPos: siphonTargetPos,
                fromZCm: 0,
                toZCm: 0,
                routeZCm: 0,
                routingMode: 'floor',
                contingencyPercent: safeContingency,
                openings,
                diameterMm: 50,
                wallGraph,
                useWallGraph: !sameRoomOut && rooms.length >= 2,
                avoidRoomTypes: ['salon', 'dormitorio'],
                allowWallProject: true,
                forceDirectFloor: sameRoomOut,
                fromEl: siphon,
                toEl: siphonTargetEl,
                usesProvisionalOrigin: !primaryWc && dsTarget.isProvisional,
              })
            );
          }
        } else if (primaryWc) {
          for (const sec of secondaries) {
            const secMount = resolveElementDrainMount(sec);
            const secDiam = resolveElementDrainDiameterMm(sec, room?.roomType);
            const fromZCm = secMount === 'wall' ? sec.heightFromFloorCm : 0;
            segments.push(
              createRouteSegment({
                id: `drain-pvc-${sec.id}`,
                trade: 'fontaneria',
                kind: 'drain_pvc',
                label: `Ramal PVC Ø${secDiam} (${sec.label || sec.type}) → Colector WC`,
                fromPos: { x: sec.x, y: sec.y },
                toPos: { x: primaryWc.x, y: primaryWc.y },
                fromZCm,
                toZCm: 0,
                routeZCm: 0,
                routingMode: 'floor',
                contingencyPercent: safeContingency,
                openings,
                diameterMm: secDiam,
                forceDirectFloor: true,
                fromEl: sec,
                toEl: primaryWc,
              })
            );
          }
        } else if (secondaries.length === 1) {
          const sec = secondaries[0];
          const secMount = resolveElementDrainMount(sec);
          const secDiam = resolveElementDrainDiameterMm(sec, room?.roomType);
          const sameRoomOut = isDownspoutInsideOrOnRoom(dsTarget, room);
          segments.push(
            createRouteSegment({
              id: `drain-pvc-${sec.id}`,
              trade: 'fontaneria',
              kind: 'drain_pvc',
              label: `Desagüe PVC Ø${secDiam} → ${dsLabel}`,
              fromPos: { x: sec.x, y: sec.y },
              toPos: dsTarget.pos,
              fromZCm: secMount === 'wall' ? sec.heightFromFloorCm : 0,
              toZCm: 0,
              routeZCm: 0,
              routingMode: 'floor',
              contingencyPercent: safeContingency,
              openings,
              diameterMm: secDiam,
              wallGraph,
              useWallGraph: !sameRoomOut && rooms.length >= 2,
              avoidRoomTypes: ['salon', 'dormitorio'],
              allowWallProject: true,
              forceDirectFloor: sameRoomOut,
              fromEl: sec,
              usesProvisionalOrigin: dsTarget.isProvisional,
            })
          );
        } else if (secondaries.length > 1) {
          // Agrupar secundarios sin WC ni bote sifónico en un colector común Ø50 del baño
          const sorted = secondaries
            .slice()
            .sort(
              (a, b) =>
                distanceBetween(b, dsTarget.pos) - distanceBetween(a, dsTarget.pos)
            );
          const junctionEl = sorted[sorted.length - 1];
          for (let i = 0; i < sorted.length - 1; i += 1) {
            const sec = sorted[i];
            const secMount = resolveElementDrainMount(sec);
            const secDiam = resolveElementDrainDiameterMm(sec, room?.roomType);
            segments.push(
              createRouteSegment({
                id: `drain-pvc-${sec.id}`,
                trade: 'fontaneria',
                kind: 'drain_pvc',
                label: `Ramal PVC Ø${secDiam} → Colector Baño`,
                fromPos: { x: sec.x, y: sec.y },
                toPos: { x: junctionEl.x, y: junctionEl.y },
                fromZCm: secMount === 'wall' ? sec.heightFromFloorCm : 0,
                toZCm: 0,
                routeZCm: 0,
                routingMode: 'floor',
                contingencyPercent: safeContingency,
                openings,
                diameterMm: secDiam,
                forceDirectFloor: true,
                fromEl: sec,
                toEl: junctionEl,
              })
            );
          }
          const jMount = resolveElementDrainMount(junctionEl);
          const jDiam = resolveElementDrainDiameterMm(junctionEl, room?.roomType);
          if (jMount === 'wall' && junctionEl.heightFromFloorCm > 2) {
            segments.push(
              createRouteSegment({
                id: `drain-pvc-drop-${junctionEl.id}`,
                trade: 'fontaneria',
                kind: 'drain_pvc',
                label: `Bajada pared Ø${jDiam} (${junctionEl.label || junctionEl.type})`,
                fromPos: { x: junctionEl.x, y: junctionEl.y },
                toPos: { x: junctionEl.x, y: junctionEl.y },
                fromZCm: junctionEl.heightFromFloorCm,
                toZCm: 0,
                routeZCm: 0,
                routingMode: 'floor',
                contingencyPercent: safeContingency,
                openings,
                diameterMm: jDiam,
                forceDirectFloor: true,
                fromEl: junctionEl,
              })
            );
          }
          segments.push(
            createRouteSegment({
              id: `drain-pvc-col-${junctionEl.id}`,
              trade: 'fontaneria',
              kind: 'drain_pvc',
              label: `Colector Baño Ø50 → ${dsLabel}`,
              fromPos: { x: junctionEl.x, y: junctionEl.y },
              toPos: dsTarget.pos,
              fromZCm: 0,
              toZCm: 0,
              routeZCm: 0,
              routingMode: 'floor',
              contingencyPercent: safeContingency,
              openings,
              diameterMm: 50,
              forceDirectFloor: isDownspoutInsideOrOnRoom(dsTarget, room),
              wallGraph,
              useWallGraph: rooms.length >= 2 && !isDownspoutInsideOrOnRoom(dsTarget, room),
              avoidRoomTypes: ['salon', 'dormitorio'],
              allowWallProject: true,
              fromEl: junctionEl,
              usesProvisionalOrigin: dsTarget.isProvisional,
            })
          );
        }

        // Colector principal único Ø110 por inodoro (WC -> Bajante)
        for (const wc of wcs) {
          const wcDiam = resolveElementDrainDiameterMm(wc, room?.roomType);
          const sameRoomOut = isDownspoutInsideOrOnRoom(dsTarget, room);
          segments.push(
            createRouteSegment({
              id: `drain-pvc-main-${wc.id}`,
              trade: 'fontaneria',
              kind: 'drain_pvc',
              label: `Colector Principal Ø${wcDiam} (WC) → ${dsLabel}`,
              fromPos: { x: wc.x, y: wc.y },
              toPos: dsTarget.pos,
              fromZCm: 0,
              toZCm: 0,
              routeZCm: 0,
              routingMode: 'floor',
              contingencyPercent: safeContingency,
              openings,
              diameterMm: wcDiam,
              wallGraph,
              useWallGraph: !sameRoomOut && rooms.length >= 2,
              avoidRoomTypes: ['salon', 'dormitorio'],
              allowWallProject: true,
              forceDirectFloor: sameRoomOut,
              fromEl: wc,
              usesProvisionalOrigin: dsTarget.isProvisional,
            })
          );
        }
      } else {
        // Cocinas u otras estancias: bajada vertical de pared + colector horizontal único por paredes
        const refPt = { x: groupItems[0].x, y: groupItems[0].y };
        const dsTarget = resolveDownspoutForPoint(refPt);
        const dsLabel = dsTarget.isProvisional ? 'Bajante núcleo húmedo' : 'Bajante';

        const ordered = groupItems
          .slice()
          .sort(
            (a, b) =>
              distanceBetween(b, dsTarget.pos) - distanceBetween(a, dsTarget.pos)
          );

        for (let i = 0; i < ordered.length; i += 1) {
          const curr = ordered[i];
          const dMount = resolveElementDrainMount(curr);
          const dDiam = resolveElementDrainDiameterMm(curr, room?.roomType);
          const nextEl = i < ordered.length - 1 ? ordered[i + 1] : undefined;
          const destPos = nextEl ? { x: nextEl.x, y: nextEl.y } : dsTarget.pos;
          const destInSameRoom = Boolean(nextEl) || (dsTarget.roomId !== undefined && dsTarget.roomId === room?.id);

          if (i > 0 && dMount === 'wall' && curr.heightFromFloorCm > 2) {
            segments.push(
              createRouteSegment({
                id: `drain-pvc-drop-${curr.id}`,
                trade: 'fontaneria',
                kind: 'drain_pvc',
                label: `Bajada pared Ø${dDiam} (${curr.label || curr.type})`,
                fromPos: { x: curr.x, y: curr.y },
                toPos: { x: curr.x, y: curr.y },
                fromZCm: curr.heightFromFloorCm,
                toZCm: 0,
                routeZCm: 0,
                routingMode: 'floor',
                contingencyPercent: safeContingency,
                openings,
                diameterMm: dDiam,
                forceDirectFloor: true,
                fromEl: curr,
              })
            );
          }

          const segDiam =
            i === 0 ? dDiam : (Math.max(50, dDiam) as DrainDiameterMm);
          segments.push(
            createRouteSegment({
              id:
                i === 0
                  ? `drain-pvc-${curr.id}`
                  : `drain-pvc-col-${curr.id}`,
              trade: 'fontaneria',
              kind: 'drain_pvc',
              label: nextEl
                ? `Colector ${room?.name ?? 'Cocina'} Ø${segDiam} → ${nextEl.label || nextEl.type}`
                : `Colector ${room?.name ?? 'Cocina'} Ø${segDiam} → ${dsLabel}`,
              fromPos: { x: curr.x, y: curr.y },
              toPos: destPos,
              fromZCm:
                i === 0
                  ? dMount === 'wall'
                    ? curr.heightFromFloorCm
                    : 0
                  : 0,
              toZCm: 0,
              routeZCm: 0,
              routingMode: 'floor',
              contingencyPercent: safeContingency,
              openings,
              diameterMm: segDiam,
              room: destInSameRoom ? room : undefined,
              wallGraph,
              useWallGraph: rooms.length >= 2,
              avoidRoomTypes: ['salon', 'dormitorio'],
              allowWallProject: true,
              fromEl: curr,
              toEl: nextEl,
              usesProvisionalOrigin: !nextEl && dsTarget.isProvisional,
            })
          );
        }
      }
    }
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
    const splitRoom = split.roomId ? roomById.get(split.roomId) : undefined;
    const splitHasFT = resolveRoomHasFalseCeiling(splitRoom, floor);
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
        routingMode: splitHasFT ? 'ceiling' : 'floor',
        roomHasFalseCeiling: splitHasFT,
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
    const radRoom = rad.roomId ? roomById.get(rad.roomId) : undefined;
    const radHasFT = resolveRoomHasFalseCeiling(radRoom, floor);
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
        routingMode: radHasFT ? 'ceiling' : 'floor',
        roomHasFalseCeiling: radHasFT,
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
        routingMode: radHasFT ? 'ceiling' : 'floor',
        roomHasFalseCeiling: radHasFT,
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

  const sumDrainDiameter = (diameterMm: DrainDiameterMm) => {
    let net = new Decimal(0);
    for (const seg of segments) {
      if (seg.kind === 'drain_pvc' && (seg.diameterMm ?? 40) === diameterMm) {
        net = net.plus(seg.netMeters);
      }
    }
    const netRounded = net.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const grossRounded = applyContingencyMeters(netRounded, safeContingency);
    return { net: netRounded, gross: grossRounded };
  };

  const drain32 = sumDrainDiameter(32);
  const drain40 = sumDrainDiameter(40);
  const drain50 = sumDrainDiameter(50);
  const drain110 = sumDrainDiameter(110);

  const drainLines: QuantityTakeoffLine[] = [];
  if (drain32.net.gt(0)) {
    drainLines.push({
      code: 'FONT-PVC-32',
      trade: 'fontaneria',
      label: 'Tubería Desagüe PVC Ø32 mm',
      spec: 'Serie B Ø32 mm ramal secundario hasta colector/bote',
      unit: 'm',
      netQuantity: drain32.net.toNumber(),
      grossQuantity: drain32.gross.toNumber(),
    });
  }
  if (drain40.net.gt(0)) {
    drainLines.push({
      code: 'FONT-PVC-40',
      trade: 'fontaneria',
      label: 'Tubería Desagüe PVC Ø40 mm',
      spec: 'Serie B Ø40 mm ducha/bañera/lavabo/bidé hasta colector',
      unit: 'm',
      netQuantity: drain40.net.toNumber(),
      grossQuantity: drain40.gross.toNumber(),
    });
  }
  if (drain50.net.gt(0)) {
    drainLines.push({
      code: 'FONT-PVC-50',
      trade: 'fontaneria',
      label: 'Tubería Desagüe PVC Ø50 mm',
      spec: 'Serie B Ø50 mm colector cocina/bote sifónico',
      unit: 'm',
      netQuantity: drain50.net.toNumber(),
      grossQuantity: drain50.gross.toNumber(),
    });
  }
  if (drain110.net.gt(0)) {
    drainLines.push({
      code: 'FONT-PVC-110',
      trade: 'fontaneria',
      label: 'Tubería Colector Principal PVC Ø110 mm',
      spec: 'Serie B Ø110 mm acometida inodoro (WC) hasta bajante general',
      unit: 'm',
      netQuantity: drain110.net.toNumber(),
      grossQuantity: drain110.gross.toNumber(),
    });
  }
  if (drainLines.length === 0) {
    drainLines.push({
      code: 'FONT-PVC',
      trade: 'fontaneria',
      label: 'Evacuación Desagüe PVC',
      spec: 'Serie B Ø32-110 mm hasta bajante',
      unit: 'm',
      netQuantity: drainPvc.net.toNumber(),
      grossQuantity: drainPvc.gross.toNumber(),
    });
  }
  if (siphonBoxes.length > 0) {
    drainLines.push({
      code: 'FONT-BSIF',
      trade: 'fontaneria',
      label: 'Bote Sifónico (Ø50)',
      spec: 'Colector sifónico registrable de PVC en suelo de baño',
      unit: 'ud',
      netQuantity: siphonBoxes.length,
      grossQuantity: siphonBoxes.length,
    });
  }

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
    ...drainLines,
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
        drainPvcByDiameter: {
          d32NetM: drain32.net.toNumber(),
          d32GrossM: drain32.gross.toNumber(),
          d40NetM: drain40.net.toNumber(),
          d40GrossM: drain40.gross.toNumber(),
          d50NetM: drain50.net.toNumber(),
          d50GrossM: drain50.gross.toNumber(),
          d110NetM: drain110.net.toNumber(),
          d110GrossM: drain110.gross.toNumber(),
        },
        siphonBoxesCount: siphonBoxes.length,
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
