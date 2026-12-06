import Decimal from 'decimal.js';
import type {
  DoorSwing,
  FloorLevel,
  FloorplanProject,
  MepElement2D,
  Opening2D,
  Point2D,
  Room2D,
  RoomType,
} from '../types/floorplan';
import {
  calculatePolygonAreaM2,
  calculateSignedPolygonAreaCm2,
  clampOpeningDistanceCm,
  createLShapePolygon,
  createRectanglePolygon,
  distanceBetween,
  findClosestWallProjection,
  getPolygonBounds,
  getWallSegments,
  isPointInPolygon,
  projectOnWall,
  roundCm,
} from './geometry';
import { ROOM_TYPE_PRESETS } from './mep-catalog';

export interface LidarImportStats {
  roomsCount: number;
  doorsCount: number;
  windowsCount: number;
  passagesCount: number;
  ceilingHeightCm: number;
  reconstructedFromWallGraph: boolean;
}

export interface LidarImportSuccess {
  ok: true;
  format: 'roomplan' | 'openplan3d';
  rooms: Room2D[];
  openings: Opening2D[];
  summary: string;
  stats?: LidarImportStats;
  reviewHint?: string;
}

export interface LidarImportError {
  ok: false;
  error: string;
  hint: string;
}

export type LidarImportResult = LidarImportSuccess | LidarImportError;

interface RawSurface {
  identifier?: string;
  parentIdentifier?: string;
  category?: unknown;
  name?: string;
  type?: string;
  transform?: number[] | number[][];
  dimensions?: number[] | { x?: number; y?: number; z?: number; width?: number; height?: number; length?: number };
  curve?: unknown;
  story?: number;
  opensInward?: boolean;
  hingeLeft?: boolean;
  sillHeight?: number;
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
  identifier?: string;
  start: Point2D;
  end: Point2D;
  heightCm: number;
  thicknessCm: number;
  angleRad: number;
}

interface ParsedObject2D {
  categoryRaw: string;
  xCm: number;
  yCm: number;
}

function pointToSegmentInfo(
  p: Point2D,
  a: Point2D,
  b: Point2D
): { distCm: number; t: number; proj: Point2D } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { distCm: distanceBetween(p, a), t: 0, proj: { ...a } };
  }
  const tRaw = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  const t = Math.max(0, Math.min(1, tRaw));
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return { distCm: Math.hypot(p.x - proj.x, p.y - proj.y), t, proj };
}

function lineIntersection2D(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): { point: Point2D; ta: number; tb: number; sinAngle: number } | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const lenA = Math.hypot(dax, day);
  const lenB = Math.hypot(dbx, dby);
  if (lenA < 1e-3 || lenB < 1e-3) return null;

  const denom = dax * dby - day * dbx;
  const sinAngle = Math.abs(denom) / (lenA * lenB);
  if (sinAngle < 0.25) return null;

  const dx = b1.x - a1.x;
  const dy = b1.y - a1.y;
  const ta = (dx * dby - dy * dbx) / denom;
  const tb = (dx * day - dy * dax) / denom;
  return {
    point: { x: a1.x + ta * dax, y: a1.y + ta * day },
    ta,
    tb,
    sinAngle,
  };
}

function extractWallSegmentsFromRaw(
  wallsRaw: RawSurface[],
  fallbackHeightCm = 260,
  fallbackThicknessCm = 12
): { segments: WallSegmentRaw[]; wallById: Map<string, WallSegmentRaw> } {
  const segments: WallSegmentRaw[] = [];
  const wallById = new Map<string, WallSegmentRaw>();

  for (const wall of wallsRaw) {
    const t = parseTransform4x4(wall.transform);
    if (!t) continue;
    const dims = parseDimensionsCm(wall.dimensions);
    if (dims.widthCm < 10) continue;
    const halfW = dims.widthCm / 2;
    const start = {
      x: roundCm(t.xCm - t.dirX * halfW),
      y: roundCm(t.yCm - t.dirY * halfW),
    };
    const end = {
      x: roundCm(t.xCm + t.dirX * halfW),
      y: roundCm(t.yCm + t.dirY * halfW),
    };
    const seg: WallSegmentRaw = {
      identifier: typeof wall.identifier === 'string' ? wall.identifier : undefined,
      start,
      end,
      heightCm: Math.max(180, Math.min(600, dims.heightCm || fallbackHeightCm)),
      thicknessCm: Math.max(5, Math.min(45, dims.depthCm || fallbackThicknessCm)),
      angleRad: Math.atan2(end.y - start.y, end.x - start.x),
    };
    segments.push(seg);
    if (seg.identifier) {
      wallById.set(seg.identifier, seg);
    }
  }

  return { segments, wallById };
}

