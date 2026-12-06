import type {
  Opening2D,
  Point2D,
  Room2D,
  RoomType,
} from '../types/floorplan';
import {
  distanceBetween,
  findClosestWallProjection,
  getWallSegments,
  roundCm,
  type WallProjection,
  type WallSegment,
} from './geometry';

export interface WallSegmentRef {
  room: Room2D;
  wallIndex: number;
  seg: WallSegment;
  ux: number;
  uy: number;
}

export interface SharedWallPair {
  roomA: Room2D;
  wallIndexA: number;
  segA: WallSegment;
  roomB: Room2D;
  wallIndexB: number;
  segB: WallSegment;
  overlapSpanA: [number, number];
  overlapSpanB: [number, number];
  perpendicularGapCm: number;
  /** Proyecta un punto situado sobre wallA de forma perpendicular hacia wallB. */
  projectAtoB: (tA: number) => { tB: number; pointB: Point2D };
  /** Proyecta un punto situado sobre wallB de forma perpendicular hacia wallA. */
  projectBtoA: (tB: number) => { tA: number; pointA: Point2D };
}

export interface WallGraphNode {
  id: string;
  point: Point2D;
  roomId: string;
  roomType: RoomType;
  wallIndex: number;
  tCm: number;
}

export interface WallCrossingOpening {
  openingId: string;
  kind: Opening2D['kind'];
  tCm: number;
  bottomCm: number;
  topCm: number;
}

export interface WallGraphEdge {
  id: string;
  fromId: string;
  toId: string;
  lengthCm: number;
  isPassThrough: boolean;
  roomId?: string;
  roomType?: RoomType;
  wallIndex?: number;
  tStart?: number;
  tEnd?: number;
  crossedOpenings: WallCrossingOpening[];
}

export interface WallGraph {
  rooms: Room2D[];
  walls: WallSegmentRef[];
  sharedWalls: SharedWallPair[];
  nodes: WallGraphNode[];
  nodesById: Map<string, WallGraphNode>;
  edges: WallGraphEdge[];
  adjacency: Map<string, WallGraphEdge[]>;
  wallNodes: Map<string, WallGraphNode[]>;
  wallEdges: Map<string, WallGraphEdge[]>;
}

export interface WallGraphPathOptions {
  fromRoomId?: string;
  toRoomId?: string;
  maxWallSnapCm?: number;
  avoidOpeningsBelowCm?: number;
  avoidRoomTypes?: RoomType[];
  allowProjectToWall?: boolean;
}

export interface WallGraphPathResult {
  points: Point2D[];
  totalWallCm: number;
  crossedOpeningTopCm?: number;
  usedPassThrough: boolean;
  fromWallPoint: Point2D;
  toWallPoint: Point2D;
}

function makeWallKey(roomId: string, wallIndex: number): string {
  return `${roomId}:${wallIndex}`;
}

function getOpeningSpanCm(op: Opening2D): { bottomCm: number; topCm: number } {
  const bottomCm = op.kind === 'window' ? (op.sillHeightCm ?? 95) : 0;
  return { bottomCm, topCm: bottomCm + op.heightCm };
}

function projectPointOnSegmentRef(
  pt: Point2D,
  ref: WallSegmentRef
): { tCm: number; projected: Point2D; perpDistCm: number } {
  const dx = pt.x - ref.seg.start.x;
  const dy = pt.y - ref.seg.start.y;
  const rawT = dx * ref.ux + dy * ref.uy;
  const clampedT = Math.max(0, Math.min(ref.seg.lengthCm, rawT));
  const projected: Point2D = {
    x: roundCm(ref.seg.start.x + ref.ux * clampedT),
    y: roundCm(ref.seg.start.y + ref.uy * clampedT),
  };
  return {
    tCm: roundCm(clampedT),
    projected,
    perpDistCm: distanceBetween(pt, projected),
  };
}

/**
 * Detecta pares de paredes paralelas entre estancias distintas (tabiques compartidos
 * o separados por espesor constructivo / LiDAR) con solapamiento longitudinal >= 10 cm.
 */
