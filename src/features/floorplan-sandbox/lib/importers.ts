import type {
  FloorLevel,
  FloorplanProject,
  MepElement2D,
  Opening2D,
  Point2D,
  Room2D,
  RoomType,
} from '../types/floorplan';
import {
  createLShapePolygon,
  createRectanglePolygon,
  distanceBetween,
  findClosestWallProjection,
  getPolygonBounds,
  projectOnWall,
  roundCm,
} from './geometry';
import { ROOM_TYPE_PRESETS } from './mep-catalog';

export interface LidarImportSuccess {
  ok: true;
  format: 'roomplan' | 'openplan3d';
  rooms: Room2D[];
  openings: Opening2D[];
  summary: string;
}

export interface LidarImportError {
  ok: false;
  error: string;
  hint: string;
}

export type LidarImportResult = LidarImportSuccess | LidarImportError;

interface RawSurface {
  identifier?: string;
  category?: unknown;
  transform?: number[] | number[][];
  dimensions?: number[] | { x?: number; y?: number; z?: number; width?: number; height?: number; length?: number };
  curve?: unknown;
  story?: number;
}

interface ParsedTransform2D {
  xCm: number;
  yCm: number;
  elevCm: number;
  dirX: number;
  dirY: number;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function parseTransform4x4(rawTransform: unknown): ParsedTransform2D | null {
  let flat: number[] | null = null;

  if (Array.isArray(rawTransform) && rawTransform.length === 16) {
    if (rawTransform.every((n) => typeof n === 'number' && Number.isFinite(n))) {
      flat = rawTransform as number[];
    }
  } else if (Array.isArray(rawTransform) && rawTransform.length === 4) {
    const rows = rawTransform as unknown[];
    if (
      rows.every(
        (r) =>
          Array.isArray(r) &&
          r.length === 4 &&
          r.every((n) => typeof n === 'number' && Number.isFinite(n))
      )
    ) {
      // Soportar tanto 4x4 por columnas como por filas (detección por última fila/columna)
      const m = rows as number[][];
      const colMajorTranslationZero =
        Math.abs(m[0][3]) < 1e-4 &&
        Math.abs(m[1][3]) < 1e-4 &&
        Math.abs(m[2][3]) < 1e-4 &&
        (Math.abs(m[3][0]) > 1e-4 || Math.abs(m[3][2]) > 1e-4);

      if (colMajorTranslationZero) {
        flat = [
          m[0][0], m[0][1], m[0][2], m[0][3],
          m[1][0], m[1][1], m[1][2], m[1][3],
          m[2][0], m[2][1], m[2][2], m[2][3],
          m[3][0], m[3][1], m[3][2], m[3][3],
        ];
      } else {
        // Row-major: traslación en m[0][3], m[1][3], m[2][3]
        flat = [
          m[0][0], m[1][0], m[2][0], m[3][0],
          m[0][1], m[1][1], m[2][1], m[3][1],
          m[0][2], m[1][2], m[2][2], m[3][2],
          m[0][3], m[1][3], m[2][3], m[3][3],
        ];
      }
    }
  }

  if (!flat) return null;

  const tx = flat[12] * 100;
  const ty = flat[13] * 100;
  const tz = flat[14] * 100;

  // Columna 0 en el plano horizontal XZ de RoomPlan
  const rawDirX = flat[0];
  const rawDirZ = flat[2];
  const norm = Math.hypot(rawDirX, rawDirZ);
  const dirX = norm > 1e-5 ? rawDirX / norm : 1;
  const dirY = norm > 1e-5 ? rawDirZ / norm : 0;

  return {
    xCm: roundCm(tx),
    yCm: roundCm(tz),
    elevCm: roundCm(ty),
    dirX,
    dirY,
  };
}

function parseDimensionsCm(
  rawDim: RawSurface['dimensions']
): { widthCm: number; heightCm: number; depthCm: number } {
  if (Array.isArray(rawDim) && rawDim.length >= 2) {
    const w = Number(rawDim[0]) || 1;
    const h = Number(rawDim[1]) || 2.6;
    const d = Number(rawDim[2]) || 0.12;
    return {
      widthCm: roundCm(Math.abs(w) * 100),
      heightCm: roundCm(Math.abs(h) * 100),
      depthCm: roundCm(Math.abs(d) * 100),
    };
  }
  if (rawDim && typeof rawDim === 'object') {
    const obj = rawDim as Record<string, unknown>;
    const w = Number(obj.x ?? obj.width ?? 1);
    const h = Number(obj.y ?? obj.height ?? 2.6);
    const d = Number(obj.z ?? obj.length ?? 0.12);
    return {
      widthCm: roundCm(Math.abs(w) * 100),
      heightCm: roundCm(Math.abs(h) * 100),
      depthCm: roundCm(Math.abs(d) * 100),
    };
  }
  return { widthCm: 100, heightCm: 260, depthCm: 12 };
}

interface WallSegmentRaw {
  start: Point2D;
  end: Point2D;
  heightCm: number;
  thicknessCm: number;
}

function buildPolygonFromWallSegments(segments: WallSegmentRaw[]): Point2D[] {
  if (segments.length === 0) return [];
  if (segments.length === 1) {
    const s = segments[0];
    const dx = s.end.x - s.start.x;
    const dy = s.end.y - s.start.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 200;
    const ny = (dx / len) * 200;
    return [
      s.start,
      s.end,
      { x: roundCm(s.end.x + nx), y: roundCm(s.end.y + ny) },
      { x: roundCm(s.start.x + nx), y: roundCm(s.start.y + ny) },
    ];
  }

  const remaining = segments.map((s) => ({
    start: { ...s.start },
    end: { ...s.end },
  }));

  const ordered: { start: Point2D; end: Point2D }[] = [remaining.shift()!];

  while (remaining.length > 0) {
    const currentEnd = ordered[ordered.length - 1].end;
    let bestIdx = 0;
    let bestDist = Infinity;
    let flip = false;

    for (let i = 0; i < remaining.length; i += 1) {
      const seg = remaining[i];
      const dStart = distanceBetween(currentEnd, seg.start);
      const dEnd = distanceBetween(currentEnd, seg.end);
      if (dStart < bestDist) {
        bestDist = dStart;
        bestIdx = i;
        flip = false;
      }
      if (dEnd < bestDist) {
        bestDist = dEnd;
        bestIdx = i;
        flip = true;
      }
    }

    const chosen = remaining.splice(bestIdx, 1)[0];
    if (flip) {
      ordered.push({ start: chosen.end, end: chosen.start });
    } else {
      ordered.push(chosen);
    }
  }

  // Fusionar esquinas adyacentes dentro de tolerancia de escaneo LiDAR (45 cm)
  const vertices: Point2D[] = [];
  for (let i = 0; i < ordered.length; i += 1) {
    const prev = ordered[(i - 1 + ordered.length) % ordered.length];
    const curr = ordered[i];
    const gap = distanceBetween(prev.end, curr.start);
    if (gap <= 45) {
      vertices.push({
        x: roundCm((prev.end.x + curr.start.x) / 2),
        y: roundCm((prev.end.y + curr.start.y) / 2),
      });
    } else {
      vertices.push({ ...prev.end });
      vertices.push({ ...curr.start });
    }
  }

  // Eliminar vértices duplicados consecutivos (< 10 cm)
  const clean: Point2D[] = [];
  for (const v of vertices) {
    const prev = clean[clean.length - 1];
    if (!prev || distanceBetween(prev, v) >= 10) {
      clean.push(v);
    }
  }
  if (clean.length > 2 && distanceBetween(clean[0], clean[clean.length - 1]) < 10) {
    clean.pop();
  }

  return clean;
}

function mapCategoryToRoomType(category: unknown, fallbackName?: string): RoomType {
  const raw = `${typeof category === 'string' ? category : JSON.stringify(category ?? '')} ${fallbackName ?? ''}`.toLowerCase();
  if (raw.includes('kitchen') || raw.includes('cocina')) return 'cocina';
  if (raw.includes('bath') || raw.includes('toilet') || raw.includes('bano') || raw.includes('baño')) return 'bano';
  if (raw.includes('bed') || raw.includes('dormitorio')) return 'dormitorio';
  if (raw.includes('living') || raw.includes('salon') || raw.includes('salón')) return 'salon';
  if (raw.includes('hall') || raw.includes('corridor') || raw.includes('pasillo')) return 'pasillo';
  if (raw.includes('office') || raw.includes('local')) return 'local';
  return 'otro';
}

function convertCapturedRoom(
  rawRoom: Record<string, unknown>,
  floorId: string,
  roomIndex: number
): { room: Room2D; openings: Opening2D[] } | null {
  const wallsRaw = Array.isArray(rawRoom.walls) ? (rawRoom.walls as RawSurface[]) : [];
  if (wallsRaw.length === 0) return null;

  const wallSegments: WallSegmentRaw[] = [];
  for (const wall of wallsRaw) {
    const t = parseTransform4x4(wall.transform);
    if (!t) continue;
    const dims = parseDimensionsCm(wall.dimensions);
    const halfW = dims.widthCm / 2;
    wallSegments.push({
      start: { x: roundCm(t.xCm - t.dirX * halfW), y: roundCm(t.yCm - t.dirY * halfW) },
      end: { x: roundCm(t.xCm + t.dirX * halfW), y: roundCm(t.yCm + t.dirY * halfW) },
      heightCm: Math.max(200, Math.min(600, dims.heightCm || 260)),
      thicknessCm: Math.max(8, Math.min(45, dims.depthCm || 12)),
    });
  }

  if (wallSegments.length === 0) return null;

  const polygon = buildPolygonFromWallSegments(wallSegments);
  if (polygon.length < 3) return null;

  const avgCeiling = roundCm(
    wallSegments.reduce((acc, w) => acc + w.heightCm, 0) / wallSegments.length
  );
  const roomType = mapCategoryToRoomType(
    rawRoom.category ?? rawRoom.sections,
    typeof rawRoom.name === 'string' ? rawRoom.name : undefined
  );
  const preset = ROOM_TYPE_PRESETS[roomType];
  const roomId = makeId('room');
  const roomName =
    typeof rawRoom.name === 'string' && rawRoom.name.trim()
      ? rawRoom.name.trim()
      : `Estancia LiDAR ${roomIndex + 1}`;

  const rawDoors = Array.isArray(rawRoom.doors) ? (rawRoom.doors as RawSurface[]) : [];
  const rawWindows = Array.isArray(rawRoom.windows) ? (rawRoom.windows as RawSurface[]) : [];
  const openings: Opening2D[] = [];

  for (const door of rawDoors) {
    const t = parseTransform4x4(door.transform);
    if (!t) continue;
    const dims = parseDimensionsCm(door.dimensions);
    const proj = findClosestWallProjection({ x: t.xCm, y: t.yCm }, polygon);
    openings.push({
      id: makeId('op'),
      floorId,
      roomId,
      kind: 'door',
      wallIndex: proj?.wallIndex,
      distanceFromCornerCm: proj?.distanceFromCornerCm,
      x: proj ? proj.projectedPoint.x : t.xCm,
      y: proj ? proj.projectedPoint.y : t.yCm,
      widthCm: Math.max(60, Math.min(240, dims.widthCm || 82)),
      depthCm: 12,
      heightCm: Math.max(180, Math.min(260, dims.heightCm || 203)),
      sillHeightCm: 0,
      doorSwing: 'inward-left',
      label: 'Puerta LiDAR',
    });
  }

  for (const win of rawWindows) {
    const t = parseTransform4x4(win.transform);
    if (!t) continue;
    const dims = parseDimensionsCm(win.dimensions);
    const proj = findClosestWallProjection({ x: t.xCm, y: t.yCm }, polygon);
    const heightCm = Math.max(40, Math.min(240, dims.heightCm || 120));
    // En RoomPlan t.elevCm es el centro vertical de la ventana respecto al suelo
    const sillGuess = Math.max(0, roundCm(t.elevCm - heightCm / 2));
    openings.push({
      id: makeId('op'),
      floorId,
      roomId,
      kind: 'window',
      wallIndex: proj?.wallIndex,
      distanceFromCornerCm: proj?.distanceFromCornerCm,
      x: proj ? proj.projectedPoint.x : t.xCm,
      y: proj ? proj.projectedPoint.y : t.yCm,
      widthCm: Math.max(40, Math.min(400, dims.widthCm || 120)),
      depthCm: 15,
      heightCm,
      sillHeightCm: sillGuess <= 200 ? sillGuess : 95,
      label: 'Ventana LiDAR',
    });
  }

  return {
    room: {
      id: roomId,
      name: roomName,
      floorId,
      roomType,
      polygon,
      ceilingHeightCm: avgCeiling || 260,
      wallThicknessCm: preset.defaultWallThicknessCm,
      color: preset.color,
    },
    openings,
  };
}

function normalizeImportedGeometry(rooms: Room2D[], openings: Opening2D[]): { rooms: Room2D[]; openings: Opening2D[] } {
  const allPoints = rooms.flatMap((r) => r.polygon);
  if (allPoints.length === 0) return { rooms, openings };
  const bounds = getPolygonBounds(allPoints);
  const shiftX = roundCm(100 - bounds.minX);
  const shiftY = roundCm(100 - bounds.minY);

  const shiftedRooms = rooms.map((r) => ({
    ...r,
    polygon: r.polygon.map((p) => ({
      x: roundCm(p.x + shiftX),
      y: roundCm(p.y + shiftY),
    })),
  }));

  const shiftedOpenings = openings.map((op) => ({
    ...op,
    x: roundCm(op.x + shiftX),
    y: roundCm(op.y + shiftY),
  }));

  return { rooms: shiftedRooms, openings: shiftedOpenings };
}

function parseOpenPlan3D(data: Record<string, unknown>, floorId: string): LidarImportResult {
  const rawRooms = Array.isArray(data.rooms) ? (data.rooms as Record<string, unknown>[]) : [];
  if (rawRooms.length === 0) {
    return {
      ok: false,
      error: 'El JSON OpenPlan3D no contiene estancias válidas en "rooms".',
      hint: 'Asegúrate de incluir un array "rooms" con vértices "polygon" o "vertices".',
    };
  }

  const unitsMultiplier = data.units === 'cm' ? 1 : 100;
  const rooms: Room2D[] = [];
  const openings: Opening2D[] = [];

  rawRooms.forEach((raw, idx) => {
    const rawPts = Array.isArray(raw.polygon)
      ? raw.polygon
      : Array.isArray(raw.vertices)
        ? raw.vertices
        : null;
    if (!rawPts || rawPts.length < 3) return;

    const polygon: Point2D[] = [];
    for (const pt of rawPts) {
      if (Array.isArray(pt) && pt.length >= 2) {
        polygon.push({
          x: roundCm(Number(pt[0]) * unitsMultiplier),
          y: roundCm(Number(pt[1]) * unitsMultiplier),
        });
      } else if (pt && typeof pt === 'object') {
        const obj = pt as Record<string, unknown>;
        polygon.push({
          x: roundCm(Number(obj.x ?? 0) * unitsMultiplier),
          y: roundCm(Number(obj.y ?? obj.z ?? 0) * unitsMultiplier),
        });
      }
    }
    if (polygon.length < 3) return;

    const roomType = mapCategoryToRoomType(raw.type ?? raw.roomType, String(raw.name ?? ''));
    const preset = ROOM_TYPE_PRESETS[roomType];
    const roomId = makeId('room');
    rooms.push({
      id: roomId,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : `Estancia ${idx + 1}`,
      floorId,
      roomType,
      polygon,
      ceilingHeightCm:
        typeof raw.ceilingHeightCm === 'number'
          ? raw.ceilingHeightCm
          : typeof raw.height === 'number'
            ? roundCm(raw.height * unitsMultiplier)
            : 260,
      wallThicknessCm: preset.defaultWallThicknessCm,
      color: preset.color,
    });
  });

  if (rooms.length === 0) {
    return {
      ok: false,
      error: 'No se pudo reconstruir ningún polígono cerrado desde el archivo OpenPlan3D.',
      hint: 'Cada estancia debe tener al menos 3 vértices {x, y}.',
    };
  }

  const normalized = normalizeImportedGeometry(rooms, openings);
  return {
    ok: true,
    format: 'openplan3d',
    rooms: normalized.rooms,
    openings: normalized.openings,
    summary: `Importadas ${normalized.rooms.length} estancia(s) desde OpenPlan3D.`,
  };
}

/**
 * Parser unificado para escaneos LiDAR Apple RoomPlan (CapturedRoom / CapturedStructure) y OpenPlan3D JSON.
 */
export function parseLidarScanJson(
  rawInput: string | unknown,
  floorId: string
): LidarImportResult {
  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return {
        ok: false,
        error: 'El contenido JSON está vacío.',
        hint: 'Selecciona un archivo .json exportado desde RoomPlan (iPhone/iPad Pro) u OpenPlan3D.',
      };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {
        ok: false,
        error: 'El archivo no tiene formato JSON válido.',
        hint: 'Comprueba que el archivo no esté truncado ni sea un binario USDZ sin convertir.',
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Estructura JSON no reconocida.',
      hint: 'Se esperaba un objeto JSON de Apple RoomPlan (con "walls") o OpenPlan3D (con "rooms").',
    };
  }

