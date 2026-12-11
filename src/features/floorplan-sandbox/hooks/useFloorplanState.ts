import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BackgroundUnderlay,
  EditorSelection,
  EditorToolMode,
  FloorLevel,
  FloorplanProject,
  FloorplanSnapshot,
  LayerVisibility,
  MepElement2D,
  MepElementType,
  Opening2D,
  OpeningKind,
  Point2D,
  Room2D,
  RoomType,
  SnapMode,
} from '../types/floorplan';
import {
  calibrateRoomByWallLength,
  clampOpeningDistanceCm,
  findClosestRoomAndWall,
  findSharedWallAdjacentRoom,
  getWallSegments,
  isPointInPolygon,
  projectOnWall,
  projectOpeningOnRooms,
  roundCm,
  snapPoint,
  syncAnchoredItemsToRoom,
} from '../lib/geometry';
import {
  getDefaultDrainDiameterMm,
  getDefaultDrainMount,
  getDefaultMepHeightCm,
  isDrainElementType,
  MEP_CATALOG_BY_TYPE,
  OPENING_PRESETS,
  ROOM_TYPE_PRESETS,
} from '../lib/mep-catalog';
import {
  needsFloorplanNormalization,
  normalizeFloorplanProject,
} from '../lib/floorplan-normalizer';
import { createEmptyFloorplanProject } from '../lib/importers';
import { loadFloorplanProject, saveFloorplanProject } from '../lib/storage';

const MAX_HISTORY = 50;

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export interface FloorplanHistoryState {
  past: FloorplanProject[];
  present: FloorplanProject;
  future: FloorplanProject[];
}

export interface UseFloorplanStateOptions {
  embedded?: boolean;
  initialProject?: FloorplanProject;
  onProjectChange?: (project: FloorplanProject) => void;
}

function ensureNormalizedProject(project?: FloorplanProject): FloorplanProject {
  if (!project) {
    return createEmptyFloorplanProject();
  }
  return needsFloorplanNormalization(project)
    ? normalizeFloorplanProject(project)
    : project;
}