export function findSharedWalls(rooms: Room2D[]): SharedWallPair[] {
  const refs: WallSegmentRef[] = [];
  for (const room of rooms) {
    for (const seg of getWallSegments(room.polygon)) {
      if (seg.lengthCm < 5) continue;
      refs.push({
        room,
        wallIndex: seg.wallIndex,
        seg,
        ux: (seg.end.x - seg.start.x) / seg.lengthCm,
        uy: (seg.end.y - seg.start.y) / seg.lengthCm,
      });
    }
  }

  const pairs: SharedWallPair[] = [];
  for (let i = 0; i < refs.length; i += 1) {
    const a = refs[i];
    for (let j = i + 1; j < refs.length; j += 1) {
      const b = refs[j];
      if (a.room.id === b.room.id) continue;

      const dot = a.ux * b.ux + a.uy * b.uy;
      if (Math.abs(dot) < 0.96) continue;

      const maxGapCm =
        (a.room.wallThicknessCm || 12) + (b.room.wallThicknessCm || 12) + 20;

      // Distancia perpendicular de B.midPoint a la recta infinita de A
      const vx = b.seg.midPoint.x - a.seg.start.x;
      const vy = b.seg.midPoint.y - a.seg.start.y;
      const crossPerp = Math.abs(vx * a.uy - vy * a.ux);
      if (crossPerp > maxGapCm) continue;

      // Proyección de los extremos de B sobre el eje de A
      const tB0 =
        (b.seg.start.x - a.seg.start.x) * a.ux +
        (b.seg.start.y - a.seg.start.y) * a.uy;
      const tB1 =
        (b.seg.end.x - a.seg.start.x) * a.ux +
        (b.seg.end.y - a.seg.start.y) * a.uy;
      const minB = Math.min(tB0, tB1);
      const maxB = Math.max(tB0, tB1);

      const ovStartA = Math.max(0, minB);
      const ovEndA = Math.min(a.seg.lengthCm, maxB);
      if (ovEndA - ovStartA < 10) continue;

      const midA = (ovStartA + ovEndA) / 2;
      const pMidA: Point2D = {
        x: a.seg.start.x + a.ux * midA,
        y: a.seg.start.y + a.uy * midA,
      };
      const tMidB =
        (pMidA.x - b.seg.start.x) * b.ux + (pMidA.y - b.seg.start.y) * b.uy;
      const pMidB: Point2D = {
        x: b.seg.start.x + b.ux * tMidB,
        y: b.seg.start.y + b.uy * tMidB,
      };
      const actualGap = distanceBetween(pMidA, pMidB);
      if (actualGap > maxGapCm) continue;

      const projectAtoB = (tA: number) => {
        const clampedA = Math.max(ovStartA, Math.min(ovEndA, tA));
        const pA = {
          x: a.seg.start.x + a.ux * clampedA,
          y: a.seg.start.y + a.uy * clampedA,
        };
        const rawTB =
          (pA.x - b.seg.start.x) * b.ux + (pA.y - b.seg.start.y) * b.uy;
        const tB = roundCm(Math.max(0, Math.min(b.seg.lengthCm, rawTB)));
        return {
          tB,
          pointB: {
            x: roundCm(b.seg.start.x + b.ux * tB),
            y: roundCm(b.seg.start.y + b.uy * tB),
          },
        };
      };

      const projectBtoA = (tB: number) => {
        const clampedB = Math.max(0, Math.min(b.seg.lengthCm, tB));
        const pB = {
          x: b.seg.start.x + b.ux * clampedB,
          y: b.seg.start.y + b.uy * clampedB,
        };
        const rawTA =
          (pB.x - a.seg.start.x) * a.ux + (pB.y - a.seg.start.y) * a.uy;
        const tA = roundCm(Math.max(ovStartA, Math.min(ovEndA, rawTA)));
        return {
          tA,
          pointA: {
            x: roundCm(a.seg.start.x + a.ux * tA),
            y: roundCm(a.seg.start.y + a.uy * tA),
          },
        };
      };

      const bStart = projectAtoB(ovStartA).tB;
      const bEnd = projectAtoB(ovEndA).tB;

      pairs.push({
        roomA: a.room,
        wallIndexA: a.wallIndex,
        segA: a.seg,
        roomB: b.room,
        wallIndexB: b.wallIndex,
        segB: b.seg,
        overlapSpanA: [roundCm(ovStartA), roundCm(ovEndA)],
        overlapSpanB: [roundCm(Math.min(bStart, bEnd)), roundCm(Math.max(bStart, bEnd))],
        perpendicularGapCm: roundCm(actualGap),
        projectAtoB,
        projectBtoA,
      });
    }
  }

  return pairs;
}

/**
 * Construye el grafo de navegación sobre paredes de todas las estancias de la planta,
 * incluyendo uniones en T y enlaces pasamuros perpendiculares entre tabiques compartidos.
 */
