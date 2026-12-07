import { describe, expect, it } from 'vitest';
import { createRectanglePolygon } from '../src/features/floorplan-sandbox/lib/geometry';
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

describe('FIX 2.3.4 — Falso Techo por Estancia, Todas las REG en Estrella y Bajante en Font.', () => {
  it('aplica falso techo mixto por estancia en cotas 2D/3D y genera plano semitransparente solo en estancias FT', () => {
    const floor: FloorLevel = {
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
      polygon: createRectanglePolygon(500, 400, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      hasFalseCeiling: false,
      color: '#3b82f6',
    };

    const cocina: Room2D = {
      id: 'room-cocina',
      floorId: 'floor-pb',
      name: 'Cocina',
      roomType: 'cocina',
      polygon: createRectanglePolygon(350, 400, { x: 500, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      hasFalseCeiling: true,
      falseCeilingHeightCm: 240,
      color: '#f59e0b',
    };

    const mep: MepElement2D[] = [
      {
        id: 'cgmp-1',
        floorId: 'floor-pb',
        roomId: salon.id,
        wallIndex: 3,
        distanceFromCornerCm: 60,
        trade: 'electricidad',
        type: 'cgmp',
        mount: 'wall',
        heightFromFloorCm: 160,
        x: 0,
        y: 340,
      },
      {
        id: 'reg-salon',
        floorId: 'floor-pb',
        roomId: salon.id,
        wallIndex: 0,
        distanceFromCornerCm: 80,
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        heightFromFloorCm: 230,
        x: 80,
        y: 0,
      },
      {
        id: 'sock-salon',
        floorId: 'floor-pb',
        roomId: salon.id,
        wallIndex: 0,
        distanceFromCornerCm: 320,
        trade: 'electricidad',
        type: 'socket_1',
        mount: 'wall',
        heightFromFloorCm: 30,
        x: 320,
        y: 0,
      },
      {
        id: 'reg-cocina',
        floorId: 'floor-pb',
        roomId: cocina.id,
        wallIndex: 3,
        distanceFromCornerCm: 100,
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        heightFromFloorCm: 230,
        x: 500,
        y: 300,
      },
      {
        id: 'sock-cocina',
        floorId: 'floor-pb',
        roomId: cocina.id,
        wallIndex: 1,
        distanceFromCornerCm: 150,
        trade: 'electricidad',
        type: 'socket_2',
        mount: 'wall',
        heightFromFloorCm: 110,
        x: 850,
        y: 150,
      },
    ];

    const routing = computeFloorplanRouting(floor, [salon, cocina], [], mep, 12);
    const segSalon = routing.segments.find((s) => s.id === 'elec-c2-sock-salon')!;
    const segCocina = routing.segments.find((s) => s.id === 'elec-c2-sock-cocina')!;

    expect(segSalon.roomHasFalseCeiling).toBe(false);
    expect(segSalon.isUpperWallBand).toBe(true);
    expect(segSalon.routeZCm).toBe(230);

    expect(segCocina.roomHasFalseCeiling).toBe(true);
    expect(segCocina.isUpperWallBand).toBe(false);
    expect(segCocina.routeZCm).toBe(240);

    const scene = build3DSceneData(
      { floor, rooms: [salon, cocina], openings: [], mepElements: mep },
      routing,
      [],
      ALL_LAYERS
    );

    const plateSalon = scene.floors.find((f) => f.roomId === salon.id)!;
    const plateCocina = scene.floors.find((f) => f.roomId === cocina.id)!;
    expect(plateSalon.hasFalseCeiling).toBe(false);
    expect(plateSalon.falseCeilingHeightM).toBeUndefined();
    expect(plateCocina.hasFalseCeiling).toBe(true);
    expect(plateCocina.falseCeilingHeightM).toBe(2.4);
  });

  it('conecta TODAS las REG de una estancia mediante MST y deriva cada punto desde su REG más próxima sin cruzar puertas por suelo', () => {
    const floor: FloorLevel = {
      id: 'floor-pb',
      name: 'Planta Baja',
      elevationOrder: 0,
      defaultCeilingHeightCm: 260,
      routingMode: 'floor',
    };

    const salon: Room2D = {
      id: 'room-salon',
      floorId: 'floor-pb',
      name: 'Salón Comedor',
      roomType: 'salon',
      polygon: createRectanglePolygon(800, 400, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#3b82f6',
    };

    // Puerta entre reg-izq (x=120) y sw-tras-puerta (x=320) en pared 0
    const door: Opening2D = {
      id: 'door-salon',
      floorId: 'floor-pb',
      roomId: salon.id,
      kind: 'door',
      wallIndex: 0,
      distanceFromCornerCm: 220,
      x: 220,
      y: 0,
      widthCm: 82,
      heightCm: 203,
      sillHeightCm: 0,
    };

    const mep: MepElement2D[] = [
      {
        id: 'cgmp-1',
        floorId: 'floor-pb',
        roomId: salon.id,
        wallIndex: 3,
        distanceFromCornerCm: 340,
        trade: 'electricidad',
        type: 'cgmp',
        mount: 'wall',
        heightFromFloorCm: 160,
        x: 0,
        y: 60,
      },
      {
        id: 'reg-izq',
        floorId: 'floor-pb',
        roomId: salon.id,
        wallIndex: 0,
        distanceFromCornerCm: 120,
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        heightFromFloorCm: 230,
        x: 120,
        y: 0,
      },
      {
        id: 'reg-der',
        floorId: 'floor-pb',
        roomId: salon.id,
        wallIndex: 0,
        distanceFromCornerCm: 700,
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        heightFromFloorCm: 230,
        x: 700,
        y: 0,
      },
      {
        id: 'sw-tras-puerta',
        floorId: 'floor-pb',
        roomId: salon.id,
        wallIndex: 0,
        distanceFromCornerCm: 320,
        trade: 'electricidad',
        type: 'switch_1',
        mount: 'wall',
        heightFromFloorCm: 110,
        x: 320,
        y: 0,
      },
      {
        id: 'sock-tras-puerta',
        floorId: 'floor-pb',
        roomId: salon.id,
        wallIndex: 0,
        distanceFromCornerCm: 340,
        trade: 'electricidad',
        type: 'socket_1',
        mount: 'wall',
        heightFromFloorCm: 30,
        x: 340,
        y: 0,
      },
      {
        id: 'sock-fondo',
        floorId: 'floor-pb',
        roomId: salon.id,
        wallIndex: 0,
        distanceFromCornerCm: 760,
        trade: 'electricidad',
        type: 'socket_2',
        mount: 'wall',
        heightFromFloorCm: 30,
        x: 760,
        y: 0,
      },
    ];

    const routing = computeFloorplanRouting(floor, [salon], [door], mep, 12);

    // Ambas REG deben recibir troncal del MST (ninguna huérfana)
    const trunkLeft = routing.segments.find((s) => s.toElementId === 'reg-izq');
    const trunkRight = routing.segments.find((s) => s.toElementId === 'reg-der');
    expect(trunkLeft).toBeDefined();
    expect(trunkRight).toBeDefined();

    // Derivación estricta desde la REG más cercana dentro de la estancia
    const swSeg = routing.segments.find((s) => s.id === 'elec-c1-sw-tras-puerta')!;
    const sockNearLeftSeg = routing.segments.find((s) => s.id === 'elec-c2-sock-tras-puerta')!;
    const sockFarRightSeg = routing.segments.find((s) => s.id === 'elec-c2-sock-fondo')!;

    expect(swSeg.fromElementId).toBe('reg-izq');
    expect(sockNearLeftSeg.fromElementId).toBe('reg-izq');
    expect(sockFarRightSeg.fromElementId).toBe('reg-der');

    // En 3D Rayos X, ningún cable baja al suelo (y < 0.25) para cruzar delante de la puerta
    const scene = build3DSceneData(
      { floor, rooms: [salon], openings: [door], mepElements: mep },
      routing,
      [],
      ALL_LAYERS
    );
    const pipeSw = scene.pipes3D.find((p) => p.id === 'elec-c1-sw-tras-puerta')!;
    const pipeSock = scene.pipes3D.find((p) => p.id === 'elec-c2-sock-tras-puerta')!;

    expect(pipeSw.points[1].y).toBe(2.35);
    expect(pipeSw.points.every((pt) => pt.y >= 1.09)).toBe(true);
    expect(pipeSock.points[1].y).toBe(2.3);
    // Solo el último vértice baja en vertical al enchufe (0.30 m); ningún tramo horizontal a y < 1.0
    expect(pipeSock.points[0].y).toBe(2.3);
    expect(pipeSock.points[pipeSock.points.length - 2].y).toBe(2.3);
    expect(pipeSock.points[pipeSock.points.length - 1].y).toBe(0.3);
  });

  it('separa limpiamente las líneas de tabiques compartidos hacia el interior de cada dormitorio', () => {
    const floor: FloorLevel = {
      id: 'floor-pb',
      name: 'Planta Baja',
      elevationOrder: 0,
      defaultCeilingHeightCm: 260,
      routingMode: 'floor',
    };

    const dorm2: Room2D = {
      id: 'room-d2',
      floorId: 'floor-pb',
      name: 'Dormitorio 2',
      roomType: 'dormitorio',
      polygon: createRectanglePolygon(400, 350, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#8b5cf6',
    };

    const dorm3: Room2D = {
      id: 'room-d3',
      floorId: 'floor-pb',
      name: 'Dormitorio 3',
      roomType: 'dormitorio',
      polygon: createRectanglePolygon(400, 350, { x: 400, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#6366f1',
    };

    const mep: MepElement2D[] = [
      {
        id: 'reg-d2',
        floorId: 'floor-pb',
        roomId: dorm2.id,
        wallIndex: 1,
        distanceFromCornerCm: 40,
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        heightFromFloorCm: 230,
        x: 400,
        y: 40,
      },
      {
        id: 'sock-d2',
        floorId: 'floor-pb',
        roomId: dorm2.id,
        wallIndex: 1,
        distanceFromCornerCm: 260,
        trade: 'electricidad',
        type: 'socket_1',
        mount: 'wall',
        heightFromFloorCm: 30,
        x: 400,
        y: 260,
      },
      {
        id: 'reg-d3',
        floorId: 'floor-pb',
        roomId: dorm3.id,
        wallIndex: 3,
        distanceFromCornerCm: 310,
        trade: 'electricidad',
        type: 'junction_box',
        mount: 'wall',
        heightFromFloorCm: 230,
        x: 400,
        y: 40,
      },
      {
        id: 'sock-d3',
        floorId: 'floor-pb',
        roomId: dorm3.id,
        wallIndex: 3,
        distanceFromCornerCm: 90,
        trade: 'electricidad',
        type: 'socket_1',
        mount: 'wall',
        heightFromFloorCm: 30,
        x: 400,
        y: 260,
      },
    ];

    const routing = computeFloorplanRouting(floor, [dorm2, dorm3], [], mep, 12);
    const segD2 = routing.segments.find((s) => s.id === 'elec-c2-sock-d2')!;
    const segD3 = routing.segments.find((s) => s.id === 'elec-c2-sock-d3')!;

    // Tabique compartido x = 400: Dormitorio 2 discurre por su cara interior (< 400) y Dormitorio 3 por la suya (> 400)
    expect(segD2.points.every((p) => p.x < 400)).toBe(true);
    expect(segD3.points.every((p) => p.x > 400)).toBe(true);
  });

  it('reconoce Bajante / Salida Desagüe Principal (Ø110) colocada desde Font., quita aviso CTE DB-HS 5 y dibuja cilindro en 3D', () => {
    const floor: FloorLevel = {
      id: 'floor-pb',
      name: 'Planta Baja',
      elevationOrder: 0,
      defaultCeilingHeightCm: 260,
      routingMode: 'floor',
    };

    const bano: Room2D = {
      id: 'room-bano',
      floorId: 'floor-pb',
      name: 'Baño',
      roomType: 'bano',
      polygon: createRectanglePolygon(240, 230, { x: 0, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 10,
      color: '#06b6d4',
    };

    const cocina: Room2D = {
      id: 'room-cocina',
      floorId: 'floor-pb',
      name: 'Cocina',
      roomType: 'cocina',
      polygon: createRectanglePolygon(300, 230, { x: 240, y: 0 }),
      ceilingHeightCm: 260,
      wallThicknessCm: 12,
      color: '#f59e0b',
    };

    const mep: MepElement2D[] = [
      {
        id: 'baj-font-1',
        floorId: 'floor-pb',
        roomId: bano.id,
        trade: 'fontaneria',
        type: 'main_drain_downspout',
        mount: 'floor',
        drainMount: 'floor',
        drainDiameterMm: 110,
        heightFromFloorCm: 0,
        x: 20,
        y: 25,
      },
      {
        id: 'wc-1',
        floorId: 'floor-pb',
        roomId: bano.id,
        trade: 'fontaneria',
        type: 'wc_drain',
        mount: 'floor',
        drainMount: 'floor',
        drainDiameterMm: 110,
        heightFromFloorCm: 0,
        x: 75,
        y: 50,
      },
      {
        id: 'ducha-1',
        floorId: 'floor-pb',
        roomId: bano.id,
        trade: 'fontaneria',
        type: 'bathtub_shower',
        mount: 'floor',
        drainMount: 'floor',
        drainDiameterMm: 40,
        heightFromFloorCm: 0,
        x: 160,
        y: 160,
        lengthCm: 120,
        widthCm: 75,
      },
      {
        id: 'bsif-1',
        floorId: 'floor-pb',
        roomId: bano.id,
        trade: 'fontaneria',
        type: 'siphon_box',
        mount: 'floor',
        drainMount: 'floor',
        drainDiameterMm: 50,
        heightFromFloorCm: 0,
        x: 130,
        y: 95,
      },
      {
        id: 'freg-1',
        floorId: 'floor-pb',
        roomId: cocina.id,
        wallIndex: 0,
        distanceFromCornerCm: 160,
        trade: 'fontaneria',
        type: 'drain_pvc',
        mount: 'wall',
        drainMount: 'wall',
        drainDiameterMm: 50,
        heightFromFloorCm: 50,
        x: 400,
        y: 0,
      },
    ];

    const { alerts } = validateFloorplanNormative(floor, [bano, cocina], [], mep);
    expect(alerts.some((a) => a.normativeRef === 'CTE DB-HS 5')).toBe(false);

    const routing = computeFloorplanRouting(floor, [bano, cocina], [], mep, 12);
    const mainWc = routing.segments.find((s) => s.id === 'drain-pvc-main-wc-1')!;
    const lastPt = mainWc.points[mainWc.points.length - 1];
    expect(lastPt.x).toBe(20);
    expect(lastPt.y).toBe(25);
    expect(mainWc.usesProvisionalOrigin).toBe(false);

    const scene = build3DSceneData(
      { floor, rooms: [bano, cocina], openings: [], mepElements: mep },
      routing,
      alerts,
      ALL_LAYERS
    );
    const bajItem3D = scene.mepItems.find((m) => m.id === 'baj-font-1')!;
    expect(bajItem3D.shape).toBe('cylinder');
    expect(bajItem3D.size.h).toBe(2.6);
    expect(bajItem3D.shortCode).toBe('BAJ');
  });
});
