import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { createRectanglePolygon } from '../src/features/floorplan-sandbox/lib/geometry';
import { computeFloorplanRouting } from '../src/features/floorplan-sandbox/lib/routing-engine';
import { build3DSceneData } from '../src/features/floorplan-sandbox/lib/scene3d-builder';
import { buildFloorWallElevations } from '../src/features/floorplan-sandbox/lib/wall-elevation-builder';
import type {
  FloorLevel,
  LayerVisibility,
  MepElement2D,
  Opening2D,
  Room2D,
} from '../src/features/floorplan-sandbox/types/floorplan';

const ALL_LAYERS: LayerVisibility = {
  dimensions: true,
  openings: true,
  electricidad: true,
  fontaneria: true,
  climatizacion: true,
  underlay: false,
  grid: true,
  routingElectricidad: true,
  routingFontaneria: true,
  routingClima: true,
  wetZones: true,
  lidarMesh: false,
};

function makeBaseFloor(): FloorLevel {
  return {
    id: 'floor-pb',
    name: 'Planta Baja',
    elevationOrder: 0,
    defaultCeilingHeightCm: 260,
    routingMode: 'floor',
  };
}

function makeRoom400(): Room2D {
  return {
    id: 'room-dorm',
    floorId: 'floor-pb',
    name: 'Dormitorio Principal',
    roomType: 'dormitorio',
    polygon: createRectanglePolygon(400, 350, { x: 0, y: 0 }),
    ceilingHeightCm: 260,
    wallThicknessCm: 10,
    color: '#8b5cf6',
  };
}

