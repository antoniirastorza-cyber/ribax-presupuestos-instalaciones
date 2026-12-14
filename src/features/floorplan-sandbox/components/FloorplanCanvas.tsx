import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  Check,
  Crosshair,
  FileJson,
  Hand,
  Image as ImageIcon,
  Maximize2,
  MousePointer,
  PenTool,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { NumericInput } from '../../../components/ui/SmartInputs';
import type {
  BackgroundUnderlay,
  ComputedRouteSegment,
  EditorSelection,
  EditorToolMode,
  LayerVisibility,
  MepElement2D,
  MepElementType,
  NormativeAlert,
  Opening2D,
  OpeningKind,
  Point2D,
  Room2D,
  RoomType,
  RouteLineKind,
  RoutingMode,
  SnapMode,
  WetZoneVolumeBounds,
} from '../types/floorplan';
import {
  SNAP_SCALE_OPTIONS,
  calculatePixelsPerCmFromTwoPoints,
  calculatePolygonAreaM2,
  computeDoorLeafGeometry,
  createFreePolygon,
  distanceBetween,
  formatMeters,
  getAdaptiveGridStepCm,
  getPolygonBounds,
  getPolygonCentroid,
  getRoomInwardSignY,
  getWallSegments,
  roundCm,
  snapPoint,
} from '../lib/geometry';
import {
  MEP_CATALOG_BY_TYPE,
  TRADE_META,
  resolveElementDrainDiameterMm,
  resolveElementDrainMount,
  resolveRoomHasFalseCeiling,
} from '../lib/mep-catalog';

interface FloorplanCanvasProps {
  rooms: Room2D[];
  openings: Opening2D[];
  mepElements: MepElement2D[];
  wetZones: WetZoneVolumeBounds[];
  routes: ComputedRouteSegment[];
  alerts: NormativeAlert[];
  focusTarget?: { x: number; y: number; nonce: number } | null;
  underlay?: BackgroundUnderlay;
  selection: EditorSelection;
  toolMode: EditorToolMode;
  snapCm: SnapMode;
  layers: LayerVisibility;
  floorRoutingMode?: RoutingMode;
  onSelect: (sel: EditorSelection) => void;
  onChangeToolMode: (mode: EditorToolMode) => void;
  onChangeSnap: (snap: SnapMode) => void;
  onAddFreeRoom: (name: string, roomType: RoomType, polygon: Point2D[]) => void;
  onMoveRoom: (roomId: string, dx: number, dy: number) => void;
  onCalibrateWall: (
    roomId: string,
    wallIndex: number,
    targetLengthCm: number,
    mode: 'uniform' | 'wall-only'
  ) => void;
  onPlaceOpening: (kind: OpeningKind, point: Point2D) => void;
  onMoveOpening: (openingId: string, point: Point2D) => void;
  onBeginDrag?: () => void;
  onPreviewMoveOpening?: (openingId: string, point: Point2D) => void;
  onCommitDrag?: () => void;
  onPlaceMep: (type: MepElementType, point: Point2D) => void;
  onMoveMep: (mepId: string, point: Point2D) => void;
  onCalibrateUnderlayScale: (pixelsPerCm: number) => void;
  onOpenLidarModal: () => void;
  onTriggerImageUpload: () => void;
  onLoadDemo: () => void;
  onRegisterSvgElement?: (el: SVGSVGElement | null) => void;
}

interface ViewBoxState {
  x: number;
  y: number;
  width: number;
  height: number;
}

type DragInteraction =
  | { kind: 'pan'; startClientX: number; startClientY: number; startViewBox: ViewBoxState }
  | { kind: 'room'; roomId: string; startWorld: Point2D; currentWorld: Point2D }
  | { kind: 'opening'; openingId: string; currentWorld: Point2D }
  | { kind: 'mep'; mepId: string; currentWorld: Point2D }
  | null;

interface LaserPopoverState {
  roomId: string;
  wallIndex: number;
  currentLengthCm: number;
  targetLengthCm: number;
  worldX: number;
  worldY: number;
}

const DEFAULT_VIEWBOX: ViewBoxState = { x: 0, y: 0, width: 1100, height: 760 };

const ROUTE_STYLE: Record<
  RouteLineKind,
  { color: string; dash?: string; width: number }
> = {
  elec_c1_lighting: { color: '#d97706', width: 2.5 },
  elec_c2_sockets: { color: '#2563eb', width: 2.5 },
  water_af: { color: '#06b6d4', width: 2.5 },
  water_acs: { color: '#dc2626', width: 2.5 },
  drain_pvc: { color: '#7c3aed', dash: '6 4', width: 3 },
  clima_refrig: { color: '#10b981', width: 2.5 },
  clima_heating: { color: '#ea580c', dash: '8 4', width: 2.5 },
};