export function buildWallGraph(
  rooms: Room2D[],
  openings: Opening2D[]
): WallGraph {
  const walls: WallSegmentRef[] = [];
  const wallRefByKey = new Map<string, WallSegmentRef>();

  for (const room of rooms) {
    for (const seg of getWallSegments(room.polygon)) {
      if (seg.lengthCm < 1) continue;
      const ref: WallSegmentRef = {
        room,
        wallIndex: seg.wallIndex,
        seg,
        ux: (seg.end.x - seg.start.x) / seg.lengthCm,
        uy: (seg.end.y - seg.start.y) / seg.lengthCm,
      };
      walls.push(ref);
      wallRefByKey.set(makeWallKey(room.id, seg.wallIndex), ref);
    }
  }

  const sharedWalls = findSharedWalls(rooms);

  // Acumulador de cortes tCm por pared
  const wallTValues = new Map<string, number[]>();
  const addWallT = (roomId: string, wallIndex: number, tCm: number) => {
    const key = makeWallKey(roomId, wallIndex);
    const ref = wallRefByKey.get(key);
    if (!ref) return;
    const clamped = roundCm(Math.max(0, Math.min(ref.seg.lengthCm, tCm)));
    const arr = wallTValues.get(key) ?? [0, roundCm(ref.seg.lengthCm)];
    arr.push(clamped);
    wallTValues.set(key, arr);
  };

  for (const ref of walls) {
    wallTValues.set(makeWallKey(ref.room.id, ref.wallIndex), [
      0,
      roundCm(ref.seg.lengthCm),
    ]);
  }

  // Enlaces pendientes (pares de coords sobre paredes concretas)
  const pendingPassThroughs: Array<{
    wallKeyA: string;
    tA: number;
    wallKeyB: string;
    tB: number;
  }> = [];

  for (const sw of sharedWalls) {
    const [sA, eA] = sw.overlapSpanA;
    const ovLen = eA - sA;
    const margin = ovLen >= 30 ? 12 : 0;
    const sampleTAs = Array.from(
      new Set([
        roundCm(sA),
        roundCm(sA + margin),
        roundCm((sA + eA) / 2),
        roundCm(eA - margin),
        roundCm(eA),
      ])
    );

    const wKeyA = makeWallKey(sw.roomA.id, sw.wallIndexA);
    const wKeyB = makeWallKey(sw.roomB.id, sw.wallIndexB);
    for (const tA of sampleTAs) {
      const { tB } = sw.projectAtoB(tA);
      addWallT(sw.roomA.id, sw.wallIndexA, tA);
      addWallT(sw.roomB.id, sw.wallIndexB, tB);
      pendingPassThroughs.push({
        wallKeyA: wKeyA,
        tA,
        wallKeyB: wKeyB,
        tB,
      });
    }
  }

  // Uniones en T: esquinas de una estancia próximas a pared de otra estancia
  for (const roomB of rooms) {
    const bWalls = getWallSegments(roomB.polygon);
    for (const segB of bWalls) {
      const cornerB = segB.start;
      for (const refA of walls) {
        if (refA.room.id === roomB.id) continue;
        const maxGap =
          (refA.room.wallThicknessCm || 12) +
          (roomB.wallThicknessCm || 12) +
          20;
        const proj = projectPointOnSegmentRef(cornerB, refA);
        if (proj.perpDistCm <= maxGap) {
          addWallT(refA.room.id, refA.wallIndex, proj.tCm);
          pendingPassThroughs.push({
            wallKeyA: makeWallKey(refA.room.id, refA.wallIndex),
            tA: proj.tCm,
            wallKeyB: makeWallKey(roomB.id, segB.wallIndex),
            tB: 0,
          });
        }
      }
    }
  }

  // Crear nodos deduplicados a lo largo de cada pared
  const nodes: WallGraphNode[] = [];
  const nodesById = new Map<string, WallGraphNode>();
  const wallNodes = new Map<string, WallGraphNode[]>();

  const findNearestWallNode = (wallKey: string, tCm: number): WallGraphNode | undefined => {
    const list = wallNodes.get(wallKey);
    if (!list || list.length === 0) return undefined;
    let best = list[0];
    let bestDiff = Math.abs(best.tCm - tCm);
    for (const item of list) {
      const diff = Math.abs(item.tCm - tCm);
      if (diff < bestDiff) {
        best = item;
        bestDiff = diff;
      }
    }
    return best;
  };

  for (const ref of walls) {
    const wKey = makeWallKey(ref.room.id, ref.wallIndex);
    const rawTs = (wallTValues.get(wKey) ?? [0, roundCm(ref.seg.lengthCm)]).slice();
    rawTs.sort((a, b) => a - b);

    const uniqueTs: number[] = [];
    for (const t of rawTs) {
      if (uniqueTs.length === 0 || Math.abs(t - uniqueTs[uniqueTs.length - 1]) > 1.0) {
        uniqueTs.push(t);
      }
    }
    const endT = roundCm(ref.seg.lengthCm);
    if (uniqueTs.length > 0 && Math.abs(endT - uniqueTs[uniqueTs.length - 1]) <= 1.0) {
      uniqueTs[uniqueTs.length - 1] = endT;
    }

    const list: WallGraphNode[] = [];
    uniqueTs.forEach((tCm, idx) => {
      const pt: Point2D = {
        x: roundCm(ref.seg.start.x + ref.ux * tCm),
        y: roundCm(ref.seg.start.y + ref.uy * tCm),
      };
      const node: WallGraphNode = {
        id: `${wKey}#${idx}`,
        point: pt,
        roomId: ref.room.id,
        roomType: ref.room.roomType,
        wallIndex: ref.wallIndex,
        tCm,
      };
      nodes.push(node);
      nodesById.set(node.id, node);
      list.push(node);
    });
    wallNodes.set(wKey, list);
  }

  // Conectar esquinas continuas del propio polígono de cada estancia (fin de pared i -> inicio de pared i+1)
  const edges: WallGraphEdge[] = [];
  const adjacency = new Map<string, WallGraphEdge[]>();
  const wallEdges = new Map<string, WallGraphEdge[]>();

  const pushAdjacency = (nodeId: string, edge: WallGraphEdge) => {
    const list = adjacency.get(nodeId) ?? [];
    list.push(edge);
    adjacency.set(nodeId, list);
  };

  const addUndirectedEdge = (edge: WallGraphEdge) => {
    edges.push(edge);
    pushAdjacency(edge.fromId, edge);
    pushAdjacency(edge.toId, edge);
  };

  let edgeSeq = 0;

  // Aristas longitudinales sobre cada pared
  for (const ref of walls) {
    const wKey = makeWallKey(ref.room.id, ref.wallIndex);
    const list = wallNodes.get(wKey) ?? [];
    const roomWallOpenings = openings.filter(
      (op) =>
        op.roomId === ref.room.id &&
        op.wallIndex === ref.wallIndex &&
        op.distanceFromCornerCm !== undefined &&
        (op.kind === 'door' || op.kind === 'passage' || op.kind === 'window')
    );

    const wEdges: WallGraphEdge[] = [];
    for (let i = 0; i < list.length - 1; i += 1) {
      const a = list[i];
      const b = list[i + 1];
      const lengthCm = roundCm(Math.abs(b.tCm - a.tCm));
      const crossedOpenings: WallCrossingOpening[] = [];
      for (const op of roomWallOpenings) {
        const opT = op.distanceFromCornerCm ?? 0;
        if (opT > a.tCm && opT < b.tCm) {
          const span = getOpeningSpanCm(op);
          crossedOpenings.push({
            openingId: op.id,
            kind: op.kind,
            tCm: opT,
            bottomCm: span.bottomCm,
            topCm: span.topCm,
          });
        }
      }
      const edge: WallGraphEdge = {
        id: `wg-e-${edgeSeq++}`,
        fromId: a.id,
        toId: b.id,
        lengthCm,
        isPassThrough: false,
        roomId: ref.room.id,
        roomType: ref.room.roomType,
        wallIndex: ref.wallIndex,
        tStart: a.tCm,
        tEnd: b.tCm,
        crossedOpenings,
      };
      wEdges.push(edge);
      addUndirectedEdge(edge);
    }
    wallEdges.set(wKey, wEdges);
  }

  // Enlaces entre pared i y pared (i+1) en las esquinas de cada estancia (mismo vértice)
  for (const room of rooms) {
    const segs = getWallSegments(room.polygon);
    for (let i = 0; i < segs.length; i += 1) {
      const nextIdx = (i + 1) % segs.length;
      const listA = wallNodes.get(makeWallKey(room.id, segs[i].wallIndex));
      const listB = wallNodes.get(makeWallKey(room.id, segs[nextIdx].wallIndex));
      if (!listA?.length || !listB?.length) continue;
      const endNodeA = listA[listA.length - 1];
      const startNodeB = listB[0];
      const dist = distanceBetween(endNodeA.point, startNodeB.point);
      if (dist <= 2) {
        addUndirectedEdge({
          id: `wg-corner-${edgeSeq++}`,
          fromId: endNodeA.id,
          toId: startNodeB.id,
          lengthCm: 0,
          isPassThrough: false,
          roomId: room.id,
          roomType: room.roomType,
          crossedOpenings: [],
        });
      }
    }
  }

  // Deduplicar y materializar aristas pasamuros entre estancias distintas
  const seenPassPairs = new Set<string>();
  const registerPassEdge = (nodeA: WallGraphNode, nodeB: WallGraphNode) => {
    if (nodeA.id === nodeB.id || nodeA.roomId === nodeB.roomId) return;
    const key =
      nodeA.id < nodeB.id ? `${nodeA.id}::${nodeB.id}` : `${nodeB.id}::${nodeA.id}`;
    if (seenPassPairs.has(key)) return;
    // Garantizar ortogonalidad estricta en pasamuros
    const dx = Math.abs(nodeA.point.x - nodeB.point.x);
    const dy = Math.abs(nodeA.point.y - nodeB.point.y);
    if (dx > 1.5 && dy > 1.5) return;
    seenPassPairs.add(key);
    addUndirectedEdge({
      id: `wg-pt-${edgeSeq++}`,
      fromId: nodeA.id,
      toId: nodeB.id,
      lengthCm: roundCm(distanceBetween(nodeA.point, nodeB.point)),
      isPassThrough: true,
      crossedOpenings: [],
    });
  };

  for (const pt of pendingPassThroughs) {
    const nA = findNearestWallNode(pt.wallKeyA, pt.tA);
    const nB = findNearestWallNode(pt.wallKeyB, pt.tB);
    if (nA && nB) {
      registerPassEdge(nA, nB);
    }
  }

  return {
    rooms,
    walls,
    sharedWalls,
    nodes,
    nodesById,
    edges,
    adjacency,
    wallNodes,
    wallEdges,
  };
}

