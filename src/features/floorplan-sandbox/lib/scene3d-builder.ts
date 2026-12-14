import Decimal from 'decimal.js';
import type {
  DoorSwing,
  FloorLevel,
  LayerVisibility,
  MepElement2D,
  MepElementType,
  MepTrade,
  NormativeAlert,
  Opening2D,
  OpeningKind,
  Point2D,
  Room2D,
  RouteLineKind,
} from '../types/floorplan';
import {
  computeDoorLeafGeometry,
  getRoomInwardSignY,
  getWallSegments,
} from './geometry';
import {
  MEP_CATALOG_BY_TYPE,
  TRADE_META,
  resolveElementDrainMount,
  resolveRoomFalseCeilingHeightCm,
  resolveRoomHasFalseCeiling,
} from './mep-catalog';
import { computeWetZoneVolumes } from './normative-rules';
import type { RoutingEngineResult } from './routing-engine';

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface FloorPlate3D {
  roomId: string;
  name: string;
  color: string;
  polygonXZ: Point2D[];
  ceilingHeightM: number;
  hasFalseCeiling: boolean;
  falseCeilingHeightM?: number;
}

export interface WallBox3D {
  id: string;
  roomId: string;
  wallIndex: number;
  center: Point3D;
  lengthM: number;
  heightM: number;
  thicknessM: number;
  angleRad: number;
}

export interface Opening3D {
  id: string;
  kind: OpeningKind;
  center: Point3D;
  widthM: number;
  heightM: number;
  depthM: number;
  angleRad: number;
  doorSwing?: DoorSwing;
  doorLeaf?: {
    center: Point3D;
    widthM: number;
    heightM: number;
    thicknessM: number;
    angleRad: number;
  };
}

export interface MepItem3D {
  id: string;
  type: MepElementType;
  trade: MepTrade;
  shortCode: string;
  label: string;
  position: Point3D;
  size: { w: number; h: number; d: number };
  shape?: 'box' | 'cylinder';
  color: string;
  ip44: boolean;
  alertSeverity?: 'critical' | 'warning';
}

export interface PipeRun3D {
  id: string;
  trade: MepTrade;
  kind: RouteLineKind;
  label: string;
  color: string;
  radiusM: number;
  points: Point3D[];
  netMeters: number;
}

export interface WetZoneBox3D {
  sourceElementId: string;
  zone: 'V1' | 'V2';
  center: Point3D;
  widthM: number;
  heightM: number;
  depthM: number;
  color: string;
}

export interface Scene3DData {
  floorId: string;
  floorName: string;
  boundsCenter: Point3D;
  maxSpanM: number;
  floors: FloorPlate3D[];
  walls: WallBox3D[];
  openings: Opening3D[];
  mepItems: MepItem3D[];
  pipes3D: PipeRun3D[];
  wetZones3D: WetZoneBox3D[];
}

function cmToMeters(cm: number): number {
  return new Decimal(cm).div(100).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
}

const ROUTE_COLORS_3D: Record<RouteLineKind, string> = {
  elec_c1_lighting: '#d97706',
  elec_c2_sockets: '#2563eb',
  water_af: '#06b6d4',
  water_acs: '#dc2626',
  drain_pvc: '#7c3aed',
  clima_refrig: '#10b981',
  clima_heating: '#ea580c',
};

const ROUTE_RADIUS_3D: Record<RouteLineKind, number> = {
  elec_c1_lighting: 0.013,
  elec_c2_sockets: 0.016,
  water_af: 0.016,
  water_acs: 0.016,
  drain_pvc: 0.026,
  clima_refrig: 0.018,
  clima_heating: 0.017,
};

const ROUTE_Y_STAGGER_M: Record<RouteLineKind, number> = {
  elec_c1_lighting: 0.03,
  elec_c2_sockets: 0.06,
  water_af: 0.09,
  water_acs: 0.12,
  drain_pvc: 0.04,
  clima_refrig: 0.15,
  clima_heating: 0.18,
};