describe('FIX 2.3.5 — Camino Más Corto REBT en Pared y Alzados Obra para Operario', () => {
  it('optimiza C2 mediante bajada única + puenteo horizontal a 30 cm ahorrando metros exactos en decimal.js y 3D', () => {
    const floor = makeBaseFloor();
    const room = makeRoom400();

    const cgmp: MepElement2D = {
      id: 'cgmp-1',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 3,
      distanceFromCornerCm: 300,
      trade: 'electricidad',
      type: 'cgmp',
      mount: 'wall',
      heightFromFloorCm: 160,
      x: 0,
      y: 50,
    };
    const reg: MepElement2D = {
      id: 'reg-1',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 50,
      trade: 'electricidad',
      type: 'junction_box',
      mount: 'wall',
      heightFromFloorCm: 230,
      x: 50,
      y: 0,
    };
    const sock1: MepElement2D = {
      id: 'sock-1',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 100,
      trade: 'electricidad',
      type: 'socket_1',
      mount: 'wall',
      heightFromFloorCm: 30,
      x: 100,
      y: 0,
    };
    const sock2: MepElement2D = {
      id: 'sock-2',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 260,
      trade: 'electricidad',
      type: 'socket_2',
      mount: 'wall',
      heightFromFloorCm: 30,
      x: 260,
      y: 0,
    };

    const routing = computeFloorplanRouting(floor, [room], [], [cgmp, reg, sock1, sock2], 12);
    const seg1 = routing.segments.find((s) => s.id === 'elec-c2-sock-1')!;
    const seg2 = routing.segments.find((s) => s.id === 'elec-c2-sock-2')!;

    expect(seg1.isHorizontalWallBridge).toBeFalsy();
    // REG (50, h=230) -> sock-1 (100, h=30) en franja 230 cm: 0.50 horiz + 2.00 vert = 2.50 m
    expect(seg1.netMeters).toBe(2.5);

    expect(seg2.isHorizontalWallBridge).toBe(true);
    expect(seg2.fromElementId).toBe('sock-1');
    expect(seg2.routeZCm).toBe(30);
    // Puenteo horizontal directo a 30 cm: |260 - 100| = 1.60 m (vs 4.10 m si bajara otra vez desde 230 cm!)
    expect(seg2.netMeters).toBe(1.6);

    const optimizedDerivSum = new Decimal(seg1.netMeters).plus(seg2.netMeters).toNumber();
    const doubleDropBaseline = new Decimal(2.5).plus(4.1).toNumber(); // 6.60 m
    const savedMeters = new Decimal(doubleDropBaseline).minus(optimizedDerivSum).toNumber();
    expect(optimizedDerivSum).toBe(4.1);
    expect(savedMeters).toBe(2.5);

    // En 3D Rayos X el puenteo C2 discurre exactamente a y = 0.30 m
    const scene = build3DSceneData(
      { floor, rooms: [room], openings: [], mepElements: [cgmp, reg, sock1, sock2] },
      routing,
      [],
      ALL_LAYERS
    );
    const pipeBridge = scene.pipes3D.find((p) => p.id === 'elec-c2-sock-2')!;
    expect(pipeBridge.points.every((p) => p.y === 0.3)).toBe(true);
  });

  it('bloquea puenteo horizontal a 30 cm si hay una puerta en medio, pero lo permite bajo una ventana con antepecho a 90 cm', () => {
    const floor = makeBaseFloor();
    const room = makeRoom400();

    const reg: MepElement2D = {
      id: 'reg-1',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 50,
      trade: 'electricidad',
      type: 'junction_box',
      mount: 'wall',
      heightFromFloorCm: 230,
      x: 50,
      y: 0,
    };
    const sock1: MepElement2D = {
      id: 'sock-1',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 100,
      trade: 'electricidad',
      type: 'socket_1',
      mount: 'wall',
      heightFromFloorCm: 30,
      x: 100,
      y: 0,
    };
    const sock2: MepElement2D = {
      id: 'sock-2',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 280,
      trade: 'electricidad',
      type: 'socket_1',
      mount: 'wall',
      heightFromFloorCm: 30,
      x: 280,
      y: 0,
    };

    const doorBetween: Opening2D = {
      id: 'op-door',
      floorId: 'floor-pb',
      roomId: room.id,
      kind: 'door',
      wallIndex: 0,
      distanceFromCornerCm: 190,
      x: 190,
      y: 0,
      widthCm: 82,
      heightCm: 203,
      sillHeightCm: 0,
    };

    const windowBetween: Opening2D = {
      id: 'op-win',
      floorId: 'floor-pb',
      roomId: room.id,
      kind: 'window',
      wallIndex: 0,
      distanceFromCornerCm: 190,
      x: 190,
      y: 0,
      widthCm: 120,
      heightCm: 120,
      sillHeightCm: 90,
    };

    const withDoor = computeFloorplanRouting(
      floor,
      [room],
      [doorBetween],
      [reg, sock1, sock2],
      12
    );
    const seg2Door = withDoor.segments.find((s) => s.id === 'elec-c2-sock-2')!;
    expect(seg2Door.isHorizontalWallBridge).toBeFalsy();
    expect(seg2Door.routeZCm).toBe(230);

    const withWindow = computeFloorplanRouting(
      floor,
      [room],
      [windowBetween],
      [reg, sock1, sock2],
      12
    );
    const seg2Window = withWindow.segments.find((s) => s.id === 'elec-c2-sock-2')!;
    expect(seg2Window.isHorizontalWallBridge).toBe(true);
    expect(seg2Window.fromElementId).toBe('sock-1');
    expect(seg2Window.routeZCm).toBe(30);
  });

  it('puentea en horizontal mecanismos C1 (conmutadores de dormitorio a 70 cm) sin puerta en medio', () => {
    const floor = makeBaseFloor();
    const room = makeRoom400();

    const reg: MepElement2D = {
      id: 'reg-1',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 50,
      trade: 'electricidad',
      type: 'junction_box',
      mount: 'wall',
      heightFromFloorCm: 230,
      x: 50,
      y: 0,
    };
    const con1: MepElement2D = {
      id: 'con-1',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 110,
      trade: 'electricidad',
      type: 'commutator',
      mount: 'wall',
      heightFromFloorCm: 70,
      x: 110,
      y: 0,
    };
    const con2: MepElement2D = {
      id: 'con-2',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 270,
      trade: 'electricidad',
      type: 'commutator',
      mount: 'wall',
      heightFromFloorCm: 70,
      x: 270,
      y: 0,
    };

    const routing = computeFloorplanRouting(floor, [room], [], [reg, con1, con2], 12);
    const segCon1 = routing.segments.find((s) => s.id === 'elec-c1-con-1')!;
    const segCon2 = routing.segments.find((s) => s.id === 'elec-c1-con-2')!;

    expect(segCon1.isHorizontalWallBridge).toBeFalsy();
    expect(segCon2.isHorizontalWallBridge).toBe(true);
    expect(segCon2.fromElementId).toBe('con-1');
    expect(segCon2.routeZCm).toBe(70);
    expect(segCon2.netMeters).toBe(1.6);
  });

  it('agrupa roza vertical C1+C2 en misma columna y genera WallElevationSheet acotados solo para paredes con instalaciones', () => {
    const floor = makeBaseFloor();
    const room = makeRoom400();

    const win: Opening2D = {
      id: 'win-p1',
      floorId: 'floor-pb',
      roomId: room.id,
      kind: 'window',
      wallIndex: 1,
      distanceFromCornerCm: 175,
      x: 400,
      y: 175,
      widthCm: 120,
      heightCm: 120,
      sillHeightCm: 90,
    };

    const reg: MepElement2D = {
      id: 'reg-1',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 60,
      trade: 'electricidad',
      type: 'junction_box',
      mount: 'wall',
      heightFromFloorCm: 230,
      x: 60,
      y: 0,
    };
    const swSameCol: MepElement2D = {
      id: 'sw-col',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 140,
      trade: 'electricidad',
      type: 'switch_1',
      mount: 'wall',
      heightFromFloorCm: 110,
      x: 140,
      y: 0,
    };
    const sockSameCol: MepElement2D = {
      id: 'sock-col',
      floorId: 'floor-pb',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 145,
      trade: 'electricidad',
      type: 'socket_1',
      mount: 'wall',
      heightFromFloorCm: 30,
      x: 145,
      y: 0,
    };

    const mep = [reg, swSameCol, sockSameCol];
    const routing = computeFloorplanRouting(floor, [room], [win], mep, 12);

    const swSeg = routing.segments.find((s) => s.id === 'elec-c1-sw-col')!;
    const sockSeg = routing.segments.find((s) => s.id === 'elec-c2-sock-col')!;
    expect(swSeg.sharedVerticalChannelCm).toBe(140);
    expect(sockSeg.sharedVerticalChannelCm).toBe(145);

    const sheets = buildFloorWallElevations(floor, [room], [win], mep, routing);
    // Solo la pared 0 tiene mecanismos y rozas; las paredes 1, 2 y 3 (sin mecanismos/tramos) no se incluyen
    expect(sheets).toHaveLength(1);
    const sheet0 = sheets[0];
    expect(sheet0.wallIndex).toBe(0);
    expect(sheet0.lengthCm).toBe(400);
    expect(sheet0.ceilingHeightCm).toBe(260);
    expect(sheet0.items).toHaveLength(3);
    expect(sheet0.sharedChases).toHaveLength(1);
    expect(sheet0.sharedChases[0].spec).toContain('M16 + M20');

    const regRow = sheet0.items.find((i) => i.id === 'reg-1')!;
    const sockRow = sheet0.items.find((i) => i.id === 'sock-col')!;
    expect(regRow.xFromLeftCm).toBe(60);
    expect(regRow.heightFromFloorCm).toBe(230);
    expect(sockRow.xFromLeftCm).toBe(145);
    expect(sockRow.heightFromFloorCm).toBe(30);
    expect(sheet0.routes.length).toBeGreaterThanOrEqual(2);
    expect(sheet0.routes[0].pointsXZ.length).toBeGreaterThanOrEqual(2);
  });
});