  const obj = parsed as Record<string, unknown>;

  // Detectar Apple RoomPlan CapturedRoom (walls en raíz) o CapturedStructure (rooms[])
  const hasRootWalls = Array.isArray(obj.walls);
  const roomsArray = Array.isArray(obj.rooms) ? (obj.rooms as Record<string, unknown>[]) : null;
  const isRoomPlanStructure = Boolean(roomsArray && roomsArray.some((r) => Array.isArray(r.walls)));

  if (hasRootWalls || isRoomPlanStructure) {
    const sourceRooms = hasRootWalls ? [obj] : (roomsArray ?? []);
    const convertedRooms: Room2D[] = [];
    const convertedOpenings: Opening2D[] = [];

    sourceRooms.forEach((rawRoom, idx) => {
      const res = convertCapturedRoom(rawRoom, floorId, idx);
      if (res) {
        convertedRooms.push(res.room);
        convertedOpenings.push(...res.openings);
      }
    });

    if (convertedRooms.length === 0) {
      return {
        ok: false,
        error: 'Se detectó formato Apple RoomPlan, pero no contenía paredes válidas con transform y dimensions.',
        hint: 'Cada elemento en "walls" debe incluir matriz "transform" (16 números) y "dimensions" ([ancho, alto, grosor] en metros).',
      };
    }

    const normalized = normalizeImportedGeometry(convertedRooms, convertedOpenings);
    return {
      ok: true,
      format: 'roomplan',
      rooms: normalized.rooms,
      openings: normalized.openings,
      summary: `Importadas ${normalized.rooms.length} estancia(s) y ${normalized.openings.length} puerta(s)/ventana(s) desde Apple RoomPlan.`,
    };
  }