export function FloorplanCanvas({
  rooms,
  openings,
  mepElements,
  wetZones,
  routes,
  alerts,
  focusTarget,
  underlay,
  selection,
  toolMode,
  snapCm,
  layers,
  floorRoutingMode = 'floor',
  onSelect,
  onChangeToolMode,
  onChangeSnap,
  onAddFreeRoom,
  onMoveRoom,
  onCalibrateWall,
  onPlaceOpening,
  onMoveOpening,
  onBeginDrag,
  onPreviewMoveOpening,
  onCommitDrag,
  onPlaceMep,
  onMoveMep,
  onCalibrateUnderlayScale,
  onOpenLidarModal,
  onTriggerImageUpload,
  onLoadDemo,
  onRegisterSvgElement,
}: FloorplanCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const touchPinchRef = useRef<{
    startDist: number;
    startMidX: number;
    startMidY: number;
    startViewBox: ViewBoxState;
  } | null>(null);
  const touchPanRef = useRef<{
    startClientX: number;
    startClientY: number;
    startViewBox: ViewBoxState;
  } | null>(null);
  const [viewBox, setViewBox] = useState<ViewBoxState>(DEFAULT_VIEWBOX);
  const [cursorWorld, setCursorWorld] = useState<Point2D | null>(null);
  const [drag, setDrag] = useState<DragInteraction>(null);

  // Dibujo de polígono libre
  const [draftVertices, setDraftVertices] = useState<Point2D[]>([]);

  // Calibración por 2 puntos sobre imagen
  const [calibPointsWorld, setCalibPointsWorld] = useState<Point2D[]>([]);
  const [calibRealCm, setCalibRealCm] = useState<number>(400);

  // Popover de metro láser sobre cota de pared
  const [laserPopover, setLaserPopover] = useState<LaserPopoverState | null>(null);
  const [prevToolKind, setPrevToolKind] = useState(toolMode.kind);
  const [hoveredRouteId, setHoveredRouteId] = useState<string | null>(null);
  const [prevFocusNonce, setPrevFocusNonce] = useState<number>(0);

  if (focusTarget && focusTarget.nonce !== prevFocusNonce) {
    setPrevFocusNonce(focusTarget.nonce);
    setViewBox((prev) => ({
      ...prev,
      x: roundCm(focusTarget.x - prev.width / 2),
      y: roundCm(focusTarget.y - prev.height / 2),
    }));
  }

  // Reiniciar borradores al cambiar de modo sin usar setState en efecto
  if (prevToolKind !== toolMode.kind) {
    setPrevToolKind(toolMode.kind);
    if (toolMode.kind !== 'draw-room' && draftVertices.length > 0) {
      setDraftVertices([]);
    }
    if (toolMode.kind !== 'calibrate-image' && calibPointsWorld.length > 0) {
      setCalibPointsWorld([]);
    }
  }

  const clientToWorld = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
      const rect = svg.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };

      // Mantener proporción xMidYMid meet equivalente
      const scaleX = viewBox.width / rect.width;
      const scaleY = viewBox.height / rect.height;
      const scale = Math.max(scaleX, scaleY);
      const renderedWidth = viewBox.width / scale;
      const renderedHeight = viewBox.height / scale;
      const offsetX = (rect.width - renderedWidth) / 2;
      const offsetY = (rect.height - renderedHeight) / 2;

      const worldX = viewBox.x + (clientX - rect.left - offsetX) * scale;
      const worldY = viewBox.y + (clientY - rect.top - offsetY) * scale;
      return { x: roundCm(worldX), y: roundCm(worldY) };
    },
    [viewBox]
  );

  const fitToContent = useCallback(() => {
    const allPts: Point2D[] = rooms.flatMap((r) => r.polygon);
    if (underlay) {
      const wCm = underlay.naturalWidthPx / underlay.pixelsPerCm;
      const hCm = underlay.naturalHeightPx / underlay.pixelsPerCm;
      allPts.push(
        { x: underlay.offsetXCm, y: underlay.offsetYCm },
        { x: underlay.offsetXCm + wCm, y: underlay.offsetYCm + hCm }
      );
    }
    if (allPts.length === 0) {
      setViewBox(DEFAULT_VIEWBOX);
      return;
    }
    const bounds = getPolygonBounds(allPts);
    const pad = 120;
    setViewBox({
      x: roundCm(bounds.minX - pad),
      y: roundCm(bounds.minY - pad),
      width: Math.max(400, roundCm(bounds.widthCm + pad * 2)),
      height: Math.max(300, roundCm(bounds.heightCm + pad * 2)),
    });
  }, [rooms, underlay]);

  const zoomBy = useCallback((factor: number, anchor?: Point2D) => {
    setViewBox((prev) => {
      const nextWidth = Math.max(150, Math.min(8000, prev.width * factor));
      const nextHeight = Math.max(120, Math.min(6000, prev.height * factor));
      const cx = anchor ? anchor.x : prev.x + prev.width / 2;
      const cy = anchor ? anchor.y : prev.y + prev.height / 2;
      const rx = (cx - prev.x) / prev.width;
      const ry = (cy - prev.y) / prev.height;
      return {
        x: roundCm(cx - rx * nextWidth),
        y: roundCm(cy - ry * nextHeight),
        width: roundCm(nextWidth),
        height: roundCm(nextHeight),
      };
    });
  }, []);

  const handleWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const worldPt = clientToWorld(e.clientX, e.clientY);
    const factor = e.deltaY > 0 ? 1.12 : 0.89;
    zoomBy(factor, worldPt);
  };

  const handleSvgTouchStart = (e: ReactTouchEvent<SVGSVGElement>) => {
    if (e.touches.length === 2) {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const startDist = Math.max(
        10,
        Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)
      );
      touchPanRef.current = null;
      setDrag(null);
      touchPinchRef.current = {
        startDist,
        startMidX: (t0.clientX + t1.clientX) / 2,
        startMidY: (t0.clientY + t1.clientY) / 2,
        startViewBox: viewBox,
      };
      return;
    }

    if (e.touches.length === 1) {
      const t0 = e.touches[0];
      const isBgTarget =
        e.target === svgRef.current || (e.target as Element).getAttribute('data-bg') === '1';
      if (toolMode.kind === 'pan' || (toolMode.kind === 'select' && isBgTarget)) {
        touchPanRef.current = {
          startClientX: t0.clientX,
          startClientY: t0.clientY,
          startViewBox: viewBox,
        };
      }
    }
  };

  const handleSvgTouchMove = (e: ReactTouchEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    if (e.touches.length === 2 && touchPinchRef.current) {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const currentDist = Math.max(
        10,
        Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)
      );
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const { startDist, startMidX, startMidY, startViewBox } = touchPinchRef.current;

      const factor = startDist / currentDist;
      const nextWidth = Math.max(150, Math.min(8000, startViewBox.width * factor));
      const nextHeight = Math.max(
        120,
        Math.min(6000, nextWidth * (startViewBox.height / startViewBox.width))
      );

      const startScale = Math.max(
        startViewBox.width / rect.width,
        startViewBox.height / rect.height
      );
      const startOffsetX = (rect.width - startViewBox.width / startScale) / 2;
      const startOffsetY = (rect.height - startViewBox.height / startScale) / 2;
      const anchorWorldX = startViewBox.x + (startMidX - rect.left - startOffsetX) * startScale;
      const anchorWorldY = startViewBox.y + (startMidY - rect.top - startOffsetY) * startScale;

      const nextScale = Math.max(nextWidth / rect.width, nextHeight / rect.height);
      const nextOffsetX = (rect.width - nextWidth / nextScale) / 2;
      const nextOffsetY = (rect.height - nextHeight / nextScale) / 2;

      setViewBox({
        x: roundCm(anchorWorldX - (midX - rect.left - nextOffsetX) * nextScale),
        y: roundCm(anchorWorldY - (midY - rect.top - nextOffsetY) * nextScale),
        width: roundCm(nextWidth),
        height: roundCm(nextHeight),
      });
      return;
    }

    if (e.touches.length === 1 && touchPanRef.current) {
      const t0 = e.touches[0];
      const { startClientX, startClientY, startViewBox } = touchPanRef.current;
      const scale = Math.max(
        startViewBox.width / rect.width,
        startViewBox.height / rect.height
      );
      const dxWorld = (t0.clientX - startClientX) * scale;
      const dyWorld = (t0.clientY - startClientY) * scale;
      setViewBox({
        ...startViewBox,
        x: roundCm(startViewBox.x - dxWorld),
        y: roundCm(startViewBox.y - dyWorld),
      });
    }
  };

  const handleSvgTouchEnd = (e: ReactTouchEvent<SVGSVGElement>) => {
    if (e.touches.length < 2) {
      touchPinchRef.current = null;
    }
    if (e.touches.length === 0) {
      touchPanRef.current = null;
    }
  };

  const finishFreePolygon = useCallback(
    (points: Point2D[]) => {
      if (toolMode.kind !== 'draw-room') return;
      const cleaned = createFreePolygon(points);
      if (cleaned.length >= 3) {
        onAddFreeRoom(toolMode.name, toolMode.roomType, cleaned);
        onChangeToolMode({ kind: 'select' });
      }
      setDraftVertices([]);
    },
    [onAddFreeRoom, onChangeToolMode, toolMode]
  );

  const handleSvgMouseDown = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (e.button === 1 || toolMode.kind === 'pan') {
      e.preventDefault();
      setDrag({
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startViewBox: viewBox,
      });
      return;
    }

    if (e.button !== 0) return;

    const rawWorld = clientToWorld(e.clientX, e.clientY);
    const snapped = snapPoint(rawWorld, snapCm);

    if (toolMode.kind === 'draw-room') {
      if (
        draftVertices.length >= 3 &&
        distanceBetween(draftVertices[0], snapped) <= 22
      ) {
        finishFreePolygon(draftVertices);
      } else {
        setDraftVertices((prev) => [...prev, snapped]);
      }
      return;
    }

    if (toolMode.kind === 'calibrate-image') {
      if (calibPointsWorld.length < 2) {
        setCalibPointsWorld((prev) => [...prev, rawWorld]);
      }
      return;
    }

    if (toolMode.kind === 'place-opening') {
      onPlaceOpening(toolMode.openingKind, rawWorld);
      return;
    }

    if (toolMode.kind === 'place-mep') {
      onPlaceMep(toolMode.mepType, rawWorld);
      return;
    }

    // En modo selección, clicar el fondo limpia selección y permite pan
    if (e.target === svgRef.current || (e.target as Element).getAttribute('data-bg') === '1') {
      onSelect(null);
      setLaserPopover(null);
      setDrag({
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startViewBox: viewBox,
      });
    }
  };

  const handleSvgMouseMove = (e: ReactMouseEvent<SVGSVGElement>) => {
    const worldPt = clientToWorld(e.clientX, e.clientY);
    setCursorWorld(snapPoint(worldPt, snapCm));

    if (!drag) return;

    if (drag.kind === 'pan') {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const scale = Math.max(
        drag.startViewBox.width / Math.max(1, rect.width),
        drag.startViewBox.height / Math.max(1, rect.height)
      );
      const dxWorld = (e.clientX - drag.startClientX) * scale;
      const dyWorld = (e.clientY - drag.startClientY) * scale;
      setViewBox({
        ...drag.startViewBox,
        x: roundCm(drag.startViewBox.x - dxWorld),
        y: roundCm(drag.startViewBox.y - dyWorld),
      });
      return;
    }

    if (drag.kind === 'room') {
      setDrag({ ...drag, currentWorld: worldPt });
      return;
    }

    if (drag.kind === 'opening') {
      setDrag({ ...drag, currentWorld: worldPt });
      onPreviewMoveOpening?.(drag.openingId, worldPt);
      return;
    }

    if (drag.kind === 'mep') {
      setDrag({ ...drag, currentWorld: worldPt });
    }
  };

  const handleSvgMouseUp = () => {
    if (!drag) return;

    if (drag.kind === 'room') {
      const dx = snapPoint(
        {
          x: drag.currentWorld.x - drag.startWorld.x,
          y: drag.currentWorld.y - drag.startWorld.y,
        },
        snapCm
      );
      if (Math.abs(dx.x) >= 1 || Math.abs(dx.y) >= 1) {
        onMoveRoom(drag.roomId, dx.x, dx.y);
      }
    } else if (drag.kind === 'opening') {
      if (onPreviewMoveOpening && onCommitDrag) {
        onCommitDrag();
      } else {
        onMoveOpening(drag.openingId, drag.currentWorld);
      }
    } else if (drag.kind === 'mep') {
      onMoveMep(drag.mepId, drag.currentWorld);
    }

    setDrag(null);
  };

  const applyTwoPointCalibration = () => {
    if (calibPointsWorld.length !== 2 || !underlay || calibRealCm <= 0) return;
    // Convertir puntos en cm actuales a píxeles originales de la imagen
    const p1Px: Point2D = {
      x: (calibPointsWorld[0].x - underlay.offsetXCm) * underlay.pixelsPerCm,
      y: (calibPointsWorld[0].y - underlay.offsetYCm) * underlay.pixelsPerCm,
    };
    const p2Px: Point2D = {
      x: (calibPointsWorld[1].x - underlay.offsetXCm) * underlay.pixelsPerCm,
      y: (calibPointsWorld[1].y - underlay.offsetYCm) * underlay.pixelsPerCm,
    };
    const nextPxPerCm = calculatePixelsPerCmFromTwoPoints(p1Px, p2Px, calibRealCm);
    onCalibrateUnderlayScale(nextPxPerCm);
    setCalibPointsWorld([]);
    onChangeToolMode({ kind: 'select' });
  };

  // Grid bounds visibles con paso adaptativo según escala de Imán
  const gridRange = useMemo(() => {
    const step = getAdaptiveGridStepCm(snapCm, viewBox.width);
    const startX = Math.floor(viewBox.x / step.majorCm) * step.majorCm - step.majorCm;
    const endX =
      Math.ceil((viewBox.x + viewBox.width) / step.majorCm) * step.majorCm + step.majorCm;
    const startY = Math.floor(viewBox.y / step.majorCm) * step.majorCm - step.majorCm;
    const endY =
      Math.ceil((viewBox.y + viewBox.height) / step.majorCm) * step.majorCm + step.majorCm;
    const xLines: number[] = [];
    const yLines: number[] = [];
    for (let x = startX; x <= endX; x += step.minorCm) xLines.push(x);
    for (let y = startY; y <= endY; y += step.minorCm) yLines.push(y);
    return {
      xLines,
      yLines,
      startX,
      endX,
      startY,
      endY,
      majorCm: step.majorCm,
    };
  }, [snapCm, viewBox]);

  const visibleMep = mepElements.filter((m) => layers[m.trade]);
  const visibleRoutes = useMemo(() => {
    return routes.filter((seg) => {
      if (seg.trade === 'electricidad') return layers.routingElectricidad;
      if (seg.trade === 'fontaneria') return layers.routingFontaneria;
      return layers.routingClima;
    });
  }, [layers.routingClima, layers.routingElectricidad, layers.routingFontaneria, routes]);

  const alertSeverityByElement = useMemo(() => {
    const map = new Map<string, 'critical' | 'warning'>();
    for (const a of alerts) {
      if (!a.elementId) continue;
      const prev = map.get(a.elementId);
      if (a.severity === 'critical' || !prev) {
        map.set(a.elementId, a.severity);
      }
    }
    return map;
  }, [alerts]);
  const zoomPercent = Math.round((DEFAULT_VIEWBOX.width / viewBox.width) * 100);
  const isEmptyCanvas =
    rooms.length === 0 && !underlay && toolMode.kind !== 'draw-room';

  return (
    <div className="flex flex-col flex-1 h-full min-w-0 bg-background select-none">
      {/* ── BARRA SUPERIOR INTEGRADA: MODO Y ESCALA DE IMÁN (CINTA DESLIZABLE EN MÓVIL) ── */}
      <div className="shrink-0 z-20 border-b border-border bg-card px-2.5 py-1.5 flex flex-nowrap items-center justify-between gap-2 overflow-x-auto overscroll-x-contain touch-pan-x">
        <div className="flex flex-nowrap items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onChangeToolMode({ kind: 'select' })}
            className={`shrink-0 flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              toolMode.kind === 'select'
                ? 'bg-primary text-primary-foreground'
                : 'text-foreground hover:bg-muted'
            }`}
          >
            <MousePointer className="w-3.5 h-3.5" />
            Seleccionar
          </button>
          <button
            type="button"
            onClick={() => onChangeToolMode({ kind: 'pan' })}
            className={`shrink-0 flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              toolMode.kind === 'pan'
                ? 'bg-primary text-primary-foreground'
                : 'text-foreground hover:bg-muted'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            Mover vista
          </button>
        </div>

        <label className="shrink-0 flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Imán:</span>
          <select
            aria-label="Escala de imán"
            value={snapCm}
            onChange={(e) => onChangeSnap(Number(e.target.value) as SnapMode)}
            className="px-2 py-1 rounded-md border border-border bg-background text-foreground font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {SNAP_SCALE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* ── ÁREA CENTRAL DEL LIENZO SVG ── */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
      {/* ── BANNER DE HERRAMIENTA ACTIVA (POLÍGONO / CALIBRACIÓN) ── */}
      {toolMode.kind === 'draw-room' && (
        <div className="absolute top-3 left-3 z-20 flex items-center gap-2 bg-primary text-primary-foreground px-3 py-1.5 rounded-lg shadow-md text-xs">
          <PenTool className="w-3.5 h-3.5" />
          <span>
            Clic para añadir vértices ({draftVertices.length} puntos).
          </span>
          {draftVertices.length >= 3 && (
            <button
              type="button"
              onClick={() => finishFreePolygon(draftVertices)}
              className="ml-2 px-2 py-0.5 rounded bg-background text-foreground font-semibold flex items-center gap-1"
            >
              <Check className="w-3 h-3" /> Cerrar estancia
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setDraftVertices([]);
              onChangeToolMode({ kind: 'select' });
            }}
            className="p-0.5 hover:opacity-80"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {toolMode.kind === 'calibrate-image' && (
        <div className="absolute top-3 left-3 z-20 bg-card border border-primary/50 rounded-lg shadow-lg p-3 text-xs space-y-2 max-w-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5 text-primary">
              <Crosshair className="w-3.5 h-3.5" />
              Calibración por 2 puntos ({calibPointsWorld.length}/2)
            </span>
            <button
              type="button"
              onClick={() => {
                setCalibPointsWorld([]);
                onChangeToolMode({ kind: 'select' });
              }}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {calibPointsWorld.length < 2 ? (
            <p className="text-muted-foreground">
              Marca dos puntos sobre una medida conocida de la imagen (ej. hoja de puerta o pared acotada).
            </p>
          ) : (
            <div className="space-y-2">
              <label className="block text-muted-foreground">
                Medida real entre ambos puntos:
              </label>
              <NumericInput
                value={calibRealCm}
                onChange={setCalibRealCm}
                min={10}
                suffix="cm"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCalibRealCm(82)}
                  className="px-2 py-0.5 rounded border border-border bg-muted/40 font-mono"
                >
                  Puerta 82 cm
                </button>
                <button
                  type="button"
                  onClick={() => setCalibRealCm(400)}
                  className="px-2 py-0.5 rounded border border-border bg-muted/40 font-mono"
                >
                  Pared 400 cm
                </button>
                <button
                  type="button"
                  onClick={applyTwoPointCalibration}
                  className="ml-auto px-3 py-1 rounded bg-primary text-primary-foreground font-semibold"
                >
                  Aplicar escala
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── POPOVER METRO LÁSER SOBRE PARED ── */}
      {laserPopover && (
        <div className="absolute top-3 right-3 z-30 w-64 bg-card border border-primary/50 rounded-xl shadow-xl p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-foreground">
              Metro láser · Pared {laserPopover.wallIndex + 1}
            </span>
            <button
              type="button"
              onClick={() => setLaserPopover(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Medida actual: <span className="font-mono">{laserPopover.currentLengthCm} cm</span>
          </p>
          <NumericInput
            value={laserPopover.targetLengthCm}
            onChange={(val) =>
              setLaserPopover((prev) => (prev ? { ...prev, targetLengthCm: val } : null))
            }
            min={20}
            max={10000}
            suffix="cm"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onCalibrateWall(
                  laserPopover.roomId,
                  laserPopover.wallIndex,
                  laserPopover.targetLengthCm,
                  'wall-only'
                );
                setLaserPopover(null);
              }}
              className="px-2 py-1.5 rounded-lg border border-border bg-background hover:bg-muted font-medium"
            >
              Solo pared
            </button>
            <button
              type="button"
              onClick={() => {
                onCalibrateWall(
                  laserPopover.roomId,
                  laserPopover.wallIndex,
                  laserPopover.targetLengthCm,
                  'uniform'
                );
                setLaserPopover(null);
              }}
              className="px-2 py-1.5 rounded-lg bg-primary text-primary-foreground font-semibold"
            >
              Reescalar sala
            </button>
          </div>
        </div>
      )}

      {/* ── ESTADO VACÍO SIN DATOS FALSOS ── */}
      {isEmptyCanvas && (
        <div className="absolute inset-0 z-10 pointer-events-none flex items-center justify-center p-4">
          <div className="pointer-events-auto max-w-md w-full rounded-2xl border border-border bg-card/95 backdrop-blur p-6 shadow-lg text-center space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-foreground">
                Lienzo 2D limpio listo para obra
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Crea una estancia paramétrica en el panel izquierdo, importa un escaneo LiDAR (Apple RoomPlan / OpenPlan3D) o carga una foto de plano para calcar a escala real.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onOpenLidarModal}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium"
              >
                <FileJson className="w-3.5 h-3.5 text-primary" />
                Importar LiDAR JSON
              </button>
              <button
                type="button"
                onClick={onTriggerImageUpload}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium"
              >
                <ImageIcon className="w-3.5 h-3.5 text-primary" />
                Cargar imagen plano
              </button>
            </div>
            <div className="pt-2 border-t border-border flex items-center justify-center">
              <button
                type="button"
                onClick={onLoadDemo}
                className="flex items-center gap-1.5 text-xs text-primary hover:underline font-medium"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Cargar plano de prueba
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── LIENZO VECTORIAL SVG DE ALTA PRECISIÓN ── */}
      <svg
        ref={(el) => {
          svgRef.current = el;
          onRegisterSvgElement?.(el);
        }}
        viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
        onWheel={handleWheel}
        onTouchStart={handleSvgTouchStart}
        onTouchMove={handleSvgTouchMove}
        onTouchEnd={handleSvgTouchEnd}
        onTouchCancel={handleSvgTouchEnd}
        onMouseDown={handleSvgMouseDown}
        onMouseMove={handleSvgMouseMove}
        onMouseUp={handleSvgMouseUp}
        onMouseLeave={handleSvgMouseUp}
        style={{ touchAction: 'none' }}
        className={`w-full h-full block touch-none ${
          toolMode.kind === 'pan' || drag?.kind === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : toolMode.kind === 'select'
              ? 'cursor-default'
              : 'cursor-crosshair'
        }`}
      >
        <rect
          data-bg="1"
          x={viewBox.x - 2000}
          y={viewBox.y - 2000}
          width={viewBox.width + 4000}
          height={viewBox.height + 4000}
          fill="transparent"
        />

        {/* Capa: Rejilla métrica */}
        {layers.grid && (
          <g className="pointer-events-none">
            {gridRange.xLines.map((x) => {
              const isMajor = x % gridRange.majorCm === 0;
              return (
                <line
                  key={`gx-${x}`}
                  x1={x}
                  y1={gridRange.startY}
                  x2={x}
                  y2={gridRange.endY}
                  stroke="currentColor"
                  strokeOpacity={isMajor ? 0.14 : 0.05}
                  strokeWidth={isMajor ? 1.2 : 0.6}
                />
              );
            })}
            {gridRange.yLines.map((y) => {
              const isMajor = y % gridRange.majorCm === 0;
              return (
                <line
                  key={`gy-${y}`}
                  x1={gridRange.startX}
                  y1={y}
                  x2={gridRange.endX}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={isMajor ? 0.14 : 0.05}
                  strokeWidth={isMajor ? 1.2 : 0.6}
                />
              );
            })}
          </g>
        )}

        {/* Capa: Imagen de fondo calibrada */}
        {layers.underlay && underlay && (
          <image
            href={underlay.dataUrl}
            x={underlay.offsetXCm}
            y={underlay.offsetYCm}
            width={underlay.naturalWidthPx / underlay.pixelsPerCm}
            height={underlay.naturalHeightPx / underlay.pixelsPerCm}
            opacity={underlay.opacity}
            preserveAspectRatio="none"
            className="pointer-events-none"
          />
        )}

        {/* Capa: Estancias y muros */}
        {rooms.map((room) => {
          const isSelected = selection?.kind === 'room' && selection.id === room.id;
          const isDraggingThis = drag?.kind === 'room' && drag.roomId === room.id;
          const dragDelta = isDraggingThis
            ? snapPoint(
                {
                  x: drag.currentWorld.x - drag.startWorld.x,
                  y: drag.currentWorld.y - drag.startWorld.y,
                },
                snapCm
              )
            : { x: 0, y: 0 };

          const shiftedPoly = room.polygon.map((p) => ({
            x: p.x + dragDelta.x,
            y: p.y + dragDelta.y,
          }));
          const pointsStr = shiftedPoly.map((p) => `${p.x},${p.y}`).join(' ');
          const centroid = getPolygonCentroid(shiftedPoly);
          const areaM2 = calculatePolygonAreaM2(room.polygon);
          const segments = getWallSegments(shiftedPoly);
          const roomHasFT = resolveRoomHasFalseCeiling(room, {
            routingMode: floorRoutingMode,
          });

          return (
            <g key={room.id}>
              <polygon
                points={pointsStr}
                fill={room.color}
                fillOpacity={isSelected ? 0.22 : 0.12}
                stroke={isSelected ? 'hsl(var(--primary))' : 'hsl(var(--foreground))'}
                strokeWidth={Math.max(6, room.wallThicknessCm)}
                strokeLinejoin="miter"
                className="cursor-move transition-opacity"
                onMouseDown={(e) => {
                  if (toolMode.kind !== 'select' || e.button !== 0) return;
                  e.stopPropagation();
                  onSelect({ kind: 'room', id: room.id });
                  const worldPt = clientToWorld(e.clientX, e.clientY);
                  setDrag({
                    kind: 'room',
                    roomId: room.id,
                    startWorld: worldPt,
                    currentWorld: worldPt,
                  });
                }}
              />

              {/* Etiqueta central de estancia */}
              <g className="pointer-events-none">
                <text
                  x={centroid.x}
                  y={centroid.y - 4}
                  textAnchor="middle"
                  className="fill-foreground font-semibold"
                  style={{ fontSize: '16px' }}
                >
                  {room.name}
                  {roomHasFT ? ' · FT' : ''}
                </text>
                <text
                  x={centroid.x}
                  y={centroid.y + 15}
                  textAnchor="middle"
                  className="fill-muted-foreground font-mono"
                  style={{ fontSize: '13px' }}
                >
                  {areaM2.toFixed(2)} m²
                </text>
              </g>

              {/* Cotas clickables por pared */}
              {layers.dimensions &&
                segments.map((seg) => {
                  const labelX = seg.midPoint.x + seg.normalOutward.x * 22;
                  const labelY = seg.midPoint.y + seg.normalOutward.y * 22;
                  return (
                    <g
                      key={`${room.id}-dim-${seg.wallIndex}`}
                      className="cursor-pointer"
                      onMouseDown={(e) => {
                        if (toolMode.kind !== 'select' || e.button !== 0) return;
                        e.stopPropagation();
                        onSelect({ kind: 'room', id: room.id });
                        setLaserPopover({
                          roomId: room.id,
                          wallIndex: seg.wallIndex,
                          currentLengthCm: seg.lengthCm,
                          targetLengthCm: seg.lengthCm,
                          worldX: labelX,
                          worldY: labelY,
                        });
                      }}
                    >
                      <rect
                        x={labelX - 28}
                        y={labelY - 10}
                        width={56}
                        height={18}
                        rx={4}
                        className="fill-card stroke-border"
                        strokeWidth={1}
                      />
                      <text
                        x={labelX}
                        y={labelY + 3}
                        textAnchor="middle"
                        className="fill-foreground font-mono font-semibold"
                        style={{ fontSize: '11px' }}
                      >
                        {formatMeters(seg.lengthCm)}
                      </text>
                    </g>
                  );
                })}
            </g>
          );
        })}

        {/* Capa: Volúmenes de seguridad en baños (REBT ITC-BT-27) */}
        {layers.wetZones &&
          wetZones.map((wz) => (
            <g key={`wz-${wz.sourceElementId}`} className="pointer-events-none">
              <rect
                x={wz.v3Rect.x}
                y={wz.v3Rect.y}
                width={wz.v3Rect.width}
                height={wz.v3Rect.height}
                rx={6}
                fill="#06b6d4"
                fillOpacity={0.04}
                stroke="#0891b2"
                strokeOpacity={0.35}
                strokeWidth={1.2}
                strokeDasharray="8 6"
              />
              <rect
                x={wz.v2Rect.x}
                y={wz.v2Rect.y}
                width={wz.v2Rect.width}
                height={wz.v2Rect.height}
                rx={6}
                fill="#f59e0b"
                fillOpacity={0.12}
                stroke="#d97706"
                strokeOpacity={0.8}
                strokeWidth={1.8}
                strokeDasharray="6 4"
              />
              <text
                x={wz.v2Rect.x + 6}
                y={wz.v2Rect.y + 13}
                fill="#b45309"
                className="font-mono font-bold"
                style={{ fontSize: '9.5px' }}
              >
                V2 (60cm)
              </text>
              <text
                x={wz.v1Rect.x + 6}
                y={wz.v1Rect.y + 13}
                fill="#0e7490"
                className="font-mono font-bold"
                style={{ fontSize: '9.5px' }}
              >
                V1
              </text>
            </g>
          ))}

        {/* Capa: Trazados ortogonales (C1, C2, AF, ACS, PVC, Clima) */}
        {visibleRoutes.map((seg) => {
          const baseStyle = ROUTE_STYLE[seg.kind];
          const drainWidth =
            seg.kind === 'drain_pvc'
              ? seg.diameterMm === 110
                ? 5.2
                : seg.diameterMm === 50
                  ? 3.4
                  : 2.3
              : baseStyle.width;
          const drainColor =
            seg.kind === 'drain_pvc' && seg.diameterMm === 110
              ? '#6d28d9'
              : seg.kind === 'drain_pvc' && seg.diameterMm === 50
                ? '#7c3aed'
                : seg.kind === 'drain_pvc'
                  ? '#9333ea'
                  : baseStyle.color;
          const isHovered = hoveredRouteId === seg.id;
          const isLinkedToSelection =
            selection?.kind === 'mep' &&
            (seg.fromElementId === selection.id || seg.toElementId === selection.id);
          const showBadge = isHovered || isLinkedToSelection;
          const showDrainDiamPill =
            !showBadge &&
            seg.kind === 'drain_pvc' &&
            Boolean(seg.diameterMm) &&
            (seg.diameterMm === 110 || seg.diameterMm === 50) &&
            seg.horizontalMeters >= 0.25 &&
            viewBox.width < 1600;
          const midIdx = Math.floor(seg.points.length / 2);
          const midPt =
            seg.points.length >= 2
              ? {
                  x: (seg.points[midIdx - 1].x + seg.points[midIdx].x) / 2,
                  y: (seg.points[midIdx - 1].y + seg.points[midIdx].y) / 2,
                }
              : seg.points[0];

          return (
            <g
              key={seg.id}
              onMouseEnter={() => setHoveredRouteId(seg.id)}
              onMouseLeave={() =>
                setHoveredRouteId((curr) => (curr === seg.id ? null : curr))
              }
            >
              <polyline
                points={seg.points.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke={drainColor}
                strokeWidth={showBadge ? drainWidth + 1.8 : drainWidth}
                strokeOpacity={showBadge ? 1 : 0.82}
                strokeDasharray={baseStyle.dash}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {/* Hitbox invisible más ancho para hover cómodo */}
              <polyline
                points={seg.points.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke="transparent"
                strokeWidth={12}
              />
              {showDrainDiamPill && midPt && seg.diameterMm && (
                <g
                  transform={`translate(${midPt.x}, ${midPt.y - 10})`}
                  className="pointer-events-none"
                >
                  <rect
                    x={-16}
                    y={-7}
                    width={32}
                    height={13}
                    rx={3}
                    className="fill-card stroke-violet-500/50"
                    strokeWidth={0.8}
                  />
                  <text
                    x={0}
                    y={2.5}
                    textAnchor="middle"
                    fill={drainColor}
                    className="font-mono font-bold"
                    style={{ fontSize: '8px' }}
                  >
                    Ø{seg.diameterMm}
                  </text>
                </g>
              )}
              {showBadge && midPt && (
                <g
                  transform={`translate(${midPt.x}, ${midPt.y - 12})`}
                  className="pointer-events-none"
                >
                  <rect
                    x={seg.diameterMm ? -44 : -30}
                    y={-9}
                    width={seg.diameterMm ? 88 : 60}
                    height={16}
                    rx={4}
                    className="fill-card stroke-border"
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={2.5}
                    textAnchor="middle"
                    fill={drainColor}
                    className="font-mono font-bold"
                    style={{ fontSize: '9.5px' }}
                  >
                    {seg.diameterMm
                      ? `Ø${seg.diameterMm} · ${seg.netMeters.toFixed(2)} m`
                      : `${seg.netMeters.toFixed(2)} m`}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Capa: Aberturas (puertas, huecos abiertos, ventanas, pilares, bajantes) */}
        {layers.openings &&
          openings.map((op) => {
            const isSelected = selection?.kind === 'opening' && selection.id === op.id;
            const pos =
              drag?.kind === 'opening' && drag.openingId === op.id && !onPreviewMoveOpening
                ? drag.currentWorld
                : { x: op.x, y: op.y };

            let angleDeg = 0;
            let inwardSignY: 1 | -1 = 1;
            let wallCutThickCm = 16;
            if (op.roomId && op.wallIndex !== undefined) {
              const r = rooms.find((rm) => rm.id === op.roomId);
              if (r) {
                inwardSignY = getRoomInwardSignY(r.polygon);
                wallCutThickCm = Math.max(14, r.wallThicknessCm + 4);
                const seg = getWallSegments(r.polygon)[op.wallIndex];
                if (seg) {
                  angleDeg = (seg.angleRad * 180) / Math.PI;
                }
              }
            }

            const w = op.widthCm;
            const halfW = w / 2;
            const doorLeaf =
              op.kind === 'door'
                ? computeDoorLeafGeometry(w, op.doorSwing ?? 'inward-left', inwardSignY)
                : null;

            return (
              <g
                key={op.id}
                transform={`translate(${pos.x}, ${pos.y}) rotate(${angleDeg})`}
                className="cursor-grab active:cursor-grabbing"
                onMouseDown={(e) => {
                  if (toolMode.kind !== 'select' || e.button !== 0) return;
                  e.stopPropagation();
                  onSelect({ kind: 'opening', id: op.id });
                  onBeginDrag?.();
                  setDrag({ kind: 'opening', openingId: op.id, currentWorld: pos });
                }}
              >
                {op.kind === 'door' && doorLeaf && (
                  <>
                    <rect
                      x={-halfW}
                      y={-wallCutThickCm / 2}
                      width={w}
                      height={wallCutThickCm}
                      className="fill-background"
                    />
                    {doorLeaf.isSliding ? (
                      <line
                        x1={-halfW}
                        y1={0}
                        x2={halfW}
                        y2={0}
                        stroke="#b45309"
                        strokeWidth={4}
                      />
                    ) : (
                      <>
                        <line
                          x1={doorLeaf.hingeX}
                          y1={doorLeaf.hingeY}
                          x2={doorLeaf.tipX}
                          y2={doorLeaf.tipY}
                          stroke="#b45309"
                          strokeWidth={3.5}
                          strokeLinecap="round"
                        />
                        <circle
                          cx={doorLeaf.hingeX}
                          cy={doorLeaf.hingeY}
                          r={3}
                          fill="#b45309"
                        />
                        <path
                          d={doorLeaf.arcPath}
                          fill="none"
                          stroke="#b45309"
                          strokeWidth={1.5}
                          strokeDasharray="4 4"
                        />
                      </>
                    )}
                  </>
                )}

                {op.kind === 'passage' && (
                  <>
                    <rect
                      x={-halfW}
                      y={-wallCutThickCm / 2}
                      width={w}
                      height={wallCutThickCm}
                      className="fill-background"
                    />
                    <line
                      x1={-halfW}
                      y1={-wallCutThickCm / 2}
                      x2={-halfW}
                      y2={wallCutThickCm / 2}
                      stroke="hsl(var(--foreground))"
                      strokeWidth={1.5}
                      strokeDasharray="3 2"
                      strokeOpacity={0.6}
                    />
                    <line
                      x1={halfW}
                      y1={-wallCutThickCm / 2}
                      x2={halfW}
                      y2={wallCutThickCm / 2}
                      stroke="hsl(var(--foreground))"
                      strokeWidth={1.5}
                      strokeDasharray="3 2"
                      strokeOpacity={0.6}
                    />
                    <line
                      x1={-halfW}
                      y1={0}
                      x2={halfW}
                      y2={0}
                      stroke="#64748b"
                      strokeWidth={1.2}
                      strokeDasharray="5 4"
                      strokeOpacity={0.55}
                    />
                  </>
                )}

                {op.kind === 'window' && (
                  <>
                    <rect
                      x={-halfW}
                      y={-7}
                      width={w}
                      height={14}
                      className="fill-sky-100 dark:fill-sky-950"
                      stroke="#0284c7"
                      strokeWidth={2}
                    />
                    <line
                      x1={-halfW}
                      y1={0}
                      x2={halfW}
                      y2={0}
                      stroke="#0284c7"
                      strokeWidth={2}
                    />
                  </>
                )}

                {op.kind === 'pillar' && (
                  <rect
                    x={-halfW}
                    y={-(op.depthCm ?? w) / 2}
                    width={w}
                    height={op.depthCm ?? w}
                    fill="#475569"
                    stroke="hsl(var(--foreground))"
                    strokeWidth={2}
                  />
                )}

                {op.kind === 'downspout' && (
                  <g>
                    <circle
                      cx={0}
                      cy={0}
                      r={Math.max(10, halfW)}
                      fill="#0e7490"
                      fillOpacity={0.25}
                      stroke="#0e7490"
                      strokeWidth={2.5}
                    />
                    <line x1={-7} y1={-7} x2={7} y2={7} stroke="#0e7490" strokeWidth={2} />
                    <line x1={-7} y1={7} x2={7} y2={-7} stroke="#0e7490" strokeWidth={2} />
                  </g>
                )}

                {isSelected && (
                  <rect
                    x={-halfW - 6}
                    y={-14}
                    width={w + 12}
                    height={28}
                    rx={4}
                    fill="none"
                    stroke="hsl(var(--primary))"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                  />
                )}
              </g>
            );
          })}

        {/* Capa: Elementos MEP por gremio */}
        {visibleMep.map((el) => {
          const isSelected = selection?.kind === 'mep' && selection.id === el.id;
          const alertSeverity = alertSeverityByElement.get(el.id);
          const pos =
            drag?.kind === 'mep' && drag.mepId === el.id
              ? drag.currentWorld
              : { x: el.x, y: el.y };
          const meta = MEP_CATALOG_BY_TYPE[el.type];
          const color = TRADE_META[el.trade].color;

          // Desplazar visualmente hacia la cara interior de la estancia anclada para distinguir lados del tabique
          let visualPos = pos;
          let isWallAnchoredOffset = false;
          if (
            !(drag?.kind === 'mep' && drag.mepId === el.id) &&
            el.mount === 'wall' &&
            el.roomId &&
            el.wallIndex !== undefined
          ) {
            const anchoredRoom = rooms.find((rm) => rm.id === el.roomId);
            const seg = anchoredRoom ? getWallSegments(anchoredRoom.polygon)[el.wallIndex] : undefined;
            if (seg) {
              visualPos = {
                x: roundCm(pos.x + seg.normalInward.x * 11),
                y: roundCm(pos.y + seg.normalInward.y * 11),
              };
              isWallAnchoredOffset = true;
            }
          }

          return (
            <g key={el.id}>
              {isWallAnchoredOffset && (
                <g className="pointer-events-none">
                  <line
                    x1={pos.x}
                    y1={pos.y}
                    x2={visualPos.x}
                    y2={visualPos.y}
                    stroke={color}
                    strokeWidth={2}
                    strokeOpacity={0.8}
                  />
                  <circle cx={pos.x} cy={pos.y} r={3} fill={color} />
                </g>
              )}
              <g
                transform={`translate(${visualPos.x}, ${visualPos.y})`}
                className="cursor-grab active:cursor-grabbing"
                onMouseDown={(e) => {
                  if (toolMode.kind !== 'select' || e.button !== 0) return;
                  e.stopPropagation();
                  onSelect({ kind: 'mep', id: el.id });
                  setDrag({ kind: 'mep', mepId: el.id, currentWorld: pos });
                }}
              >
              {alertSeverity && (
                <circle
                  cx={0}
                  cy={0}
                  r={20}
                  fill="none"
                  stroke={alertSeverity === 'critical' ? '#ef4444' : '#f59e0b'}
                  strokeWidth={2.5}
                  className={alertSeverity === 'critical' ? 'animate-pulse' : undefined}
                />
              )}

              {isSelected && (
                <circle
                  cx={0}
                  cy={0}
                  r={22}
                  fill="none"
                  stroke="hsl(var(--primary))"
                  strokeWidth={2.5}
                  strokeDasharray="4 3"
                />
              )}

              {el.type === 'bathtub_shower' ? (
                <g>
                  <rect
                    x={-(el.lengthCm ?? 140) / 2}
                    y={-(el.widthCm ?? 75) / 2}
                    width={el.lengthCm ?? 140}
                    height={el.widthCm ?? 75}
                    rx={6}
                    fill={color}
                    fillOpacity={0.14}
                    stroke={color}
                    strokeWidth={2.5}
                  />
                  <circle
                    cx={(el.lengthCm ?? 140) / 2 - 22}
                    cy={0}
                    r={6.5}
                    fill="#7c3aed"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                </g>
              ) : el.type === 'wc_drain' ? (
                <g>
                  <rect
                    x={-18}
                    y={-14}
                    width={36}
                    height={28}
                    rx={9}
                    fill="#6d28d9"
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                  <circle
                    cx={0}
                    cy={0}
                    r={18}
                    fill="none"
                    stroke="#6d28d9"
                    strokeWidth={1.2}
                    strokeDasharray="3 2"
                  />
                </g>
              ) : el.type === 'bidet_drain' ? (
                <g>
                  <ellipse
                    cx={0}
                    cy={0}
                    rx={15}
                    ry={11}
                    fill="#8b5cf6"
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                </g>
              ) : el.type === 'siphon_box' ? (
                <g>
                  <circle
                    cx={0}
                    cy={0}
                    r={14}
                    fill="none"
                    stroke="#5b21b6"
                    strokeWidth={1.6}
                    strokeDasharray="3 2"
                  />
                  <circle
                    cx={0}
                    cy={0}
                    r={10.5}
                    fill="#5b21b6"
                    stroke="#ffffff"
                    strokeWidth={1.8}
                  />
                </g>
              ) : el.type === 'main_drain_downspout' ? (
                <g>
                  <circle
                    cx={0}
                    cy={0}
                    r={16}
                    fill="#0e7490"
                    fillOpacity={0.18}
                    stroke="#0e7490"
                    strokeWidth={1.6}
                    strokeDasharray="3 2"
                  />
                  <circle
                    cx={0}
                    cy={0}
                    r={12}
                    fill="#0e7490"
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                </g>
              ) : el.type === 'drain_pvc' ? (
                resolveElementDrainMount(el) === 'floor' ? (
                  <g>
                    <circle
                      cx={0}
                      cy={0}
                      r={14}
                      fill="none"
                      stroke="#7c3aed"
                      strokeWidth={1.5}
                      strokeDasharray="3 2"
                    />
                    <circle
                      cx={0}
                      cy={0}
                      r={11}
                      fill="#7c3aed"
                      stroke="#ffffff"
                      strokeWidth={1.8}
                    />
                  </g>
                ) : (
                  <rect
                    x={-13}
                    y={-12}
                    width={26}
                    height={24}
                    rx={4}
                    fill="#7c3aed"
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                )
              ) : el.type === 'led_strip' ? (
                <line
                  x1={-(el.lengthCm ?? 120) / 2}
                  y1={0}
                  x2={(el.lengthCm ?? 120) / 2}
                  y2={0}
                  stroke={color}
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeDasharray="8 4"
                />
              ) : (
                <circle
                  cx={0}
                  cy={0}
                  r={14}
                  fill={color}
                  stroke="#ffffff"
                  strokeWidth={2}
                />
              )}

              <text
                x={0}
                y={el.type === 'wc_drain' ? 2 : 4}
                textAnchor="middle"
                fill={el.type === 'bathtub_shower' ? color : '#ffffff'}
                className="font-mono font-bold pointer-events-none"
                style={{ fontSize: el.type === 'siphon_box' ? '8px' : '9px' }}
              >
                {meta?.shortCode ?? 'MEP'}
              </text>
              {(el.type === 'wc_drain' ||
                el.type === 'drain_pvc' ||
                el.type === 'main_drain_downspout') && (
                <text
                  x={0}
                  y={el.type === 'wc_drain' ? 11 : 20}
                  textAnchor="middle"
                  fill={
                    el.type === 'wc_drain'
                      ? '#e9d5ff'
                      : el.type === 'main_drain_downspout'
                        ? '#0e7490'
                        : '#6d28d9'
                  }
                  className="font-mono font-bold pointer-events-none"
                  style={{ fontSize: '7px' }}
                >
                  {el.type === 'main_drain_downspout'
                    ? 'Ø110'
                    : `Ø${resolveElementDrainDiameterMm(el, rooms.find((rm) => rm.id === el.roomId)?.roomType)}`}
                </text>
              )}

              {el.ip44 && (
                <g transform="translate(12, -14)" className="pointer-events-none">
                  <rect width={24} height={11} rx={3} fill="#0891b2" />
                  <text
                    x={12}
                    y={8}
                    textAnchor="middle"
                    fill="#ffffff"
                    className="font-mono font-bold"
                    style={{ fontSize: '7.5px' }}
                  >
                    IP44
                  </text>
                </g>
              )}
              </g>
            </g>
          );
        })}

        {/* Borrador de polígono libre */}
        {toolMode.kind === 'draw-room' && draftVertices.length > 0 && (
          <g className="pointer-events-none">
            <polyline
              points={[...draftVertices, ...(cursorWorld ? [cursorWorld] : [])]
                .map((p) => `${p.x},${p.y}`)
                .join(' ')}
              fill="none"
              stroke="hsl(var(--primary))"
              strokeWidth={4}
              strokeDasharray="6 4"
            />
            {draftVertices.map((v, i) => (
              <circle
                key={`dv-${i}`}
                cx={v.x}
                cy={v.y}
                r={i === 0 ? 8 : 5}
                fill={i === 0 ? '#10b981' : 'hsl(var(--primary))'}
                stroke="#ffffff"
                strokeWidth={2}
              />
            ))}
            {cursorWorld && (
              <text
                x={cursorWorld.x + 12}
                y={cursorWorld.y - 12}
                className="fill-primary font-mono font-bold"
                style={{ fontSize: '12px' }}
              >
                {formatMeters(
                  distanceBetween(draftVertices[draftVertices.length - 1], cursorWorld)
                )}
              </text>
            )}
          </g>
        )}

        {/* Puntos de calibración de imagen */}
        {toolMode.kind === 'calibrate-image' && calibPointsWorld.length > 0 && (
          <g className="pointer-events-none">
            {calibPointsWorld.length === 2 && (
              <line
                x1={calibPointsWorld[0].x}
                y1={calibPointsWorld[0].y}
                x2={calibPointsWorld[1].x}
                y2={calibPointsWorld[1].y}
                stroke="#ef4444"
                strokeWidth={3}
                strokeDasharray="6 4"
              />
            )}
            {calibPointsWorld.map((pt, idx) => (
              <circle
                key={`cp-${idx}`}
                cx={pt.x}
                cy={pt.y}
                r={7}
                fill="#ef4444"
                stroke="#ffffff"
                strokeWidth={2}
              />
            ))}
          </g>
        )}
      </svg>

      {/* ── CONTROLES TÁCTILES VISIBLES DE ZOOM Y CENTRADO SOBRE EL LIENZO 2D ── */}
      <div
        className="absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-xl border border-border bg-card/95 backdrop-blur p-1 shadow-md"
        aria-label="Controles táctiles de zoom y centrado"
      >
        <button
          type="button"
          onClick={() => zoomBy(0.82)}
          title="Ampliar plano"
          aria-label="Ampliar plano"
          className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-muted active:bg-muted text-foreground font-bold text-lg touch-manipulation"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1.22)}
          title="Reducir plano"
          aria-label="Reducir plano"
          className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-muted active:bg-muted text-foreground font-bold text-lg touch-manipulation"
        >
          −
        </button>
        <button
          type="button"
          onClick={fitToContent}
          title="Ajustar y centrar plano"
          aria-label="Ajustar y centrar plano"
          className="h-10 px-3 flex items-center gap-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 active:bg-primary/20 text-primary text-xs font-semibold touch-manipulation"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>Centrar</span>
        </button>
      </div>
      </div>

      {/* ── BARRA INFERIOR INTEGRADA: ZOOM + COORDENADAS (NUNCA SE SOLAPA) ── */}
      <div className="shrink-0 z-20 border-t border-border bg-card px-2.5 py-1 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => zoomBy(0.82)}
            title="Acercar"
            className="p-1 rounded hover:bg-muted text-foreground"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono text-muted-foreground px-1 min-w-[46px] text-center">
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={() => zoomBy(1.22)}
            title="Alejar"
            className="p-1 rounded hover:bg-muted text-foreground"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={fitToContent}
            title="Ajustar a pantalla"
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-muted text-xs text-foreground"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Ajustar
          </button>
        </div>

        <span className="text-[11px] font-mono text-muted-foreground">
          {cursorWorld
            ? `X: ${formatMeters(cursorWorld.x)} · Y: ${formatMeters(cursorWorld.y)}`
            : 'Mueve el puntero sobre el plano'}
        </span>
      </div>
    </div>
  );
}
