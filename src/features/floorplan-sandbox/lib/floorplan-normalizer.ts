import type {
  FloorLevel,
  FloorplanProject,
  FloorplanSnapshot,
  MepElement2D,
  Opening2D,
  Point2D,
  Room2D,
  RoomType,
} from '../types/floorplan';

const VALID_ROOM_TYPES = new Set<RoomType>([
  'salon',
  'cocina',
  'bano',
  'dormitorio',
  'pasillo',
  'local',
  'nave',
  'cuadro',
  'otro',
]);

function isFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function makeFallbackFloor(index = 0): FloorLevel {
  return {
    id: index === 0 ? 'floor-pb' : `floor-${index + 1}`,
    name: index === 0 ? 'Planta Baja' : `Planta ${index + 1}`,
    elevationOrder: index,
    defaultCeilingHeightCm: 260,
    routingMode: 'floor',
  };
}

function isValidPoint(pt: unknown): pt is Point2D {
  return (
    isPlainObject(pt) && isFiniteNumber(pt.x) && isFiniteNumber(pt.y)
  );
}

function isValidPolygon(poly: unknown): poly is Point2D[] {
  return Array.isArray(poly) && poly.length >= 3 && poly.every(isValidPoint);
}

export function needsFloorplanNormalization(raw: unknown): boolean {
  if (!isPlainObject(raw)) return true;

  if (!Array.isArray(raw.floors) || raw.floors.length === 0) return true;
  if (typeof raw.activeFloorId !== 'string' || !raw.activeFloorId.trim()) return true;

  const floorIds = new Set<string>();
  for (const f of raw.floors) {
    if (!isPlainObject(f)) return true;
    if (typeof f.id !== 'string' || !f.id.trim()) return true;
    if (typeof f.name !== 'string' || !f.name.trim()) return true;
    if (!isFiniteNumber(f.elevationOrder)) return true;
    if (!isFiniteNumber(f.defaultCeilingHeightCm) || f.defaultCeilingHeightCm < 120) {
      return true;
    }
    floorIds.add(f.id);
  }
  if (!floorIds.has(raw.activeFloorId)) return true;

  if (!Array.isArray(raw.rooms)) return true;
  for (const r of raw.rooms) {
    if (!isPlainObject(r)) return true;
    if (typeof r.id !== 'string' || !r.id.trim()) return true;
    if (typeof r.floorId !== 'string' || !floorIds.has(r.floorId)) return true;
    if (!isValidPolygon(r.polygon)) return true;
    if (!isFiniteNumber(r.ceilingHeightCm) || !isFiniteNumber(r.wallThicknessCm)) {
      return true;
    }
  }

  if (!Array.isArray(raw.openings)) return true;
  for (const op of raw.openings) {
    if (!isPlainObject(op)) return true;
    if (typeof op.id !== 'string' || !op.id.trim()) return true;
    if (typeof op.floorId !== 'string' || !floorIds.has(op.floorId)) return true;
    if (!isFiniteNumber(op.x) || !isFiniteNumber(op.y)) return true;
  }

  if (!Array.isArray(raw.mepElements)) return true;
  for (const el of raw.mepElements) {
    if (!isPlainObject(el)) return true;
    if (typeof el.id !== 'string' || !el.id.trim()) return true;
    if (typeof el.floorId !== 'string' || !floorIds.has(el.floorId)) return true;
    if (!isFiniteNumber(el.x) || !isFiniteNumber(el.y)) return true;
    if (!isFiniteNumber(el.heightFromFloorCm)) return true;
  }

  if (!isPlainObject(raw.underlays)) return true;
  if (raw.snapshots !== undefined && !Array.isArray(raw.snapshots)) return true;

  return false;
}