function getMepBoxSizeM(el: MepElement2D): { w: number; h: number; d: number } {
  if (el.type === 'bathtub_shower') {
    return {
      w: cmToMeters(el.lengthCm ?? 140),
      h: 0.45,
      d: cmToMeters(el.widthCm ?? 75),
    };
  }
  if (el.type === 'wc_drain') return { w: 0.38, h: 0.42, d: 0.62 };
  if (el.type === 'bidet_drain') return { w: 0.36, h: 0.38, d: 0.52 };
  if (el.type === 'siphon_box') return { w: 0.14, h: 0.04, d: 0.14 };
  if (el.type === 'main_drain_downspout') return { w: 0.12, h: 2.6, d: 0.12 };
  if (el.type === 'drain_pvc' && resolveElementDrainMount(el) === 'floor') {
    return { w: 0.14, h: 0.04, d: 0.14 };
  }
  if (el.type === 'cgmp') return { w: 0.45, h: 0.55, d: 0.14 };
  if (el.type === 'boiler_heater') return { w: 0.45, h: 0.78, d: 0.34 };
  if (el.type === 'manifold') return { w: 0.5, h: 0.35, d: 0.12 };
  if (el.type === 'split_indoor') return { w: 0.85, h: 0.28, d: 0.22 };
  if (el.type === 'outdoor_unit') return { w: 0.8, h: 0.62, d: 0.35 };
  if (el.type === 'radiator') return { w: 0.8, h: 0.6, d: 0.12 };
  if (el.type === 'led_strip') {
    return { w: cmToMeters(el.lengthCm ?? 120), h: 0.05, d: 0.05 };
  }
  if (el.type === 'light_point') return { w: 0.18, h: 0.06, d: 0.18 };
  return { w: 0.12, h: 0.12, d: 0.08 };
}

function getPipeRadiusM(
  kind: RouteLineKind,
  diameterMm?: 32 | 40 | 50 | 110
): number {
  if (kind === 'drain_pvc') {
    if (diameterMm === 110) return 0.048;
    if (diameterMm === 50) return 0.025;
    if (diameterMm === 40) return 0.02;
    if (diameterMm === 32) return 0.016;
    return 0.024;
  }
  return ROUTE_RADIUS_3D[kind];
}

/**
 * Constructor puro de escena 3D en metros (Y = altura vertical) a partir del plano 2D+Z,
 * las rutas ortogonales calculadas y las alertas normativas. Sin dependencia de WebGL.
 */
