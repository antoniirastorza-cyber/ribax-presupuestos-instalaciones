import { useState } from 'react';
import {
  DoorOpen,
  Droplets,
  Eye,
  EyeOff,
  Flame,
  Layers,
  PenTool,
  Plus,
  Square,
  X,
  Zap,
} from 'lucide-react';
import { NumericInput } from '../../../components/ui/SmartInputs';
import type {
  EditorToolMode,
  LayerVisibility,
  OpeningKind,
  Point2D,
  RoomType,
} from '../types/floorplan';
import {
  commitNumericInput,
  createLShapePolygon,
  createRectanglePolygon,
  createUShapePolygon,
} from '../lib/geometry';
import {
  MEP_CATALOG,
  OPENING_PRESETS,
  ROOM_TYPE_PRESETS,
  TRADE_META,
} from '../lib/mep-catalog';

type PaletteTab = 'rooms' | 'openings' | 'electricidad' | 'fontaneria' | 'climatizacion';
type RoomShapePreset = 'rect' | 'l-shape' | 'u-shape';

interface PaletteSidebarProps {
  toolMode: EditorToolMode;
  onSelectTool: (mode: EditorToolMode) => void;
  onAddRoom: (name: string, roomType: RoomType, polygon: Point2D[]) => void;
  layers: LayerVisibility;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  nextRoomOffsetIndex: number;
}

