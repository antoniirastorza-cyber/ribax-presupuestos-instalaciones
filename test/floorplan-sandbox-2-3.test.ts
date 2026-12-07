import { describe, it, expect } from 'vitest';
import type {
  FloorLevel,
  LayerVisibility,
  MepElement2D,
  Opening2D,
  Room2D,
} from '../src/features/floorplan-sandbox/types/floorplan';
import { createRectanglePolygon } from '../src/features/floorplan-sandbox/lib/geometry';
import { validateFloorplanNormative } from '../src/features/floorplan-sandbox/lib/normative-rules';
import { computeFloorplanRouting } from '../src/features/floorplan-sandbox/lib/routing-engine';
import { build3DSceneData } from '../src/features/floorplan-sandbox/lib/scene3d-builder';

const allLayers: LayerVisibility = {
  dimensions: true,
  openings: true,
  electricidad: true,
  fontaneria: true,
  climatizacion: true,
  underlay: true,
  grid: true,
  routingElectricidad: true,
  routingFontaneria: true,
  routingClima: true,
  wetZones: true,
  lidarMesh: true,
};

const baseFloor: FloorLevel = {
  id: 'floor-pb',
  name: 'Planta Baja',
  elevationOrder: 0,
  defaultCeilingHeightCm: 260,
  routingMode: 'ceiling',
};

