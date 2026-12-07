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
import { computeFloorplanRouting, getUpperWallBandCm } from '../src/features/floorplan-sandbox/lib/routing-engine';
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

  it('routes C1 lighting along upper wall band (235 cm) over door lintels in floor mode (Sin falso techo) instead of looping around the whole room', () => {
    const salon: Room2D = {
      id: 'room-salon-c1',
      floorId: 'floor-1',
      name: 'Salón',
      roomType: 'salon',
      polygon: createRectanglePolygon(500, 400, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#e2e8f0',
    };

    const door: Opening2D = {
      id: 'door-w0',
      floorId: 'floor-1',
      roomId: salon.id,
      kind: 'door',
      wallIndex: 0,
      distanceFromCornerCm: 200,
      x: 200,
      y: 0,
      widthCm: 82,
      heightCm: 203,
      sillHeightCm: 0,
      doorSwing: 'inward-left',
    };

    const jbox: MepElement2D = {
      id: 'jb-c1',
      floorId: 'floor-1',
      roomId: salon.id,
      wallIndex: 0,
      distanceFromCornerCm: 60,
      type: 'junction_box',
      trade: 'electricidad',
      mount: 'wall',
      label: 'Caja registro',
      x: 60,
      y: 0,
      heightFromFloorCm: 235,
    };

    const cgmp: MepElement2D = {
      id: 'cgmp-c1',
      floorId: 'floor-1',
      roomId: salon.id,
      wallIndex: 0,
      distanceFromCornerCm: 30,
      type: 'cgmp',
      trade: 'electricidad',
      mount: 'wall',
      label: 'CGMP',
      x: 30,
      y: 0,
      heightFromFloorCm: 160,
    };

    // Interruptor al otro lado de la puerta en la misma pared 0
    const dmx: MepElement2D = {
      id: 'dmx-c1',
      floorId: 'floor-1',
      roomId: salon.id,
      wallIndex: 0,
      distanceFromCornerCm: 340,
      type: 'double_mixed',
      trade: 'electricidad',
      mount: 'wall',
      label: 'Doble Mixto',
      x: 340,
      y: 0,
      heightFromFloorCm: 110,
      rocker1Type: 'interruptor',
      rocker2Type: 'conmutador',
    };

    // Punto de luz interior en techo (forjado 260 cm)
    const ceilingLight: MepElement2D = {
      id: 'light-ceiling',
      floorId: 'floor-1',
      roomId: salon.id,
      type: 'light_point',
      trade: 'electricidad',
      mount: 'ceiling',
      label: 'Punto de luz centro',
      x: 250,
      y: 200,
      heightFromFloorCm: 260,
    };

    const floorMode = makeFloor('floor');
    const ceilingMode = makeFloor('ceiling');
    const mep = [cgmp, jbox, dmx, ceilingLight];

    const floorRouting = computeFloorplanRouting(floorMode, [salon], [door], mep, 12);
    const ceilRouting = computeFloorplanRouting(ceilingMode, [salon], [door], mep, 12);

    const dmxSeg = floorRouting.segments.find((s) => s.id === 'elec-c1-dmx-c1')!;
    expect(dmxSeg).toBeDefined();
    expect(dmxSeg.routeZCm).toBe(getUpperWallBandCm(260));
    expect(dmxSeg.routeZCm).toBe(235);
    // Horizontal directo por pared 0 = 2.80 m (no rodea los 15.20 m del resto de la sala) + bajada 1.25 m = 4.05 m
    expect(dmxSeg.horizontalMeters).toBe(2.8);
    expect(dmxSeg.netMeters).toBe(4.05);

    // En total C1 en rozas sin falso techo debe mantenerse muy cercano al modo falso techo (sin saltos x5)
    expect(floorRouting.takeoff.totals.elecC1NetM).toBeLessThan(12);
    expect(
      Math.abs(floorRouting.takeoff.totals.elecC1NetM - ceilRouting.takeoff.totals.elecC1NetM)
    ).toBeLessThan(2);

    // Verificación 3D: tramos horizontales de C1 discurren a cota ~2.35 m (encima del dintel 2.03 m)
    const floorScene = build3DSceneData(
      { floor: floorMode, rooms: [salon], openings: [door], mepElements: mep },
      floorRouting,
      [],
      ALL_LAYERS_VISIBLE,
    );
    const dmxPipe3D = floorScene.pipes3D.find((p) => p.id === 'elec-c1-dmx-c1')!;
    expect(dmxPipe3D.points[0].y).toBe(2.35);
    expect(dmxPipe3D.points[1].y).toBeGreaterThan(2.1);
    expect(dmxPipe3D.points[1].y).toBeLessThan(2.55);
    expect(dmxPipe3D.points[dmxPipe3D.points.length - 1].y).toBe(1.1);

    // Luminaria interior en techo: recorre franja alta por pared (~2.35 m), sube al techo (2.60 m) y llega al centro
    const lightPipe3D = floorScene.pipes3D.find((p) => p.id === 'elec-c1-light-ceiling')!;
    expect(lightPipe3D.points[0].y).toBe(2.35);
    expect(lightPipe3D.points[lightPipe3D.points.length - 1].y).toBe(2.6);
  });

  it('in C2 floor mode, picks shorter total work path over lintel instead of absurd perimeter loop when perimeter detour exceeds lintel jump', () => {
    const salon: Room2D = {
      id: 'room-salon-c2',
      floorId: 'floor-1',
      name: 'Salón',
      roomType: 'salon',
      polygon: createRectanglePolygon(600, 500, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#e2e8f0',
    };

    const door: Opening2D = {
      id: 'door-c2',
      floorId: 'floor-1',
      roomId: salon.id,
      kind: 'door',
      wallIndex: 0,
      distanceFromCornerCm: 200,
      x: 200,
      y: 0,
      widthCm: 82,
      heightCm: 203,
      sillHeightCm: 0,
    };

    const cgmp: MepElement2D = {
      id: 'cgmp-c2',
      floorId: 'floor-1',
      roomId: salon.id,
      wallIndex: 0,
      distanceFromCornerCm: 40,
      type: 'cgmp',
      trade: 'electricidad',
      mount: 'wall',
      x: 40,
      y: 0,
      heightFromFloorCm: 160,
    };

    const jbox: MepElement2D = {
      id: 'jb-c2',
      floorId: 'floor-1',
      roomId: salon.id,
      wallIndex: 0,
      distanceFromCornerCm: 80,
      type: 'junction_box',
      trade: 'electricidad',
      mount: 'wall',
      x: 80,
      y: 0,
      heightFromFloorCm: 230,
    };

    const socketOtherSide: MepElement2D = {
      id: 'sock-c2-other',
      floorId: 'floor-1',
      roomId: salon.id,
      wallIndex: 0,
      distanceFromCornerCm: 320,
      type: 'socket_2',
      trade: 'electricidad',
      mount: 'wall',
      x: 320,
      y: 0,
      heightFromFloorCm: 30,
    };

    const floorRouting = computeFloorplanRouting(
      makeFloor('floor'),
      [salon],
      [door],
      [cgmp, jbox, socketOtherSide],
      12,
    );

    const sockSeg = floorRouting.segments.find((s) => s.id === 'elec-c2-sock-c2-other')!;
    // En modo Sin falso techo (Rozas) C2 discurre por franja alta (230 cm) por encima del dintel (203 cm) sin cruzar el suelo de la puerta:
    // Horizontal = 2.40 m, sin desvío sobre dintel (detourCount = 0), bajada vertical 230 -> 30 cm = 2.00 m -> Total = 4.40 m
    expect(sockSeg.routeZCm).toBe(230);
    expect(sockSeg.horizontalMeters).toBe(2.4);
    expect(sockSeg.detourCount).toBe(0);
    expect(sockSeg.netMeters).toBe(4.4);
  });

  it('keeps C1 realistic in multi-room QA layout (29.2 m2) between Sin falso techo and Con falso techo without looping 35 m', () => {
    const salon: Room2D = {
      id: 'qa-salon',
      floorId: 'floor-1',
      name: 'Salón',
      roomType: 'salon',
      polygon: createRectanglePolygon(350, 420, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#e2e8f0',
    };
    const bano: Room2D = {
      id: 'qa-bano',
      floorId: 'floor-1',
      name: 'Baño',
      roomType: 'bano',
      polygon: createRectanglePolygon(250, 220, { x: 350, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#dbeafe',
    };
    const cocina: Room2D = {
      id: 'qa-cocina',
      floorId: 'floor-1',
      name: 'Cocina',
      roomType: 'cocina',
      polygon: createRectanglePolygon(300, 300, { x: 350, y: 220 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#fef3c7',
    };

    const openings: Opening2D[] = [
      {
        id: 'qa-door',
        floorId: 'floor-1',
        kind: 'door',
        roomId: salon.id,
        wallIndex: 3,
        distanceFromCornerCm: 210,
        x: 0,
        y: 210,
        widthCm: 82,
        heightCm: 203,
        sillHeightCm: 0,
        doorSwing: 'outward-right',
      },
      {
        id: 'qa-passage',
        floorId: 'floor-1',
        kind: 'passage',
        roomId: bano.id,
        wallIndex: 2,
        distanceFromCornerCm: 125,
        x: 475,
        y: 220,
        widthCm: 90,
        heightCm: 210,
        sillHeightCm: 0,
      },
    ];

    const mep: MepElement2D[] = [
      {
        id: 'qa-cgmp',
        floorId: 'floor-1',
        roomId: salon.id,
        wallIndex: 3,
        distanceFromCornerCm: 80,
        type: 'cgmp',
        trade: 'electricidad',
        mount: 'wall',
        x: 0,
        y: 340,
        heightFromFloorCm: 160,
      },
      {
        id: 'qa-dmx',
        floorId: 'floor-1',
        roomId: salon.id,
        wallIndex: 3,
        distanceFromCornerCm: 320,
        type: 'double_mixed',
        trade: 'electricidad',
        mount: 'wall',
        x: 0,
        y: 100,
        heightFromFloorCm: 110,
        rocker1Type: 'interruptor',
        rocker2Type: 'conmutador',
      },
      {
        id: 'qa-sock-bano',
        floorId: 'floor-1',
        roomId: bano.id,
        wallIndex: 3,
        distanceFromCornerCm: 110,
        type: 'socket_1',
        trade: 'electricidad',
        mount: 'wall',
        x: 350,
        y: 110,
        heightFromFloorCm: 30,
      },
      {
        id: 'qa-boiler',
        floorId: 'floor-1',
        roomId: cocina.id,
        wallIndex: 0,
        distanceFromCornerCm: 60,
        type: 'boiler_heater',
        trade: 'fontaneria',
        mount: 'wall',
        x: 410,
        y: 220,
        heightFromFloorCm: 150,
      },
      {
        id: 'qa-af-acs',
        floorId: 'floor-1',
        roomId: cocina.id,
        wallIndex: 1,
        distanceFromCornerCm: 120,
        type: 'water_af_acs',
        trade: 'fontaneria',
        mount: 'wall',
        x: 650,
        y: 340,
        heightFromFloorCm: 60,
      },
      {
        id: 'qa-af-only',
        floorId: 'floor-1',
        roomId: cocina.id,
        wallIndex: 1,
        distanceFromCornerCm: 200,
        type: 'water_af_only',
        trade: 'fontaneria',
        mount: 'wall',
        x: 650,
        y: 420,
        heightFromFloorCm: 60,
      },
    ];

    const floorRouting = computeFloorplanRouting(
      makeFloor('floor'),
      [salon, bano, cocina],
      openings,
      mep,
      12,
    );
    const ceilRouting = computeFloorplanRouting(
      makeFloor('ceiling'),
      [salon, bano, cocina],
      openings,
      mep,
      12,
    );

    // En modo rozas (franja alta 235 cm) C1 cruza sobre el dintel de la puerta (203 cm) sin rodear la sala:
    // Troncal (0.79m + 0.75m = 1.54m) + Derivación DMX (1.61m + 1.25m = 2.86m) = 4.40m netos / 4.93m (+12%)
    expect(floorRouting.takeoff.totals.elecC1NetM).toBe(4.4);
    expect(floorRouting.takeoff.totals.elecC1GrossM).toBe(4.93);
    // En falso techo (260 cm): Troncal (0.79m + 1.25m = 2.04m) + DMX (1.61m + 1.75m = 3.36m) = 5.40m / 6.05m (+12%)
    expect(ceilRouting.takeoff.totals.elecC1NetM).toBe(5.4);
    expect(ceilRouting.takeoff.totals.elecC1GrossM).toBe(6.05);
  });
});
