import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Camera,
  CheckCircle2,
  ChevronDown,
  Columns2,
  Download,
  FileJson,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Minimize2,
  Plus,
  Redo2,
  RotateCcw,
  Ruler,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { FloorplanErrorBoundary } from '../../../components/common/FloorplanErrorBoundary';
import { ThemeToggle } from '../../../components/layout/ThemeToggle';
import { markFloorplanMountedHealthy } from '../../../lib/navigation/chunk-error';
import { buildAppBaseUrl } from '../../../lib/navigation/sandbox-url';
import { useFloorplanState } from '../hooks/useFloorplanState';
import {
  createDemoFloorplanProject,
  parseFloorplanProjectJson,
  serializeFloorplanProject,
} from '../lib/importers';
import { calculatePolygonAreaM2, getPolygonCentroid } from '../lib/geometry';
import { validateFloorplanNormative } from '../lib/normative-rules';
import { computeFloorplanRouting } from '../lib/routing-engine';
import {
  capture2DSvgToPng,
  capture3DCanvasToPng,
  downloadPngDataUrl,
} from '../lib/snapshot-exporter';
import type {
  FloorplanProject,
  NormativeAlert,
  ViewportMode,
} from '../types/floorplan';
import { FloorplanCanvas } from './FloorplanCanvas';
import { InspectorPanel, type InspectorTab } from './InspectorPanel';
import { LidarImportModal } from './LidarImportModal';
import { PaletteSidebar } from './PaletteSidebar';
import { WallElevationsView } from './WallElevationsView';

const Floorplan3DView = lazy(() => import('./Floorplan3DView'));

