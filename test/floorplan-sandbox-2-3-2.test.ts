import { describe, expect, it } from 'vitest';
import {
  computeDoorLeafGeometry,
  createRectanglePolygon,
  findClosestRoomAndWall,
  findSharedWallAdjacentRoom,
  flipDoorHinge,
  flipDoorSwingSide,
  getRoomInwardSignY,
  projectOpeningOnRooms,
} from '../src/features/floorplan-sandbox/lib/geometry';
import { createEmptyFloorplanProject } from '../src/features/floorplan-sandbox/lib/importers';
import { MEP_CATALOG_BY_TYPE, OPENING_PRESETS } from '../src/features/floorplan-sandbox/lib/mep-catalog';
import { validateFloorplanNormative } from '../src/features/floorplan-sandbox/lib/normative-rules';
import { computeFloorplanRouting } from '../src/features/floorplan-sandbox/lib/routing-engine';
import { build3DSceneData } from '../src/features/floorplan-sandbox/lib/scene3d-builder';
import type {
  FloorLevel,
  LayerVisibility,
  MepElement2D,
  Opening2D,
  Room2D,
} from '../src/features/floorplan-sandbox/types/floorplan';

const ALL_LAYERS_VISIBLE: LayerVisibility = {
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

function makeFloor(routingMode: 'ceiling' | 'floor' = 'floor'): FloorLevel {
  return {
    id: 'floor-1',
    name: 'Planta Baja',
    elevationOrder: 0,
    defaultCeilingHeightCm: 260,
    routingMode,
  };
}

describe('Floorplan Sandbox FIX 2.3.2', () => {
  it('computes distinct 2D door swings, 1-click flips and distinct 3D door leaf transforms', () => {
    const room: Room2D = {
      id: 'room-1',
      floorId: 'floor-1',
      name: 'Dormitorio',
      roomType: 'dormitorio',
      polygon: createRectanglePolygon(400, 300, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#e2e8f0',
    };

    const inwardSign = getRoomInwardSignY(room.polygon);
    const swings = ['inward-left', 'inward-right', 'outward-left', 'outward-right'] as const;
    const geometries = swings.map((swing) => computeDoorLeafGeometry(80, swing, inwardSign));

    // Each swing must produce a unique combination of hingeX and tipY
    const signatures = new Set(geometries.map((g) => `${g.hingeX}:${g.tipY}`));
    expect(signatures.size).toBe(4);

    // 1-click flip helpers
    expect(flipDoorSwingSide('inward-left')).toBe('outward-left');
    expect(flipDoorSwingSide('outward-right')).toBe('inward-right');
    expect(flipDoorHinge('inward-left')).toBe('inward-right');
    expect(flipDoorHinge('outward-right')).toBe('outward-left');
    expect(flipDoorSwingSide('sliding')).toBe('sliding');

    // 3D scene doorLeaf must reflect distinct positions/angles across all 4 swings
    const floor = makeFloor('floor');
    const leafSignatures = new Set<string>();

    for (const swing of swings) {
      const opening: Opening2D = {
        id: `door-${swing}`,
        floorId: 'floor-1',
        kind: 'door',
        roomId: room.id,
        wallIndex: 0,
        distanceFromCornerCm: 100,
        x: 100,
        y: 0,
        widthCm: 80,
        heightCm: 210,
        sillHeightCm: 0,
        doorSwing: swing,
      };
      const routing = computeFloorplanRouting(floor, [room], [opening], [], 6);
      const { alerts } = validateFloorplanNormative(floor, [room], [opening], []);
      const scene = build3DSceneData(
        { floor, rooms: [room], openings: [opening], mepElements: [] },
        routing,
        alerts,
        ALL_LAYERS_VISIBLE,
      );

      const door3D = scene.openings.find((o) => o.id === opening.id);
      expect(door3D?.doorLeaf).toBeDefined();
      if (door3D?.doorLeaf) {
        leafSignatures.add(
          `${door3D.doorLeaf.center.x.toFixed(3)}:${door3D.doorLeaf.center.z.toFixed(3)}:${door3D.doorLeaf.angleRad.toFixed(3)}`,
        );
      }
    }

    expect(leafSignatures.size).toBe(4);
  });

  it('supports passage openings (Hueco sin puerta) with 3D lintel and drag projection along walls', () => {
    expect(OPENING_PRESETS.passage.widthCm).toBe(90);
    expect(OPENING_PRESETS.passage.heightCm).toBe(210);
    expect(OPENING_PRESETS.passage.sillHeightCm).toBe(0);

    const room: Room2D = {
      id: 'room-hall',
      floorId: 'floor-1',
      name: 'Pasillo',
      roomType: 'pasillo',
      polygon: createRectanglePolygon(400, 200, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#e2e8f0',
    };

    const passage: Opening2D = {
      id: 'op-passage-1',
      floorId: 'floor-1',
      kind: 'passage',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 150,
      x: 150,
      y: 0,
      widthCm: 90,
      heightCm: 210,
      sillHeightCm: 0,
    };

    const floor = makeFloor('floor');
    const routing = computeFloorplanRouting(floor, [room], [passage], [], 6);
    const { alerts } = validateFloorplanNormative(floor, [room], [passage], []);
    const scene = build3DSceneData(
      { floor, rooms: [room], openings: [passage], mepElements: [] },
      routing,
      alerts,
      ALL_LAYERS_VISIBLE,
    );

    const passage3D = scene.openings.find((o) => o.id === passage.id);
    expect(passage3D).toBeDefined();
    expect(passage3D?.kind).toBe('passage');
    expect(passage3D?.doorLeaf).toBeUndefined();

    // Wall 0 should split around the passage and include the 50 cm upper lintel (260 - 210 = 50 cm = 0.50 m)
    const wall0Segments = scene.walls.filter((w) => w.roomId === room.id && w.wallIndex === 0);
    expect(wall0Segments.length).toBeGreaterThanOrEqual(3);
    const lintel = wall0Segments.find((w) => Math.abs(w.heightM - 0.5) < 0.01);
    expect(lintel).toBeDefined();

    // Sliding along same wall clamps flush at half opening width (90 / 2 = 45 cm); moving near another wall re-anchors
    const projectedSameWall = projectOpeningOnRooms(
      { x: 10, y: 5 },
      { roomId: room.id, wallIndex: 0, widthCm: 90 },
      [room],
      5,
    );
    expect(projectedSameWall?.wallIndex).toBe(0);
    expect(projectedSameWall?.distanceFromCornerCm).toBe(45);

    const projectedCrossWall = projectOpeningOnRooms(
      { x: 398, y: 110 },
      { roomId: room.id, wallIndex: 0, widthCm: 90 },
      [room],
      5,
    );
    expect(projectedCrossWall?.wallIndex).toBe(1);
  });

  it('prioritizes containing room polygon on shared walls and detects adjacent room face', () => {
    const cocina: Room2D = {
      id: 'room-cocina',
      floorId: 'floor-1',
      name: 'Cocina 2',
      roomType: 'cocina',
      polygon: createRectanglePolygon(300, 300, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#fef3c7',
    };
    const bano: Room2D = {
      id: 'room-bano',
      floorId: 'floor-1',
      name: 'Baño 5',
      roomType: 'bano',
      polygon: createRectanglePolygon(220, 300, { x: 300, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#dbeafe',
    };

    // Point clearly inside Baño 5 near the shared x=300 wall (distance 2 cm from wall)
    const insideBanoMatch = findClosestRoomAndWall({ x: 302, y: 150 }, [cocina, bano], 60);
    expect(insideBanoMatch?.room.id).toBe('room-bano');

    // Point clearly inside Cocina 2 near the shared x=300 wall
    const insideCocinaMatch = findClosestRoomAndWall({ x: 298, y: 150 }, [cocina, bano], 60);
    expect(insideCocinaMatch?.room.id).toBe('room-cocina');

    // Adjacent opposite-face lookup should offer Cocina 2 when element is anchored on Baño's shared wall
    const adjacent = findSharedWallAdjacentRoom(
      insideBanoMatch?.room.id,
      insideBanoMatch?.projection.wallIndex,
      { x: 300, y: 150 },
      [cocina, bano],
      25,
    );
    expect(adjacent?.room.id).toBe('room-cocina');
  });

  it('defaults empty project to floor routing (Sin falso techo) and routes room elements perimetrically without center floating lines', () => {
    const emptyProject = createEmptyFloorplanProject();
    expect(emptyProject.floors[0].routingMode).toBe('floor');

    const room: Room2D = {
      id: 'room-living',
      floorId: 'floor-1',
      name: 'Salón',
      roomType: 'salon',
      polygon: createRectanglePolygon(500, 400, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#f1f5f9',
    };

    const sw1: MepElement2D = {
      id: 'el-sw',
      floorId: 'floor-1',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 120,
      type: 'double_mixed',
      trade: 'electricidad',
      mount: 'wall',
      label: 'Doble Mixto',
      x: 120,
      y: 0,
      heightFromFloorCm: 110,
      ip44: false,
      rocker1Type: 'interruptor',
      rocker2Type: 'conmutador',
    };
    const light1: MepElement2D = {
      id: 'el-light',
      floorId: 'floor-1',
      roomId: room.id,
      wallIndex: 1,
      distanceFromCornerCm: 180,
      type: 'light_point',
      trade: 'electricidad',
      mount: 'wall',
      label: 'Punto de luz',
      x: 500,
      y: 180,
      heightFromFloorCm: 260,
      ip44: false,
    };

    const floor = makeFloor('floor');
    const result = computeFloorplanRouting(floor, [room], [], [sw1, light1], 6);

    const routeSegs = result.segments.filter((s) => s.points.length >= 2);
    expect(routeSegs.length).toBeGreaterThan(0);

    // Every vertex must stay within parallel wall offset (<= 5 cm) of room boundary, never at centroid (250, 200)
    for (const seg of routeSegs) {
      for (const pt of seg.points) {
        const nearBoundary =
          Math.abs(pt.x) <= 5 ||
          Math.abs(pt.x - 500) <= 5 ||
          Math.abs(pt.y) <= 5 ||
          Math.abs(pt.y - 400) <= 5;
        expect(nearBoundary).toBe(true);
        expect(Math.hypot(pt.x - 250, pt.y - 200)).toBeGreaterThan(100);
      }
    }
  });

  it('registers double_mixed as 1 universal box/mechanism plus dedicated ELEC-DMX takeoff line', () => {
    expect(MEP_CATALOG_BY_TYPE.double_mixed).toBeDefined();
    expect(MEP_CATALOG_BY_TYPE.double_mixed.shortCode).toBe('DMX');

    const room: Room2D = {
      id: 'room-1',
      floorId: 'floor-1',
      name: 'Habitación',
      roomType: 'dormitorio',
      polygon: createRectanglePolygon(400, 300, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#f1f5f9',
    };

    const doubleMixed: MepElement2D = {
      id: 'el-dmx',
      floorId: 'floor-1',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 80,
      type: 'double_mixed',
      trade: 'electricidad',
      mount: 'wall',
      label: 'Mecanismo Doble Mixto',
      x: 80,
      y: 0,
      heightFromFloorCm: 110,
      ip44: false,
      rocker1Type: 'interruptor',
      rocker2Type: 'conmutador',
    };
    const cgmp: MepElement2D = {
      id: 'el-cgmp',
      floorId: 'floor-1',
      roomId: room.id,
      wallIndex: 0,
      distanceFromCornerCm: 30,
      type: 'cgmp',
      trade: 'electricidad',
      mount: 'wall',
      label: 'CGMP',
      x: 30,
      y: 0,
      heightFromFloorCm: 160,
      ip44: false,
    };

    const floor = makeFloor('floor');
    const routing = computeFloorplanRouting(floor, [room], [], [cgmp, doubleMixed], 6);

    expect(routing.takeoff.totals.mechanismsCount).toBe(1);
    const mecLine = routing.takeoff.lines.find((l) => l.code === 'ELEC-MEC');
    const dmxLine = routing.takeoff.lines.find((l) => l.code === 'ELEC-DMX');
    expect(mecLine?.netQuantity).toBe(1);
    expect(dmxLine?.netQuantity).toBe(1);
    expect(dmxLine?.spec).toContain('Interruptor');
    expect(dmxLine?.spec).toContain('Conmutador');
  });
});
