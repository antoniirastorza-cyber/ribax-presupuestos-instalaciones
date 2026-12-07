import Decimal from 'decimal.js';
import type {
  ComputedRouteSegment,
  DrainDiameterMm,
  FloorLevel,
  MepElement2D,
  MepTrade,
  Opening2D,
  Point2D,
  Room2D,
  RouteLineKind,
} from '../types/floorplan';
import {
  calculateSignedPolygonAreaCm2,
  findClosestWallProjection,
  getWallSegments,
  roundCm,
} from './geometry';
import type { RoutingEngineResult } from './routing-engine';
import {
  MEP_CATALOG_BY_TYPE,
  isDownspoutMepElement,
  isDrainElementType,
  resolveElementDrainDiameterMm,
  resolveRoomFalseCeilingHeightCm,
  resolveRoomHasFalseCeiling,
} from './mep-catalog';

export interface WallElevationOpening {
  id: string;
  kind: Opening2D['kind'];
  xFromLeftCm: number;
  widthCm: number;
  sillHeightCm: number;
  heightCm: number;
  label: string;
}

export interface WallElevationItem {
  id: string;
  type: MepElement2D['type'];
  trade: MepTrade;
  shortCode: string;
  label: string;
  circuitOrTubeSpec: string;
  xFromLeftCm: number;
  heightFromFloorCm: number;
  widthCm: number;
  heightCm: number;
  isProjectedFloorDrain?: boolean;
  diameterMm?: DrainDiameterMm;
}

export interface WallElevationPointXZ {
  xCm: number;
  zCm: number;
}

export interface WallElevationRouteRun {
  id: string;
  trade: MepTrade;
  kind: RouteLineKind;
  label: string;
  pointsXZ: WallElevationPointXZ[];
  diameterMm?: DrainDiameterMm;
  isHorizontalWallBridge?: boolean;
  netMeters: number;
}

export interface WallElevationSharedChase {
  xFromLeftCm: number;
  topZCm: number;
  bottomZCm: number;
  spec: string;
}

export interface WallElevationSheet {
  id: string;
  roomId: string;
  roomName: string;
  wallIndex: number;
  wallLabel: string;
  lengthCm: number;
  ceilingHeightCm: number;
  hasFalseCeiling: boolean;
  falseCeilingHeightCm?: number;
  openings: WallElevationOpening[];
  items: WallElevationItem[];
  routes: WallElevationRouteRun[];
  sharedChases: WallElevationSharedChase[];
}

function getCircuitOrTubeSpec(
  el: MepElement2D,
  room?: Room2D
): string {
  switch (el.type) {
    case 'cgmp':
      return 'Acometida General · IGA/ICP';
    case 'junction_box':
      return 'Derivación · C1 + C2';
    case 'socket_1':
    case 'socket_2':
    case 'socket_3':
    case 'socket_4':
      return 'C2 Fuerza · Tubo M20 (3×2,5)';
    case 'switch_1':
    case 'switch_2':
    case 'double_mixed':
    case 'commutator':
    case 'pushbutton':
    case 'light_point':
    case 'led_strip':
      return 'C1 Alumbrado · Tubo M16 (3×1,5)';
    case 'water_af_acs':
      return 'AF + ACS · Multicapa Ø16/20';
    case 'water_af_only':
      return 'Solo AF · Multicapa Ø16/20';
    case 'boiler_heater':
    case 'manifold':
    case 'shutoff_valve':
      return 'Distribución AF/ACS · Ø20';
    case 'drain_pvc':
    case 'wc_drain':
    case 'bidet_drain':
    case 'siphon_box':
    case 'bathtub_shower': {
      const d = resolveElementDrainDiameterMm(el, room?.roomType);
      return `Evacuación PVC Ø${d} mm`;
    }
    case 'main_drain_downspout':
      return 'Bajante Principal PVC Ø110 mm';
    case 'split_indoor':
    case 'outdoor_unit':
      return 'RITE · Bitubo 1/4"-3/8"';
    case 'radiator':
      return 'RITE Calefacción · Ø16';
    case 'thermostat':
      return 'Control RITE · 2 hilos';
    default: {
      const fallbackEl = el as MepElement2D;
      return MEP_CATALOG_BY_TYPE[fallbackEl.type]?.label ?? fallbackEl.type;
    }
  }
}