function simplifyFacePolygon(
  cycleVerts: Point2D[],
  vertexDegrees: number[],
  cycleIndices: number[]
): Point2D[] {
  if (cycleVerts.length < 3) return cycleVerts;
  const result: Point2D[] = [];
  const n = cycleVerts.length;

  for (let i = 0; i < n; i += 1) {
    const prev = cycleVerts[(i - 1 + n) % n];
    const curr = cycleVerts[i];
    const next = cycleVerts[(i + 1) % n];
    const deg = vertexDegrees[cycleIndices[i]] ?? 2;

    if (distanceBetween(prev, curr) < 6) {
      continue;
    }

    // Conservar intersecciones estructurales (T-junctions) y simplificar solo quiebros < 3° en grado 2
    if (deg === 2) {
      const v1x = curr.x - prev.x;
      const v1y = curr.y - prev.y;
      const v2x = next.x - curr.x;
      const v2y = next.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 > 1 && l2 > 1) {
        const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
        if (dot > 0.9986) {
          continue;
        }
      }
    }

    result.push({ x: roundCm(curr.x), y: roundCm(curr.y) });
  }

  return result;
}

/**
 * Reconstruye estancias individuales cerradas a partir de segmentos sueltos de pared (OpenPlan3D v2 / RoomPlan)
 * mediante cierre de esquinas, clustering de vértices, división en T/X y extracción de caras mínimas del grafo planar.
 */