describe('Fase 2.3 — Constructor Puro de Escena 3D Rayos X (scene3d-builder.ts)', () => {
  const room: Room2D = {
    id: 'room-1',
    name: 'Salón',
    floorId: 'floor-pb',
    roomType: 'salon',
    polygon: createRectanglePolygon(500, 400, { x: 0, y: 0 }),
    ceilingHeightCm: 260,
    wallThicknessCm: 12,
    color: '#3b82f6',
  };

  it('extruye muros a la altura exacta de techo en metros y divide paños con huecos reales de puerta/ventana', () => {
    const openings: Opening2D[] = [
      {
        id: 'op-door',
        floorId: 'floor-pb',
        roomId: 'room-1',
        kind: 'door',
        wallIndex: 0,
        distanceFromCornerCm: 250,
        x: 250,
        y: 0,
        widthCm: 82,
        heightCm: 203,
        sillHeightCm: 0,
      },
      {
        id: 'op-win',
        floorId: 'floor-pb',
        roomId: 'room-1',
        kind: 'window',
        wallIndex: 2,
        distanceFromCornerCm: 250,
        x: 250,
        y: 400,
        widthCm: 140,
        heightCm: 120,
        sillHeightCm: 95,
      },
    ];

    const routing = computeFloorplanRouting(baseFloor, [room], openings, [], 12);
    const scene = build3DSceneData(
      { floor: baseFloor, rooms: [room], openings, mepElements: [] },
      routing,
      [],
      allLayers
    );

    expect(scene.floors).toHaveLength(1);
    expect(scene.floors[0].ceilingHeightM).toBe(2.6);

    // Pared 0 con puerta: 2 paños laterales + 1 dintel superior = 3 bloques
    const wall0Parts = scene.walls.filter((w) => w.wallIndex === 0);
    expect(wall0Parts).toHaveLength(3);
    const lintelDoor = wall0Parts.find((w) => w.lengthM === 0.82);
    expect(lintelDoor).toBeDefined();
    expect(lintelDoor!.heightM).toBe(0.57); // 2.60 - 2.03

    // Pared 2 con ventana: 2 paños laterales + antepecho (0.95m) + dintel (0.45m) = 4 bloques
    const wall2Parts = scene.walls.filter((w) => w.wallIndex === 2);
    expect(wall2Parts).toHaveLength(4);
    const sillPart = wall2Parts.find((w) => w.heightM === 0.95);
    expect(sillPart).toBeDefined();

    // Paredes macizas 1 y 3: 1 bloque cada una a altura completa 2.60 m
    expect(scene.walls.filter((w) => w.wallIndex === 1)[0].heightM).toBe(2.6);
    expect(scene.walls.filter((w) => w.wallIndex === 3)[0].heightM).toBe(2.6);
  });

  it('posiciona elementos MEP a su coordenada Y real (cm -> m) y conserva alertas normativas', () => {
    const cgmp: MepElement2D = {
      id: 'cgmp-1',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'electricidad',
      type: 'cgmp',
      mount: 'wall',
      heightFromFloorCm: 160,
      x: 50,
      y: 0,
    };
    const sockLow: MepElement2D = {
      id: 'sock-30',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'electricidad',
      type: 'socket_2',
      mount: 'wall',
      heightFromFloorCm: 30,
      x: 200,
      y: 0,
    };
    const switch110: MepElement2D = {
      id: 'sw-110',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'electricidad',
      type: 'switch_1',
      mount: 'wall',
      heightFromFloorCm: 110,
      x: 350,
      y: 0,
    };
    const lightCeil: MepElement2D = {
      id: 'luz-260',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'electricidad',
      type: 'light_point',
      mount: 'ceiling',
      heightFromFloorCm: 260,
      x: 250,
      y: 200,
    };

    const mep = [cgmp, sockLow, switch110, lightCeil];
    const routing = computeFloorplanRouting(baseFloor, [room], [], mep, 12);
    const normative = validateFloorplanNormative(baseFloor, [room], [], mep);
    const scene = build3DSceneData(
      { floor: baseFloor, rooms: [room], openings: [], mepElements: mep },
      routing,
      normative.alerts,
      allLayers
    );

    expect(scene.mepItems.find((i) => i.id === 'cgmp-1')?.position.y).toBe(1.6);
    expect(scene.mepItems.find((i) => i.id === 'sock-30')?.position.y).toBe(0.3);
    expect(scene.mepItems.find((i) => i.id === 'sw-110')?.position.y).toBe(1.1);
    expect(scene.mepItems.find((i) => i.id === 'luz-260')?.position.y).toBe(2.6);
  });

  it('genera tramos verticales 3D distintos en modo falso techo frente a modo suelo', () => {
    const cgmp: MepElement2D = {
      id: 'cgmp-1',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'electricidad',
      type: 'cgmp',
      mount: 'wall',
      heightFromFloorCm: 160,
      x: 0,
      y: 0,
    };
    const jbox: MepElement2D = {
      id: 'jb-1',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'electricidad',
      type: 'junction_box',
      mount: 'wall',
      heightFromFloorCm: 230,
      x: 200,
      y: 0,
    };
    const sock: MepElement2D = {
      id: 'sock-1',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'electricidad',
      type: 'socket_2',
      mount: 'wall',
      heightFromFloorCm: 30,
      x: 400,
      y: 150,
    };

    const mep = [cgmp, jbox, sock];

    const ceilingRouting = computeFloorplanRouting(baseFloor, [room], [], mep, 12);
    const ceilingScene = build3DSceneData(
      { floor: baseFloor, rooms: [room], openings: [], mepElements: mep },
      ceilingRouting,
      [],
      allLayers
    );
    const derivCeil = ceilingScene.pipes3D.find((p) => p.id === 'elec-c2-sock-1')!;
    // Empieza en caja (y=2.3m), sube a techo (~2.54m), recorre horizontal, baja a enchufe (y=0.3m)
    expect(derivCeil.points[0].y).toBe(2.3);
    expect(derivCeil.points[1].y).toBeGreaterThan(2.4);
    expect(derivCeil.points[derivCeil.points.length - 1].y).toBe(0.3);

    const floorLevelMode: FloorLevel = { ...baseFloor, routingMode: 'floor' };
    const floorRouting = computeFloorplanRouting(floorLevelMode, [room], [], mep, 12);
    const floorScene = build3DSceneData(
      { floor: floorLevelMode, rooms: [room], openings: [], mepElements: mep },
      floorRouting,
      [],
      allLayers
    );
    const derivFloor = floorScene.pipes3D.find((p) => p.id === 'elec-c2-sock-1')!;
    // Empieza en caja (y=2.3m), recorre horizontal por franja alta sobre dinteles (2.15..2.35m < falso techo 2.54m) y baja en vertical a enchufe (y=0.3m)
    expect(derivFloor.points[0].y).toBe(2.3);
    expect(derivFloor.points[1].y).toBeGreaterThanOrEqual(2.15);
    expect(derivFloor.points[1].y).toBeLessThanOrEqual(2.35);
    expect(derivFloor.points[derivFloor.points.length - 1].y).toBe(0.3);
  });

  it('separa en altura y XZ las tuberías AF vs ACS en Toma AF+ACS frente a línea única en Toma Solo AF', () => {
    const boiler: MepElement2D = {
      id: 'boiler-1',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'fontaneria',
      type: 'boiler_heater',
      mount: 'wall',
      heightFromFloorCm: 150,
      x: 0,
      y: 0,
    };
    const afAcs: MepElement2D = {
      id: 'sink-1',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'fontaneria',
      type: 'water_af_acs',
      mount: 'wall',
      heightFromFloorCm: 60,
      x: 300,
      y: 100,
    };
    const afOnly: MepElement2D = {
      id: 'washer-1',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'fontaneria',
      type: 'water_af_only',
      mount: 'wall',
      heightFromFloorCm: 60,
      x: 400,
      y: 200,
    };

    const mep = [boiler, afAcs, afOnly];
    const routing = computeFloorplanRouting(baseFloor, [room], [], mep, 12);
    const scene = build3DSceneData(
      { floor: baseFloor, rooms: [room], openings: [], mepElements: mep },
      routing,
      [],
      allLayers
    );

    const pipeAfSink = scene.pipes3D.find((p) => p.id === 'water-af-sink-1')!;
    const pipeAcsSink = scene.pipes3D.find((p) => p.id === 'water-acs-sink-1')!;
    expect(pipeAfSink).toBeDefined();
    expect(pipeAcsSink).toBeDefined();
    // Distinta cota horizontal de tendido y distinto offset XZ
    expect(pipeAfSink.points[1].y).not.toBe(pipeAcsSink.points[1].y);
    expect(pipeAfSink.points[0].x).not.toBe(pipeAcsSink.points[0].x);

    // Solo AF: existe water-af-only-washer-1 y NO existe water-acs-washer-1
    expect(scene.pipes3D.some((p) => p.id === 'water-af-only-washer-1')).toBe(true);
    expect(scene.pipes3D.some((p) => p.id === 'water-acs-washer-1')).toBe(false);
  });

  it('construye volúmenes 3D de baño ITC-BT-27 con altura exacta de 2.25 m y respeta visibilidad de capas', () => {
    const shower: MepElement2D = {
      id: 'shower-1',
      floorId: 'floor-pb',
      roomId: 'room-1',
      trade: 'fontaneria',
      type: 'bathtub_shower',
      mount: 'floor',
      heightFromFloorCm: 0,
      x: 100,
      y: 100,
      lengthCm: 140,
      widthCm: 75,
    };

    const routing = computeFloorplanRouting(baseFloor, [room], [], [shower], 12);
    const sceneVisible = build3DSceneData(
      { floor: baseFloor, rooms: [room], openings: [], mepElements: [shower] },
      routing,
      [],
      allLayers
    );
    expect(sceneVisible.wetZones3D).toHaveLength(2);
    expect(sceneVisible.wetZones3D.every((w) => w.heightM === 2.25)).toBe(true);

    const sceneHidden = build3DSceneData(
      { floor: baseFloor, rooms: [room], openings: [], mepElements: [shower] },
      routing,
      [],
      { ...allLayers, wetZones: false, fontaneria: false }
    );
    expect(sceneHidden.wetZones3D).toHaveLength(0);
    expect(sceneHidden.mepItems).toHaveLength(0);
  });
});