export function useFloorplanState(options?: UseFloorplanStateOptions) {
  const isEmbedded = Boolean(options?.embedded);
  const [history, setHistory] = useState<FloorplanHistoryState>(() => ({
    past: [],
    present: ensureNormalizedProject(options?.initialProject),
    future: [],
  }));
  const [hydrated, setHydrated] = useState(isEmbedded);
  const [selection, setSelection] = useState<EditorSelection>(null);
  const [toolMode, setToolMode] = useState<EditorToolMode>({ kind: 'select' });
  const [snapCm, setSnapCm] = useState<SnapMode>(5);
  const [layers, setLayers] = useState<LayerVisibility>({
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
  });

  const saveTimerRef = useRef<number | null>(null);
  const dragBeforeProjectRef = useRef<FloorplanProject | null>(null);
  const onProjectChangeRef = useRef(options?.onProjectChange);
  useEffect(() => {
    onProjectChangeRef.current = options?.onProjectChange;
  }, [options?.onProjectChange]);
  const lastEmittedProjectRef = useRef<FloorplanProject | null>(
    options?.initialProject ?? null
  );
  const skipNextEmitRef = useRef(true);

  useEffect(() => {
    if (isEmbedded) {
      return;
    }
    let active = true;
    loadFloorplanProject().then((loaded) => {
      if (!active) return;
      setHistory({ past: [], present: loaded, future: [] });
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [isEmbedded]);

  // En modo embebido: sincronizar cambios externos (ej. importar borrador o nuevas plantas del Paso 1)
  useEffect(() => {
    if (!isEmbedded || !options?.initialProject) return;
    const incoming = ensureNormalizedProject(options.initialProject);
    if (incoming === lastEmittedProjectRef.current) return;
    skipNextEmitRef.current = true;
    lastEmittedProjectRef.current = incoming;
    setHistory((prev) => {
      const resetHistory = prev.present.id !== incoming.id;
      return {
        past: resetHistory ? [] : prev.past,
        present: incoming,
        future: resetHistory ? [] : prev.future,
      };
    });
    setSelection(null);
  }, [isEmbedded, options?.initialProject]);

  useEffect(() => {
    if (!hydrated) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }

    if (isEmbedded) {
      if (skipNextEmitRef.current) {
        skipNextEmitRef.current = false;
        return;
      }
      saveTimerRef.current = window.setTimeout(() => {
        lastEmittedProjectRef.current = history.present;
        onProjectChangeRef.current?.(history.present);
      }, 150);
    } else {
      saveTimerRef.current = window.setTimeout(() => {
        void saveFloorplanProject(history.present);
      }, 250);
    }

    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [history.present, hydrated, isEmbedded]);

  const commit = useCallback(
    (updater: (prev: FloorplanProject) => FloorplanProject) => {
      setHistory((prev) => {
        const nextPresent = updater(prev.present);
        if (nextPresent === prev.present) return prev;
        const nextPast = [...prev.past, prev.present].slice(-MAX_HISTORY);
        return {
          past: nextPast,
          present: {
            ...nextPresent,
            updatedAt: new Date().toISOString(),
          },
          future: [],
        };
      });
    },
    []
  );

  const replaceWithoutHistory = useCallback(
    (updater: (prev: FloorplanProject) => FloorplanProject) => {
      setHistory((prev) => ({
        ...prev,
        present: updater(prev.present),
      }));
    },
    []
  );

  const undo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future].slice(0, MAX_HISTORY),
      };
    });
    setSelection(null);
  }, []);

  const redo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      return {
        past: [...prev.past, prev.present].slice(-MAX_HISTORY),
        present: next,
        future: prev.future.slice(1),
      };
    });
    setSelection(null);
  }, []);

  const deleteSelection = useCallback(() => {
    if (!selection) return;
    commit((prev) => {
      if (selection.kind === 'room') {
        return {
          ...prev,
          rooms: prev.rooms.filter((r) => r.id !== selection.id),
          openings: prev.openings.filter((o) => o.roomId !== selection.id),
          mepElements: prev.mepElements.filter((m) => m.roomId !== selection.id),
        };
      }
      if (selection.kind === 'opening') {
        return {
          ...prev,
          openings: prev.openings.filter((o) => o.id !== selection.id),
        };
      }
      return {
        ...prev,
        mepElements: prev.mepElements.filter((m) => m.id !== selection.id),
      };
    });
    setSelection(null);
  }, [commit, selection]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection) {
          e.preventDefault();
          deleteSelection();
        }
      } else if (e.key === 'Escape') {
        setToolMode({ kind: 'select' });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo, deleteSelection, selection]);

  const project = history.present;
  const activeFloor =
    project.floors.find((f) => f.id === project.activeFloorId) ?? project.floors[0];
  const activeFloorId = activeFloor.id;

  const activeRooms = project.rooms.filter((r) => r.floorId === activeFloorId);
  const activeOpenings = project.openings.filter((o) => o.floorId === activeFloorId);
  const activeMep = project.mepElements.filter((m) => m.floorId === activeFloorId);
  const activeUnderlay = project.underlays[activeFloorId];

  // ── Gestión de plantas ────────────────────────────────────────────────────

  const selectFloor = useCallback(
    (floorId: string) => {
      replaceWithoutHistory((prev) => ({ ...prev, activeFloorId: floorId }));
      setSelection(null);
    },
    [replaceWithoutHistory]
  );

  const addFloor = useCallback(
    (name: string, defaultCeilingHeightCm = 260) => {
      const newFloor: FloorLevel = {
        id: makeId('floor'),
        name: name.trim() || `Planta ${project.floors.length + 1}`,
        elevationOrder: project.floors.length,
        defaultCeilingHeightCm,
        routingMode: 'floor',
      };
      commit((prev) => ({
        ...prev,
        activeFloorId: newFloor.id,
        floors: [...prev.floors, newFloor],
      }));
      setSelection(null);
    },
    [commit, project.floors.length]
  );

  const updateFloor = useCallback(
    (floorId: string, patch: Partial<FloorLevel>) => {
      commit((prev) => ({
        ...prev,
        floors: prev.floors.map((f) => (f.id === floorId ? { ...f, ...patch } : f)),
      }));
    },
    [commit]
  );

  const deleteFloor = useCallback(
    (floorId: string) => {
      if (project.floors.length <= 1) return;
      commit((prev) => {
        const remaining = prev.floors.filter((f) => f.id !== floorId);
        const nextActive =
          prev.activeFloorId === floorId ? remaining[0].id : prev.activeFloorId;
        const nextUnderlays = { ...prev.underlays };
        delete nextUnderlays[floorId];
        return {
          ...prev,
          activeFloorId: nextActive,
          floors: remaining,
          rooms: prev.rooms.filter((r) => r.floorId !== floorId),
          openings: prev.openings.filter((o) => o.floorId !== floorId),
          mepElements: prev.mepElements.filter((m) => m.floorId !== floorId),
          underlays: nextUnderlays,
        };
      });
      setSelection(null);
    },
    [commit, project.floors.length]
  );

  // ── Gestión de estancias ──────────────────────────────────────────────────

  const addRoom = useCallback(
    (name: string, roomType: RoomType, polygon: Point2D[], ceilingHeightCm?: number) => {
      const preset = ROOM_TYPE_PRESETS[roomType];
      const newRoom: Room2D = {
        id: makeId('room'),
        name: name.trim() || preset.label,
        floorId: activeFloorId,
        roomType,
        polygon,
        ceilingHeightCm: ceilingHeightCm ?? activeFloor.defaultCeilingHeightCm,
        wallThicknessCm: preset.defaultWallThicknessCm,
        color: preset.color,
      };
      commit((prev) => ({
        ...prev,
        rooms: [...prev.rooms, newRoom],
      }));
      setSelection({ kind: 'room', id: newRoom.id });
      return newRoom;
    },
    [activeFloor.defaultCeilingHeightCm, activeFloorId, commit]
  );

  const updateRoom = useCallback(
    (roomId: string, patch: Partial<Room2D>) => {
      commit((prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) => (r.id === roomId ? { ...r, ...patch } : r)),
      }));
    },
    [commit]
  );

  const calibrateRoomWall = useCallback(
    (
      roomId: string,
      wallIndex: number,
      targetLengthCm: number,
      mode: 'uniform' | 'wall-only' = 'uniform'
    ) => {
      commit((prev) => {
        const targetRoom = prev.rooms.find((r) => r.id === roomId);
        if (!targetRoom) return prev;
        const { polygon, scaleFactor } = calibrateRoomByWallLength(
          targetRoom.polygon,
          wallIndex,
          targetLengthCm,
          mode
        );
        const updatedRoom: Room2D = { ...targetRoom, polygon };
        const synced = syncAnchoredItemsToRoom(
          updatedRoom,
          prev.openings,
          prev.mepElements,
          scaleFactor
        );
        return {
          ...prev,
          rooms: prev.rooms.map((r) => (r.id === roomId ? updatedRoom : r)),
          openings: synced.openings,
          mepElements: synced.mepElements,
        };
      });
    },
    [commit]
  );

  const moveRoom = useCallback(
    (roomId: string, deltaXCm: number, deltaYCm: number) => {
      commit((prev) => {
        const target = prev.rooms.find((r) => r.id === roomId);
        if (!target) return prev;
        const movedRoom: Room2D = {
          ...target,
          polygon: target.polygon.map((p) => ({
            x: roundCm(p.x + deltaXCm),
            y: roundCm(p.y + deltaYCm),
          })),
        };
        return {
          ...prev,
          rooms: prev.rooms.map((r) => (r.id === roomId ? movedRoom : r)),
          openings: prev.openings.map((op) =>
            op.roomId === roomId
              ? { ...op, x: roundCm(op.x + deltaXCm), y: roundCm(op.y + deltaYCm) }
              : op
          ),
          mepElements: prev.mepElements.map((m) =>
            m.roomId === roomId
              ? { ...m, x: roundCm(m.x + deltaXCm), y: roundCm(m.y + deltaYCm) }
              : m
          ),
        };
      });
    },
    [commit]
  );

  // ── Aberturas (puertas, ventanas, pilares, bajantes) ─────────────────────

  const placeOpeningAtPoint = useCallback(
    (kind: OpeningKind, point: Point2D) => {
      const preset = OPENING_PRESETS[kind];
      const snapped = snapPoint(point, snapCm);
      const isWallOpening = kind === 'door' || kind === 'passage' || kind === 'window';
      const wallMatch = isWallOpening
        ? findClosestRoomAndWall(snapped, activeRooms, 100)
        : null;
      const containingRoom = activeRooms.find((r) => isPointInPolygon(snapped, r.polygon));

      let clampedDist = wallMatch?.projection.distanceFromCornerCm;
      let posX = wallMatch ? wallMatch.projection.projectedPoint.x : snapped.x;
      let posY = wallMatch ? wallMatch.projection.projectedPoint.y : snapped.y;
      if (wallMatch && clampedDist !== undefined) {
        clampedDist = clampOpeningDistanceCm(
          clampedDist,
          wallMatch.projection.wallLengthCm,
          preset.widthCm
        );
        const projected = projectOnWall(
          wallMatch.room.polygon,
          wallMatch.projection.wallIndex,
          clampedDist,
          0
        );
        posX = projected.x;
        posY = projected.y;
      }

      const opening: Opening2D = {
        id: makeId('op'),
        floorId: activeFloorId,
        roomId: wallMatch?.room.id ?? containingRoom?.id,
        kind,
        wallIndex: wallMatch?.projection.wallIndex,
        distanceFromCornerCm: clampedDist,
        x: posX,
        y: posY,
        widthCm: preset.widthCm,
        depthCm: preset.depthCm,
        heightCm: preset.heightCm,
        sillHeightCm: preset.sillHeightCm,
        doorSwing: kind === 'door' ? 'inward-left' : undefined,
      };

      commit((prev) => ({
        ...prev,
        openings: [...prev.openings, opening],
      }));
      setSelection({ kind: 'opening', id: opening.id });
    },
    [activeFloorId, activeRooms, commit, snapCm]
  );

  const updateOpening = useCallback(
    (openingId: string, patch: Partial<Opening2D>) => {
      commit((prev) => {
        const current = prev.openings.find((o) => o.id === openingId);
        if (!current) return prev;
        let updated: Opening2D = { ...current, ...patch };
        if (
          updated.roomId &&
          updated.wallIndex !== undefined &&
          updated.distanceFromCornerCm !== undefined &&
          (patch.wallIndex !== undefined ||
            patch.distanceFromCornerCm !== undefined ||
            patch.roomId !== undefined ||
            patch.widthCm !== undefined)
        ) {
          const room = prev.rooms.find((r) => r.id === updated.roomId);
          if (room) {
            const seg = getWallSegments(room.polygon)[updated.wallIndex];
            const clampedDist = seg
              ? clampOpeningDistanceCm(
                  updated.distanceFromCornerCm,
                  seg.lengthCm,
                  updated.widthCm
                )
              : updated.distanceFromCornerCm;
            const proj = projectOnWall(
              room.polygon,
              updated.wallIndex,
              clampedDist,
              0
            );
            updated = {
              ...updated,
              distanceFromCornerCm: proj.clampedDistanceCm,
              x: proj.x,
              y: proj.y,
            };
          }
        }
        return {
          ...prev,
          openings: prev.openings.map((o) => (o.id === openingId ? updated : o)),
        };
      });
    },
    [commit]
  );

  const applyOpeningPointUpdate = useCallback(
    (prev: FloorplanProject, openingId: string, point: Point2D): FloorplanProject => {
      const target = prev.openings.find((o) => o.id === openingId);
      if (!target) return prev;
      const floorRooms = prev.rooms.filter((r) => r.floorId === target.floorId);

      if (target.kind === 'door' || target.kind === 'passage' || target.kind === 'window') {
        const projected = projectOpeningOnRooms(point, target, floorRooms, snapCm, 140);
        if (projected) {
          return {
            ...prev,
            openings: prev.openings.map((o) =>
              o.id === openingId
                ? {
                    ...o,
                    roomId: projected.roomId,
                    wallIndex: projected.wallIndex,
                    distanceFromCornerCm: projected.distanceFromCornerCm,
                    x: projected.x,
                    y: projected.y,
                  }
                : o
            ),
          };
        }
      }

      const snapped = snapPoint(point, snapCm);
      return {
        ...prev,
        openings: prev.openings.map((o) =>
          o.id === openingId ? { ...o, x: snapped.x, y: snapped.y } : o
        ),
      };
    },
    [snapCm]
  );

  const moveOpeningToPoint = useCallback(
    (openingId: string, point: Point2D) => {
      commit((prev) => applyOpeningPointUpdate(prev, openingId, point));
    },
    [applyOpeningPointUpdate, commit]
  );

  const beginDragTransaction = useCallback(() => {
    dragBeforeProjectRef.current = project;
  }, [project]);

  const previewMoveOpeningToPoint = useCallback(
    (openingId: string, point: Point2D) => {
      replaceWithoutHistory((prev) => applyOpeningPointUpdate(prev, openingId, point));
    },
    [applyOpeningPointUpdate, replaceWithoutHistory]
  );

  const commitDragTransaction = useCallback(() => {
    const before = dragBeforeProjectRef.current;
    dragBeforeProjectRef.current = null;
    if (!before) return;
    setHistory((prev) => {
      if (prev.present === before) return prev;
      return {
        past: [...prev.past, before].slice(-MAX_HISTORY),
        present: {
          ...prev.present,
          updatedAt: new Date().toISOString(),
        },
        future: [],
      };
    });
  }, []);

  // ── Elementos MEP ─────────────────────────────────────────────────────────

  const placeMepAtPoint = useCallback(
    (mepType: MepElementType, point: Point2D) => {
      const catalogItem = MEP_CATALOG_BY_TYPE[mepType];
      const snapped = snapPoint(point, snapCm);
      const wallMatch =
        catalogItem.mount === 'wall'
          ? findClosestRoomAndWall(snapped, activeRooms, 100)
          : null;
      const containingRoom =
        wallMatch?.room ?? activeRooms.find((r) => isPointInPolygon(snapped, r.polygon));

      const defaultHeight = getDefaultMepHeightCm(
        mepType,
        containingRoom?.roomType,
        containingRoom?.ceilingHeightCm ?? activeFloor.defaultCeilingHeightCm
      );

      const newElement: MepElement2D = {
        id: makeId('mep'),
        floorId: activeFloorId,
        roomId: containingRoom?.id,
        trade: catalogItem.trade,
        type: mepType,
        mount: catalogItem.mount,
        wallIndex: wallMatch?.projection.wallIndex,
        distanceFromCornerCm: wallMatch?.projection.distanceFromCornerCm,
        heightFromFloorCm: defaultHeight,
        x: wallMatch ? wallMatch.projection.projectedPoint.x : snapped.x,
        y: wallMatch ? wallMatch.projection.projectedPoint.y : snapped.y,
        lengthCm: catalogItem.defaultLengthCm,
        widthCm: catalogItem.defaultWidthCm,
        ip44: catalogItem.defaultIp44,
        rocker1Type:
          mepType === 'double_mixed' || mepType === 'switch_2' ? 'interruptor' : undefined,
        rocker2Type:
          mepType === 'double_mixed'
            ? 'conmutador'
            : mepType === 'switch_2'
              ? 'interruptor'
              : undefined,
        drainMount: isDrainElementType(mepType) ? getDefaultDrainMount(mepType) : undefined,
        drainDiameterMm: isDrainElementType(mepType)
          ? getDefaultDrainDiameterMm(mepType, containingRoom?.roomType)
          : undefined,
      };

      commit((prev) => ({
        ...prev,
        mepElements: [...prev.mepElements, newElement],
      }));
      setSelection({ kind: 'mep', id: newElement.id });
    },
    [activeFloor.defaultCeilingHeightCm, activeFloorId, activeRooms, commit, snapCm]
  );

  const updateMepElement = useCallback(
    (mepId: string, patch: Partial<MepElement2D>) => {
      commit((prev) => {
        const current = prev.mepElements.find((m) => m.id === mepId);
        if (!current) return prev;
        let updated: MepElement2D = { ...current, ...patch };
        if (patch.drainMount !== undefined && isDrainElementType(updated.type)) {
          updated.mount = patch.drainMount;
          if (patch.heightFromFloorCm === undefined) {
            updated.heightFromFloorCm = patch.drainMount === 'floor' ? 0 : 50;
          }
          if (patch.drainMount === 'wall' && updated.wallIndex === undefined) {
            const floorRooms = prev.rooms.filter((r) => r.floorId === updated.floorId);
            const targetRooms = updated.roomId
              ? floorRooms.filter((r) => r.id === updated.roomId)
              : floorRooms;
            const wallMatch = findClosestRoomAndWall(
              { x: updated.x, y: updated.y },
              targetRooms,
              250
            );
            if (wallMatch) {
              updated = {
                ...updated,
                roomId: wallMatch.room.id,
                wallIndex: wallMatch.projection.wallIndex,
                distanceFromCornerCm: wallMatch.projection.distanceFromCornerCm,
                x: wallMatch.projection.projectedPoint.x,
                y: wallMatch.projection.projectedPoint.y,
              };
            }
          }
        }
        if (
          updated.mount === 'wall' &&
          updated.roomId &&
          updated.wallIndex !== undefined &&
          updated.distanceFromCornerCm !== undefined &&
          (patch.wallIndex !== undefined ||
            patch.distanceFromCornerCm !== undefined ||
            patch.roomId !== undefined)
        ) {
          const room = prev.rooms.find((r) => r.id === updated.roomId);
          if (room) {
            const proj = projectOnWall(
              room.polygon,
              updated.wallIndex,
              updated.distanceFromCornerCm,
              0
            );
            updated = {
              ...updated,
              distanceFromCornerCm: proj.clampedDistanceCm,
              x: proj.x,
              y: proj.y,
            };
          }
        }
        return {
          ...prev,
          mepElements: prev.mepElements.map((m) => (m.id === mepId ? updated : m)),
        };
      });
    },
    [commit]
  );

  const moveMepToPoint = useCallback(
    (mepId: string, point: Point2D) => {
      const target = activeMep.find((m) => m.id === mepId);
      if (!target) return;
      const snapped = snapPoint(point, snapCm);

      if (target.mount === 'wall') {
        const wallMatch = findClosestRoomAndWall(snapped, activeRooms, 130);
        if (wallMatch) {
          commit((prev) => ({
            ...prev,
            mepElements: prev.mepElements.map((m) =>
              m.id === mepId
                ? {
                    ...m,
                    roomId: wallMatch.room.id,
                    wallIndex: wallMatch.projection.wallIndex,
                    distanceFromCornerCm: wallMatch.projection.distanceFromCornerCm,
                    x: wallMatch.projection.projectedPoint.x,
                    y: wallMatch.projection.projectedPoint.y,
                  }
                : m
            ),
          }));
          return;
        }
      }

      const containingRoom = activeRooms.find((r) => isPointInPolygon(snapped, r.polygon));
      commit((prev) => ({
        ...prev,
        mepElements: prev.mepElements.map((m) =>
          m.id === mepId
            ? {
                ...m,
                roomId: containingRoom?.id ?? m.roomId,
                x: snapped.x,
                y: snapped.y,
              }
            : m
        ),
      }));
    },
    [activeMep, activeRooms, commit, snapCm]
  );

  const flipMepToOppositeWall = useCallback(
    (mepId: string) => {
      commit((prev) => {
        const target = prev.mepElements.find((m) => m.id === mepId);
        if (!target) return prev;
        const floorRooms = prev.rooms.filter((r) => r.floorId === target.floorId);
        const adjacent = findSharedWallAdjacentRoom(
          target.roomId,
          target.wallIndex,
          { x: target.x, y: target.y },
          floorRooms
        );
        if (!adjacent) return prev;
        return {
          ...prev,
          mepElements: prev.mepElements.map((m) =>
            m.id === mepId
              ? {
                  ...m,
                  roomId: adjacent.room.id,
                  wallIndex: adjacent.wallIndex,
                  distanceFromCornerCm: adjacent.distanceFromCornerCm,
                  x: adjacent.projectedPoint.x,
                  y: adjacent.projectedPoint.y,
                }
              : m
          ),
        };
      });
    },
    [commit]
  );

  // ── Calco de imagen y proyecto global ────────────────────────────────────

  const setFloorUnderlay = useCallback(
    (underlay: BackgroundUnderlay | undefined) => {
      commit((prev) => {
        const nextUnderlays = { ...prev.underlays };
        if (underlay) {
          nextUnderlays[activeFloorId] = underlay;
        } else {
          delete nextUnderlays[activeFloorId];
        }
        return {
          ...prev,
          underlays: nextUnderlays,
        };
      });
    },
    [activeFloorId, commit]
  );

  const updateFloorUnderlay = useCallback(
    (patch: Partial<BackgroundUnderlay>) => {
      commit((prev) => {
        const current = prev.underlays[activeFloorId];
        if (!current) return prev;
        return {
          ...prev,
          underlays: {
            ...prev.underlays,
            [activeFloorId]: { ...current, ...patch },
          },
        };
      });
    },
    [activeFloorId, commit]
  );

  const importLidarToActiveFloor = useCallback(
    (rooms: Room2D[], openings: Opening2D[]) => {
      commit((prev) => ({
        ...prev,
        rooms: [...prev.rooms, ...rooms],
        openings: [...prev.openings, ...openings],
      }));
      if (rooms[0]) {
        setSelection({ kind: 'room', id: rooms[0].id });
      }
    },
    [commit]
  );

  const loadWholeProject = useCallback(
    (nextProject: FloorplanProject) => {
      const safeProject = ensureNormalizedProject(nextProject);
      commit(() => safeProject);
      setSelection(null);
      setToolMode({ kind: 'select' });
    },
    [commit]
  );

  const resetProjectEmpty = useCallback(() => {
    commit(() => createEmptyFloorplanProject());
    setSelection(null);
    setToolMode({ kind: 'select' });
  }, [commit]);

  const setContingencyPercent = useCallback(
    (percent: number) => {
      const clamped = Math.max(0, Math.min(50, Math.round(percent * 10) / 10));
      commit((prev) => ({
        ...prev,
        contingencyPercent: clamped,
      }));
    },
    [commit]
  );

  const addSnapshot = useCallback(
    (snapshot: Omit<FloorplanSnapshot, 'id' | 'createdAt'>) => {
      const nextItem: FloorplanSnapshot = {
        ...snapshot,
        id: makeId('snap'),
        createdAt: new Date().toISOString(),
      };
      commit((prev) => ({
        ...prev,
        snapshots: [nextItem, ...(prev.snapshots ?? [])].slice(0, 20),
      }));
      return nextItem;
    },
    [commit]
  );

  const removeSnapshot = useCallback(
    (snapshotId: string) => {
      commit((prev) => ({
        ...prev,
        snapshots: (prev.snapshots ?? []).filter((s) => s.id !== snapshotId),
      }));
    },
    [commit]
  );

  const toggleLayer = useCallback((key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  return {
    project,
    hydrated,
    activeFloor,
    activeFloorId,
    activeRooms,
    activeOpenings,
    activeMep,
    activeUnderlay,
    snapshots: project.snapshots ?? [],
    addSnapshot,
    removeSnapshot,
    contingencyPercent: project.contingencyPercent ?? 12,
    setContingencyPercent,
    selection,
    setSelection,
    toolMode,
    setToolMode,
    snapCm,
    setSnapCm,
    layers,
    toggleLayer,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo,
    redo,
    selectFloor,
    addFloor,
    updateFloor,
    deleteFloor,
    addRoom,
    updateRoom,
    calibrateRoomWall,
    moveRoom,
    placeOpeningAtPoint,
    updateOpening,
    moveOpeningToPoint,
    beginDragTransaction,
    previewMoveOpeningToPoint,
    commitDragTransaction,
    placeMepAtPoint,
    updateMepElement,
    moveMepToPoint,
    flipMepToOppositeWall,
    setFloorUnderlay,
    updateFloorUnderlay,
    importLidarToActiveFloor,
    loadWholeProject,
    resetProjectEmpty,
    deleteSelection,
  };
}