function build3DWaypointsCm(
  seg: ComputedRouteSegment,
  floor: FloorLevel
): Array<{ x: number; y: number; z: number }> {
  if (seg.points.length === 0) return [];
  const defaultRunZ = seg.roomHasFalseCeiling ? floor.defaultCeilingHeightCm : 0;
  const runZ =
    seg.kind === 'drain_pvc'
      ? 2
      : seg.isHorizontalWallBridge
        ? (seg.routeZCm ?? seg.fromZCm ?? 30)
        : (seg.routeZCm ?? defaultRunZ);
  const fromZ =
    seg.kind === 'drain_pvc' && (seg.fromZCm ?? 0) <= 2
      ? runZ
      : (seg.fromZCm ?? 110);
  const toZ =
    seg.kind === 'drain_pvc' && (seg.toZCm ?? 0) <= 2
      ? runZ
      : (seg.toZCm ?? 110);

  const pts3D: Array<{ x: number; y: number; z: number }> = [];
  const first = seg.points[0];
  pts3D.push({ x: first.x, y: first.y, z: fromZ });
  if (Math.abs(runZ - fromZ) > 0.5) {
    pts3D.push({ x: first.x, y: first.y, z: runZ });
  }

  if (
    seg.ceilingLegStartIndex !== undefined &&
    seg.ceilingLegStartIndex >= 0 &&
    seg.ceilingLegStartIndex < seg.points.length - 1
  ) {
    for (let i = 1; i <= seg.ceilingLegStartIndex; i += 1) {
      const p = seg.points[i];
      pts3D.push({ x: p.x, y: p.y, z: runZ });
    }
    const pivot = seg.points[seg.ceilingLegStartIndex];
    if (Math.abs(toZ - runZ) > 0.5) {
      pts3D.push({ x: pivot.x, y: pivot.y, z: toZ });
    }
    for (let i = seg.ceilingLegStartIndex + 1; i < seg.points.length; i += 1) {
      const p = seg.points[i];
      pts3D.push({ x: p.x, y: p.y, z: toZ });
    }
  } else {
    for (let i = 1; i < seg.points.length; i += 1) {
      const p = seg.points[i];
      pts3D.push({ x: p.x, y: p.y, z: runZ });
    }
    const last = seg.points[seg.points.length - 1];
    if (Math.abs(runZ - toZ) > 0.5) {
      pts3D.push({ x: last.x, y: last.y, z: toZ });
    }
  }

  return pts3D;
}

/**
 * Genera fichas de alzado frontal acotado para cada pared de cada estancia
 * que contenga al menos un mecanismo/toma MEP o tramo de instalación.
 */