  if (roomsArray) {
    return parseOpenPlan3D(obj, floorId);
  }

  return {
    ok: false,
    error: 'El JSON no corresponde a Apple RoomPlan ni a OpenPlan3D.',
    hint: 'Formato RoomPlan esperado: { "walls": [...], "doors": [...], "windows": [...] } o { "rooms": [{ "walls": [...] }] }.',
  };
}

export function createEmptyFloorplanProject(): FloorplanProject {
  const defaultFloor: FloorLevel = {
    id: 'floor-pb',
    name: 'Planta Baja',
    elevationOrder: 0,
    defaultCeilingHeightCm: 260,
    routingMode: 'floor',
  };

  return {
    schemaVersion: 1,
    id: makeId('fp'),
    name: 'Plano de Obra 2D',
    updatedAt: new Date().toISOString(),
    activeFloorId: defaultFloor.id,
    contingencyPercent: 12,
    floors: [defaultFloor],
    rooms: [],
    openings: [],
    mepElements: [],
    underlays: {},
    snapshots: [],
  };
}

export function createDemoFloorplanProject(): FloorplanProject {
  const floorId = 'floor-pb';
  const floor: FloorLevel = {
    id: floorId,
    name: 'Planta Baja',
    elevationOrder: 0,
    defaultCeilingHeightCm: 260,
    routingMode: 'ceiling',
  };

  const salonPoly = createLShapePolygon({
    totalWidthCm: 540,
    totalHeightCm: 420,
    wingWidthCm: 320,
    wingHeightCm: 240,
    origin: { x: 100, y: 100 },
  });
  const cocinaPoly = createRectanglePolygon(320, 260, { x: 420, y: 340 });
  const banoPoly = createRectanglePolygon(220, 200, { x: 100, y: 520 });

  const salon: Room2D = {
    id: 'demo-salon',
    name: 'Salón Comedor',
    floorId,
    roomType: 'salon',
    polygon: salonPoly,
    ceilingHeightCm: 260,
    wallThicknessCm: 12,
    color: ROOM_TYPE_PRESETS.salon.color,
  };

  const cocina: Room2D = {
    id: 'demo-cocina',
    name: 'Cocina',
    floorId,
    roomType: 'cocina',
    polygon: cocinaPoly,
    ceilingHeightCm: 250,
    wallThicknessCm: 12,
    color: ROOM_TYPE_PRESETS.cocina.color,
  };

  const bano: Room2D = {
    id: 'demo-bano',
    name: 'Baño Principal',
    floorId,
    roomType: 'bano',
    polygon: banoPoly,
    ceilingHeightCm: 240,
    wallThicknessCm: 10,
    color: ROOM_TYPE_PRESETS.bano.color,
  };

  const doorSalon = projectOnWall(salonPoly, 5, 65, 0);
  const winSalon = projectOnWall(salonPoly, 0, 260, 0);
  const doorBano = projectOnWall(banoPoly, 0, 110, 0);

  const openings: Opening2D[] = [
    {
      id: 'demo-op-1',
      floorId,
      roomId: salon.id,
      kind: 'door',
      wallIndex: 5,
      distanceFromCornerCm: doorSalon.clampedDistanceCm,
      x: doorSalon.x,
      y: doorSalon.y,
      widthCm: 82,
      depthCm: 12,
      heightCm: 203,
      sillHeightCm: 0,
      doorSwing: 'inward-left',
      label: 'Entrada',
    },
    {
      id: 'demo-op-2',
      floorId,
      roomId: salon.id,
      kind: 'window',
      wallIndex: 0,
      distanceFromCornerCm: winSalon.clampedDistanceCm,
      x: winSalon.x,
      y: winSalon.y,
      widthCm: 160,
      depthCm: 15,
      heightCm: 120,
      sillHeightCm: 95,
      label: 'Ventanal',
    },
    {
      id: 'demo-op-3',
      floorId,
      roomId: bano.id,
      kind: 'door',
      wallIndex: 0,
      distanceFromCornerCm: doorBano.clampedDistanceCm,
      x: doorBano.x,
      y: doorBano.y,
      widthCm: 72,
      depthCm: 10,
      heightCm: 203,
      sillHeightCm: 0,
      doorSwing: 'inward-right',
    },
  ];

  const cgmpPos = projectOnWall(salonPoly, 5, 145, 0);
  const sockSalonPos = projectOnWall(salonPoly, 1, 120, 0);
  const waterCocinaPos = projectOnWall(cocinaPoly, 1, 130, 0);
  const splitSalonPos = projectOnWall(salonPoly, 0, 95, 0);

  const mepElements: MepElement2D[] = [
    {
      id: 'demo-mep-1',
      floorId,
      roomId: salon.id,
      trade: 'electricidad',
      type: 'cgmp',
      mount: 'wall',
      wallIndex: 5,
      distanceFromCornerCm: cgmpPos.clampedDistanceCm,
      heightFromFloorCm: 160,
      x: cgmpPos.x,
      y: cgmpPos.y,
      label: 'CGMP Vivienda',
    },
    {
      id: 'demo-mep-2',
      floorId,
      roomId: salon.id,
      trade: 'electricidad',
      type: 'socket_2',
      mount: 'wall',
      wallIndex: 1,
      distanceFromCornerCm: sockSalonPos.clampedDistanceCm,
      heightFromFloorCm: 30,
      x: sockSalonPos.x,
      y: sockSalonPos.y,
    },
    {
      id: 'demo-mep-3',
      floorId,
      roomId: salon.id,
      trade: 'electricidad',
      type: 'light_point',
      mount: 'ceiling',
      heightFromFloorCm: 260,
      x: 260,
      y: 230,
    },
    {
      id: 'demo-mep-4',
      floorId,
      roomId: cocina.id,
      trade: 'fontaneria',
      type: 'water_af_acs',
      mount: 'wall',
      wallIndex: 1,
      distanceFromCornerCm: waterCocinaPos.clampedDistanceCm,
      heightFromFloorCm: 60,
      x: waterCocinaPos.x,
      y: waterCocinaPos.y,
      label: 'Fregadero',
    },
    {
      id: 'demo-mep-5',
      floorId,
      roomId: bano.id,
      trade: 'fontaneria',
      type: 'bathtub_shower',
      mount: 'floor',
      heightFromFloorCm: 0,
      x: 175,
      y: 660,
      lengthCm: 140,
      widthCm: 75,
      ip44: true,
    },
    {
      id: 'demo-mep-6',
      floorId,
      roomId: salon.id,
      trade: 'climatizacion',
      type: 'split_indoor',
      mount: 'wall',
      wallIndex: 0,
      distanceFromCornerCm: splitSalonPos.clampedDistanceCm,
      heightFromFloorCm: 225,
      x: splitSalonPos.x,
      y: splitSalonPos.y,
    },
  ];

  return {
    schemaVersion: 1,
    id: makeId('fp'),
    name: 'Vivienda de Muestra (Prueba)',
    updatedAt: new Date().toISOString(),
    activeFloorId: floorId,
    contingencyPercent: 12,
    floors: [floor],
    rooms: [salon, cocina, bano],
    openings,
    mepElements,
    underlays: {},
    snapshots: [],
  };
}

