import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  createRectanglePolygon,
  findClosestWallProjection,
  isPointInPolygon,
} from '../src/features/floorplan-sandbox/lib/geometry';
import { validateFloorplanNormative } from '../src/features/floorplan-sandbox/lib/normative-rules';
import { computeFloorplanRouting } from '../src/features/floorplan-sandbox/lib/routing-engine';
import { build3DSceneData } from '../src/features/floorplan-sandbox/lib/scene3d-builder';
import {
  buildWallGraph,
  findSharedWalls,
} from '../src/features/floorplan-sandbox/lib/wall-graph';
import type {
  FloorLevel,
  LayerVisibility,
  MepElement2D,
  Opening2D,
  Point2D,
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

function makeMultiRoomApartment(): {
  floorFloorMode: FloorLevel;
  rooms: Room2D[];
  openings: Opening2D[];
} {
  const floorFloorMode: FloorLevel = {
    id: 'floor-pb',
    name: 'Planta Baja',
    elevationOrder: 0,
    defaultCeilingHeightCm: 260,
    routingMode: 'floor',
  };

  const salon: Room2D = {
    id: 'room-salon',
    floorId: 'floor-pb',
    name: 'Salón',
    roomType: 'salon',
    polygon: createRectanglePolygon(400, 450, { x: 0, y: 0 }),
    ceilingHeightCm: 260,
    wallThicknessCm: 12,
    color: '#3b82f6',
  };

  const pasillo: Room2D = {
    id: 'room-pasillo',
    floorId: 'floor-pb',
    name: 'Pasillo',
    roomType: 'pasillo',
    polygon: createRectanglePolygon(120, 450, { x: 400, y: 0 }),
    ceilingHeightCm: 260,
    wallThicknessCm: 10,
    color: '#64748b',
  };

  const bano: Room2D = {
    id: 'room-bano',
    floorId: 'floor-pb',
    name: 'Baño',
    roomType: 'bano',
    polygon: createRectanglePolygon(240, 230, { x: 520, y: 0 }),
    ceilingHeightCm: 260,
    wallThicknessCm: 10,
    color: '#06b6d4',
  };

  const cocina: Room2D = {
    id: 'room-cocina',
    floorId: 'floor-pb',
    name: 'Cocina',
    roomType: 'cocina',
    polygon: createRectanglePolygon(300, 220, { x: 520, y: 230 }),
    ceilingHeightCm: 260,
    wallThicknessCm: 12,
    color: '#f59e0b',
  };

  const openings: Opening2D[] = [
    {
      id: 'op-entry',
      floorId: 'floor-pb',
      roomId: salon.id,
      kind: 'door',
      wallIndex: 3,
      distanceFromCornerCm: 100,
      x: 0,
      y: 350,
      widthCm: 90,
      heightCm: 203,
      sillHeightCm: 0,
      doorSwing: 'inward-left',
    },
    {
      id: 'op-bano-door',
      floorId: 'floor-pb',
      roomId: bano.id,
      kind: 'door',
      wallIndex: 3,
      distanceFromCornerCm: 115,
      x: 520,
      y: 115,
      widthCm: 72,
      heightCm: 203,
      sillHeightCm: 0,
      doorSwing: 'inward-left',
    },
    {
      id: 'op-cocina-door',
      floorId: 'floor-pb',
      roomId: cocina.id,
      kind: 'passage',
      wallIndex: 3,
      distanceFromCornerCm: 110,
      x: 520,
      y: 340,
      widthCm: 85,
      heightCm: 210,
      sillHeightCm: 0,
    },
  ];

  return {
    floorFloorMode,
    rooms: [salon, pasillo, bano, cocina],
    openings,
  };
}

function minDistanceToAnyWall(pt: Point2D, rooms: Room2D[]): number {
  let minDist = Infinity;
  for (const room of rooms) {
    const proj = findClosestWallProjection(pt, room.polygon);
    if (proj && proj.distanceToWallCm < minDist) {
      minDist = proj.distanceToWallCm;
    }
  }
  return minDist;
}

describe('FIX 2.3.3 — Grafo de Paredes Multi-Estancia y Evacuación CTE DB-HS 5', () => {
  it('detecta tabiques compartidos y traza electricidad (C1/C2) por paredes sin cruzar el centro del salón ni pasillo', () => {
    const { floorFloorMode, rooms, openings } = makeMultiRoomApartment();
    const shared = findSharedWalls(rooms);
    const hasBathKitchenShared = shared.some(
      (sw) =>
        (sw.roomA.id === 'room-bano' && sw.roomB.id === 'room-cocina') ||
        (sw.roomA.id === 'room-cocina' && sw.roomB.id === 'room-bano')
    );
    expect(hasBathKitchenShared).toBe(true);

    const wallGraph = buildWallGraph(rooms, openings);
    expect(wallGraph.nodes.length).toBeGreaterThan(10);

    const mep: MepElement2D[] = [
      {
        id: 'cgmp-1',
        floorId: 'floor-pb',
        roomId: 'room-salon',
        wallIndex: 3,
        distanceFromCornerCm: 330,
        trade: 'electricidad',
        type: 'cgmp',
        mount: 'wall',
        heightFromFloorCm: 160,
        x: 0,
        y: 120,
      },
      {
        id: 'reg-bano',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        wallIndex: 3,
        distanceFromCornerCm: 190,
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        heightFromFloorCm: 230,
        x: 520,
        y: 40,
      },
      {
        id: 'sw-bano',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        wallIndex: 3,
        distanceFromCornerCm: 60,
        trade: 'electricidad',
        type: 'switch_1',
        mount: 'wall',
        heightFromFloorCm: 110,
        x: 520,
        y: 170,
      },
      {
        id: 'luz-bano',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        trade: 'electricidad',
        type: 'light_point',
        mount: 'ceiling',
        heightFromFloorCm: 260,
        x: 640,
        y: 115,
      },
      {
        id: 'reg-cocina',
        floorId: 'floor-pb',
        roomId: 'room-cocina',
        wallIndex: 3,
        distanceFromCornerCm: 190,
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        heightFromFloorCm: 230,
        x: 520,
        y: 260,
      },
      {
        id: 'sock-cocina',
        floorId: 'floor-pb',
        roomId: 'room-cocina',
        wallIndex: 1,
        distanceFromCornerCm: 110,
        trade: 'electricidad',
        type: 'socket_1',
        mount: 'wall',
        heightFromFloorCm: 110,
        x: 820,
        y: 340,
      },
    ];

    const result = computeFloorplanRouting(floorFloorMode, rooms, openings, mep, 12);

    const trunkC1Bano = result.segments.find((s) => s.id === 'elec-trunk-c1-room-bano')!;
    const trunkC2Cocina = result.segments.find((s) => s.id === 'elec-trunk-c2-room-cocina')!;
    const c1LightBano = result.segments.find((s) => s.id === 'elec-c1-luz-bano')!;

    expect(trunkC1Bano).toBeDefined();
    expect(trunkC2Cocina).toBeDefined();
    expect(c1LightBano).toBeDefined();

    // Franja alta sobre dinteles en modo Sin falso techo
    expect(trunkC1Bano.routeZCm).toBeGreaterThanOrEqual(230);
    expect(trunkC2Cocina.routeZCm).toBeGreaterThanOrEqual(230);

    // Todos los subtramos de troncales deben discurrir pegados a paredes (<= 20 cm)
    for (const seg of [trunkC1Bano, trunkC2Cocina]) {
      for (let i = 0; i < seg.points.length - 1; i += 1) {
        const a = seg.points[i];
        const b = seg.points[i + 1];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        expect(minDistanceToAnyWall(mid, rooms)).toBeLessThanOrEqual(20);
      }
      // Nunca cruzar el centro del salón ni el centro del pasillo
      expect(
        seg.points.some(
          (p) =>
            (p.x > 60 && p.x < 340 && p.y > 60 && p.y < 390) ||
            (p.x > 430 && p.x < 490 && p.y > 60 && p.y < 390)
        )
      ).toBe(false);
    }

    // El punto de luz solo abandona la pared en el último tramo hacia el centro del techo
    expect(c1LightBano.ceilingLegStartIndex).toBeDefined();
    const legIdx = c1LightBano.ceilingLegStartIndex!;
    expect(minDistanceToAnyWall(c1LightBano.points[legIdx], rooms)).toBeLessThanOrEqual(15);
  });

  it('traza fontanería AF y ACS desde Cocina al Baño por el tabique compartido sin entrar al Salón', () => {
    const { floorFloorMode, rooms, openings } = makeMultiRoomApartment();
    const mep: MepElement2D[] = [
      {
        id: 'boiler-cocina',
        floorId: 'floor-pb',
        roomId: 'room-cocina',
        wallIndex: 0,
        distanceFromCornerCm: 160,
        trade: 'fontaneria',
        type: 'boiler_heater',
        mount: 'wall',
        heightFromFloorCm: 150,
        x: 680,
        y: 230,
      },
      {
        id: 'toma-bano',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        wallIndex: 1,
        distanceFromCornerCm: 110,
        trade: 'fontaneria',
        type: 'water_af_acs',
        mount: 'wall',
        heightFromFloorCm: 105,
        x: 760,
        y: 110,
      },
    ];

    const res = computeFloorplanRouting(floorFloorMode, rooms, openings, mep, 12);
    const af = res.segments.find((s) => s.id === 'water-af-toma-bano')!;
    const acs = res.segments.find((s) => s.id === 'water-acs-toma-bano')!;
    expect(af).toBeDefined();
    expect(acs).toBeDefined();

    // Ningún punto entra en el Salón ni cruza el vacío central
    for (const seg of [af, acs]) {
      expect(
        seg.points.some((p) => isPointInPolygon(p, rooms[0].polygon) && p.x < 390)
      ).toBe(false);
      for (let i = 0; i < seg.points.length - 1; i += 1) {
        const a = seg.points[i];
        const b = seg.points[i + 1];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        expect(minDistanceToAnyWall(mid, rooms)).toBeLessThanOrEqual(20);
      }
    }
  });

  it('sitúa bajante provisional en núcleo húmedo y emite aviso CTE DB-HS 5 cuando falta Bajante', () => {
    const { floorFloorMode, rooms, openings } = makeMultiRoomApartment();
    const mep: MepElement2D[] = [
      {
        id: 'wc-1',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        trade: 'fontaneria',
        type: 'wc_drain',
        mount: 'floor',
        drainMount: 'floor',
        drainDiameterMm: 110,
        heightFromFloorCm: 0,
        x: 580,
        y: 60,
      },
      {
        id: 'sink-cocina',
        floorId: 'floor-pb',
        roomId: 'room-cocina',
        wallIndex: 0,
        distanceFromCornerCm: 200,
        trade: 'fontaneria',
        type: 'drain_pvc',
        mount: 'wall',
        drainMount: 'wall',
        drainDiameterMm: 50,
        heightFromFloorCm: 50,
        x: 720,
        y: 230,
      },
    ];

    const { alerts } = validateFloorplanNormative(floorFloorMode, rooms, openings, mep);
    const hs5Alert = alerts.find((a) => a.normativeRef === 'CTE DB-HS 5');
    expect(hs5Alert).toBeDefined();
    expect(hs5Alert?.severity).toBe('warning');

    const res = computeFloorplanRouting(floorFloorMode, rooms, openings, mep, 12);
    const mainWc = res.segments.find((s) => s.id === 'drain-pvc-main-wc-1')!;
    expect(mainWc).toBeDefined();
    const lastPt = mainWc.points[mainWc.points.length - 1];
    // Destino dentro del núcleo húmedo (Baño: x >= 520, y <= 230), jamás en puerta de entrada ni CGMP
    expect(lastPt.x).toBeGreaterThanOrEqual(520);
    expect(lastPt.y).toBeLessThanOrEqual(230);
    expect(lastPt.x).not.toBe(0);
  });

  it('ramifica desagües en árbol (Ducha+Lavabo -> Bote Sifónico Ø50 -> WC Ø110 -> Bajante + Colector Cocina) y desglosa por diámetro en 2D/3D', () => {
    const { floorFloorMode, rooms, openings } = makeMultiRoomApartment();
    const downspout: Opening2D = {
      id: 'ds-bano',
      floorId: 'floor-pb',
      roomId: 'room-bano',
      kind: 'downspout',
      x: 750,
      y: 20,
      widthCm: 20,
      heightCm: 260,
    };

    const mep: MepElement2D[] = [
      {
        id: 'ducha-1',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        trade: 'fontaneria',
        type: 'bathtub_shower',
        mount: 'floor',
        drainMount: 'floor',
        drainDiameterMm: 40,
        heightFromFloorCm: 0,
        x: 690,
        y: 165,
        lengthCm: 120,
        widthCm: 75,
      },
      {
        id: 'lavabo-1',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        wallIndex: 0,
        distanceFromCornerCm: 90,
        trade: 'fontaneria',
        type: 'drain_pvc',
        mount: 'wall',
        drainMount: 'wall',
        drainDiameterMm: 40,
        heightFromFloorCm: 50,
        x: 610,
        y: 0,
      },
      {
        id: 'bsif-1',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        trade: 'fontaneria',
        type: 'siphon_box',
        mount: 'floor',
        drainMount: 'floor',
        drainDiameterMm: 50,
        heightFromFloorCm: 0,
        x: 640,
        y: 100,
      },
      {
        id: 'wc-1',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        trade: 'fontaneria',
        type: 'wc_drain',
        mount: 'floor',
        drainMount: 'floor',
        drainDiameterMm: 110,
        heightFromFloorCm: 0,
        x: 700,
        y: 45,
      },
      {
        id: 'freg-1',
        floorId: 'floor-pb',
        roomId: 'room-cocina',
        wallIndex: 1,
        distanceFromCornerCm: 150,
        trade: 'fontaneria',
        type: 'drain_pvc',
        mount: 'wall',
        drainMount: 'wall',
        drainDiameterMm: 50,
        heightFromFloorCm: 50,
        x: 820,
        y: 380,
      },
      {
        id: 'lavav-1',
        floorId: 'floor-pb',
        roomId: 'room-cocina',
        wallIndex: 0,
        distanceFromCornerCm: 220,
        trade: 'fontaneria',
        type: 'drain_pvc',
        mount: 'wall',
        drainMount: 'wall',
        drainDiameterMm: 50,
        heightFromFloorCm: 50,
        x: 740,
        y: 230,
      },
    ];

    const res = computeFloorplanRouting(
      floorFloorMode,
      rooms,
      [...openings, downspout],
      mep,
      12
    );

    const showerSeg = res.segments.find((s) => s.id === 'drain-pvc-ducha-1')!;
    const lavaboSeg = res.segments.find((s) => s.id === 'drain-pvc-lavabo-1')!;
    const siphonSeg = res.segments.find((s) => s.id === 'drain-pvc-siphon-bsif-1')!;
    const mainWcSeg = res.segments.find((s) => s.id === 'drain-pvc-main-wc-1')!;
    const kitchenCol = res.segments.find((s) => s.id === 'drain-pvc-col-lavav-1')!;

    expect(showerSeg.diameterMm).toBe(40);
    expect(showerSeg.fromZCm).toBe(0);
    expect(lavaboSeg.diameterMm).toBe(40);
    expect(lavaboSeg.fromZCm).toBe(50);

    expect(siphonSeg.diameterMm).toBe(50);
    expect(siphonSeg.toElementId).toBe('wc-1');

    expect(mainWcSeg.diameterMm).toBe(110);
    expect(res.segments.filter((s) => s.diameterMm === 110)).toHaveLength(1);

    // Colector cocina no entra jamás en el Salón ni cruza vacío hacia CGMP
    expect(
      kitchenCol.points.some((p) => p.x < 500)
    ).toBe(false);

    // Desglose exacto por diámetro en mediciones
    const l40 = res.takeoff.lines.find((l) => l.code === 'FONT-PVC-40');
    const l50 = res.takeoff.lines.find((l) => l.code === 'FONT-PVC-50');
    const l110 = res.takeoff.lines.find((l) => l.code === 'FONT-PVC-110');
    const lBsif = res.takeoff.lines.find((l) => l.code === 'FONT-BSIF');

    expect(l40?.netQuantity).toBeGreaterThan(0);
    expect(l50?.netQuantity).toBeGreaterThan(0);
    expect(l110?.netQuantity).toBeGreaterThan(0);
    expect(lBsif?.netQuantity).toBe(1);

    const sumDiamNet = new Decimal(l40!.netQuantity)
      .plus(l50!.netQuantity)
      .plus(l110!.netQuantity)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toNumber();
    expect(res.takeoff.totals.drainPvcNetM).toBe(sumDiamNet);
    expect(res.takeoff.totals.siphonBoxesCount).toBe(1);

    // Escena 3D Rayos X: radios proporcionales y suelo vs pared
    const scene = build3DSceneData(
      { floor: floorFloorMode, rooms, openings: [...openings, downspout], mepElements: mep },
      res,
      [],
      ALL_LAYERS
    );

    const p110 = scene.pipes3D.find((p) => p.id === 'drain-pvc-main-wc-1')!;
    const p50 = scene.pipes3D.find((p) => p.id === 'drain-pvc-siphon-bsif-1')!;
    const p40Floor = scene.pipes3D.find((p) => p.id === 'drain-pvc-ducha-1')!;
    const p40Wall = scene.pipes3D.find((p) => p.id === 'drain-pvc-lavabo-1')!;

    expect(p110.radiusM).toBeGreaterThanOrEqual(0.045);
    expect(p50.radiusM).toBe(0.025);
    expect(p40Floor.radiusM).toBe(0.02);

    // Suelo nace a y=0.02 m (sin bajante vertical), pared baja desde 0.50 m
    expect(p40Floor.points[0].y).toBeLessThanOrEqual(0.05);
    expect(p40Wall.points[0].y).toBe(0.5);
    expect(p40Wall.points[1].y).toBe(0.02);
  });

  it('soporta diámetro Ø32 y cambio a montaje en suelo en cualquier desagüe', () => {
    const { floorFloorMode, rooms, openings } = makeMultiRoomApartment();
    const downspout: Opening2D = {
      id: 'ds-bano',
      floorId: 'floor-pb',
      roomId: 'room-bano',
      kind: 'downspout',
      x: 750,
      y: 20,
      widthCm: 20,
      heightCm: 260,
    };

    const mep: MepElement2D[] = [
      {
        id: 'lavamanos-32',
        floorId: 'floor-pb',
        roomId: 'room-bano',
        trade: 'fontaneria',
        type: 'drain_pvc',
        mount: 'floor',
        drainMount: 'floor',
        drainDiameterMm: 32,
        heightFromFloorCm: 0,
        x: 610,
        y: 60,
      },
    ];

    const res = computeFloorplanRouting(
      floorFloorMode,
      rooms,
      [...openings, downspout],
      mep,
      12
    );
    const l32 = res.takeoff.lines.find((l) => l.code === 'FONT-PVC-32');
    expect(l32?.netQuantity).toBeGreaterThan(0);

    const scene = build3DSceneData(
      { floor: floorFloorMode, rooms, openings: [...openings, downspout], mepElements: mep },
      res,
      [],
      ALL_LAYERS
    );
    const pipe32 = scene.pipes3D.find((p) => p.id === 'drain-pvc-lavamanos-32')!;
    expect(pipe32.radiusM).toBe(0.016);
    expect(pipe32.points[0].y).toBeLessThanOrEqual(0.05);
  });
});