function reconstructPolygonsFromWallGraph(wallSegments: WallSegmentRaw[]): Point2D[][] {
  if (wallSegments.length < 3) return [];

  // 1. Copia de trabajo y ajuste de esquinas casi coincidentes hacia su intersección exacta (tol 20 cm)
  const working = wallSegments.map((s) => ({
    start: { ...s.start },
    end: { ...s.end },
  }));

  const snapCornerDistCm = 20;
  for (let i = 0; i < working.length; i += 1) {
    for (let j = i + 1; j < working.length; j += 1) {
      const a = working[i];
      const b = working[j];
      const inter = lineIntersection2D(a.start, a.end, b.start, b.end);
      if (!inter) continue;

      const daStart = distanceBetween(a.start, inter.point);
      const daEnd = distanceBetween(a.end, inter.point);
      const dbStart = distanceBetween(b.start, inter.point);
      const dbEnd = distanceBetween(b.end, inter.point);
      const distToSegA = pointToSegmentInfo(inter.point, a.start, a.end).distCm;
      const distToSegB = pointToSegmentInfo(inter.point, b.start, b.end).distCm;

      if (distToSegA <= snapCornerDistCm && distToSegB <= snapCornerDistCm) {
        if (daStart <= snapCornerDistCm && daStart <= daEnd) {
          a.start = { x: roundCm(inter.point.x), y: roundCm(inter.point.y) };
        } else if (daEnd <= snapCornerDistCm) {
          a.end = { x: roundCm(inter.point.x), y: roundCm(inter.point.y) };
        }
        if (dbStart <= snapCornerDistCm && dbStart <= dbEnd) {
          b.start = { x: roundCm(inter.point.x), y: roundCm(inter.point.y) };
        } else if (dbEnd <= snapCornerDistCm) {
          b.end = { x: roundCm(inter.point.x), y: roundCm(inter.point.y) };
        }
      }
    }
  }

  // 2. Clustering de vértices cercanos (tol 18 cm) con Union-Find
  const rawEndpoints: Point2D[] = [];
  for (const seg of working) {
    rawEndpoints.push(seg.start, seg.end);
  }

  const parent = rawEndpoints.map((_, idx) => idx);
  const findRoot = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let curr = x;
    while (parent[curr] !== r) {
      const next = parent[curr];
      parent[curr] = r;
      curr = next;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = findRoot(a);
    const rb = findRoot(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const vertexClusterTolCm = 18;
  for (let i = 0; i < rawEndpoints.length; i += 1) {
    for (let j = i + 1; j < rawEndpoints.length; j += 1) {
      if (distanceBetween(rawEndpoints[i], rawEndpoints[j]) <= vertexClusterTolCm) {
        union(i, j);
      }
    }
  }

  const clusterGroups = new Map<number, number[]>();
  for (let i = 0; i < rawEndpoints.length; i += 1) {
    const root = findRoot(i);
    const group = clusterGroups.get(root);
    if (group) group.push(i);
    else clusterGroups.set(root, [i]);
  }

  const vertices: Point2D[] = [];
  const rawToVertexId = new Array<number>(rawEndpoints.length);
  for (const members of clusterGroups.values()) {
    let sumX = 0;
    let sumY = 0;
    for (const m of members) {
      sumX += rawEndpoints[m].x;
      sumY += rawEndpoints[m].y;
    }
    const vId = vertices.length;
    vertices.push({
      x: roundCm(sumX / members.length),
      y: roundCm(sumY / members.length),
    });
    for (const m of members) {
      rawToVertexId[m] = vId;
    }
  }

  interface GraphEdge {
    u: number;
    v: number;
  }

  let edges: GraphEdge[] = [];
  for (let i = 0; i < working.length; i += 1) {
    const u = rawToVertexId[i * 2];
    const v = rawToVertexId[i * 2 + 1];
    if (u !== v && distanceBetween(vertices[u], vertices[v]) >= 8) {
      edges.push({ u, v });
    }
  }

  // 3. División en intersecciones en T (< 18 cm del cuerpo de otro segmento)
  const splitParamsByEdge = new Map<number, Array<{ t: number; vId: number }>>();
  const tSplitTolCm = 18;

  for (let eIdx = 0; eIdx < edges.length; eIdx += 1) {
    const edge = edges[eIdx];
    const a = vertices[edge.u];
    const b = vertices[edge.v];
    for (let vId = 0; vId < vertices.length; vId += 1) {
      if (vId === edge.u || vId === edge.v) continue;
      const p = vertices[vId];
      const info = pointToSegmentInfo(p, a, b);
      if (
        info.distCm <= tSplitTolCm &&
        info.t > 0.02 &&
        info.t < 0.98 &&
        distanceBetween(p, a) > 12 &&
        distanceBetween(p, b) > 12
      ) {
        const list = splitParamsByEdge.get(eIdx);
        if (list) list.push({ t: info.t, vId });
        else splitParamsByEdge.set(eIdx, [{ t: info.t, vId }]);
      }
    }
  }

  if (splitParamsByEdge.size > 0) {
    const nextEdges: GraphEdge[] = [];
    for (let eIdx = 0; eIdx < edges.length; eIdx += 1) {
      const edge = edges[eIdx];
      const splits = splitParamsByEdge.get(eIdx);
      if (!splits || splits.length === 0) {
        nextEdges.push(edge);
        continue;
      }
      splits.sort((s1, s2) => s1.t - s2.t);
      const chain = [edge.u, ...splits.map((s) => s.vId), edge.v];
      for (let k = 0; k < chain.length - 1; k += 1) {
        if (chain[k] !== chain[k + 1]) {
          nextEdges.push({ u: chain[k], v: chain[k + 1] });
        }
      }
    }
    edges = nextEdges;
  }

  // 4. División en cruces propios en X entre pares de aristas sin vértice común
  const crossSplits = new Map<number, Array<{ t: number; vId: number }>>();
  const getOrCreateVertex = (pt: Point2D, snapRadiusCm = 10): number => {
    for (let i = 0; i < vertices.length; i += 1) {
      if (distanceBetween(vertices[i], pt) <= snapRadiusCm) {
        return i;
      }
    }
    const id = vertices.length;
    vertices.push({ x: roundCm(pt.x), y: roundCm(pt.y) });
    return id;
  };

  for (let i = 0; i < edges.length; i += 1) {
    for (let j = i + 1; j < edges.length; j += 1) {
      const e1 = edges[i];
      const e2 = edges[j];
      if (e1.u === e2.u || e1.u === e2.v || e1.v === e2.u || e1.v === e2.v) continue;
      const inter = lineIntersection2D(
        vertices[e1.u],
        vertices[e1.v],
        vertices[e2.u],
        vertices[e2.v]
      );
      if (!inter) continue;
      if (inter.ta > 0.03 && inter.ta < 0.97 && inter.tb > 0.03 && inter.tb < 0.97) {
        const vId = getOrCreateVertex(inter.point, 10);
        const l1 = crossSplits.get(i) ?? [];
        l1.push({ t: inter.ta, vId });
        crossSplits.set(i, l1);
        const l2 = crossSplits.get(j) ?? [];
        l2.push({ t: inter.tb, vId });
        crossSplits.set(j, l2);
      }
    }
  }

  if (crossSplits.size > 0) {
    const nextEdges: GraphEdge[] = [];
    for (let eIdx = 0; eIdx < edges.length; eIdx += 1) {
      const edge = edges[eIdx];
      const splits = crossSplits.get(eIdx);
      if (!splits || splits.length === 0) {
        nextEdges.push(edge);
        continue;
      }
      splits.sort((s1, s2) => s1.t - s2.t);
      const chain = [edge.u, ...splits.map((s) => s.vId), edge.v];
      for (let k = 0; k < chain.length - 1; k += 1) {
        if (chain[k] !== chain[k + 1]) {
          nextEdges.push({ u: chain[k], v: chain[k + 1] });
        }
      }
    }
    edges = nextEdges;
  }

  // 5. Deduplicación de aristas y poda iterativa de vértices grado <= 1 (tabiques sueltos)
  const dedupedMap = new Map<string, GraphEdge>();
  for (const e of edges) {
    if (e.u === e.v) continue;
    const minV = Math.min(e.u, e.v);
    const maxV = Math.max(e.u, e.v);
    const key = `${minV}-${maxV}`;
    if (!dedupedMap.has(key)) {
      dedupedMap.set(key, { u: minV, v: maxV });
    }
  }
  let cleanEdges = Array.from(dedupedMap.values());

  let changed = true;
  while (changed) {
    changed = false;
    const deg = new Array<number>(vertices.length).fill(0);
    for (const e of cleanEdges) {
      deg[e.u] += 1;
      deg[e.v] += 1;
    }
    const filtered = cleanEdges.filter((e) => deg[e.u] >= 2 && deg[e.v] >= 2);
    if (filtered.length !== cleanEdges.length) {
      cleanEdges = filtered;
      changed = true;
    }
  }

  if (cleanEdges.length < 3) return [];

  const finalDegrees = new Array<number>(vertices.length).fill(0);
  for (const e of cleanEdges) {
    finalDegrees[e.u] += 1;
    finalDegrees[e.v] += 1;
  }

  // 6. Extracción de caras mínimas interiores por ordenación angular de semi-aristas
  interface HalfEdge {
    id: number;
    from: number;
    to: number;
    twin: number;
    angle: number;
  }

  const halfEdges: HalfEdge[] = [];
  const outgoing = new Map<number, number[]>();

  for (const e of cleanEdges) {
    const idFwd = halfEdges.length;
    const idRev = idFwd + 1;
    const pu = vertices[e.u];
    const pv = vertices[e.v];

    halfEdges.push({
      id: idFwd,
      from: e.u,
      to: e.v,
      twin: idRev,
      angle: Math.atan2(pv.y - pu.y, pv.x - pu.x),
    });
    halfEdges.push({
      id: idRev,
      from: e.v,
      to: e.u,
      twin: idFwd,
      angle: Math.atan2(pu.y - pv.y, pu.x - pv.x),
    });

    const outU = outgoing.get(e.u) ?? [];
    outU.push(idFwd);
    outgoing.set(e.u, outU);

    const outV = outgoing.get(e.v) ?? [];
    outV.push(idRev);
    outgoing.set(e.v, outV);
  }

  const nextPosInOutgoing = new Map<number, number>();
  for (const [, edgeIds] of outgoing.entries()) {
    edgeIds.sort((a, b) => halfEdges[a].angle - halfEdges[b].angle);
    for (let idx = 0; idx < edgeIds.length; idx += 1) {
      nextPosInOutgoing.set(edgeIds[idx], idx);
    }
  }

  const visited = new Array<boolean>(halfEdges.length).fill(false);
  const candidateFaces: Point2D[][] = [];
  const seenFaceSignatures = new Set<string>();

  for (let startId = 0; startId < halfEdges.length; startId += 1) {
    if (visited[startId]) continue;

    const cycleHeIds: number[] = [];
    const cycleVertIndices: number[] = [];
    let currId = startId;
    let validCycle = true;
    const guardLimit = halfEdges.length + 2;

    while (!visited[currId] && cycleHeIds.length < guardLimit) {
      visited[currId] = true;
      const he = halfEdges[currId];
      cycleHeIds.push(currId);
      cycleVertIndices.push(he.from);

      const outsAtTo = outgoing.get(he.to);
      const twinPos = nextPosInOutgoing.get(he.twin);
      if (!outsAtTo || outsAtTo.length === 0 || twinPos === undefined) {
        validCycle = false;
        break;
      }
      // Siguiente semi-arista hacia el interior horario en coordenadas SVG (+X der, +Y abajo)
      const nextIdx = (twinPos - 1 + outsAtTo.length) % outsAtTo.length;
      currId = outsAtTo[nextIdx];
      if (currId === startId) break;
    }

    if (!validCycle || currId !== startId || cycleVertIndices.length < 3) continue;

    const rawPoly = cycleVertIndices.map((vIdx) => vertices[vIdx]);
    const signedAreaCm2 = calculateSignedPolygonAreaCm2(rawPoly);
    // Descartar cara exterior infinita (signedArea < 0 en SVG) y micro-caras < 0,5 m² (5000 cm²)
    if (signedAreaCm2 <= 0) continue;

    const areaM2 = new Decimal(signedAreaCm2).div(10000);
    if (areaM2.lt(0.5)) continue;

    const simplified = simplifyFacePolygon(rawPoly, finalDegrees, cycleVertIndices);
    if (simplified.length < 3) continue;
    if (calculatePolygonAreaM2(simplified) < 0.5) continue;

    const bounds = getPolygonBounds(simplified);
    const sig = `${Math.round(bounds.minX / 10)}:${Math.round(bounds.minY / 10)}:${Math.round(areaM2.toNumber() * 10)}`;
    if (seenFaceSignatures.has(sig)) continue;
    seenFaceSignatures.add(sig);

    candidateFaces.push(simplified);
  }

  return candidateFaces;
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

function normalizeCategoryText(rawCategory: unknown, fallbackName?: string): string {
  const catPart =
    typeof rawCategory === 'string'
      ? rawCategory
      : rawCategory && typeof rawCategory === 'object'
        ? Object.keys(rawCategory as Record<string, unknown>).join(' ')
        : '';
  return `${catPart} ${fallbackName ?? ''}`.trim().toLowerCase();
}

function mapCategoryToRoomType(category: unknown, fallbackName?: string): RoomType {
  const raw = normalizeCategoryText(category, fallbackName);
  if (raw.includes('kitchen') || raw.includes('cocina')) return 'cocina';
  if (raw.includes('bath') || raw.includes('toilet') || raw.includes('bano') || raw.includes('baño')) return 'bano';
  if (raw.includes('bed') || raw.includes('dormitorio')) return 'dormitorio';
  if (raw.includes('living') || raw.includes('salon') || raw.includes('salón')) return 'salon';
  if (raw.includes('hall') || raw.includes('corridor') || raw.includes('pasillo')) return 'pasillo';
  if (raw.includes('office') || raw.includes('local')) return 'local';
  return 'otro';
}

function resolveDoorSwingFromRaw(rawDoor: RawSurface): DoorSwing {
  if (typeof rawDoor.opensInward === 'boolean' || typeof rawDoor.hingeLeft === 'boolean') {
    const inward = rawDoor.opensInward !== false;
    const left = rawDoor.hingeLeft !== false;
    if (inward && left) return 'inward-left';
    if (inward && !left) return 'inward-right';
    if (!inward && left) return 'outward-left';
    return 'outward-right';
  }
  return 'inward-left';
}

function parseScannedObjects(rawObjects: unknown): ParsedObject2D[] {
  if (!Array.isArray(rawObjects)) return [];
  const parsed: ParsedObject2D[] = [];
  for (const item of rawObjects) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as RawSurface;
    const t = parseTransform4x4(obj.transform);
    if (!t) continue;
    const categoryRaw = normalizeCategoryText(obj.category ?? obj.type, obj.name);
    if (!categoryRaw) continue;
    parsed.push({ categoryRaw, xCm: t.xCm, yCm: t.yCm });
  }
  return parsed;
}

const ROOM_BASE_LABELS: Record<RoomType, string> = {
  bano: 'Baño',
  dormitorio: 'Dormitorio',
  salon: 'Salón-Comedor',
  cocina: 'Cocina',
  pasillo: 'Pasillo',
  local: 'Local / Despacho',
  nave: 'Nave',
  cuadro: 'Cuarto Cuadro',
  otro: 'Estancia',
};

function classifyPolygonRoomType(
  polygon: Point2D[],
  objectsInside: ParsedObject2D[],
  fallbackRootCategory?: unknown,
  totalRoomsCount = 1
): RoomType {
  const cats = objectsInside.map((o) => o.categoryRaw);
  const has = (kw: string) => cats.some((c) => c.includes(kw));
  const areaM2 = calculatePolygonAreaM2(polygon);

  if (has('toilet') || has('bathtub') || has('shower')) {
    return 'bano';
  }
  if (
    has('stove') ||
    has('refrigerator') ||
    has('fridge') ||
    has('dishwasher') ||
    has('oven')
  ) {
    return 'cocina';
  }
  if (has('sink') && areaM2 <= 8) {
    return 'bano';
  }
  if (has('bed')) {
    return 'dormitorio';
  }
  if (has('sofa') || has('couch')) {
    return 'salon';
  }

  const bounds = getPolygonBounds(polygon);
  const minSideCm = Math.min(bounds.widthCm, bounds.heightCm);
  const maxSideCm = Math.max(bounds.widthCm, bounds.heightCm);
  if (minSideCm > 0 && minSideCm < 135 && maxSideCm / minSideCm >= 1.8) {
    return 'pasillo';
  }

  if (totalRoomsCount === 1 && fallbackRootCategory !== undefined) {
    return mapCategoryToRoomType(fallbackRootCategory);
  }

  return 'otro';
}

function anchorOpeningsToRooms(
  rawObj: Record<string, unknown>,
  rooms: Room2D[],
  wallById: Map<string, WallSegmentRaw>,
  floorId: string
): { openings: Opening2D[]; doorsCount: number; windowsCount: number; passagesCount: number } {
  const rawDoors = Array.isArray(rawObj.doors) ? (rawObj.doors as RawSurface[]) : [];
  const rawWindows = Array.isArray(rawObj.windows) ? (rawObj.windows as RawSurface[]) : [];
  const rawPassages = Array.isArray(rawObj.openings) ? (rawObj.openings as RawSurface[]) : [];

  const openings: Opening2D[] = [];
  const seenSourceIds = new Set<string>();
  let doorsCount = 0;
  let windowsCount = 0;
  let passagesCount = 0;

  const projectOpeningBest = (
    center: Point2D,
    parentWallId: string | undefined,
    widthCm: number
  ): {
    roomId: string;
    wallIndex: number;
    distanceFromCornerCm: number;
    x: number;
    y: number;
  } | null => {
    type AnchorCand = {
      roomId: string;
      wallIndex: number;
      distanceFromCornerCm: number;
      distToWallCm: number;
      x: number;
      y: number;
    };
    const parentWall = parentWallId ? wallById.get(parentWallId) : undefined;
    let bestParallel: AnchorCand | null = null;
    let bestAny: AnchorCand | null = null;

    for (const room of rooms) {
      const segs = getWallSegments(room.polygon);
      for (const seg of segs) {
        const info = pointToSegmentInfo(center, seg.start, seg.end);
        const rawDist = roundCm(info.t * seg.lengthCm);
        const clampedDist = clampOpeningDistanceCm(rawDist, seg.lengthCm, widthCm);
        const proj = projectOnWall(room.polygon, seg.wallIndex, clampedDist, 0);

        const cand = {
          roomId: room.id,
          wallIndex: seg.wallIndex,
          distanceFromCornerCm: proj.clampedDistanceCm,
          distToWallCm: info.distCm,
          x: proj.x,
          y: proj.y,
        };

        if (parentWall) {
          const cosDiff = Math.abs(Math.cos(seg.angleRad - parentWall.angleRad));
          if (
            cosDiff >= 0.85 &&
            info.distCm <= 45 &&
            (!bestParallel || cand.distToWallCm < bestParallel.distToWallCm)
          ) {
            bestParallel = cand;
          }
        }

        if (!bestAny || cand.distToWallCm < bestAny.distToWallCm) {
          bestAny = cand;
        }
      }
    }

    const chosen = bestParallel ?? bestAny;
    return chosen
      ? {
          roomId: chosen.roomId,
          wallIndex: chosen.wallIndex,
          distanceFromCornerCm: chosen.distanceFromCornerCm,
          x: chosen.x,
          y: chosen.y,
        }
      : null;
  };

  for (const door of rawDoors) {
    if (door.identifier) {
      if (seenSourceIds.has(`door:${door.identifier}`)) continue;
      seenSourceIds.add(`door:${door.identifier}`);
    }
    const t = parseTransform4x4(door.transform);
    if (!t) continue;
    const dims = parseDimensionsCm(door.dimensions);
    const widthCm = Math.max(60, Math.min(240, dims.widthCm || 82));
    const anchored = projectOpeningBest({ x: t.xCm, y: t.yCm }, door.parentIdentifier, widthCm);
    doorsCount += 1;
    openings.push({
      id: makeId('op'),
      floorId,
      roomId: anchored?.roomId,
      kind: 'door',
      wallIndex: anchored?.wallIndex,
      distanceFromCornerCm: anchored?.distanceFromCornerCm,
      x: anchored ? anchored.x : t.xCm,
      y: anchored ? anchored.y : t.yCm,
      widthCm,
      depthCm: 12,
      heightCm: Math.max(180, Math.min(260, dims.heightCm || 203)),
      sillHeightCm: 0,
      doorSwing: resolveDoorSwingFromRaw(door),
      label: 'Puerta LiDAR',
    });
  }

  for (const win of rawWindows) {
    if (win.identifier) {
      if (seenSourceIds.has(`win:${win.identifier}`)) continue;
      seenSourceIds.add(`win:${win.identifier}`);
    }
    const t = parseTransform4x4(win.transform);
    if (!t) continue;
    const dims = parseDimensionsCm(win.dimensions);
    const widthCm = Math.max(40, Math.min(400, dims.widthCm || 120));
    const heightCm = Math.max(40, Math.min(240, dims.heightCm || 120));
    const anchored = projectOpeningBest({ x: t.xCm, y: t.yCm }, win.parentIdentifier, widthCm);
    const explicitSillCm =
      typeof win.sillHeight === 'number' && Number.isFinite(win.sillHeight)
        ? Math.max(0, roundCm(win.sillHeight * 100))
        : null;
    const sillGuess = Math.max(0, roundCm(t.elevCm - heightCm / 2));
    const sillHeightCm =
      explicitSillCm !== null ? explicitSillCm : sillGuess <= 200 ? sillGuess : 95;

    windowsCount += 1;
    openings.push({
      id: makeId('op'),
      floorId,
      roomId: anchored?.roomId,
      kind: 'window',
      wallIndex: anchored?.wallIndex,
      distanceFromCornerCm: anchored?.distanceFromCornerCm,
      x: anchored ? anchored.x : t.xCm,
      y: anchored ? anchored.y : t.yCm,
      widthCm,
      depthCm: 15,
      heightCm,
      sillHeightCm,
      label: 'Ventana LiDAR',
    });
  }

  for (const pass of rawPassages) {
    if (pass.identifier) {
      if (seenSourceIds.has(`pass:${pass.identifier}`)) continue;
      seenSourceIds.add(`pass:${pass.identifier}`);
    }
    const t = parseTransform4x4(pass.transform);
    if (!t) continue;
    const dims = parseDimensionsCm(pass.dimensions);
    const widthCm = Math.max(60, Math.min(300, dims.widthCm || 90));
    const anchored = projectOpeningBest({ x: t.xCm, y: t.yCm }, pass.parentIdentifier, widthCm);
    passagesCount += 1;
    openings.push({
      id: makeId('op'),
      floorId,
      roomId: anchored?.roomId,
      kind: 'passage',
      wallIndex: anchored?.wallIndex,
      distanceFromCornerCm: anchored?.distanceFromCornerCm,
      x: anchored ? anchored.x : t.xCm,
      y: anchored ? anchored.y : t.yCm,
      widthCm,
      depthCm: 12,
      heightCm: Math.max(180, Math.min(260, dims.heightCm || 210)),
      sillHeightCm: 0,
      label: 'Paso LiDAR',
    });
  }

  return { openings, doorsCount, windowsCount, passagesCount };
}

function convertCapturedRoom(
  rawRoom: Record<string, unknown>,
  floorId: string,
  roomIndex: number
): { room: Room2D; openings: Opening2D[] } | null {
  const wallsRaw = Array.isArray(rawRoom.walls) ? (rawRoom.walls as RawSurface[]) : [];
  if (wallsRaw.length === 0) return null;

  const { segments: wallSegments } = extractWallSegmentsFromRaw(wallsRaw, 260, 12);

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
  const rawPassages = Array.isArray(rawRoom.openings) ? (rawRoom.openings as RawSurface[]) : [];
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
      doorSwing: resolveDoorSwingFromRaw(door),
      label: 'Puerta LiDAR',
    });
  }

  for (const win of rawWindows) {
    const t = parseTransform4x4(win.transform);
    if (!t) continue;
    const dims = parseDimensionsCm(win.dimensions);
    const proj = findClosestWallProjection({ x: t.xCm, y: t.yCm }, polygon);
    const heightCm = Math.max(40, Math.min(240, dims.heightCm || 120));
    const explicitSillCm =
      typeof win.sillHeight === 'number' && Number.isFinite(win.sillHeight)
        ? Math.max(0, roundCm(win.sillHeight * 100))
        : null;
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
      sillHeightCm: explicitSillCm !== null ? explicitSillCm : sillGuess <= 200 ? sillGuess : 95,
      label: 'Ventana LiDAR',
    });
  }

  for (const pass of rawPassages) {
    const t = parseTransform4x4(pass.transform);
    if (!t) continue;
    const dims = parseDimensionsCm(pass.dimensions);
    const proj = findClosestWallProjection({ x: t.xCm, y: t.yCm }, polygon);
    openings.push({
      id: makeId('op'),
      floorId,
      roomId,
      kind: 'passage',
      wallIndex: proj?.wallIndex,
      distanceFromCornerCm: proj?.distanceFromCornerCm,
      x: proj ? proj.projectedPoint.x : t.xCm,
      y: proj ? proj.projectedPoint.y : t.yCm,
      widthCm: Math.max(60, Math.min(300, dims.widthCm || 90)),
      depthCm: 12,
      heightCm: Math.max(180, Math.min(260, dims.heightCm || 210)),
      sillHeightCm: 0,
      label: 'Paso LiDAR',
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
    const rawWallsRoot = hasRootWalls ? (obj.walls as RawSurface[]) : [];
    const hasEmptySectionsAndFloors =
      hasRootWalls &&
      (!Array.isArray(obj.sections) || obj.sections.length === 0) &&
      (!Array.isArray(obj.floors) || obj.floors.length === 0);

    const isOpenPlanV2Signals = Boolean(
      obj.defaults ||
        Array.isArray(obj.floors) ||
        Array.isArray(obj.sections) ||
        Array.isArray(obj.openings) ||
        (Array.isArray(obj.doors) &&
          (obj.doors as RawSurface[]).some(
            (d) => typeof d.opensInward === 'boolean' || typeof d.hingeLeft === 'boolean'
          )) ||
        (Array.isArray(obj.windows) &&
          (obj.windows as RawSurface[]).some((w) => typeof w.sillHeight === 'number'))
    );

    // Reconstrucción multi-estancia por grafo planar cuando walls[] trae segmentos independientes sin sections/floors
    if (hasEmptySectionsAndFloors && rawWallsRoot.length >= 4) {
      const defaults =
        obj.defaults && typeof obj.defaults === 'object'
          ? (obj.defaults as Record<string, unknown>)
          : {};
      const defaultCeilingCm =
        typeof defaults.ceilingHeight === 'number' &&
        Number.isFinite(defaults.ceilingHeight) &&
        defaults.ceilingHeight > 1.5
          ? roundCm(defaults.ceilingHeight * 100)
          : undefined;
      const defaultThicknessCm =
        typeof defaults.interiorWallThickness === 'number' &&
        Number.isFinite(defaults.interiorWallThickness) &&
        defaults.interiorWallThickness > 0.03
          ? roundCm(defaults.interiorWallThickness * 100)
          : undefined;

      const { segments, wallById } = extractWallSegmentsFromRaw(
        rawWallsRoot,
        defaultCeilingCm ?? 260,
        defaultThicknessCm ?? 12
      );
      const polygons = reconstructPolygonsFromWallGraph(segments);

      if (polygons.length > 0) {
        const avgWallHeightCm =
          defaultCeilingCm ??
          roundCm(segments.reduce((acc, w) => acc + w.heightCm, 0) / segments.length);
        const avgWallThicknessCm =
          defaultThicknessCm ??
          roundCm(segments.reduce((acc, w) => acc + w.thicknessCm, 0) / segments.length);

        const scannedObjects = parseScannedObjects(obj.objects);
        const objectsByRoomIdx = polygons.map(() => [] as ParsedObject2D[]);

        for (const scObj of scannedObjects) {
          let assignedIdx = polygons.findIndex((poly) =>
            isPointInPolygon({ x: scObj.xCm, y: scObj.yCm }, poly)
          );
          if (assignedIdx < 0) {
            let bestDist = 15;
            for (let idx = 0; idx < polygons.length; idx += 1) {
              const proj = findClosestWallProjection({ x: scObj.xCm, y: scObj.yCm }, polygons[idx]);
              if (proj && proj.distanceToWallCm <= bestDist) {
                bestDist = proj.distanceToWallCm;
                assignedIdx = idx;
              }
            }
          }
          if (assignedIdx >= 0) {
            objectsByRoomIdx[assignedIdx].push(scObj);
          }
        }

        const rawTypes = polygons.map((poly, idx) =>
          classifyPolygonRoomType(poly, objectsByRoomIdx[idx], obj.category, polygons.length)
        );
        const typeTotals = new Map<RoomType, number>();
        for (const rt of rawTypes) {
          typeTotals.set(rt, (typeTotals.get(rt) ?? 0) + 1);
        }
        const typeCounters = new Map<RoomType, number>();

        const reconstructedRooms: Room2D[] = polygons.map((polygon, idx) => {
          const roomType = rawTypes[idx];
          const countForType = typeTotals.get(roomType) ?? 1;
          const nextIdx = (typeCounters.get(roomType) ?? 0) + 1;
          typeCounters.set(roomType, nextIdx);
          const baseName = ROOM_BASE_LABELS[roomType];
          const name = countForType > 1 ? `${baseName} ${nextIdx}` : baseName;
          const preset = ROOM_TYPE_PRESETS[roomType];

          return {
            id: makeId('room'),
            name,
            floorId,
            roomType,
            polygon,
            ceilingHeightCm: avgWallHeightCm || 260,
            wallThicknessCm: avgWallThicknessCm || preset.defaultWallThicknessCm,
            color: preset.color,
          };
        });

        const anchored = anchorOpeningsToRooms(obj, reconstructedRooms, wallById, floorId);
        const normalized = normalizeImportedGeometry(reconstructedRooms, anchored.openings);
        const detectedFormat: 'roomplan' | 'openplan3d' = isOpenPlanV2Signals
          ? 'openplan3d'
          : 'roomplan';
        const ceilingMetersLabel = ((avgWallHeightCm || 260) / 100).toFixed(2).replace('.', ',');

        return {
          ok: true,
          format: detectedFormat,
          rooms: normalized.rooms,
          openings: normalized.openings,
          summary: `Reconstruidas ${normalized.rooms.length} estancia(s) cerrada(s), ${anchored.doorsCount} puerta(s) y ${anchored.windowsCount} ventana(s) (techo ${ceilingMetersLabel} m).`,
          stats: {
            roomsCount: normalized.rooms.length,
            doorsCount: anchored.doorsCount,
            windowsCount: anchored.windowsCount,
            passagesCount: anchored.passagesCount,
            ceilingHeightCm: avgWallHeightCm || 260,
            reconstructedFromWallGraph: true,
          },
          reviewHint:
            normalized.rooms.length > 1
              ? 'Revisa posibles pasos abiertos o arcos entre estancias que el escaneo LiDAR haya cerrado como tabique; puedes cambiar o añadir huecos desde "Hueco sin puerta".'
              : undefined,
        };
      }
    }

    // Respaldo clásico (RoomPlan CapturedStructure por rooms[] o escaneo parcial sin ciclos cerrados)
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
        error: 'Se detectó formato Apple RoomPlan / OpenPlan3D, pero no contenía paredes válidas con transform y dimensions.',
        hint: 'Cada elemento en "walls" debe incluir matriz "transform" (16 números) y "dimensions" ([ancho, alto, grosor] en metros).',
      };
    }

    const normalized = normalizeImportedGeometry(convertedRooms, convertedOpenings);
    const doorsCount = normalized.openings.filter((o) => o.kind === 'door').length;
    const windowsCount = normalized.openings.filter((o) => o.kind === 'window').length;
    const passagesCount = normalized.openings.filter((o) => o.kind === 'passage').length;

    return {
      ok: true,
      format: isOpenPlanV2Signals ? 'openplan3d' : 'roomplan',
      rooms: normalized.rooms,
      openings: normalized.openings,
      summary: `Importadas ${normalized.rooms.length} estancia(s) y ${normalized.openings.length} puerta(s)/ventana(s) desde Apple RoomPlan.`,
      stats: {
        roomsCount: normalized.rooms.length,
        doorsCount,
        windowsCount,
        passagesCount,
        ceilingHeightCm: normalized.rooms[0]?.ceilingHeightCm ?? 260,
        reconstructedFromWallGraph: false,
      },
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