export function serializeFloorplanProject(project: FloorplanProject): string {
  return JSON.stringify(project, null, 2);
}

export function parseFloorplanProjectJson(rawJson: string):
  | { ok: true; project: FloorplanProject }
  | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawJson) as Partial<FloorplanProject>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.floors) ||
      parsed.floors.length === 0 ||
      !Array.isArray(parsed.rooms)
    ) {
      return {
        ok: false,
        error: 'El archivo no tiene el formato de proyecto RIBAX Plano 2D.',
      };
    }

    const project: FloorplanProject = {
      schemaVersion: 1,
      id: typeof parsed.id === 'string' ? parsed.id : makeId('fp'),
      name: typeof parsed.name === 'string' ? parsed.name : 'Plano Importado',
      updatedAt: new Date().toISOString(),
      activeFloorId:
        typeof parsed.activeFloorId === 'string' &&
        parsed.floors.some((f) => f.id === parsed.activeFloorId)
          ? parsed.activeFloorId
          : parsed.floors[0].id,
      contingencyPercent:
        typeof parsed.contingencyPercent === 'number' &&
        Number.isFinite(parsed.contingencyPercent)
          ? parsed.contingencyPercent
          : 12,
      floors: parsed.floors,
      rooms: parsed.rooms,
      openings: Array.isArray(parsed.openings) ? parsed.openings : [],
      mepElements: Array.isArray(parsed.mepElements) ? parsed.mepElements : [],
      underlays: parsed.underlays && typeof parsed.underlays === 'object' ? parsed.underlays : {},
      snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
    };

    return { ok: true, project };
  } catch {
    return {
      ok: false,
      error: 'Error al leer el archivo JSON del plano.',
    };
  }
}