export function PaletteSidebar({
  toolMode,
  onSelectTool,
  onAddRoom,
  layers,
  onToggleLayer,
  nextRoomOffsetIndex,
}: PaletteSidebarProps) {
  const [activeTab, setActiveTab] = useState<PaletteTab>('rooms');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomType, setRoomType] = useState<RoomType>('salon');
  const [shape, setShape] = useState<RoomShapePreset>('rect');

  // Dimensiones paramétricas en cm
  const [widthCm, setWidthCm] = useState(420);
  const [heightCm, setHeightCm] = useState(340);
  const [wingWidthCm, setWingWidthCm] = useState(240);
  const [wingHeightCm, setWingHeightCm] = useState(200);
  const [rightWingWidthCm, setRightWingWidthCm] = useState(140);
  const [notchDepthCm, setNotchDepthCm] = useState(140);

  const handleCreateParametricRoom = () => {
    const safeW = commitNumericInput(String(widthCm), { min: 50, max: 10000, fallback: 420 });
    const safeH = commitNumericInput(String(heightCm), { min: 50, max: 10000, fallback: 340 });
    const safeWingW = commitNumericInput(String(wingWidthCm), { min: 40, max: 9000, fallback: 240 });
    const safeWingH = commitNumericInput(String(wingHeightCm), { min: 40, max: 9000, fallback: 200 });
    const safeRightWingW = commitNumericInput(String(rightWingWidthCm), { min: 40, max: 9000, fallback: 140 });
    const safeNotchD = commitNumericInput(String(notchDepthCm), { min: 30, max: 9000, fallback: 140 });

    const offset = {
      x: 100 + (nextRoomOffsetIndex % 4) * 60,
      y: 100 + Math.floor(nextRoomOffsetIndex / 4) * 60,
    };
    let polygon: Point2D[];
    if (shape === 'rect') {
      polygon = createRectanglePolygon(safeW, safeH, offset);
    } else if (shape === 'l-shape') {
      polygon = createLShapePolygon({
        totalWidthCm: safeW,
        totalHeightCm: safeH,
        wingWidthCm: safeWingW,
        wingHeightCm: safeWingH,
        origin: offset,
      });
    } else {
      polygon = createUShapePolygon({
        totalWidthCm: safeW,
        totalHeightCm: safeH,
        leftWingWidthCm: safeWingW,
        rightWingWidthCm: safeRightWingW,
        notchDepthCm: safeNotchD,
        origin: offset,
      });
    }

    const fallbackName = `${ROOM_TYPE_PRESETS[roomType].label.split('/')[0].trim()} ${nextRoomOffsetIndex + 1}`;
    onAddRoom(roomName.trim() || fallbackName, roomType, polygon);
    setRoomName('');
    onSelectTool({ kind: 'select' });
  };

  const tradeItems = MEP_CATALOG.filter((item) => item.trade === activeTab);

  const handleTabClick = (tab: PaletteTab) => {
    if (activeTab === tab) {
      setMobileDrawerOpen((prev) => !prev);
    } else {
      setActiveTab(tab);
      setMobileDrawerOpen(true);
    }
  };

  return (
    <aside className="w-full md:w-64 lg:w-72 shrink-0 border-b md:border-b-0 md:border-r border-border bg-card flex flex-col md:h-full">
      {/* Selector de pestañas (cinta horizontal deslizable en móvil, grid 5 cols en tablet/desktop) */}
      <div className="flex flex-nowrap items-center overflow-x-auto overscroll-x-contain touch-pan-x md:grid md:grid-cols-5 md:overflow-visible border-b border-border bg-muted/30 p-1 gap-1 shrink-0">
        <button
          type="button"
          onClick={() => handleTabClick('rooms')}
          title="Estancias paramétricas"
          className={`shrink-0 flex md:flex-col items-center justify-center gap-1 md:gap-0 py-1.5 px-2.5 md:px-1 rounded text-[11px] font-medium transition-colors ${
            activeTab === 'rooms'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <Square className="w-3.5 h-3.5 md:mb-0.5 shrink-0" />
          <span>Estanc.</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabClick('openings')}
          title="Puertas, ventanas y pilares"
          className={`shrink-0 flex md:flex-col items-center justify-center gap-1 md:gap-0 py-1.5 px-2.5 md:px-1 rounded text-[11px] font-medium transition-colors ${
            activeTab === 'openings'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <DoorOpen className="w-3.5 h-3.5 md:mb-0.5 shrink-0" />
          <span>Huecos</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabClick('electricidad')}
          title="Electricidad"
          className={`shrink-0 flex md:flex-col items-center justify-center gap-1 md:gap-0 py-1.5 px-2.5 md:px-1 rounded text-[11px] font-medium transition-colors ${
            activeTab === 'electricidad'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <Zap className="w-3.5 h-3.5 md:mb-0.5 shrink-0" />
          <span>Elec.</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabClick('fontaneria')}
          title="Fontanería"
          className={`shrink-0 flex md:flex-col items-center justify-center gap-1 md:gap-0 py-1.5 px-2.5 md:px-1 rounded text-[11px] font-medium transition-colors ${
            activeTab === 'fontaneria'
              ? 'bg-cyan-600 text-white shadow-sm'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <Droplets className="w-3.5 h-3.5 md:mb-0.5 shrink-0" />
          <span>Font.</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabClick('climatizacion')}
          title="Climatización"
          className={`shrink-0 flex md:flex-col items-center justify-center gap-1 md:gap-0 py-1.5 px-2.5 md:px-1 rounded text-[11px] font-medium transition-colors ${
            activeTab === 'climatizacion'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <Flame className="w-3.5 h-3.5 md:mb-0.5 shrink-0" />
          <span>Clima</span>
        </button>
        {mobileDrawerOpen && (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Cerrar paleta"
            className="md:hidden shrink-0 ml-auto p-1.5 rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Contenido de la pestaña + Capas (colapsable en móvil, siempre visible en md+) */}
      <div
        className={
          mobileDrawerOpen
            ? 'flex flex-col max-h-[42dvh] md:max-h-none md:flex-1 md:min-h-0 overflow-hidden'
            : 'hidden md:flex md:flex-col md:flex-1 md:min-h-0 overflow-hidden'
        }
      >
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {activeTab === 'rooms' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Nueva estancia paramétrica
              </h3>
              <div className="space-y-2">
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">Nombre</label>
                  <input
                    type="text"
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="Ej. Salón, Cocina, Baño..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">Uso / Tipo</label>
                  <select
                    value={roomType}
                    onChange={(e) => setRoomType(e.target.value as RoomType)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {(Object.keys(ROOM_TYPE_PRESETS) as RoomType[]).map((key) => (
                      <option key={key} value={key}>
                        {ROOM_TYPE_PRESETS[key].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-muted-foreground mb-1">Geometría</label>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'rect', label: 'Rectángulo' },
                    { id: 'l-shape', label: 'Forma L' },
                    { id: 'u-shape', label: 'Forma U' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setShape(item.id)}
                    className={`py-1.5 px-2 rounded-md border text-xs font-medium transition-colors ${
                      shape === item.id
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateParametricRoom();
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-muted-foreground mb-1">
                    Largo total
                  </label>
                  <NumericInput
                    value={widthCm}
                    onChange={setWidthCm}
                    min={50}
                    max={10000}
                    suffix="cm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-muted-foreground mb-1">
                    Ancho total
                  </label>
                  <NumericInput
                    value={heightCm}
                    onChange={setHeightCm}
                    min={50}
                    max={10000}
                    suffix="cm"
                  />
                </div>

                {shape !== 'rect' && (
                  <div>
                    <label className="block text-[11px] text-muted-foreground mb-1">
                      Ala izq.
                    </label>
                    <NumericInput
                      value={wingWidthCm}
                      onChange={setWingWidthCm}
                      min={40}
                      max={9000}
                      suffix="cm"
                    />
                  </div>
                )}

                {shape === 'l-shape' && (
                  <div>
                    <label className="block text-[11px] text-muted-foreground mb-1">
                      Fondo ala sup.
                    </label>
                    <NumericInput
                      value={wingHeightCm}
                      onChange={setWingHeightCm}
                      min={40}
                      max={9000}
                      suffix="cm"
                    />
                  </div>
                )}

                {shape === 'u-shape' && (
                  <>
                    <div>
                      <label className="block text-[11px] text-muted-foreground mb-1">
                        Ala der.
                      </label>
                      <NumericInput
                        value={rightWingWidthCm}
                        onChange={setRightWingWidthCm}
                        min={40}
                        max={9000}
                        suffix="cm"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-muted-foreground mb-1">
                        Profundidad retranqueo
                      </label>
                      <NumericInput
                        value={notchDepthCm}
                        onChange={setNotchDepthCm}
                        min={30}
                        max={9000}
                        suffix="cm"
                      />
                    </div>
                  </>
                )}
              </div>

              <button
                type="submit"
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-95 transition-opacity"
              >
                <Plus className="w-3.5 h-3.5" />
                Añadir estancia al plano
              </button>
            </form>

            <div className="pt-2 border-t border-border">
              <button
                type="button"
                onClick={() =>
                  onSelectTool(
                    toolMode.kind === 'draw-room'
                      ? { kind: 'select' }
                      : {
                          kind: 'draw-room',
                          roomType,
                          name:
                            roomName.trim() ||
                            `${ROOM_TYPE_PRESETS[roomType].label.split('/')[0].trim()} ${nextRoomOffsetIndex + 1}`,
                        }
                  )
                }
                className={`w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                  toolMode.kind === 'draw-room'
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-border bg-background hover:bg-muted text-foreground'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                {toolMode.kind === 'draw-room'
                  ? 'Dibujando polígono... (clic para cancelar)'
                  : 'Dibujar polígono libre (clics en plano)'}
              </button>
              <p className="mt-1.5 text-[11px] text-muted-foreground leading-relaxed">
                Haz clic en los vértices sobre el lienzo (o sobre una imagen de calco) y cierra en el primer punto.
              </p>
            </div>
          </div>
        )}

        {activeTab === 'openings' && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Aberturas y elementos constructivos
            </h3>
            {(Object.keys(OPENING_PRESETS) as OpeningKind[]).map((kind) => {
              const preset = OPENING_PRESETS[kind];
              const isActive =
                toolMode.kind === 'place-opening' && toolMode.openingKind === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() =>
                    onSelectTool(
                      isActive ? { kind: 'select' } : { kind: 'place-opening', openingKind: kind }
                    )
                  }
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                    isActive
                      ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary'
                      : 'border-border bg-background hover:bg-muted/60 text-foreground'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{preset.label}</span>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {preset.widthCm} cm
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {kind === 'door' || kind === 'passage' || kind === 'window'
                      ? 'Clic sobre una pared para anclar'
                      : 'Clic en cualquier punto del plano'}
                  </p>
                </button>
              );
            })}
          </div>
        )}

        {(activeTab === 'electricidad' ||
          activeTab === 'fontaneria' ||
          activeTab === 'climatizacion') && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {TRADE_META[activeTab].label}
              </h3>
              <span className="text-[10px] text-muted-foreground">Clic para colocar</span>
            </div>
            <div className="space-y-1.5">
              {tradeItems.map((item) => {
                const isActive =
                  toolMode.kind === 'place-mep' && toolMode.mepType === item.type;
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() =>
                      onSelectTool(
                        isActive ? { kind: 'select' } : { kind: 'place-mep', mepType: item.type }
                      )
                    }
                    className={`w-full text-left p-2 rounded-lg border transition-colors ${
                      isActive
                        ? 'border-primary bg-primary/10 ring-1 ring-primary'
                        : 'border-border bg-background hover:bg-muted/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 ${TRADE_META[item.trade].badgeClass}`}
                        >
                          {item.shortCode}
                        </span>
                        <span className="text-xs font-medium text-foreground truncate">
                          {item.label}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                        h:{item.defaultHeightCm}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Capas visibles */}
      <div className="border-t border-border p-3 bg-muted/20">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground mb-2">
          <Layers className="w-3.5 h-3.5 text-muted-foreground" />
          Capas visibles
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          {(
            [
              { key: 'dimensions', label: 'Cotas' },
              { key: 'openings', label: 'Puertas/Vent.' },
              { key: 'electricidad', label: 'Electricidad' },
              { key: 'fontaneria', label: 'Fontanería' },
              { key: 'climatizacion', label: 'Clima' },
              { key: 'routingElectricidad', label: 'Traz. Eléctrico' },
              { key: 'routingFontaneria', label: 'Traz. Fontanería' },
              { key: 'routingClima', label: 'Traz. Clima' },
              { key: 'wetZones', label: 'Vol. ITC-BT-27' },
              { key: 'lidarMesh', label: 'Malla LiDAR 3D' },
              { key: 'underlay', label: 'Img. fondo' },
              { key: 'grid', label: 'Rejilla' },
            ] as const
          ).map(({ key, label }) => {
            const visible = layers[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => onToggleLayer(key)}
                className={`flex items-center gap-1.5 px-2 py-1 rounded border text-left transition-colors ${
                  visible
                    ? 'border-border bg-background text-foreground'
                    : 'border-transparent bg-muted/40 text-muted-foreground opacity-70'
                }`}
              >
                {visible ? (
                  <Eye className="w-3 h-3 text-primary shrink-0" />
                ) : (
                  <EyeOff className="w-3 h-3 shrink-0" />
                )}
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
      </div>
    </aside>
  );
}