export interface FloorplanSandboxAppProps {
  embedded?: boolean;
  initialProject?: FloorplanProject;
  onProjectChange?: (project: FloorplanProject) => void;
  onSyncToEstimate?: (
    project: FloorplanProject,
    mode: 'replace_floorplan_items' | 'append',
    openModeAAfterSync?: boolean
  ) => void;
  onSwitchToModeA?: () => void;
  onProceedToStep3?: () => void;
  hasStandaloneDraft?: boolean;
  onImportStandaloneDraft?: () => void;
  lastSyncedAt?: string;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

export default function FloorplanSandboxApp({
  embedded = false,
  initialProject,
  onProjectChange,
  onSyncToEstimate,
  onSwitchToModeA,
  onProceedToStep3,
  hasStandaloneDraft = false,
  onImportStandaloneDraft,
  lastSyncedAt,
  isMaximized = false,
  onToggleMaximize,
}: FloorplanSandboxAppProps = {}) {
  const {
    project,
    activeFloor,
    activeFloorId,
    activeRooms,
    activeOpenings,
    activeMep,
    activeUnderlay,
    snapshots,
    addSnapshot,
    removeSnapshot,
    contingencyPercent,
    setContingencyPercent,
    selection,
    setSelection,
    toolMode,
    setToolMode,
    snapCm,
    setSnapCm,
    layers,
    toggleLayer,
    canUndo,
    canRedo,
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
  } = useFloorplanState({
    embedded,
    initialProject,
    onProjectChange,
  });

  const [showLidarModal, setShowLidarModal] = useState(false);
  const [showSnapshotDrawer, setShowSnapshotDrawer] = useState(false);
  const [viewportMode, setViewportMode] = useState<ViewportMode>('2d');
  const [showSyncMenu, setShowSyncMenu] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('properties');
  const [focusTarget, setFocusTarget] = useState<{
    x: number;
    y: number;
    nonce: number;
  } | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const projectJsonInputRef = useRef<HTMLInputElement | null>(null);
  const svgElementRef = useRef<SVGSVGElement | null>(null);
  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    markFloorplanMountedHealthy();
  }, []);

  const normativeReport = useMemo(
    () =>
      validateFloorplanNormative(
        activeFloor,
        activeRooms,
        activeOpenings,
        activeMep
      ),
    [activeFloor, activeMep, activeOpenings, activeRooms]
  );

  const routingResult = useMemo(
    () =>
      computeFloorplanRouting(
        activeFloor,
        activeRooms,
        activeOpenings,
        activeMep,
        contingencyPercent
      ),
    [activeFloor, activeMep, activeOpenings, activeRooms, contingencyPercent]
  );

  const handleFocusAlert = (alert: NormativeAlert) => {
    if (alert.elementId) {
      const el = activeMep.find((m) => m.id === alert.elementId);
      if (el) {
        setSelection({ kind: 'mep', id: el.id });
        setFocusTarget({ x: el.x, y: el.y, nonce: Date.now() });
        return;
      }
    }
    if (alert.roomId) {
      const room = activeRooms.find((r) => r.id === alert.roomId);
      if (room) {
        const centroid = getPolygonCentroid(room.polygon);
        setSelection({ kind: 'room', id: room.id });
        setFocusTarget({ x: centroid.x, y: centroid.y, nonce: Date.now() });
      }
    }
  };

  const handleEnableIp44 = (elementId: string) => {
    updateMepElement(elementId, { ip44: true });
    flashStatus('Protección estanca IP44 activada en el elemento.');
  };

  const activeAreaM2 = useMemo(
    () => activeRooms.reduce((acc, r) => acc + calculatePolygonAreaM2(r.polygon), 0),
    [activeRooms]
  );

  const handleCapturePng = async (
    targetMode: '2d' | '3d',
    action: 'download' | 'gallery'
  ) => {
    try {
      let dataUrl = '';
      if (targetMode === '2d') {
        if (!svgElementRef.current) {
          flashStatus('Abre la Vista 2D o Dividida para capturar el plano 2D.');
          return;
        }
        dataUrl = await capture2DSvgToPng(svgElementRef.current, {
          floorName: activeFloor.name,
          areaM2: activeAreaM2,
          title: project.name,
        });
      } else {
        if (!canvas3dRef.current) {
          flashStatus('Abre la Vista 3D o Dividida para capturar la vista 3D.');
          return;
        }
        dataUrl = await capture3DCanvasToPng(canvas3dRef.current, {
          floorName: activeFloor.name,
          areaM2: activeAreaM2,
          title: project.name,
        });
      }

      if (action === 'download') {
        downloadPngDataUrl(
          dataUrl,
          `ribax-${targetMode}-${activeFloor.name.toLowerCase().replace(/\s+/g, '-')}.png`
        );
        flashStatus(`Captura PNG ${targetMode.toUpperCase()} descargada.`);
      } else {
        addSnapshot({
          floorId: activeFloorId,
          floorName: activeFloor.name,
          mode: targetMode,
          label: `${activeFloor.name} (${targetMode.toUpperCase()})`,
          dataUrl,
        });
        flashStatus(`Vista ${targetMode.toUpperCase()} guardada en la galería del proyecto.`);
      }
    } catch {
      flashStatus('No se pudo generar la captura PNG.');
    }
  };

  const flashStatus = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const handleReturnToV1 = () => {
    window.location.href = buildAppBaseUrl();
  };

  const handleAddFloor = () => {
    const suggested =
      project.floors.length === 1
        ? 'Planta 1ª'
        : `Planta ${project.floors.length}ª`;
    const name = window.prompt('Nombre de la nueva planta:', suggested);
    if (name !== null && name.trim()) {
      addFloor(name.trim(), activeFloor.defaultCeilingHeightCm);
    }
  };

  const handleImageFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const img = new window.Image();
      img.onload = () => {
        // Escala inicial estimada (~1 px/cm) para luego calibrar con 2 puntos
        setFloorUnderlay({
          id: `ul-${Date.now()}`,
          floorId: activeFloorId,
          dataUrl,
          fileName: file.name,
          naturalWidthPx: img.naturalWidth,
          naturalHeightPx: img.naturalHeight,
          pixelsPerCm: Math.max(0.5, Math.round((img.naturalWidth / 1000) * 100) / 100),
          opacity: 0.55,
          offsetXCm: 0,
          offsetYCm: 0,
        });
        setToolMode({ kind: 'calibrate-image' });
        flashStatus('Imagen cargada. Marca 2 puntos sobre una cota conocida para calibrar.');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleExportProjectJson = () => {
    const content = serializeFloorplanProject(project);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ribax-plano-2d-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashStatus('Proyecto 2D exportado en JSON.');
  };

  const handleImportProjectJson = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const res = parseFloorplanProjectJson(reader.result);
      if (!res.ok) {
        flashStatus(res.error);
        return;
      }
      loadWholeProject(res.project);
      flashStatus('Proyecto 2D importado correctamente.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Resumen instantáneo global del proyecto
  const totalM2 = project.rooms.reduce(
    (acc, r) => acc + calculatePolygonAreaM2(r.polygon),
    0
  );
  const elecCount = project.mepElements.filter((m) => m.trade === 'electricidad').length;
  const fontCount = project.mepElements.filter((m) => m.trade === 'fontaneria').length;
  const climaCount = project.mepElements.filter((m) => m.trade === 'climatizacion').length;

  const rootContainerClass = embedded
    ? isMaximized
      ? 'fixed inset-0 z-50 h-screen w-screen flex flex-col bg-background text-foreground overflow-hidden'
      : 'h-[78vh] min-h-[620px] w-full flex flex-col bg-background text-foreground overflow-hidden rounded-xl border border-border shadow-xs'
    : 'h-screen w-screen flex flex-col bg-background text-foreground overflow-hidden';

  return (
    <div className={rootContainerClass}>
      {/* Inputs ocultos para archivos */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleImageFileSelected}
        className="hidden"
      />
      <input
        ref={projectJsonInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportProjectJson}
        className="hidden"
      />

      {/* ── BARRA SUPERIOR ── */}
      <header className="shrink-0 border-b border-border bg-card px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!embedded ? (
            <button
              type="button"
              onClick={handleReturnToV1}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver a RIBAX V1.0
            </button>
          ) : (
            onToggleMaximize && (
              <button
                type="button"
                onClick={onToggleMaximize}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium transition-colors"
                title={isMaximized ? 'Restaurar vista integrada en Paso 2' : 'Maximizar plano a pantalla completa'}
              >
                {isMaximized ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5 text-primary" />
                    <span>Restaurar</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5 text-primary" />
                    <span>Pantalla completa</span>
                  </>
                )}
              </button>
            )
          )}

          <div className="h-5 w-px bg-border" />

          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold tracking-tight">RIBAX Plano 2D</span>
              <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[10px] font-semibold">
                {embedded ? 'Modo B Integrado' : 'Visor 3D Rayos X'}
              </span>
            </div>
          </div>

          {embedded && hasStandaloneDraft && onImportStandaloneDraft && (
            <button
              type="button"
              onClick={onImportStandaloneDraft}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[11px] font-semibold transition-colors"
              title="Importar a este presupuesto el plano dibujado previamente en el Sandbox local"
            >
              <Upload className="w-3 h-3" />
              <span>Importar borrador del Sandbox local</span>
            </button>
          )}

          {/* Selector de plantas */}
          <div className="flex items-center gap-1 ml-2 bg-muted/40 p-1 rounded-lg border border-border">
            <Layers className="w-3.5 h-3.5 text-muted-foreground ml-1" />
            {project.floors.map((fl) => (
              <button
                key={fl.id}
                type="button"
                onClick={() => selectFloor(fl.id)}
                onDoubleClick={() => {
                  const renamed = window.prompt('Renombrar planta:', fl.name);
                  if (renamed && renamed.trim()) {
                    updateFloor(fl.id, { name: renamed.trim() });
                  }
                }}
                title="Clic para cambiar · Doble clic para renombrar"
                className={`px-2 py-0.5 rounded text-xs font-medium transition-colors ${
                  fl.id === activeFloorId
                    ? 'bg-background text-foreground shadow-sm border border-border'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {fl.name}
              </button>
            ))}
            <button
              type="button"
              onClick={handleAddFloor}
              title="Añadir planta"
              className="p-1 rounded hover:bg-muted text-primary"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            {project.floors.length > 1 && (
              <button
                type="button"
                onClick={() => deleteFloor(activeFloorId)}
                title="Eliminar planta actual"
                className="p-1 rounded hover:bg-destructive/10 text-destructive"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Selector visible de Tipo de Techo / Tendido en la planta */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg border border-border bg-muted/40 text-[11px]">
            <button
              type="button"
              onClick={() => updateFloor(activeFloorId, { routingMode: 'floor' })}
              title="Rozas por pared o suelo / zócalo (sin falso techo)"
              className={`px-2 py-1 rounded font-medium transition-colors ${
                (activeFloor.routingMode ?? 'floor') === 'floor'
                  ? 'bg-background text-primary font-semibold shadow-sm border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Sin falso techo (Rozas)
            </button>
            <button
              type="button"
              onClick={() => updateFloor(activeFloorId, { routingMode: 'ceiling' })}
              title="Tendido registrable sobre falso techo"
              className={`px-2 py-1 rounded font-medium transition-colors ${
                (activeFloor.routingMode ?? 'floor') === 'ceiling'
                  ? 'bg-background text-primary font-semibold shadow-sm border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Con falso techo
            </button>
          </div>
        </div>

        {/* Acciones, Selector 2D/3D, Capturas, Resumen y Tema */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Selector Vista 2D / 3D Rayos X / Dividida */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg border border-border bg-muted/40">
            <button
              type="button"
              onClick={() => setViewportMode('2d')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                viewportMode === '2d'
                  ? 'bg-background text-foreground shadow-sm border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Square className="w-3 h-3" />
              2D
            </button>
            <button
              type="button"
              onClick={() => setViewportMode('3d')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                viewportMode === '3d'
                  ? 'bg-background text-foreground shadow-sm border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Box className="w-3 h-3" />
              3D Rayos X
            </button>
            <button
              type="button"
              onClick={() => setViewportMode('split')}
              className={`hidden lg:flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                viewportMode === 'split'
                  ? 'bg-background text-foreground shadow-sm border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title="Vista dividida 2D + 3D en vivo"
            >
              <Columns2 className="w-3 h-3" />
              2D + 3D
            </button>
            <button
              type="button"
              onClick={() => setViewportMode('elevations')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                viewportMode === 'elevations'
                  ? 'bg-background text-primary font-semibold shadow-sm border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title="Alzados frontales acotados de cada pared para replanteo en obra"
            >
              <Ruler className="w-3 h-3" />
              Alzados Obra
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowSnapshotDrawer((v) => !v)}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              showSnapshotDrawer
                ? 'border-primary bg-primary/15 text-primary'
                : 'border-border bg-background hover:bg-muted text-foreground'
            }`}
            title="Capturar vista PNG y galería del proyecto"
          >
            <Camera className="w-3.5 h-3.5 text-primary" />
            <span>Capturar PNG</span>
            {snapshots.length > 0 && (
              <span className="px-1.5 rounded-full bg-primary text-primary-foreground text-[10px] font-mono">
                {snapshots.length}
              </span>
            )}
          </button>

          {/* Resumen en vivo */}
          <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted/40 border border-border text-[11px] font-mono mr-1">
            <span>{project.rooms.length} est.</span>
            <span className="text-muted-foreground">·</span>
            <span className="font-bold">{totalM2.toFixed(1)} m²</span>
            <span className="text-muted-foreground">·</span>
            <span className="text-blue-600 dark:text-blue-400">E:{elecCount}</span>
            <span className="text-cyan-600 dark:text-cyan-400">F:{fontCount}</span>
            <span className="text-orange-600 dark:text-orange-400">C:{climaCount}</span>
          </div>

          <button
            type="button"
            onClick={() => setInspectorTab('normativa')}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-medium transition-colors ${
              normativeReport.alerts.some((a) => a.severity === 'critical')
                ? 'border-destructive/50 bg-destructive/15 text-destructive'
                : normativeReport.alerts.length > 0
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            }`}
            title="Ver auditoría normativa y mediciones"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{normativeReport.alerts.length}</span>
          </button>

          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            title="Deshacer (Ctrl+Z)"
            className="p-1.5 rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={redo}
            title="Rehacer (Ctrl+Y)"
            className="p-1.5 rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-40"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowLidarModal(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium"
          >
            <FileJson className="w-3.5 h-3.5 text-primary" />
            LiDAR JSON
          </button>

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium"
          >
            <ImageIcon className="w-3.5 h-3.5 text-primary" />
            Calco Imagen
          </button>

          <button
            type="button"
            onClick={handleExportProjectJson}
            title="Exportar proyecto 2D JSON"
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => projectJsonInputRef.current?.click()}
            title="Importar proyecto 2D JSON"
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              loadWholeProject(createDemoFloorplanProject());
              flashStatus('Plano de prueba cargado.');
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            Cargar plano de prueba
          </button>

          <button
            type="button"
            onClick={() => {
              resetProjectEmpty();
              flashStatus('Lienzo vaciado.');
            }}
            title="Vaciar lienzo"
            className="p-1.5 rounded-lg border border-border bg-background hover:bg-destructive/10 text-destructive"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {!embedded && <ThemeToggle />}

          {embedded && onSyncToEstimate && (
            <div className="relative flex flex-wrap items-center gap-1.5 pl-1 border-l border-border">
              <div className="inline-flex items-stretch rounded-lg shadow-xs overflow-hidden border border-emerald-600">
                <button
                  type="button"
                  onClick={() => {
                    setShowSyncMenu(false);
                    onSyncToEstimate(project, 'replace_floorplan_items', true);
                  }}
                  disabled={project.rooms.length === 0 && project.mepElements.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-45 transition-colors"
                  title="Volcar estancias, trazados y elementos MEP a capítulos editables en Modo A"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Generar Capítulos y ver en Modo A</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSyncMenu((v) => !v)}
                  disabled={project.rooms.length === 0 && project.mepElements.length === 0}
                  aria-label="Más opciones de volcado al presupuesto"
                  className="px-1.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white border-l border-emerald-500/40 disabled:opacity-45 transition-colors"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>

              {showSyncMenu && (
                <div className="absolute right-0 top-full mt-1 w-64 p-1.5 rounded-xl border border-border bg-popover text-popover-foreground shadow-xl z-40 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSyncMenu(false);
                      onSyncToEstimate(project, 'replace_floorplan_items', false);
                      flashStatus('Partidas del plano actualizadas sin salir del editor.');
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-muted text-xs font-semibold transition-colors"
                  >
                    Solo actualizar partidas (seguir en Plano)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSyncMenu(false);
                      onSyncToEstimate(project, 'append', true);
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-muted text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Añadir sin reemplazar y ver en Modo A
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSyncMenu(false);
                      onSyncToEstimate(project, 'append', false);
                      flashStatus('Mediciones del plano añadidas al presupuesto.');
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-muted text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Añadir sin reemplazar (seguir en Plano)
                  </button>
                </div>
              )}

              {lastSyncedAt && onSwitchToModeA && (
                <button
                  type="button"
                  onClick={onSwitchToModeA}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold transition-colors"
                >
                  <Layers className="w-3.5 h-3.5 text-primary" />
                  <span>Ver Capítulos</span>
                </button>
              )}

              {onProceedToStep3 && (
                <button
                  type="button"
                  onClick={onProceedToStep3}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  <span>Paso 3</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {statusMessage && (
        <div className="shrink-0 bg-primary/10 border-b border-primary/20 px-4 py-1 text-xs text-primary font-medium text-center">
          {statusMessage}
        </div>
      )}

      {/* ── ÁREA PRINCIPAL DE TRABAJO ── */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <PaletteSidebar
          toolMode={toolMode}
          onSelectTool={setToolMode}
          onAddRoom={(name, roomType, polygon) => addRoom(name, roomType, polygon)}
          layers={layers}
          onToggleLayer={toggleLayer}
          nextRoomOffsetIndex={activeRooms.length}
        />

        {(viewportMode === '2d' || viewportMode === 'split') && (
          <div className={viewportMode === 'split' ? 'w-1/2 h-full flex border-r border-border' : 'flex-1 h-full flex'}>
            <FloorplanCanvas
              rooms={activeRooms}
              openings={activeOpenings}
              mepElements={activeMep}
              wetZones={normativeReport.wetZones}
              routes={routingResult.segments}
              alerts={normativeReport.alerts}
              focusTarget={focusTarget}
              underlay={activeUnderlay}
              selection={selection}
              toolMode={toolMode}
              snapCm={snapCm}
              layers={layers}
              floorRoutingMode={activeFloor.routingMode ?? 'floor'}
              onSelect={setSelection}
              onChangeToolMode={setToolMode}
              onChangeSnap={setSnapCm}
              onAddFreeRoom={(name, roomType, polygon) => addRoom(name, roomType, polygon)}
              onMoveRoom={moveRoom}
              onCalibrateWall={calibrateRoomWall}
              onPlaceOpening={placeOpeningAtPoint}
              onMoveOpening={moveOpeningToPoint}
              onBeginDrag={beginDragTransaction}
              onPreviewMoveOpening={previewMoveOpeningToPoint}
              onCommitDrag={commitDragTransaction}
              onPlaceMep={placeMepAtPoint}
              onMoveMep={moveMepToPoint}
              onCalibrateUnderlayScale={(pixelsPerCm) =>
                updateFloorUnderlay({ pixelsPerCm })
              }
              onOpenLidarModal={() => setShowLidarModal(true)}
              onTriggerImageUpload={() => imageInputRef.current?.click()}
              onLoadDemo={() => {
                loadWholeProject(createDemoFloorplanProject());
                flashStatus('Plano de prueba cargado.');
              }}
              onRegisterSvgElement={(el) => {
                svgElementRef.current = el;
              }}
            />
          </div>
        )}

        {(viewportMode === '3d' || viewportMode === 'split') && (
          <div className={viewportMode === 'split' ? 'w-1/2 h-full flex' : 'flex-1 h-full flex'}>
            <FloorplanErrorBoundary contextLabel="el Visor 3D Rayos X">
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center bg-background text-muted-foreground text-xs">
                    Cargando motor 3D Rayos X (Three.js)...
                  </div>
                }
              >
                <Floorplan3DView
                  floor={activeFloor}
                  rooms={activeRooms}
                  openings={activeOpenings}
                  mepElements={activeMep}
                  routingResult={routingResult}
                  normativeAlerts={normativeReport.alerts}
                  layers={layers}
                  selection={selection}
                  onSelect={setSelection}
                  onRegisterCanvasElement={(el) => {
                    canvas3dRef.current = el;
                  }}
                />
              </Suspense>
            </FloorplanErrorBoundary>
          </div>
        )}

        {viewportMode === 'elevations' && (
          <WallElevationsView
            floor={activeFloor}
            rooms={activeRooms}
            openings={activeOpenings}
            mepElements={activeMep}
            routingResult={routingResult}
            projectTitle={project.name}
            areaM2={activeAreaM2}
            onSaveSnapshot={addSnapshot}
            onNotify={flashStatus}
          />
        )}

        <InspectorPanel
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          selection={selection}
          activeFloor={activeFloor}
          contingencyPercent={contingencyPercent}
          alerts={normativeReport.alerts}
          takeoff={routingResult.takeoff}
          rooms={activeRooms}
          openings={activeOpenings}
          mepElements={activeMep}
          underlay={activeUnderlay}
          onUpdateFloor={updateFloor}
          onChangeContingency={setContingencyPercent}
          onFocusAlert={handleFocusAlert}
          onEnableIp44={handleEnableIp44}
          onUpdateRoom={updateRoom}
          onCalibrateWall={calibrateRoomWall}
          onUpdateOpening={updateOpening}
          onUpdateMep={updateMepElement}
          onFlipMepWallFace={flipMepToOppositeWall}
          onUpdateUnderlay={updateFloorUnderlay}
          onRemoveUnderlay={() => setFloorUnderlay(undefined)}
          onStartCalibrateImage={() => setToolMode({ kind: 'calibrate-image' })}
          onDeleteSelection={deleteSelection}
          onSelectRoom={(id) => setSelection({ kind: 'room', id })}
        />
      </div>

      {showSnapshotDrawer && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[min(680px,95vw)] rounded-2xl border border-border bg-card/95 backdrop-blur shadow-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-primary" />
              <h3 className="text-xs font-bold text-foreground">
                Capturar Plano PNG y Galería para PDF ({snapshots.length}/20)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowSnapshotDrawer(false)}
              className="p-1 rounded hover:bg-muted text-muted-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <button
              type="button"
              disabled={viewportMode !== '2d' && viewportMode !== 'split'}
              onClick={() => void handleCapturePng('2d', 'download')}
              className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-border bg-background hover:bg-muted font-medium disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar 2D
            </button>
            <button
              type="button"
              disabled={viewportMode !== '2d' && viewportMode !== 'split'}
              onClick={() => void handleCapturePng('2d', 'gallery')}
              className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-primary text-primary-foreground font-semibold disabled:opacity-40"
            >
              <Camera className="w-3.5 h-3.5" />
              Guardar 2D
            </button>
            <button
              type="button"
              disabled={viewportMode !== '3d' && viewportMode !== 'split'}
              onClick={() => void handleCapturePng('3d', 'download')}
              className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-border bg-background hover:bg-muted font-medium disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar 3D
            </button>
            <button
              type="button"
              disabled={viewportMode !== '3d' && viewportMode !== 'split'}
              onClick={() => void handleCapturePng('3d', 'gallery')}
              className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-primary text-primary-foreground font-semibold disabled:opacity-40"
            >
              <Camera className="w-3.5 h-3.5" />
              Guardar 3D
            </button>
          </div>

          {snapshots.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-border">
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="group relative rounded-lg border border-border bg-background overflow-hidden"
                >
                  <img
                    src={snap.dataUrl}
                    alt={snap.label}
                    className="w-full h-16 object-cover"
                  />
                  <div className="px-1.5 py-0.5 text-[9px] font-mono truncate text-muted-foreground">
                    {snap.label}
                  </div>
                  <div className="absolute top-1 right-1 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() =>
                        downloadPngDataUrl(snap.dataUrl, `${snap.id}.png`)
                      }
                      className="p-0.5 rounded bg-card/90 text-foreground border border-border"
                      title="Descargar PNG"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSnapshot(snap.id)}
                      className="p-0.5 rounded bg-card/90 text-destructive border border-border"
                      title="Eliminar captura"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showLidarModal && (
        <LidarImportModal
          floorId={activeFloorId}
          onClose={() => setShowLidarModal(false)}
          onImport={(rooms, openings) => {
            importLidarToActiveFloor(rooms, openings);
            flashStatus(`Importadas ${rooms.length} estancia(s) desde LiDAR.`);
          }}
        />
      )}
    </div>
  );
}