export function build3DSceneData(
  floorData: {
    floor: FloorLevel;
    rooms: Room2D[];
    openings: Opening2D[];
    mepElements: MepElement2D[];
  },
  routingResult: RoutingEngineResult,
  normativeAlerts: NormativeAlert[],
  layerVisibility: LayerVisibility
): Scene3DData {
  const { floor, rooms, openings, mepElements } = floorData;
  const routingMode = floor.routingMode ?? 'floor';

  const floors: FloorPlate3D[] = [];
  const walls: WallBox3D[] = [];
  const openings3D: Opening3D[] = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxCeilingM = cmToMeters(floor.defaultCeilingHeightCm);

  const trackXZ = (xM: number, zM: number) => {
    if (xM < minX) minX = xM;
    if (xM > maxX) maxX = xM;
    if (zM < minZ) minZ = zM;
    if (zM > maxZ) maxZ = zM;
  };

  for (const room of rooms) {
    const ceilingM = cmToMeters(room.ceilingHeightCm || floor.defaultCeilingHeightCm);
    const thicknessM = cmToMeters(room.wallThicknessCm || 12);
    if (ceilingM > maxCeilingM) maxCeilingM = ceilingM;

    const polygonXZ = room.polygon.map((p) => {
      const xm = cmToMeters(p.x);
      const zm = cmToMeters(p.y);
      trackXZ(xm, zm);
      return { x: xm, y: zm };
    });

    const roomHasFT = resolveRoomHasFalseCeiling(room, floor);
    const roomFalseCeilingHeightM = roomHasFT
      ? cmToMeters(resolveRoomFalseCeilingHeightCm(room, floor))
      : undefined;

    floors.push({
      roomId: room.id,
      name: room.name,
      color: room.color,
      polygonXZ,
      ceilingHeightM: ceilingM,
      hasFalseCeiling: roomHasFT,
      falseCeilingHeightM: roomFalseCeilingHeightM,
    });

    const segments = getWallSegments(room.polygon);
    for (const seg of segments) {
      if (seg.lengthCm <= 1) continue;
      const startXM = cmToMeters(seg.start.x);
      const startZM = cmToMeters(seg.start.y);
      const ux = Math.cos(seg.angleRad);
      const uz = Math.sin(seg.angleRad);
      const totalLenM = cmToMeters(seg.lengthCm);

      const wallOpenings = openings
        .filter(
          (op) =>
            op.roomId === room.id &&
            op.wallIndex === seg.wallIndex &&
            (op.kind === 'door' || op.kind === 'passage' || op.kind === 'window') &&
            op.distanceFromCornerCm !== undefined
        )
        .map((op) => {
          const centerDist = op.distanceFromCornerCm ?? 0;
          const halfW = op.widthCm / 2;
          const startCm = Math.max(0, centerDist - halfW);
          const endCm = Math.min(seg.lengthCm, centerDist + halfW);
          return { op, startCm, endCm };
        })
        .filter((item) => item.endCm > item.startCm)
        .sort((a, b) => a.startCm - b.startCm);

      if (wallOpenings.length === 0) {
        walls.push({
          id: `wall-${room.id}-${seg.wallIndex}`,
          roomId: room.id,
          wallIndex: seg.wallIndex,
          center: {
            x: cmToMeters(seg.midPoint.x),
            y: cmToMeters((room.ceilingHeightCm || floor.defaultCeilingHeightCm) / 2),
            z: cmToMeters(seg.midPoint.y),
          },
          lengthM: totalLenM,
          heightM: ceilingM,
          thicknessM,
          angleRad: seg.angleRad,
        });
        continue;
      }

      let cursorCm = 0;
      let partIndex = 0;

      const pushWallPart = (
        spanStartCm: number,
        spanEndCm: number,
        bottomCm: number,
        topCm: number
      ) => {
        const lenCm = spanEndCm - spanStartCm;
        const hCm = topCm - bottomCm;
        if (lenCm < 2 || hCm < 2) return;
        const midDistM = cmToMeters((spanStartCm + spanEndCm) / 2);
        walls.push({
          id: `wall-${room.id}-${seg.wallIndex}-p${partIndex++}`,
          roomId: room.id,
          wallIndex: seg.wallIndex,
          center: {
            x: Number((startXM + ux * midDistM).toFixed(4)),
            y: cmToMeters((bottomCm + topCm) / 2),
            z: Number((startZM + uz * midDistM).toFixed(4)),
          },
          lengthM: cmToMeters(lenCm),
          heightM: cmToMeters(hCm),
          thicknessM,
          angleRad: seg.angleRad,
        });
      };

      const roomCeilingCm = room.ceilingHeightCm || floor.defaultCeilingHeightCm;

      for (const item of wallOpenings) {
        if (item.startCm > cursorCm) {
          pushWallPart(cursorCm, item.startCm, 0, roomCeilingCm);
        }
        const opBottomCm =
          item.op.kind === 'window' ? (item.op.sillHeightCm ?? 95) : 0;
        const opTopCm = Math.min(roomCeilingCm, opBottomCm + item.op.heightCm);

        // Antepecho bajo ventana
        if (opBottomCm > 0) {
          pushWallPart(item.startCm, item.endCm, 0, opBottomCm);
        }
        // Dintel sobre puerta/ventana
        if (opTopCm < roomCeilingCm) {
          pushWallPart(item.startCm, item.endCm, opTopCm, roomCeilingCm);
        }
        cursorCm = Math.max(cursorCm, item.endCm);
      }

      if (cursorCm < seg.lengthCm) {
        pushWallPart(cursorCm, seg.lengthCm, 0, roomCeilingCm);
      }
    }
  }

  // Aberturas, pilares y bajantes en 3D
  if (layerVisibility.openings) {
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    for (const op of openings) {
      const room = op.roomId ? roomById.get(op.roomId) : undefined;
      let angleRad = 0;
      if (room && op.wallIndex !== undefined) {
        const seg = getWallSegments(room.polygon)[op.wallIndex];
        if (seg) angleRad = seg.angleRad;
      }
      const xM = cmToMeters(op.x);
      const zM = cmToMeters(op.y);
      trackXZ(xM, zM);

      const bottomCm = op.kind === 'window' ? (op.sillHeightCm ?? 95) : 0;
      const heightCm =
        op.kind === 'pillar' || op.kind === 'downspout'
          ? (room?.ceilingHeightCm ?? floor.defaultCeilingHeightCm)
          : op.heightCm;

      let doorLeaf: Opening3D['doorLeaf'];
      if (op.kind === 'door') {
        const swing = op.doorSwing ?? 'inward-left';
        const widthM = cmToMeters(op.widthCm);
        const heightM = cmToMeters(heightCm);
        if (swing === 'sliding') {
          doorLeaf = {
            center: { x: xM, y: cmToMeters(heightCm / 2), z: zM },
            widthM,
            heightM,
            thicknessM: 0.04,
            angleRad,
          };
        } else {
          const inwardSignY = room ? getRoomInwardSignY(room.polygon) : 1;
          const leaf2d = computeDoorLeafGeometry(op.widthCm, swing, inwardSignY);
          const ux = Math.cos(angleRad);
          const uz = Math.sin(angleRad);
          const hingeXM = xM + ux * cmToMeters(leaf2d.hingeX);
          const hingeZM = zM + uz * cmToMeters(leaf2d.hingeX);
          const alongDir = leaf2d.isRightHinge ? -1 : 1;
          const openRad = (55 * Math.PI) / 180;
          const dx =
            ux * (alongDir * Math.cos(openRad)) + -uz * leaf2d.swingSignY * Math.sin(openRad);
          const dz =
            uz * (alongDir * Math.cos(openRad)) + ux * leaf2d.swingSignY * Math.sin(openRad);

          doorLeaf = {
            center: {
              x: Number((hingeXM + dx * (widthM / 2)).toFixed(4)),
              y: cmToMeters(heightCm / 2),
              z: Number((hingeZM + dz * (widthM / 2)).toFixed(4)),
            },
            widthM,
            heightM,
            thicknessM: 0.04,
            angleRad: Math.atan2(dz, dx),
          };
        }
      }

      openings3D.push({
        id: op.id,
        kind: op.kind,
        center: {
          x: xM,
          y: cmToMeters(bottomCm + heightCm / 2),
          z: zM,
        },
        widthM: cmToMeters(op.widthCm),
        heightM: cmToMeters(heightCm),
        depthM: cmToMeters(op.depthCm ?? (op.kind === 'pillar' ? op.widthCm : 12)),
        angleRad,
        doorSwing: op.doorSwing,
        doorLeaf,
      });
    }
  }

  // Mapa de severidad de alertas por elemento
  const alertByElementId = new Map<string, 'critical' | 'warning'>();
  for (const a of normativeAlerts) {
    if (!a.elementId) continue;
    const prev = alertByElementId.get(a.elementId);
    if (a.severity === 'critical' || !prev) {
      alertByElementId.set(a.elementId, a.severity);
    }
  }

  // Elementos MEP a su cota exacta heightFromFloorCm
  const mepItems: MepItem3D[] = [];
  const roomMapForMep = new Map(rooms.map((r) => [r.id, r]));
  for (const el of mepElements) {
    if (!layerVisibility[el.trade]) continue;
    const xM = cmToMeters(el.x);
    const zM = cmToMeters(el.y);
    trackXZ(xM, zM);
    const elRoom = el.roomId ? roomMapForMep.get(el.roomId) : undefined;
    const size =
      el.type === 'main_drain_downspout'
        ? {
            w: 0.12,
            h: cmToMeters(elRoom?.ceilingHeightCm ?? floor.defaultCeilingHeightCm),
            d: 0.12,
          }
        : getMepBoxSizeM(el);
    const isFloorStanding =
      el.type === 'bathtub_shower' ||
      el.type === 'wc_drain' ||
      el.type === 'bidet_drain' ||
      el.type === 'siphon_box' ||
      (el.type === 'drain_pvc' && resolveElementDrainMount(el) === 'floor');
    const yCenterM =
      el.type === 'main_drain_downspout'
        ? size.h / 2
        : isFloorStanding
          ? cmToMeters(el.heightFromFloorCm) + size.h / 2
          : cmToMeters(el.heightFromFloorCm);

    const catalog = MEP_CATALOG_BY_TYPE[el.type];
    mepItems.push({
      id: el.id,
      type: el.type,
      trade: el.trade,
      shortCode: catalog?.shortCode ?? 'MEP',
      label: el.label?.trim() || catalog?.label || el.type,
      position: { x: xM, y: yCenterM, z: zM },
      size,
      shape: el.type === 'main_drain_downspout' ? 'cylinder' : 'box',
      color:
        el.type === 'main_drain_downspout' ? '#0e7490' : TRADE_META[el.trade].color,
      ip44: Boolean(el.ip44),
      alertSeverity: alertByElementId.get(el.id),
    });
  }

  // Trazados 3D completos (origen -> subida/bajada -> horizontal ortogonal -> bajada/subida)
  const pipes3D: PipeRun3D[] = [];
  for (const seg of routingResult.segments) {
    const visible =
      (seg.trade === 'electricidad' && layerVisibility.routingElectricidad) ||
      (seg.trade === 'fontaneria' && layerVisibility.routingFontaneria) ||
      (seg.trade === 'climatizacion' && layerVisibility.routingClima);
    if (!visible || seg.points.length === 0) continue;

    const segHasFalseCeiling = seg.roomHasFalseCeiling ?? (routingMode === 'ceiling');
    const baseRunY = cmToMeters(
      seg.routeZCm ?? (segHasFalseCeiling ? floor.defaultCeilingHeightCm : 0)
    );
    const isUpperWallBandFloor =
      seg.isUpperWallBand ?? (!segHasFalseCeiling && baseRunY >= 2.0);
    const stagger = ROUTE_Y_STAGGER_M[seg.kind];
    const runY =
      seg.kind === 'drain_pvc'
        ? 0.02
        : seg.isHorizontalWallBridge
          ? Number(Math.max(0.02, baseRunY).toFixed(4))
          : isUpperWallBandFloor
            ? Number(Math.min(maxCeilingM - 0.08, baseRunY).toFixed(4))
            : Number(
                Math.max(
                  0.02,
                  segHasFalseCeiling ? baseRunY - stagger : baseRunY + stagger
                ).toFixed(4)
              );
    const fromY =
      seg.kind === 'drain_pvc' && (seg.fromZCm ?? 0) <= 2
        ? runY
        : cmToMeters(seg.fromZCm ?? 110);
    const toY =
      seg.kind === 'drain_pvc' && (seg.toZCm ?? 0) <= 2
        ? runY
        : cmToMeters(seg.toZCm ?? 110);

    const pts3D: Point3D[] = [];
    const first = seg.points[0];
    const firstXM = cmToMeters(first.x);
    const firstZM = cmToMeters(first.y);
    pts3D.push({ x: firstXM, y: fromY, z: firstZM });

    if (Math.abs(runY - fromY) > 0.005) {
      pts3D.push({ x: firstXM, y: runY, z: firstZM });
    }

    if (
      seg.ceilingLegStartIndex !== undefined &&
      seg.ceilingLegStartIndex >= 0 &&
      seg.ceilingLegStartIndex < seg.points.length - 1
    ) {
      for (let i = 1; i <= seg.ceilingLegStartIndex; i += 1) {
        const p = seg.points[i];
        pts3D.push({ x: cmToMeters(p.x), y: runY, z: cmToMeters(p.y) });
      }
      const pivotPt = seg.points[seg.ceilingLegStartIndex];
      if (Math.abs(toY - runY) > 0.005) {
        pts3D.push({ x: cmToMeters(pivotPt.x), y: toY, z: cmToMeters(pivotPt.y) });
      }
      for (let i = seg.ceilingLegStartIndex + 1; i < seg.points.length; i += 1) {
        const p = seg.points[i];
        pts3D.push({ x: cmToMeters(p.x), y: toY, z: cmToMeters(p.y) });
      }
    } else {
      for (let i = 1; i < seg.points.length; i += 1) {
        const p = seg.points[i];
        pts3D.push({ x: cmToMeters(p.x), y: runY, z: cmToMeters(p.y) });
      }

      const last = seg.points[seg.points.length - 1];
      const lastXM = cmToMeters(last.x);
      const lastZM = cmToMeters(last.y);
      if (Math.abs(runY - toY) > 0.005) {
        pts3D.push({ x: lastXM, y: toY, z: lastZM });
      }
    }

    pipes3D.push({
      id: seg.id,
      trade: seg.trade,
      kind: seg.kind,
      label: seg.label,
      color:
        seg.kind === 'drain_pvc' && seg.diameterMm === 110
          ? '#6d28d9'
          : ROUTE_COLORS_3D[seg.kind],
      radiusM: getPipeRadiusM(seg.kind, seg.diameterMm),
      points: pts3D,
      netMeters: seg.netMeters,
    });
  }

  // Volúmenes de seguridad en baños (REBT ITC-BT-27: altura exacta 2.25 m)
  const wetZones3D: WetZoneBox3D[] = [];
  if (layerVisibility.wetZones) {
    const wetZones = computeWetZoneVolumes(mepElements);
    const height225M = cmToMeters(225);
    for (const wz of wetZones) {
      wetZones3D.push({
        sourceElementId: wz.sourceElementId,
        zone: 'V1',
        center: {
          x: cmToMeters(wz.v1Rect.x + wz.v1Rect.width / 2),
          y: height225M / 2,
          z: cmToMeters(wz.v1Rect.y + wz.v1Rect.height / 2),
        },
        widthM: cmToMeters(wz.v1Rect.width),
        heightM: height225M,
        depthM: cmToMeters(wz.v1Rect.height),
        color: '#06b6d4',
      });
      wetZones3D.push({
        sourceElementId: wz.sourceElementId,
        zone: 'V2',
        center: {
          x: cmToMeters(wz.v2Rect.x + wz.v2Rect.width / 2),
          y: height225M / 2,
          z: cmToMeters(wz.v2Rect.y + wz.v2Rect.height / 2),
        },
        widthM: cmToMeters(wz.v2Rect.width),
        heightM: height225M,
        depthM: cmToMeters(wz.v2Rect.height),
        color: '#f59e0b',
      });
    }
  }

  const hasGeometry = Number.isFinite(minX) && Number.isFinite(minZ);
  const centerX = hasGeometry ? Number(((minX + maxX) / 2).toFixed(3)) : 3;
  const centerZ = hasGeometry ? Number(((minZ + maxZ) / 2).toFixed(3)) : 3;
  const maxSpanM = hasGeometry
    ? Math.max(4, Number(Math.max(maxX - minX, maxZ - minZ).toFixed(2)))
    : 8;

  return {
    floorId: floor.id,
    floorName: floor.name,
    boundsCenter: { x: centerX, y: maxCeilingM / 2, z: centerZ },
    maxSpanM,
    floors,
    walls,
    openings: openings3D,
    mepItems,
    pipes3D,
    wetZones3D,
  };
}