function projectPointToGraphWall(
  graph: WallGraph,
  pt: Point2D,
  preferredRoomId?: string
): { wallKey: string; ref: WallSegmentRef; proj: WallProjection } | null {
  if (preferredRoomId) {
    const prefRoom = graph.rooms.find((r) => r.id === preferredRoomId);
    if (prefRoom) {
      const prefProj = findClosestWallProjection(pt, prefRoom.polygon);
      const wallKey = prefProj ? makeWallKey(prefRoom.id, prefProj.wallIndex) : '';
      const ref = wallKey ? graph.walls.find((w) => w.room.id === prefRoom.id && w.wallIndex === prefProj?.wallIndex) : undefined;
      if (prefProj && ref && prefProj.distanceToWallCm <= 35) {
        return { wallKey, ref, proj: prefProj };
      }
    }
  }

  let best: { wallKey: string; ref: WallSegmentRef; proj: WallProjection } | null = null;
  for (const room of graph.rooms) {
    const proj = findClosestWallProjection(pt, room.polygon);
    if (!proj) continue;
    const ref = graph.walls.find(
      (w) => w.room.id === room.id && w.wallIndex === proj.wallIndex
    );
    if (!ref) continue;
    if (!best || proj.distanceToWallCm < best.proj.distanceToWallCm) {
      best = {
        wallKey: makeWallKey(room.id, proj.wallIndex),
        ref,
        proj,
      };
    }
  }
  return best;
}