export function buildFloorWallElevations(
  floor: FloorLevel,
  rooms: Room2D[],
  openings: Opening2D[],
  mepElements: MepElement2D[],
  routingResult: RoutingEngineResult
): WallElevationSheet[] {
  const sheets: WallElevationSheet[] = [];

  for (const room of rooms) {
    const wallSegments = getWallSegments(room.polygon);
    if (wallSegments.length === 0) continue;

    const isClockwise = calculateSignedPolygonAreaCm2(room.polygon) >= 0;
    const roomCeilingCm = room.ceilingHeightCm || floor.defaultCeilingHeightCm;
    const roomHasFT = resolveRoomHasFalseCeiling(room, floor);
    const roomFtHeightCm = roomHasFT
      ? resolveRoomFalseCeilingHeightCm(room, floor)
      : undefined;

    for (const seg of wallSegments) {
      if (seg.lengthCm < 10) continue;

      const ux = (seg.end.x - seg.start.x) / (seg.lengthCm || 1);
      const uy = (seg.end.y - seg.start.y) / (seg.lengthCm || 1);

      const toXFromLeft = (distFromStartCm: number): number => {
        const clamped = Math.max(0, Math.min(seg.lengthCm, distFromStartCm));
        return roundCm(isClockwise ? clamped : seg.lengthCm - clamped);
      };

      const projectWorldToWall = (pt: Point2D) => {
        const vx = pt.x - seg.start.x;
        const vy = pt.y - seg.start.y;
        const alongCm = vx * ux + vy * uy;
        const signedInwardCm =
          vx * seg.normalInward.x + vy * seg.normalInward.y;
        return {
          alongCm,
          signedInwardCm,
          absPerpCm: Math.abs(signedInwardCm),
          xFromLeftCm: toXFromLeft(alongCm),
        };
      };

      // 1. Huecos en esta pared
      const wallOpenings: WallElevationOpening[] = openings
        .filter(
          (op) =>
            op.roomId === room.id &&
            op.wallIndex === seg.wallIndex &&
            op.distanceFromCornerCm !== undefined &&
            (op.kind === 'door' || op.kind === 'passage' || op.kind === 'window')
        )
        .map((op) => ({
          id: op.id,
          kind: op.kind,
          xFromLeftCm: toXFromLeft(op.distanceFromCornerCm ?? 0),
          widthCm: op.widthCm,
          sillHeightCm: op.kind === 'window' ? (op.sillHeightCm ?? 95) : 0,
          heightCm: op.heightCm,
          label:
            op.kind === 'door'
              ? `Puerta ${op.widthCm}×${op.heightCm}`
              : op.kind === 'passage'
                ? `Paso ${op.widthCm}×${op.heightCm}`
                : `Ventana ${op.widthCm}×${op.heightCm}`,
        }));

      // 2. Elementos MEP anclados en esta pared + desagües/bajantes de suelo próximos (<= 45 cm)
      const wallItems: WallElevationItem[] = [];
      for (const el of mepElements) {
        if (el.roomId !== room.id) continue;
        const catalog = MEP_CATALOG_BY_TYPE[el.type];
        const isWallAnchoredHere =
          el.mount === 'wall' && el.wallIndex === seg.wallIndex;

        if (isWallAnchoredHere) {
          const dist =
            el.distanceFromCornerCm ??
            projectWorldToWall({ x: el.x, y: el.y }).alongCm;
          const xLeft = toXFromLeft(dist);
          const diam =
            isDrainElementType(el.type) || isDownspoutMepElement(el)
              ? resolveElementDrainDiameterMm(el, room.roomType)
              : undefined;
          wallItems.push({
            id: el.id,
            type: el.type,
            trade: el.trade,
            shortCode: catalog?.shortCode ?? 'MEP',
            label: el.label?.trim() || catalog?.label || el.type,
            circuitOrTubeSpec: getCircuitOrTubeSpec(el, room),
            xFromLeftCm: xLeft,
            heightFromFloorCm: roundCm(el.heightFromFloorCm),
            widthCm: el.widthCm ?? 14,
            heightCm: el.type === 'cgmp' ? 50 : 14,
            diameterMm: diam,
          });
          continue;
        }

        // Desagües / bajantes en suelo próximos a esta pared (solo en su pared más cercana <= 45 cm)
        if (
          el.mount === 'floor' &&
          (isDrainElementType(el.type) || isDownspoutMepElement(el))
        ) {
          const closest = findClosestWallProjection(
            { x: el.x, y: el.y },
            room.polygon
          );
          if (
            closest &&
            closest.wallIndex === seg.wallIndex &&
            closest.distanceToWallCm <= 45
          ) {
            const diam = resolveElementDrainDiameterMm(el, room.roomType);
            wallItems.push({
              id: el.id,
              type: el.type,
              trade: el.trade,
              shortCode: catalog?.shortCode ?? 'MEP',
              label: el.label?.trim() || catalog?.label || el.type,
              circuitOrTubeSpec: getCircuitOrTubeSpec(el, room),
              xFromLeftCm: toXFromLeft(closest.distanceFromCornerCm),
              heightFromFloorCm: roundCm(el.heightFromFloorCm),
              widthCm: el.type === 'main_drain_downspout' ? 20 : 28,
              heightCm:
                el.type === 'main_drain_downspout' ? roomCeilingCm : 24,
              isProjectedFloorDrain: true,
              diameterMm: diam,
            });
          }
        }
      }

      wallItems.sort((a, b) => a.xFromLeftCm - b.xFromLeftCm);

      // 3. Trazados proyectados sobre la cara interior de esta pared
      const wallRoutes: WallElevationRouteRun[] = [];
      const sharedChases: WallElevationSharedChase[] = [];

      for (const routeSeg of routingResult.segments) {
        const pts3D = build3DWaypointsCm(routeSeg, floor);
        if (pts3D.length < 2) continue;

        const belongsToOtherRoomWall =
          routeSeg.wallRef !== undefined &&
          (routeSeg.wallRef.roomId !== room.id ||
            routeSeg.wallRef.wallIndex !== seg.wallIndex);
        if (belongsToOtherRoomWall) continue;

        const currentRun: WallElevationPointXZ[] = [];
        const flushRun = (idxSuffix: number) => {
          if (currentRun.length < 2) {
            currentRun.length = 0;
            return;
          }
          // Comprobar longitud real en alzado (>= 4 cm) y evitar falsas paredes por un quiebro en esquina
          let horizSpan = new Decimal(0);
          let vertSpan = new Decimal(0);
          for (let k = 0; k < currentRun.length - 1; k += 1) {
            horizSpan = horizSpan.plus(
              Decimal.abs(new Decimal(currentRun[k + 1].xCm).minus(currentRun[k].xCm))
            );
            vertSpan = vertSpan.plus(
              Decimal.abs(new Decimal(currentRun[k + 1].zCm).minus(currentRun[k].zCm))
            );
          }
          const nearCornerOnly =
            horizSpan.lt(4) &&
            currentRun.every(
              (pt) => pt.xCm <= 6 || pt.xCm >= seg.lengthCm - 6
            ) &&
            routeSeg.wallRef?.wallIndex !== seg.wallIndex;
          if (horizSpan.plus(vertSpan).gte(4) && !nearCornerOnly) {
            wallRoutes.push({
              id: `${routeSeg.id}-w${seg.wallIndex}-${idxSuffix}`,
              trade: routeSeg.trade,
              kind: routeSeg.kind,
              label: routeSeg.label,
              pointsXZ: currentRun.slice(),
              diameterMm: routeSeg.diameterMm,
              isHorizontalWallBridge: routeSeg.isHorizontalWallBridge,
              netMeters: routeSeg.netMeters,
            });
          }
          currentRun.length = 0;
        };

        let runSeq = 0;
        for (let i = 0; i < pts3D.length - 1; i += 1) {
          const pA = pts3D[i];
          const pB = pts3D[i + 1];
          const prA = projectWorldToWall({ x: pA.x, y: pA.y });
          const prB = projectWorldToWall({ x: pB.x, y: pB.y });

          const aOnWallFace =
            prA.alongCm >= -8 &&
            prA.alongCm <= seg.lengthCm + 8 &&
            prA.signedInwardCm >= -2 &&
            prA.signedInwardCm <= 18;
          const bOnWallFace =
            prB.alongCm >= -8 &&
            prB.alongCm <= seg.lengthCm + 8 &&
            prB.signedInwardCm >= -2 &&
            prB.signedInwardCm <= 18;

          if (aOnWallFace && bOnWallFace) {
            const ptA: WallElevationPointXZ = {
              xCm: prA.xFromLeftCm,
              zCm: roundCm(pA.z),
            };
            const ptB: WallElevationPointXZ = {
              xCm: prB.xFromLeftCm,
              zCm: roundCm(pB.z),
            };
            if (currentRun.length === 0) {
              currentRun.push(ptA, ptB);
            } else {
              const last = currentRun[currentRun.length - 1];
              if (
                Math.abs(last.xCm - ptA.xCm) > 1 ||
                Math.abs(last.zCm - ptA.zCm) > 1
              ) {
                flushRun(runSeq++);
                currentRun.push(ptA, ptB);
              } else {
                currentRun.push(ptB);
              }
            }
          } else if (currentRun.length > 0) {
            flushRun(runSeq++);
          }
        }
        flushRun(runSeq);

        if (
          routeSeg.sharedVerticalChannelCm !== undefined &&
          routeSeg.wallRef?.roomId === room.id &&
          routeSeg.wallRef.wallIndex === seg.wallIndex
        ) {
          const xShared = toXFromLeft(routeSeg.sharedVerticalChannelCm);
          const existing = sharedChases.find(
            (c) => Math.abs(c.xFromLeftCm - xShared) <= 25
          );
          if (existing) {
            existing.xFromLeftCm = roundCm((existing.xFromLeftCm + xShared) / 2);
            existing.topZCm = roundCm(
              Math.max(existing.topZCm, routeSeg.routeZCm ?? 235)
            );
            existing.bottomZCm = roundCm(
              Math.min(existing.bottomZCm, routeSeg.toZCm ?? 30)
            );
          } else {
            sharedChases.push({
              xFromLeftCm: xShared,
              topZCm: roundCm(routeSeg.routeZCm ?? 235),
              bottomZCm: roundCm(routeSeg.toZCm ?? 30),
              spec: 'Roza compartida M16 + M20',
            });
          }
        }
      }

      if (wallItems.length === 0 && wallRoutes.length === 0) {
        continue;
      }

      sheets.push({
        id: `${room.id}-wall-${seg.wallIndex}`,
        roomId: room.id,
        roomName: room.name,
        wallIndex: seg.wallIndex,
        wallLabel: `Pared ${seg.wallIndex + 1}`,
        lengthCm: seg.lengthCm,
        ceilingHeightCm: roomCeilingCm,
        hasFalseCeiling: roomHasFT,
        falseCeilingHeightCm: roomFtHeightCm,
        openings: wallOpenings,
        items: wallItems,
        routes: wallRoutes,
        sharedChases,
      });
    }
  }

  return sheets;
}