export function normalizeFloorplanProject(
  raw: unknown,
  fallbackName = 'Plano de Obra 2D'
): FloorplanProject {
  const src: Record<string, unknown> = isPlainObject(raw) ? raw : {};

  // Soportar alias heredado `levels` si `floors` no viene o está vacío
  const rawFloorsCandidate =
    Array.isArray(src.floors) && src.floors.length > 0
      ? src.floors
      : Array.isArray(src.levels) && src.levels.length > 0
        ? src.levels
        : [];

  const seenFloorIds = new Set<string>();
  const normalizedFloors: FloorLevel[] = [];

  rawFloorsCandidate.forEach((entry, idx) => {
    if (!isPlainObject(entry)) return;
    let id =
      typeof entry.id === 'string' && entry.id.trim()
        ? entry.id.trim()
        : `floor-${idx + 1}`;
    while (seenFloorIds.has(id)) {
      id = `${id}-${idx}`;
    }
    seenFloorIds.add(id);

    const rawHeight = isFiniteNumber(entry.defaultCeilingHeightCm)
      ? entry.defaultCeilingHeightCm
      : isFiniteNumber(entry.ceilingHeightCm)
        ? entry.ceilingHeightCm
        : 260;
    const defaultCeilingHeightCm = Math.min(800, Math.max(150, rawHeight));

    const falseCeilingHeightCm = isFiniteNumber(entry.falseCeilingHeightCm)
      ? Math.min(defaultCeilingHeightCm, Math.max(150, entry.falseCeilingHeightCm))
      : undefined;

    normalizedFloors.push({
      id,
      name:
        typeof entry.name === 'string' && entry.name.trim()
          ? entry.name.trim()
          : idx === 0
            ? 'Planta Baja'
            : `Planta ${idx + 1}`,
      elevationOrder: isFiniteNumber(entry.elevationOrder)
        ? entry.elevationOrder
        : isFiniteNumber(entry.orderIndex)
          ? entry.orderIndex
          : idx,
      defaultCeilingHeightCm,
      ...(falseCeilingHeightCm !== undefined ? { falseCeilingHeightCm } : {}),
      routingMode: entry.routingMode === 'ceiling' ? 'ceiling' : 'floor',
    });
  });

  if (normalizedFloors.length === 0) {
    normalizedFloors.push(makeFallbackFloor(0));
  }

  const validFloorIds = new Set(normalizedFloors.map((f) => f.id));
  const rawActiveFloorId =
    typeof src.activeFloorId === 'string' && src.activeFloorId.trim()
      ? src.activeFloorId.trim()
      : typeof src.activeLevelId === 'string' && src.activeLevelId.trim()
        ? src.activeLevelId.trim()
        : '';
  const activeFloorId = validFloorIds.has(rawActiveFloorId)
    ? rawActiveFloorId
    : normalizedFloors[0].id;

  const rawRooms = Array.isArray(src.rooms) ? src.rooms : [];
  const normalizedRooms: Room2D[] = [];
  rawRooms.forEach((entry, idx) => {
    if (!isPlainObject(entry) || !isValidPolygon(entry.polygon)) return;
    const floorId =
      typeof entry.floorId === 'string' && validFloorIds.has(entry.floorId)
        ? entry.floorId
        : activeFloorId;
    const roomType: RoomType =
      typeof entry.roomType === 'string' &&
      VALID_ROOM_TYPES.has(entry.roomType as RoomType)
        ? (entry.roomType as RoomType)
        : 'otro';

    const ceilingHeightCm = isFiniteNumber(entry.ceilingHeightCm)
      ? Math.min(800, Math.max(150, entry.ceilingHeightCm))
      : 260;

    const wallThicknessCm = isFiniteNumber(entry.wallThicknessCm)
      ? Math.min(100, Math.max(4, entry.wallThicknessCm))
      : 12;

    const falseCeilingHeightCm = isFiniteNumber(entry.falseCeilingHeightCm)
      ? Math.min(ceilingHeightCm, Math.max(150, entry.falseCeilingHeightCm))
      : undefined;

    normalizedRooms.push({
      id:
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.trim()
          : `room-norm-${idx + 1}`,
      name:
        typeof entry.name === 'string' && entry.name.trim()
          ? entry.name.trim()
          : `Estancia ${idx + 1}`,
      floorId,
      roomType,
      polygon: entry.polygon.map((pt) => ({ x: pt.x, y: pt.y })),
      ceilingHeightCm,
      wallThicknessCm,
      ...(typeof entry.hasFalseCeiling === 'boolean'
        ? { hasFalseCeiling: entry.hasFalseCeiling }
        : {}),
      ...(falseCeilingHeightCm !== undefined ? { falseCeilingHeightCm } : {}),
      color:
        typeof entry.color === 'string' && entry.color.trim()
          ? entry.color
          : '#e2e8f0',
    });
  });

  const rawOpenings = Array.isArray(src.openings) ? src.openings : [];
  const normalizedOpenings: Opening2D[] = [];
  rawOpenings.forEach((entry, idx) => {
    if (!isPlainObject(entry)) return;
    if (!isFiniteNumber(entry.x) || !isFiniteNumber(entry.y)) return;
    const floorId =
      typeof entry.floorId === 'string' && validFloorIds.has(entry.floorId)
        ? entry.floorId
        : activeFloorId;

    normalizedOpenings.push({
      ...(entry as unknown as Opening2D),
      id:
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.trim()
          : `op-norm-${idx + 1}`,
      floorId,
      widthCm: isFiniteNumber(entry.widthCm) ? entry.widthCm : 82,
      heightCm: isFiniteNumber(entry.heightCm) ? entry.heightCm : 203,
      x: entry.x,
      y: entry.y,
    });
  });

  const rawMep = Array.isArray(src.mepElements) ? src.mepElements : [];
  const normalizedMep: MepElement2D[] = [];
  rawMep.forEach((entry, idx) => {
    if (!isPlainObject(entry)) return;
    if (!isFiniteNumber(entry.x) || !isFiniteNumber(entry.y)) return;
    const floorId =
      typeof entry.floorId === 'string' && validFloorIds.has(entry.floorId)
        ? entry.floorId
        : activeFloorId;

    normalizedMep.push({
      ...(entry as unknown as MepElement2D),
      id:
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.trim()
          : `mep-norm-${idx + 1}`,
      floorId,
      heightFromFloorCm: isFiniteNumber(entry.heightFromFloorCm)
        ? entry.heightFromFloorCm
        : 30,
      x: entry.x,
      y: entry.y,
    });
  });

  const rawSnapshots = Array.isArray(src.snapshots) ? src.snapshots : [];
  const normalizedSnapshots = rawSnapshots.filter(
    (s): s is FloorplanSnapshot =>
      isPlainObject(s) &&
      typeof s.id === 'string' &&
      typeof s.dataUrl === 'string'
  );

  const rawContingency = isFiniteNumber(src.contingencyPercent)
    ? src.contingencyPercent
    : isFiniteNumber(src.contingencyPct)
      ? src.contingencyPct
      : 12;

  return {
    schemaVersion: 1,
    id:
      typeof src.id === 'string' && src.id.trim()
        ? src.id.trim()
        : `fp-norm-${Date.now().toString(36)}`,
    name:
      typeof src.name === 'string' && src.name.trim()
        ? src.name.trim()
        : fallbackName,
    updatedAt:
      typeof src.updatedAt === 'string' && src.updatedAt.trim()
        ? src.updatedAt
        : new Date().toISOString(),
    activeFloorId,
    contingencyPercent: Math.min(50, Math.max(0, rawContingency)),
    floors: normalizedFloors,
    rooms: normalizedRooms,
    openings: normalizedOpenings,
    mepElements: normalizedMep,
    underlays: isPlainObject(src.underlays)
      ? (src.underlays as FloorplanProject['underlays'])
      : {},
    snapshots: normalizedSnapshots,
  };
}