export interface WebGLRenderOptions {
  isMobileOrTouch: boolean;
  pixelRatio: number;
  powerPreference: 'default' | 'high-performance';
  enableShadows: boolean;
}

/**
 * Calcula opciones seguras de rendimiento WebGL según tamaño de pantalla y capacidad táctil.
 * En móvil (<768px) o dispositivos táctiles limita pixelRatio a 1.5, usa powerPreference 'default'
 * y desactiva shadowMap en <768px para evitar bloqueos de memoria gráfica en iOS Safari / Android Chrome.
 */
export function resolveWebGLRenderOptions(params: {
  viewportWidth: number;
  isTouchDevice: boolean;
  devicePixelRatio?: number;
}): WebGLRenderOptions {
  const isMobileWidth = params.viewportWidth < 768;
  const isMobileOrTouch = isMobileWidth || params.isTouchDevice;
  const rawDpr =
    typeof params.devicePixelRatio === 'number' &&
    Number.isFinite(params.devicePixelRatio) &&
    params.devicePixelRatio > 0
      ? params.devicePixelRatio
      : 1;

  return {
    isMobileOrTouch,
    pixelRatio: Math.min(rawDpr, isMobileOrTouch ? 1.5 : 2),
    powerPreference: isMobileOrTouch ? 'default' : 'high-performance',
    enableShadows: !isMobileWidth,
  };
}