function simplifyOrthogonalPoints(raw: Point2D[]): Point2D[] {
  const dedup: Point2D[] = [];
  for (const p of raw) {
    const rx = roundCm(p.x);
    const ry = roundCm(p.y);
    if (
      dedup.length === 0 ||
      Math.hypot(rx - dedup[dedup.length - 1].x, ry - dedup[dedup.length - 1].y) >= 0.3
    ) {
      dedup.push({ x: rx, y: ry });
    }
  }
  if (dedup.length <= 2) return dedup;

  const out: Point2D[] = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i += 1) {
    const prev = out[out.length - 1];
    const curr = dedup[i];
    const next = dedup[i + 1];
    const sameX = Math.abs(prev.x - curr.x) < 0.3 && Math.abs(curr.x - next.x) < 0.3;
    const sameY = Math.abs(prev.y - curr.y) < 0.3 && Math.abs(curr.y - next.y) < 0.3;
    if (sameX || sameY) {
      continue;
    }
    out.push(curr);
  }
  out.push(dedup[dedup.length - 1]);
  return out;
}

/**
 * Busca el camino mínimo (Dijkstra en cm) siguiendo el grafo de paredes multi-estancia,
 * enlazando dinámicamente ambos extremos y añadiendo pasamuros perpendiculares directos
 * cuando un punto cae frente a un tabique compartido con otra estancia.
 */
