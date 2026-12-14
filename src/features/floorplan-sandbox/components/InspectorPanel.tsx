import {
  ArrowLeftRight,
  Crosshair,
  Ruler,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { NumericInput } from '../../../components/ui/SmartInputs';
import type {
  BackgroundUnderlay,
  DoorSwing,
  DrainDiameterMm,
  EditorSelection,
  FloorLevel,
  FloorplanQuantityTakeoff,
  MepElement2D,
  NormativeAlert,
  Opening2D,
  Room2D,
  RoomType,
  RoutingMode,
  SwitchRockerFunction,
} from '../types/floorplan';
import {
  calculatePolygonAreaM2,
  calculatePolygonPerimeterM,
  findClosestWallProjection,
  findSharedWallAdjacentRoom,
  flipDoorHinge,
  flipDoorSwingSide,
  formatMeters,
  getWallSegments,
} from '../lib/geometry';
import {
  MEP_CATALOG_BY_TYPE,
  ROOM_TYPE_PRESETS,
  SWITCH_ROCKER_LABELS,
  TRADE_META,
  isDrainElementType,
  resolveElementDrainDiameterMm,
  resolveElementDrainMount,
} from '../lib/mep-catalog';
import { NormativeTakeoffTab } from './NormativeTakeoffTab';

export type InspectorTab = 'properties' | 'normativa';

interface InspectorPanelProps {
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  selection: EditorSelection;
  activeFloor: FloorLevel;
  contingencyPercent: number;
  alerts: NormativeAlert[];
  takeoff: FloorplanQuantityTakeoff;
  rooms: Room2D[];
  openings: Opening2D[];
  mepElements: MepElement2D[];
  underlay?: BackgroundUnderlay;
  onUpdateFloor: (floorId: string, patch: Partial<FloorLevel>) => void;
  onChangeContingency: (percent: number) => void;
  onFocusAlert: (alert: NormativeAlert) => void;
  onEnableIp44: (elementId: string) => void;
  onUpdateRoom: (roomId: string, patch: Partial<Room2D>) => void;
  onCalibrateWall: (
    roomId: string,
    wallIndex: number,
    targetLengthCm: number,
    mode: 'uniform' | 'wall-only'
  ) => void;
  onUpdateOpening: (openingId: string, patch: Partial<Opening2D>) => void;
  onUpdateMep: (mepId: string, patch: Partial<MepElement2D>) => void;
  onFlipMepWallFace?: (mepId: string) => void;
  onUpdateUnderlay: (patch: Partial<BackgroundUnderlay>) => void;
  onRemoveUnderlay: () => void;
  onStartCalibrateImage: () => void;
  onDeleteSelection: () => void;
  onSelectRoom: (roomId: string) => void;
  onClose?: () => void;
  className?: string;
}

export function InspectorPanel({
  activeTab,
  onChangeTab,
  selection,
  activeFloor,
  contingencyPercent,
  alerts,
  takeoff,
  rooms,
  openings,
  mepElements,
  underlay,
  onUpdateFloor,
  onChangeContingency,
  onFocusAlert,
  onEnableIp44,
  onUpdateRoom,
  onCalibrateWall,
  onUpdateOpening,
  onUpdateMep,
  onFlipMepWallFace,
  onUpdateUnderlay,
  onRemoveUnderlay,
  onStartCalibrateImage,
  onDeleteSelection,
  onSelectRoom,
  onClose,
  className,
}: InspectorPanelProps) {
  const selectedRoom =
    selection?.kind === 'room' ? rooms.find((r) => r.id === selection.id) : undefined;
  const selectedOpening =
    selection?.kind === 'opening' ? openings.find((o) => o.id === selection.id) : undefined;
  const selectedMep =
    selection?.kind === 'mep' ? mepElements.find((m) => m.id === selection.id) : undefined;

  const totalAreaM2 = rooms.reduce((acc, r) => acc + calculatePolygonAreaM2(r.polygon), 0);
  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;
  const floorRoutingMode: RoutingMode = activeFloor.routingMode ?? 'floor';
  const sharedAdjacentWall =
    selectedMep && selectedMep.mount === 'wall'
      ? findSharedWallAdjacentRoom(
          selectedMep.roomId,
          selectedMep.wallIndex,
          { x: selectedMep.x, y: selectedMep.y },
          rooms
        )
      : null;

  return (
    <aside
      className={
        className ??
        'w-80 shrink-0 border-l border-border bg-card flex flex-col h-full overflow-hidden'
      }
    >
      {/* Selector superior de pestañas */}
      <div className="flex items-center border-b border-border bg-muted/30 p-1 gap-1 shrink-0">
        <div className="grid grid-cols-2 flex-1 gap-1">
          <button
            type="button"
            onClick={() => onChangeTab('properties')}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded text-xs font-medium transition-colors ${
              activeTab === 'properties'
                ? 'bg-background text-foreground shadow-sm border border-border'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Propiedades
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('normativa')}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded text-xs font-medium transition-colors ${
              activeTab === 'normativa'
                ? 'bg-background text-foreground shadow-sm border border-border'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <ShieldAlert
              className={`w-3.5 h-3.5 ${
                criticalCount > 0
                  ? 'text-destructive'
                  : alerts.length > 0
                    ? 'text-amber-500'
                    : 'text-emerald-600'
              }`}
            />
            <span>Normativa</span>
            {alerts.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                  criticalCount > 0
                    ? 'bg-destructive text-destructive-foreground'
                    : 'bg-amber-500 text-white'
                }`}
              >
                {alerts.length}
              </span>
            )}
          </button>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de propiedades"
            title="Minimizar / Cerrar panel"
            className="shrink-0 p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {activeTab === 'normativa' ? (
          <NormativeTakeoffTab
            activeFloor={activeFloor}
            contingencyPercent={contingencyPercent}
            alerts={alerts}
            takeoff={takeoff}
            onChangeRoutingMode={(mode: RoutingMode) =>
              onUpdateFloor(activeFloor.id, { routingMode: mode })
            }
            onChangeContingency={onChangeContingency}
            onFocusAlert={onFocusAlert}
            onEnableIp44={onEnableIp44}
          />
        ) : (
          <>
      {/* ── ELEMENTO MEP SELECCIONADO ── */}
      {selectedMep && (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span
                className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${TRADE_META[selectedMep.trade].badgeClass}`}
              >
                {TRADE_META[selectedMep.trade].label}
              </span>
              <h3 className="text-sm font-semibold text-foreground mt-1">
                {MEP_CATALOG_BY_TYPE[selectedMep.type]?.label ?? selectedMep.type}
              </h3>
            </div>
            <button
              type="button"
              onClick={onDeleteSelection}
              title="Eliminar elemento (Supr)"
              className="p-1.5 rounded-lg border border-border text-destructive hover:bg-destructive/10 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-border">
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Etiqueta / Circuito</label>
              <input
                type="text"
                value={selectedMep.label ?? ''}
                onChange={(e) => onUpdateMep(selectedMep.id, { label: e.target.value })}
                placeholder="Ej. C2 Tomas generales, Fregadero..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            {selectedMep.mount === 'wall' && (
              <>
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">Estancia anclada</label>
                  <select
                    value={selectedMep.roomId ?? ''}
                    onChange={(e) => {
                      const nextRoomId = e.target.value || undefined;
                      if (!nextRoomId) {
                        onUpdateMep(selectedMep.id, {
                          roomId: undefined,
                          wallIndex: undefined,
                          distanceFromCornerCm: undefined,
                        });
                        return;
                      }
                      const targetRoom = rooms.find((r) => r.id === nextRoomId);
                      const nearest = targetRoom
                        ? findClosestWallProjection(
                            { x: selectedMep.x, y: selectedMep.y },
                            targetRoom.polygon
                          )
                        : null;
                      onUpdateMep(selectedMep.id, {
                        roomId: nextRoomId,
                        wallIndex: nearest ? nearest.wallIndex : 0,
                        distanceFromCornerCm: nearest ? nearest.distanceFromCornerCm : 50,
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs"
                  >
                    <option value="">Libre (sin pared)</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  {sharedAdjacentWall && onFlipMepWallFace && (
                    <button
                      type="button"
                      onClick={() => onFlipMepWallFace(selectedMep.id)}
                      className="mt-1.5 w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary text-[11px] font-semibold transition-colors"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                      <span>Pasar a la otra cara ({sharedAdjacentWall.room.name})</span>
                    </button>
                  )}
                </div>

                {selectedMep.roomId && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-muted-foreground mb-1">
                        Pared
                      </label>
                      <select
                        value={selectedMep.wallIndex ?? 0}
                        onChange={(e) =>
                          onUpdateMep(selectedMep.id, { wallIndex: Number(e.target.value) })
                        }
                        className="w-full px-2 py-2 rounded-lg border border-border bg-background text-foreground text-xs"
                      >
                        {getWallSegments(
                          rooms.find((r) => r.id === selectedMep.roomId)?.polygon ?? []
                        ).map((seg) => (
                          <option key={seg.wallIndex} value={seg.wallIndex}>
                            Pared {seg.wallIndex + 1} ({formatMeters(seg.lengthCm)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-muted-foreground mb-1">
                        Desde esquina
                      </label>
                      <NumericInput
                        value={selectedMep.distanceFromCornerCm ?? 0}
                        onChange={(val) =>
                          onUpdateMep(selectedMep.id, { distanceFromCornerCm: val })
                        }
                        min={0}
                        suffix="cm"
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            <div>
              <label className="block text-xs text-muted-foreground mb-1">
                Altura desde suelo
              </label>
              <NumericInput
                value={selectedMep.heightFromFloorCm}
                onChange={(val) => onUpdateMep(selectedMep.id, { heightFromFloorCm: val })}
                min={0}
                max={600}
                suffix="cm"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {[
                  { label: '30 cm', val: 30 },
                  { label: '110 cm', val: 110 },
                  { label: '160 cm', val: 160 },
                  {
                    label: 'Techo',
                    val:
                      rooms.find((r) => r.id === selectedMep.roomId)?.ceilingHeightCm ??
                      activeFloor.defaultCeilingHeightCm,
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      onUpdateMep(selectedMep.id, { heightFromFloorCm: preset.val })
                    }
                    className="px-2 py-0.5 rounded border border-border bg-muted/40 hover:bg-muted text-[11px] font-mono text-foreground"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {(selectedMep.type === 'led_strip' || selectedMep.type === 'bathtub_shower') && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-muted-foreground mb-1">Longitud</label>
                  <NumericInput
                    value={selectedMep.lengthCm ?? 120}
                    onChange={(val) => onUpdateMep(selectedMep.id, { lengthCm: val })}
                    min={20}
                    suffix="cm"
                  />
                </div>
                {selectedMep.type === 'bathtub_shower' && (
                  <div>
                    <label className="block text-[11px] text-muted-foreground mb-1">Ancho</label>
                    <NumericInput
                      value={selectedMep.widthCm ?? 75}
                      onChange={(val) => onUpdateMep(selectedMep.id, { widthCm: val })}
                      min={40}
                      suffix="cm"
                    />
                  </div>
                )}
              </div>
            )}

            {(selectedMep.type === 'double_mixed' || selectedMep.type === 'switch_2') && (
              <div className="p-2.5 rounded-lg border border-blue-500/30 bg-blue-500/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-blue-800 dark:text-blue-300">
                    1 caja universal · 2 teclas configurables
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-muted-foreground mb-0.5">
                      Tecla 1
                    </label>
                    <select
                      value={selectedMep.rocker1Type ?? 'interruptor'}
                      onChange={(e) =>
                        onUpdateMep(selectedMep.id, {
                          rocker1Type: e.target.value as SwitchRockerFunction,
                        })
                      }
                      className="w-full px-2 py-1 rounded border border-border bg-background text-foreground text-[11px]"
                    >
                      {(Object.keys(SWITCH_ROCKER_LABELS) as SwitchRockerFunction[]).map((fn) => (
                        <option key={fn} value={fn}>
                          {SWITCH_ROCKER_LABELS[fn]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-muted-foreground mb-0.5">
                      Tecla 2
                    </label>
                    <select
                      value={
                        selectedMep.rocker2Type ??
                        (selectedMep.type === 'double_mixed' ? 'conmutador' : 'interruptor')
                      }
                      onChange={(e) =>
                        onUpdateMep(selectedMep.id, {
                          rocker2Type: e.target.value as SwitchRockerFunction,
                        })
                      }
                      className="w-full px-2 py-1 rounded border border-border bg-background text-foreground text-[11px]"
                    >
                      {(Object.keys(SWITCH_ROCKER_LABELS) as SwitchRockerFunction[]).map((fn) => (
                        <option key={fn} value={fn}>
                          {SWITCH_ROCKER_LABELS[fn]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            <label className="flex items-center justify-between p-2 rounded-lg border border-border bg-muted/20 cursor-pointer">
              <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <ShieldAlert className="w-3.5 h-3.5 text-cyan-600" />
                Protección estanca IP44
              </span>
              <input
                type="checkbox"
                checked={Boolean(selectedMep.ip44)}
                onChange={(e) => onUpdateMep(selectedMep.id, { ip44: e.target.checked })}
                className="rounded border-border"
              />
            </label>

            {isDrainElementType(selectedMep.type) && (() => {
              const currentRoom = rooms.find((r) => r.id === selectedMep.roomId);
              const drainMount = resolveElementDrainMount(selectedMep);
              const drainDiam = resolveElementDrainDiameterMm(
                selectedMep,
                currentRoom?.roomType
              );
              const diameters: DrainDiameterMm[] = [32, 40, 50, 110];
              return (
                <div className="p-2.5 rounded-lg border border-violet-500/30 bg-violet-500/10 space-y-2">
                  <span className="block text-[11px] font-bold text-violet-800 dark:text-violet-300">
                    Evacuación (CTE DB-HS 5)
                  </span>
                  <div>
                    <label className="block text-[10px] text-muted-foreground mb-1">
                      Salida de desagüe
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateMep(selectedMep.id, {
                            drainMount: 'floor',
                            mount: 'floor',
                            heightFromFloorCm: 0,
                          })
                        }
                        className={`py-1 px-2 rounded border text-[11px] font-medium transition-colors ${
                          drainMount === 'floor'
                            ? 'border-violet-600 bg-violet-600 text-white font-semibold'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Suelo (0 cm)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateMep(selectedMep.id, {
                            drainMount: 'wall',
                            mount: 'wall',
                            heightFromFloorCm: 50,
                          })
                        }
                        className={`py-1 px-2 rounded border text-[11px] font-medium transition-colors ${
                          drainMount === 'wall'
                            ? 'border-violet-600 bg-violet-600 text-white font-semibold'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Pared (50 cm)
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] text-muted-foreground mb-1">
                      Diámetro nominal PVC
                    </label>
                    <div className="grid grid-cols-4 gap-1">
                      {diameters.map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() =>
                            onUpdateMep(selectedMep.id, { drainDiameterMm: d })
                          }
                          className={`py-1 px-1.5 rounded border text-[11px] font-mono transition-colors ${
                            drainDiam === d
                              ? 'border-violet-600 bg-violet-600 text-white font-bold'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Ø{d}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── ABERTURA SELECCIONADA ── */}
      {selectedOpening && (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase text-primary">
                Elemento constructivo
              </span>
              <h3 className="text-sm font-semibold text-foreground capitalize">
                {selectedOpening.kind === 'door'
                  ? 'Puerta'
                  : selectedOpening.kind === 'passage'
                    ? 'Hueco sin puerta (Paso abierto)'
                    : selectedOpening.kind === 'window'
                      ? 'Ventana'
                      : selectedOpening.kind === 'pillar'
                        ? 'Pilar'
                        : 'Bajante'}
              </h3>
            </div>
            <button
              type="button"
              onClick={onDeleteSelection}
              className="p-1.5 rounded-lg border border-border text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-border">
            {selectedOpening.roomId && selectedOpening.wallIndex !== undefined && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-muted-foreground mb-1">Pared</label>
                  <select
                    value={selectedOpening.wallIndex}
                    onChange={(e) =>
                      onUpdateOpening(selectedOpening.id, {
                        wallIndex: Number(e.target.value),
                      })
                    }
                    className="w-full px-2 py-2 rounded-lg border border-border bg-background text-foreground text-xs"
                  >
                    {getWallSegments(
                      rooms.find((r) => r.id === selectedOpening.roomId)?.polygon ?? []
                    ).map((seg) => (
                      <option key={seg.wallIndex} value={seg.wallIndex}>
                        Pared {seg.wallIndex + 1}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-muted-foreground mb-1">
                    Desde esquina
                  </label>
                  <NumericInput
                    value={selectedOpening.distanceFromCornerCm ?? 0}
                    onChange={(val) =>
                      onUpdateOpening(selectedOpening.id, { distanceFromCornerCm: val })
                    }
                    min={0}
                    suffix="cm"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-muted-foreground mb-1">Ancho</label>
                <NumericInput
                  value={selectedOpening.widthCm}
                  onChange={(val) => onUpdateOpening(selectedOpening.id, { widthCm: val })}
                  min={10}
                  suffix="cm"
                />
              </div>
              <div>
                <label className="block text-[11px] text-muted-foreground mb-1">Alto</label>
                <NumericInput
                  value={selectedOpening.heightCm}
                  onChange={(val) => onUpdateOpening(selectedOpening.id, { heightCm: val })}
                  min={20}
                  suffix="cm"
                />
              </div>
            </div>

            {selectedOpening.kind === 'window' && (
              <div>
                <label className="block text-[11px] text-muted-foreground mb-1">
                  Antepecho / Alféizar
                </label>
                <NumericInput
                  value={selectedOpening.sillHeightCm ?? 95}
                  onChange={(val) =>
                    onUpdateOpening(selectedOpening.id, { sillHeightCm: val })
                  }
                  min={0}
                  suffix="cm"
                />
              </div>
            )}

            {selectedOpening.kind === 'door' && (
              <div className="space-y-2">
                <label className="block text-[11px] text-muted-foreground">
                  Sentido de apertura
                </label>
                <select
                  value={selectedOpening.doorSwing ?? 'inward-left'}
                  onChange={(e) =>
                    onUpdateOpening(selectedOpening.id, {
                      doorSwing: e.target.value as DoorSwing,
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs"
                >
                  <option value="inward-left">Interior izquierda</option>
                  <option value="inward-right">Interior derecha</option>
                  <option value="outward-left">Exterior izquierda</option>
                  <option value="outward-right">Exterior derecha</option>
                  <option value="sliding">Corredera</option>
                </select>
                {selectedOpening.doorSwing !== 'sliding' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateOpening(selectedOpening.id, {
                          doorSwing: flipDoorSwingSide(
                            selectedOpening.doorSwing ?? 'inward-left'
                          ),
                        })
                      }
                      className="px-2 py-1.5 rounded-lg border border-border bg-muted/40 hover:bg-muted text-[11px] font-semibold text-foreground"
                    >
                      Invertir sentido
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateOpening(selectedOpening.id, {
                          doorSwing: flipDoorHinge(
                            selectedOpening.doorSwing ?? 'inward-left'
                          ),
                        })
                      }
                      className="px-2 py-1.5 rounded-lg border border-border bg-muted/40 hover:bg-muted text-[11px] font-semibold text-foreground"
                    >
                      Cambiar bisagra
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── ESTANCIA SELECCIONADA ── */}
      {selectedRoom && (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase text-primary">
                Estancia paramétrica
              </span>
              <h3 className="text-sm font-semibold text-foreground">{selectedRoom.name}</h3>
            </div>
            <button
              type="button"
              onClick={onDeleteSelection}
              className="p-1.5 rounded-lg border border-border text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-muted/40 border border-border text-xs">
            <div>
              <span className="text-muted-foreground block text-[10px]">Superficie</span>
              <span className="font-mono font-bold text-foreground">
                {calculatePolygonAreaM2(selectedRoom.polygon).toFixed(2)} m²
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block text-[10px]">Perímetro</span>
              <span className="font-mono font-bold text-foreground">
                {calculatePolygonPerimeterM(selectedRoom.polygon).toFixed(2)} m
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Nombre</label>
              <input
                type="text"
                value={selectedRoom.name}
                onChange={(e) => onUpdateRoom(selectedRoom.id, { name: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Tipo de estancia</label>
              <select
                value={selectedRoom.roomType}
                onChange={(e) => {
                  const nextType = e.target.value as RoomType;
                  onUpdateRoom(selectedRoom.id, {
                    roomType: nextType,
                    color: ROOM_TYPE_PRESETS[nextType].color,
                  });
                }}
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs"
              >
                {(Object.keys(ROOM_TYPE_PRESETS) as RoomType[]).map((key) => (
                  <option key={key} value={key}>
                    {ROOM_TYPE_PRESETS[key].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-muted-foreground mb-1">
                  Altura techo
                </label>
                <NumericInput
                  value={selectedRoom.ceilingHeightCm}
                  onChange={(val) =>
                    onUpdateRoom(selectedRoom.id, { ceilingHeightCm: val })
                  }
                  min={180}
                  max={1500}
                  suffix="cm"
                />
              </div>
              <div>
                <label className="block text-[11px] text-muted-foreground mb-1">
                  Espesor muro
                </label>
                <NumericInput
                  value={selectedRoom.wallThicknessCm}
                  onChange={(val) =>
                    onUpdateRoom(selectedRoom.id, { wallThicknessCm: val })
                  }
                  min={5}
                  max={80}
                  suffix="cm"
                />
              </div>
            </div>

            <div className="p-2.5 rounded-lg border border-border bg-muted/20 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-foreground">
                  Techo de esta estancia
                </label>
                {selectedRoom.hasFalseCeiling === undefined && (
                  <span className="text-[10px] text-muted-foreground">
                    Hereda: {floorRoutingMode === 'ceiling' ? 'Con falso techo' : 'Rozas'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateRoom(selectedRoom.id, {
                      hasFalseCeiling: undefined,
                      falseCeilingHeightCm: undefined,
                    })
                  }
                  className={`py-1 px-1.5 rounded border text-[11px] font-medium transition-colors ${
                    selectedRoom.hasFalseCeiling === undefined
                      ? 'border-primary bg-primary/15 text-primary font-semibold'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Heredar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateRoom(selectedRoom.id, { hasFalseCeiling: false })
                  }
                  className={`py-1 px-1.5 rounded border text-[11px] font-medium transition-colors ${
                    selectedRoom.hasFalseCeiling === false
                      ? 'border-primary bg-primary/15 text-primary font-semibold'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Rozas
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateRoom(selectedRoom.id, {
                      hasFalseCeiling: true,
                      falseCeilingHeightCm:
                        selectedRoom.falseCeilingHeightCm ??
                        Math.max(210, selectedRoom.ceilingHeightCm - 15),
                    })
                  }
                  className={`py-1 px-1.5 rounded border text-[11px] font-medium transition-colors ${
                    selectedRoom.hasFalseCeiling === true
                      ? 'border-primary bg-primary/15 text-primary font-semibold'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Falso techo
                </button>
              </div>
              {selectedRoom.hasFalseCeiling === true && (
                <div>
                  <label className="block text-[10px] text-muted-foreground mb-1">
                    Altura libre falso techo
                  </label>
                  <NumericInput
                    value={
                      selectedRoom.falseCeilingHeightCm ??
                      Math.max(210, selectedRoom.ceilingHeightCm - 15)
                    }
                    onChange={(val) =>
                      onUpdateRoom(selectedRoom.id, {
                        falseCeilingHeightCm: Math.min(
                          selectedRoom.ceilingHeightCm - 5,
                          Math.max(180, val)
                        ),
                      })
                    }
                    min={180}
                    max={Math.max(190, selectedRoom.ceilingHeightCm - 5)}
                    suffix="cm"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-border">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground mb-2">
              <Ruler className="w-3.5 h-3.5 text-primary" />
              Cotas de paredes (metro láser)
            </div>
            <div className="space-y-1.5">
              {getWallSegments(selectedRoom.polygon).map((seg) => (
                <div key={seg.wallIndex} className="flex items-center gap-2">
                  <span className="text-[11px] text-muted-foreground w-16 shrink-0">
                    Pared {seg.wallIndex + 1}
                  </span>
                  <NumericInput
                    value={seg.lengthCm}
                    commitOnBlurOnly
                    onChange={(val) => {
                      if (val >= 20 && Math.abs(val - seg.lengthCm) >= 0.5) {
                        onCalibrateWall(selectedRoom.id, seg.wallIndex, val, 'wall-only');
                      }
                    }}
                    min={20}
                    max={10000}
                    suffix="cm"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── SIN SELECCIÓN: CONFIGURACIÓN DE PLANTA Y ESTANCIAS ── */}
      {!selection && (
        <div className="space-y-3">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Propiedades de {activeFloor.name}
            </h3>
            <div className="mt-2.5 space-y-1.5">
              <label className="block text-[11px] text-muted-foreground">
                Tipo de techo / Tendido ({activeFloor.name})
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateFloor(activeFloor.id, { routingMode: 'floor' })}
                  className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-colors ${
                    floorRoutingMode === 'floor'
                      ? 'border-primary bg-primary/15 text-primary font-semibold'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Sin falso techo (Rozas)
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateFloor(activeFloor.id, { routingMode: 'ceiling' })}
                  className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-colors ${
                    floorRoutingMode === 'ceiling'
                      ? 'border-primary bg-primary/15 text-primary font-semibold'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Con falso techo
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 mt-2">
              <div>
                <label className="block text-[11px] text-muted-foreground mb-1">
                  Altura techo
                </label>
                <NumericInput
                  value={activeFloor.defaultCeilingHeightCm}
                  onChange={(val) =>
                    onUpdateFloor(activeFloor.id, { defaultCeilingHeightCm: val })
                  }
                  min={180}
                  max={1500}
                  suffix="cm"
                />
              </div>
              {floorRoutingMode === 'ceiling' && (
                <div>
                  <label className="block text-[11px] text-muted-foreground mb-1">
                    Cota falso techo
                  </label>
                  <NumericInput
                    value={activeFloor.falseCeilingHeightCm ?? 0}
                    onChange={(val) =>
                      onUpdateFloor(activeFloor.id, {
                        falseCeilingHeightCm: val > 0 ? val : undefined,
                      })
                    }
                    min={0}
                    max={1400}
                    suffix="cm"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-muted/40 border border-border text-xs flex items-center justify-between">
            <span className="text-muted-foreground">Superficie planta</span>
            <span className="font-mono font-bold text-foreground">
              {totalAreaM2.toFixed(2)} m² ({rooms.length} est.)
            </span>
          </div>

          {rooms.length > 0 && (
            <div className="space-y-1">
              <h4 className="text-[11px] font-semibold text-muted-foreground uppercase">
                Estancias en esta planta
              </h4>
              {rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectRoom(r.id)}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted/60 text-xs transition-colors"
                >
                  <span className="flex items-center gap-2 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: r.color }}
                    />
                    <span className="truncate font-medium text-foreground">{r.name}</span>
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground shrink-0">
                    {calculatePolygonAreaM2(r.polygon).toFixed(2)} m²
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── CALCO DE IMAGEN DE FONDO (si existe en la planta) ── */}
      {underlay && (
        <div className="pt-3 border-t border-border space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-foreground">Calco de plano (imagen)</h4>
            <button
              type="button"
              onClick={onRemoveUnderlay}
              className="text-[11px] text-destructive hover:underline"
            >
              Quitar
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground truncate">{underlay.fileName}</p>
          <div className="text-[11px] font-mono text-muted-foreground">
            Escala: {underlay.pixelsPerCm.toFixed(3)} px/cm
          </div>
          <div>
            <label className="block text-[11px] text-muted-foreground mb-1">
              Opacidad ({Math.round(underlay.opacity * 100)}%)
            </label>
            <input
              type="range"
              min={10}
              max={100}
              value={Math.round(underlay.opacity * 100)}
              onChange={(e) =>
                onUpdateUnderlay({ opacity: Number(e.target.value) / 100 })
              }
              className="w-full"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Despl. X</label>
              <NumericInput
                value={underlay.offsetXCm}
                onChange={(val) => onUpdateUnderlay({ offsetXCm: val })}
                min={-5000}
                suffix="cm"
              />
            </div>
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Despl. Y</label>
              <NumericInput
                value={underlay.offsetYCm}
                onChange={(val) => onUpdateUnderlay({ offsetYCm: val })}
                min={-5000}
                suffix="cm"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={onStartCalibrateImage}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-primary/40 bg-primary/10 text-primary text-xs font-medium hover:bg-primary/15"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Recalibrar escala (2 puntos)
          </button>
        </div>
      )}
          </>
        )}
      </div>
    </aside>
  );
}