export type CameraPresetKind = 'iso' | 'top' | 'front';

export interface CameraFramingPose {
  position: Point3D;
  target: Point3D;
}

/**
 * Calcula posición y objetivo de cámara 3D para encuadrar automáticamente el volumen completo.
 */
export function computeCameraFraming(params: {
  center: { x: number; y?: number; z: number };
  maxSpanM: number;
  preset: CameraPresetKind;
}): CameraFramingPose {
  const safeSpan = Math.max(2, Number.isFinite(params.maxSpanM) ? params.maxSpanM : 8);
  const dist = Math.max(5.5, safeSpan * 1.25);
  const target: Point3D = {
    x: params.center.x,
    y: params.center.y ?? 1.0,
    z: params.center.z,
  };

  if (params.preset === 'top') {
    return {
      position: {
        x: params.center.x,
        y: dist * 1.35,
        z: params.center.z + 0.01,
      },
      target,
    };
  }

  if (params.preset === 'front') {
    return {
      position: {
        x: params.center.x,
        y: Math.max(1.8, target.y + 0.8),
        z: params.center.z + dist * 1.05,
      },
      target,
    };
  }

  return {
    position: {
      x: params.center.x + dist * 0.72,
      y: dist * 0.68,
      z: params.center.z + dist * 0.72,
    },
    target,
  };
}