export function findWallGraphPath(
  graph: WallGraph,
  fromPos: Point2D,
  toPos: Point2D,
  options?: WallGraphPathOptions
): WallGraphPathResult | null {
  if (graph.walls.length === 0 || graph.nodes.length === 0) return null;

  const maxSnapCm = options?.maxWallSnapCm ?? 28;
  const fromMatch = projectPointToGraphWall(graph, fromPos, options?.fromRoomId);
  const toMatch = projectPointToGraphWall(graph, toPos, options?.toRoomId);
  if (!fromMatch || !toMatch) return null;

  if (!options?.allowProjectToWall) {
    if (
      fromMatch.proj.distanceToWallCm > maxSnapCm ||
      toMatch.proj.distanceToWallCm > maxSnapCm
    ) {
      return null;
    }
  }

  const fromPt: Point2D = {
    x: roundCm(fromMatch.proj.projectedPoint.x),
    y: roundCm(fromMatch.proj.projectedPoint.y),
  };
  const toPt: Point2D = {
    x: roundCm(toMatch.proj.projectedPoint.x),
    y: roundCm(toMatch.proj.projectedPoint.y),
  };

  // Construir vista extendida con nodos temporales para inicio/fin (y sus pasamuros directos)
  const tempNodes = new Map<string, WallGraphNode>(graph.nodesById);
  const tempAdj = new Map<string, WallGraphEdge[]>();
  for (const [k, list] of graph.adjacency.entries()) {
    tempAdj.set(k, list.slice());
  }

  const addTempEdge = (edge: WallGraphEdge) => {
    const aList = tempAdj.get(edge.fromId) ?? [];
    aList.push(edge);
    tempAdj.set(edge.fromId, aList);
    const bList = tempAdj.get(edge.toId) ?? [];
    bList.push(edge);
    tempAdj.set(edge.toId, bList);
  };

  interface AnchorInjection {
    nodeId: string;
    wallKey: string;
    room: Room2D;
    wallIndex: number;
    tCm: number;
    point: Point2D;
  }

  const anchors: AnchorInjection[] = [];
  const injectPoint = (
    tempId: string,
    wallKey: string,
    ref: WallSegmentRef,
    tCm: number,
    point: Point2D
  ): string => {
    const existing = (graph.wallNodes.get(wallKey) ?? []).find(
      (n) => Math.abs(n.tCm - tCm) <= 1.0
    );
    if (existing) {
      anchors.push({
        nodeId: existing.id,
        wallKey,
        room: ref.room,
        wallIndex: ref.wallIndex,
        tCm: existing.tCm,
        point: existing.point,
      });
      return existing.id;
    }

    const tempNode: WallGraphNode = {
      id: tempId,
      point,
      roomId: ref.room.id,
      roomType: ref.room.roomType,
      wallIndex: ref.wallIndex,
      tCm,
    };
    tempNodes.set(tempId, tempNode);
    tempAdj.set(tempId, []);

    const wNodes = graph.wallNodes.get(wallKey) ?? [];
    // Encontrar nodo inmediatamente anterior e inmediatamente posterior sobre esa pared
    let prevNode: WallGraphNode | undefined;
    let nextNode: WallGraphNode | undefined;
    for (const n of wNodes) {
      if (n.tCm < tCm) prevNode = n;
      else if (n.tCm > tCm && !nextNode) nextNode = n;
    }

    const wEdges = graph.wallEdges.get(wallKey) ?? [];
    const parentEdge = wEdges.find(
      (e) => (e.tStart ?? 0) <= tCm && tCm <= (e.tEnd ?? 0)
    );
    const edgeOpenings = parentEdge?.crossedOpenings ?? [];

    if (prevNode) {
      addTempEdge({
        id: `${tempId}-prev`,
        fromId: prevNode.id,
        toId: tempId,
        lengthCm: roundCm(Math.abs(tCm - prevNode.tCm)),
        isPassThrough: false,
        roomId: ref.room.id,
        roomType: ref.room.roomType,
        wallIndex: ref.wallIndex,
        crossedOpenings: edgeOpenings.filter(
          (op) => op.tCm > prevNode.tCm && op.tCm < tCm
        ),
      });
    }
    if (nextNode) {
      addTempEdge({
        id: `${tempId}-next`,
        fromId: tempId,
        toId: nextNode.id,
        lengthCm: roundCm(Math.abs(nextNode.tCm - tCm)),
        isPassThrough: false,
        roomId: ref.room.id,
        roomType: ref.room.roomType,
        wallIndex: ref.wallIndex,
        crossedOpenings: edgeOpenings.filter(
          (op) => op.tCm > tCm && op.tCm < nextNode.tCm
        ),
      });
    }

    anchors.push({
      nodeId: tempId,
      wallKey,
      room: ref.room,
      wallIndex: ref.wallIndex,
      tCm,
      point,
    });
    return tempId;
  };

  const startId = injectPoint(
    '__tmp_start__',
    fromMatch.wallKey,
    fromMatch.ref,
    roundCm(fromMatch.proj.distanceFromCornerCm),
    fromPt
  );
  const endId = injectPoint(
    '__tmp_end__',
    toMatch.wallKey,
    toMatch.ref,
    roundCm(toMatch.proj.distanceFromCornerCm),
    toPt
  );

  // Si inicio y fin caen en la misma pared, enlazarlos directamente también
  if (fromMatch.wallKey === toMatch.wallKey && startId !== endId) {
    const tA = roundCm(fromMatch.proj.distanceFromCornerCm);
    const tB = roundCm(toMatch.proj.distanceFromCornerCm);
    const minT = Math.min(tA, tB);
    const maxT = Math.max(tA, tB);
    const wEdges = graph.wallEdges.get(fromMatch.wallKey) ?? [];
    const opsBetween = wEdges
      .flatMap((e) => e.crossedOpenings)
      .filter((op) => op.tCm > minT && op.tCm < maxT);
    addTempEdge({
      id: '__tmp_same_wall__',
      fromId: startId,
      toId: endId,
      lengthCm: roundCm(maxT - minT),
      isPassThrough: false,
      roomId: fromMatch.ref.room.id,
      roomType: fromMatch.ref.room.roomType,
      wallIndex: fromMatch.ref.wallIndex,
      crossedOpenings: opsBetween,
    });
  }

  // Enlaces pasamuros directos perpendiculares desde start / end a paredes compartidas
  let oppSeq = 0;
  const initialAnchors = anchors.slice();
  for (const anchor of initialAnchors) {
    for (const sw of graph.sharedWalls) {
      const isA =
        sw.roomA.id === anchor.room.id && sw.wallIndexA === anchor.wallIndex;
      const isB =
        sw.roomB.id === anchor.room.id && sw.wallIndexB === anchor.wallIndex;
      if (!isA && !isB) continue;

      let targetRoom: Room2D;
      let targetWallIndex: number;
      let targetT: number;
      let targetPt: Point2D;

      if (isA && anchor.tCm >= sw.overlapSpanA[0] - 1 && anchor.tCm <= sw.overlapSpanA[1] + 1) {
        const res = sw.projectAtoB(anchor.tCm);
        targetRoom = sw.roomB;
        targetWallIndex = sw.wallIndexB;
        targetT = res.tB;
        targetPt = res.pointB;
      } else if (
        isB &&
        anchor.tCm >= sw.overlapSpanB[0] - 1 &&
        anchor.tCm <= sw.overlapSpanB[1] + 1
      ) {
        const res = sw.projectBtoA(anchor.tCm);
        targetRoom = sw.roomA;
        targetWallIndex = sw.wallIndexA;
        targetT = res.tA;
        targetPt = res.pointA;
      } else {
        continue;
      }

      const targetWallKey = makeWallKey(targetRoom.id, targetWallIndex);
      const targetRef = graph.walls.find(
        (w) => w.room.id === targetRoom.id && w.wallIndex === targetWallIndex
      );
      if (!targetRef) continue;

      const oppId = injectPoint(
        `__tmp_opp_${oppSeq++}__`,
        targetWallKey,
        targetRef,
        targetT,
        targetPt
      );
      if (oppId !== anchor.nodeId) {
        const dx = Math.abs(anchor.point.x - targetPt.x);
        const dy = Math.abs(anchor.point.y - targetPt.y);
        if (dx <= 1.5 || dy <= 1.5) {
          addTempEdge({
            id: `__tmp_pt_${oppSeq}__`,
            fromId: anchor.nodeId,
            toId: oppId,
            lengthCm: roundCm(distanceBetween(anchor.point, targetPt)),
            isPassThrough: true,
            crossedOpenings: [],
          });
        }
      }
    }
  }

  // Enlace directo entre startPt y endPt si están enfrentados en tabique compartido
  if (
    anchors.length >= 2 &&
    anchors[0].wallKey !== anchors[1].wallKey &&
    (Math.abs(anchors[0].point.x - anchors[1].point.x) <= 1.5 ||
      Math.abs(anchors[0].point.y - anchors[1].point.y) <= 1.5)
  ) {
    const gap = distanceBetween(anchors[0].point, anchors[1].point);
    const maxDirectGap =
      (anchors[0].room.wallThicknessCm || 12) +
      (anchors[1].room.wallThicknessCm || 12) +
      20;
    if (gap <= maxDirectGap) {
      addTempEdge({
        id: '__tmp_direct_pt__',
        fromId: startId,
        toId: endId,
        lengthCm: roundCm(gap),
        isPassThrough: true,
        crossedOpenings: [],
      });
    }
  }

  // Dijkstra ponderado en cm
  const avoidSet = new Set<RoomType>(options?.avoidRoomTypes ?? []);
  const avoidBelow = options?.avoidOpeningsBelowCm;

  const getEdgeWeight = (edge: WallGraphEdge): number => {
    let cost = edge.lengthCm;
    if (edge.isPassThrough) {
      cost += 4;
    }
    if (edge.roomType && avoidSet.has(edge.roomType)) {
      cost += 240;
    }
    if (avoidBelow !== undefined && edge.crossedOpenings.length > 0) {
      for (const op of edge.crossedOpenings) {
        if (op.kind === 'window' && avoidBelow >= op.bottomCm && avoidBelow <= op.topCm) {
          cost += 900;
        } else if (
          (op.kind === 'door' || op.kind === 'passage') &&
          avoidBelow < op.topCm - 5
        ) {
          // Para C2/rozas bajas cruzar puerta obliga a subir sobre dintel (~420 cm extra)
          cost += Math.max(120, (op.topCm - avoidBelow) * 2 + 25);
        }
      }
    }
    return cost;
  };

  const distMap = new Map<string, number>();
  const prevMap = new Map<string, { prevId: string; edge: WallGraphEdge }>();
  const unvisited = new Set<string>(tempNodes.keys());

  for (const id of unvisited) {
    distMap.set(id, id === startId ? 0 : Infinity);
  }

  while (unvisited.size > 0) {
    let currId: string | null = null;
    let currDist = Infinity;
    for (const candidate of unvisited) {
      const d = distMap.get(candidate) ?? Infinity;
      if (d < currDist) {
        currDist = d;
        currId = candidate;
      }
    }
    if (!currId || currDist === Infinity || currId === endId) break;
    unvisited.delete(currId);

    const neighbors = tempAdj.get(currId) ?? [];
    for (const edge of neighbors) {
      const nextId = edge.fromId === currId ? edge.toId : edge.fromId;
      if (!unvisited.has(nextId)) continue;
      const alt = currDist + getEdgeWeight(edge);
      if (alt < (distMap.get(nextId) ?? Infinity)) {
        distMap.set(nextId, alt);
        prevMap.set(nextId, { prevId: currId, edge });
      }
    }
  }

  if (startId !== endId && !prevMap.has(endId)) {
    return null;
  }

  const rawPoints: Point2D[] = [];
  let usedPassThrough = false;
  let totalWallCm = 0;
  let crossedOpeningTopCm: number | undefined;

  if (startId === endId) {
    rawPoints.push(fromPt);
  } else {
    const revEdges: WallGraphEdge[] = [];
    const revNodeIds: string[] = [endId];
    let walk = endId;
    while (walk !== startId) {
      const step = prevMap.get(walk);
      if (!step) break;
      revEdges.push(step.edge);
      revNodeIds.push(step.prevId);
      walk = step.prevId;
    }
    revNodeIds.reverse();
    revEdges.reverse();

    for (const nid of revNodeIds) {
      const node = tempNodes.get(nid);
      if (node) rawPoints.push(node.point);
    }

    for (const edge of revEdges) {
      totalWallCm += edge.lengthCm;
      if (edge.isPassThrough) usedPassThrough = true;
      if (avoidBelow !== undefined) {
        for (const op of edge.crossedOpenings) {
          if (
            (op.kind === 'door' || op.kind === 'passage') &&
            avoidBelow < op.topCm - 5
          ) {
            crossedOpeningTopCm = Math.max(crossedOpeningTopCm ?? 0, op.topCm);
          }
        }
      }
    }
  }

  // Conectar suavemente desde posiciones ligeramente desplazadas de pared (si > 1 cm)
  const fullPoints: Point2D[] = [];
  if (distanceBetween(fromPos, fromPt) > 1.5) {
    fullPoints.push({ x: roundCm(fromPos.x), y: roundCm(fromPos.y) });
  }
  fullPoints.push(...rawPoints);
  if (distanceBetween(toPos, toPt) > 1.5) {
    fullPoints.push({ x: roundCm(toPos.x), y: roundCm(toPos.y) });
  }

  const simplified = simplifyOrthogonalPoints(fullPoints);
  if (simplified.length === 0) return null;

  return {
    points: simplified,
    totalWallCm: roundCm(totalWallCm),
    crossedOpeningTopCm,
    usedPassThrough,
    fromWallPoint: fromPt,
    toWallPoint: toPt,
  };
}
