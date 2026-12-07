import { useMemo, useRef, useState } from 'react';
import { Camera, Download, Layers, Ruler } from 'lucide-react';
import type {
  FloorLevel,
  FloorplanSnapshot,
  MepElement2D,
  Opening2D,
  Room2D,
  RouteLineKind,
} from '../types/floorplan';
import type { RoutingEngineResult } from '../lib/routing-engine';
import {
  buildFloorWallElevations,
  type WallElevationSheet,
} from '../lib/wall-elevation-builder';
import {
  captureElevationSvgToPng,
  downloadPngDataUrl,
} from '../lib/snapshot-exporter';
import { TRADE_META } from '../lib/mep-catalog';

interface WallElevationsViewProps {
  floor: FloorLevel;
  rooms: Room2D[];
  openings: Opening2D[];
  mepElements: MepElement2D[];
  routingResult: RoutingEngineResult;
  projectTitle: string;
  areaM2: number;
  onSaveSnapshot: (
    snapshot: Omit<FloorplanSnapshot, 'id' | 'createdAt'>
  ) => void;
  onNotify: (msg: string) => void;
}

const ROUTE_COLOR: Record<RouteLineKind, string> = {
  elec_c1_lighting: '#d97706',
  elec_c2_sockets: '#2563eb',
  water_af: '#06b6d4',
  water_acs: '#dc2626',
  drain_pvc: '#7c3aed',
  clima_refrig: '#10b981',
  clima_heating: '#ea580c',
};

export function WallElevationsView({
  floor,
  rooms,
  openings,
  mepElements,
  routingResult,
  projectTitle,
  areaM2,
  onSaveSnapshot,
  onNotify,
}: WallElevationsViewProps) {
  const [selectedRoomFilter, setSelectedRoomFilter] = useState<string>('all');
  const svgRefs = useRef<Record<string, SVGSVGElement | null>>({});

  const allSheets = useMemo(
    () =>
      buildFloorWallElevations(
        floor,
        rooms,
        openings,
        mepElements,
        routingResult
      ),
    [floor, mepElements, openings, rooms, routingResult]
  );

  const visibleSheets = useMemo(() => {
    if (selectedRoomFilter === 'all') return allSheets;
    return allSheets.filter((s) => s.roomId === selectedRoomFilter);
  }, [allSheets, selectedRoomFilter]);

  const handleExportSheet = async (
    sheet: WallElevationSheet,
    action: 'gallery' | 'download'
  ) => {
    const svgEl = svgRefs.current[sheet.id];
    if (!svgEl) return;
    try {
      const wallTitle = `${sheet.roomName} · ${sheet.wallLabel}`;
      const dataUrl = await captureElevationSvgToPng(
        svgEl,
        {
          floorName: floor.name,
          areaM2,
          title: projectTitle,
        },
        wallTitle
      );

      if (action === 'download') {
        downloadPngDataUrl(
          dataUrl,
          `ribax-alzado-${sheet.roomName.toLowerCase().replace(/\s+/g, '-')}-p${sheet.wallIndex + 1}.png`
        );
        onNotify(`Alzado PNG "${wallTitle}" descargado.`);
      } else {
        onSaveSnapshot({
          floorId: floor.id,
          floorName: floor.name,
          mode: 'elevation',
          label: `Alzado: ${wallTitle}`,
          dataUrl,
        });
        onNotify(`Alzado "${wallTitle}" guardado en la galería PNG para PDF.`);
      }
    } catch {
      onNotify('No se pudo exportar el alzado de pared a PNG.');
    }
  };

  const handleSaveAllVisible = async () => {
    let saved = 0;
    for (const sheet of visibleSheets) {
      const svgEl = svgRefs.current[sheet.id];
      if (!svgEl) continue;
      try {
        const wallTitle = `${sheet.roomName} · ${sheet.wallLabel}`;
        const dataUrl = await captureElevationSvgToPng(
          svgEl,
          { floorName: floor.name, areaM2, title: projectTitle },
          wallTitle
        );
        onSaveSnapshot({
          floorId: floor.id,
          floorName: floor.name,
          mode: 'elevation',
          label: `Alzado: ${wallTitle}`,
          dataUrl,
        });
        saved += 1;
      } catch {
        // continuar con el resto
      }
    }
    if (saved > 0) {
      onNotify(`${saved} alzado(s) guardado(s) en la galería PNG.`);
    }
  };

  return (
    <div className="flex-1 h-full flex flex-col bg-background overflow-hidden">
      {/* Barra superior de Alzados Obra */}
      <div className="shrink-0 border-b border-border bg-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
            <Ruler className="w-4 h-4 text-primary" />
            <span>Alzados de Pared · Replanteo para el Operario</span>
          </div>
          <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground text-[11px] font-mono">
            {visibleSheets.length} pared(es) con instalaciones
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-muted-foreground" />
            <select
              aria-label="Filtrar alzados por estancia"
              value={selectedRoomFilter}
              onChange={(e) => setSelectedRoomFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs"
            >
              <option value="all">Todas las estancias ({allSheets.length})</option>
              {rooms.map((r) => {
                const count = allSheets.filter((s) => s.roomId === r.id).length;
                if (count === 0) return null;
                return (
                  <option key={r.id} value={r.id}>
                    {r.name} ({count})
                  </option>
                );
              })}
            </select>
          </div>

          {visibleSheets.length > 0 && (
            <button
              type="button"
              onClick={() => void handleSaveAllVisible()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-95 transition-opacity"
            >
              <Camera className="w-3.5 h-3.5" />
              Guardar Alzados en Galería PNG
            </button>
          )}
        </div>
      </div>

      {/* Lista de tarjetas de Alzado Frontal */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {visibleSheets.length === 0 ? (
          <div className="max-w-lg mx-auto mt-12 p-6 rounded-2xl border border-dashed border-border bg-card text-center space-y-2">
            <Ruler className="w-8 h-8 text-muted-foreground mx-auto" />
            <h3 className="text-sm font-semibold text-foreground">
              Sin instalaciones acotables en paredes todavía
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Coloca cajas de registro (REG), enchufes, interruptores, tomas AF+ACS, caldera o desagües sobre el plano 2D para generar aquí los esquemas acotados para el operario.
            </p>
          </div>
        ) : (
          visibleSheets.map((sheet) => {
            const padLeft = 64;
            const padRight = 36;
            const padTop = 34;
            const padBottom = 46;
            const svgW = Math.max(460, sheet.lengthCm + padLeft + padRight);
            const svgH = sheet.ceilingHeightCm + padTop + padBottom;
            const wallRightX = padLeft + sheet.lengthCm;
            const floorY = padTop + sheet.ceilingHeightCm;
            const toSvgX = (xCm: number) => padLeft + xCm;
            const toSvgY = (zCm: number) => floorY - zCm;

            return (
              <section
                key={sheet.id}
                className="rounded-xl border border-border bg-card shadow-sm overflow-hidden"
              >
                <div className="px-4 py-2.5 border-b border-border bg-muted/30 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-foreground">
                      {sheet.roomName} · {sheet.wallLabel}
                    </h3>
                    <span className="text-xs font-mono text-muted-foreground">
                      {(sheet.lengthCm / 100).toFixed(2)} m × {(sheet.ceilingHeightCm / 100).toFixed(2)} m
                    </span>
                    {sheet.hasFalseCeiling && sheet.falseCeilingHeightCm && (
                      <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 text-[10px] font-mono font-semibold">
                        FT {sheet.falseCeilingHeightCm} cm
                      </span>
                    )}
                    {sheet.sharedChases.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                        {sheet.sharedChases.length} roza vertical agrupada M16+M20
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleExportSheet(sheet, 'download')}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportSheet(sheet, 'gallery')}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-95"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Guardar Alzado PNG
                    </button>
                  </div>
                </div>

                {/* Esquema SVG frontal acotado */}
                <div className="p-3 bg-background/60 overflow-x-auto">
                  <svg
                    ref={(el) => {
                      svgRefs.current[sheet.id] = el;
                    }}
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    className="w-full max-h-[340px] select-none text-foreground"
                  >
                    {/* Paño frontal de pared */}
                    <rect
                      x={padLeft}
                      y={padTop}
                      width={sheet.lengthCm}
                      height={sheet.ceilingHeightCm}
                      fill="#f8fafc"
                      stroke="#334155"
                      strokeWidth={2.5}
                    />

                    {/* Cota de altura derecha/izquierda */}
                    <line
                      x1={padLeft - 24}
                      y1={padTop}
                      x2={padLeft - 24}
                      y2={floorY}
                      stroke="#64748b"
                      strokeWidth={1.2}
                    />
                    <text
                      x={padLeft - 28}
                      y={(padTop + floorY) / 2}
                      textAnchor="middle"
                      transform={`rotate(-90 ${padLeft - 28} ${(padTop + floorY) / 2})`}
                      fill="#475569"
                      className="font-mono font-semibold"
                      style={{ fontSize: '12px' }}
                    >
                      H: {sheet.ceilingHeightCm} cm
                    </text>

                    {/* Cota de longitud inferior */}
                    <line
                      x1={padLeft}
                      y1={floorY + 22}
                      x2={wallRightX}
                      y2={floorY + 22}
                      stroke="#64748b"
                      strokeWidth={1.2}
                    />
                    <text
                      x={padLeft + sheet.lengthCm / 2}
                      y={floorY + 38}
                      textAnchor="middle"
                      fill="#0f172a"
                      className="font-mono font-bold"
                      style={{ fontSize: '13px' }}
                    >
                      Esq. Izq (0 cm) ───────── L: {sheet.lengthCm} cm ───────── Esq. Der
                    </text>

                    {/* Plano de falso techo */}
                    {sheet.hasFalseCeiling && sheet.falseCeilingHeightCm && (
                      <g>
                        <line
                          x1={padLeft}
                          y1={toSvgY(sheet.falseCeilingHeightCm)}
                          x2={wallRightX}
                          y2={toSvgY(sheet.falseCeilingHeightCm)}
                          stroke="#3b82f6"
                          strokeWidth={1.8}
                          strokeDasharray="8 5"
                        />
                        <text
                          x={wallRightX - 8}
                          y={toSvgY(sheet.falseCeilingHeightCm) - 5}
                          textAnchor="end"
                          fill="#2563eb"
                          className="font-mono font-semibold"
                          style={{ fontSize: '11px' }}
                        >
                          Falso techo: {sheet.falseCeilingHeightCm} cm
                        </text>
                      </g>
                    )}

                    {/* Huecos constructivos (puertas, pasos, ventanas) */}
                    {sheet.openings.map((op) => {
                      const leftX = toSvgX(op.xFromLeftCm - op.widthCm / 2);
                      const topY = toSvgY(op.sillHeightCm + op.heightCm);
                      return (
                        <g key={op.id}>
                          <rect
                            x={leftX}
                            y={topY}
                            width={op.widthCm}
                            height={op.heightCm}
                            fill={op.kind === 'window' ? '#e0f2fe' : '#fef3c7'}
                            fillOpacity={0.65}
                            stroke={op.kind === 'window' ? '#0284c7' : '#b45309'}
                            strokeWidth={1.8}
                            strokeDasharray={op.kind === 'passage' ? '5 4' : undefined}
                          />
                          <text
                            x={toSvgX(op.xFromLeftCm)}
                            y={topY + op.heightCm / 2}
                            textAnchor="middle"
                            fill="#334155"
                            className="font-mono font-semibold"
                            style={{ fontSize: '11px' }}
                          >
                            {op.label}
                          </text>
                        </g>
                      );
                    })}

                    {/* Rozas verticales compartidas M16 + M20 */}
                    {sheet.sharedChases.map((chase, idx) => {
                      const cx = toSvgX(chase.xFromLeftCm);
                      const topY = toSvgY(chase.topZCm);
                      const h = Math.max(20, chase.topZCm - chase.bottomZCm);
                      return (
                        <g key={`sc-${idx}`}>
                          <rect
                            x={cx - 10}
                            y={topY}
                            width={20}
                            height={h}
                            rx={3}
                            fill="#f59e0b"
                            fillOpacity={0.1}
                            stroke="#d97706"
                            strokeWidth={1}
                            strokeDasharray="4 3"
                          />
                        </g>
                      );
                    })}

                    {/* Líneas de trazado proyectadas */}
                    {sheet.routes.map((run) => {
                      const strokeColor = ROUTE_COLOR[run.kind];
                      const strokeW =
                        run.kind === 'drain_pvc' && run.diameterMm === 110
                          ? 6
                          : run.kind === 'drain_pvc'
                            ? 4
                            : 3;
                      return (
                        <polyline
                          key={run.id}
                          points={run.pointsXZ
                            .map((pt) => `${toSvgX(pt.xCm)},${toSvgY(pt.zCm)}`)
                            .join(' ')}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={strokeW}
                          strokeDasharray={
                            run.kind === 'drain_pvc' ? '7 4' : undefined
                          }
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      );
                    })}

                    {/* Elementos MEP con cotas X y Z */}
                    {sheet.items.map((item) => {
                      const cx = toSvgX(item.xFromLeftCm);
                      const cy = toSvgY(
                        item.isProjectedFloorDrain
                          ? Math.max(12, item.heightFromFloorCm + 12)
                          : item.heightFromFloorCm
                      );
                      const tradeColor =
                        item.type === 'main_drain_downspout'
                          ? '#0e7490'
                          : TRADE_META[item.trade].color;
                      const halfW = Math.max(11, Math.min(24, item.widthCm / 2));
                      const halfH = Math.max(9, Math.min(20, item.heightCm / 2));

                      return (
                        <g key={item.id}>
                          {/* Línea guía de cota X hasta el suelo */}
                          <line
                            x1={cx}
                            y1={cy + halfH}
                            x2={cx}
                            y2={floorY}
                            stroke="#94a3b8"
                            strokeWidth={0.9}
                            strokeDasharray="2 3"
                          />
                          <rect
                            x={cx - halfW}
                            y={cy - halfH}
                            width={halfW * 2}
                            height={halfH * 2}
                            rx={item.type === 'wc_drain' || item.type === 'siphon_box' ? 6 : 3}
                            fill={tradeColor}
                            stroke="#ffffff"
                            strokeWidth={1.8}
                          />
                          <text
                            x={cx}
                            y={cy + 3.5}
                            textAnchor="middle"
                            fill="#ffffff"
                            className="font-mono font-bold"
                            style={{ fontSize: '9px' }}
                          >
                            {item.shortCode}
                          </text>
                          <text
                            x={cx}
                            y={cy - halfH - 4}
                            textAnchor="middle"
                            fill="#0f172a"
                            className="font-mono font-bold"
                            style={{ fontSize: '9.5px' }}
                          >
                            X:{Math.round(item.xFromLeftCm)} · h:{Math.round(item.heightFromFloorCm)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Tabla de replanteo para el operario */}
                {sheet.items.length > 0 && (
                  <div className="border-t border-border px-4 py-2.5 overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border">
                          <th className="py-1.5 pr-3">Elemento</th>
                          <th className="py-1.5 pr-3">Circuito / Tubo</th>
                          <th className="py-1.5 pr-3 font-mono">Desde esq. izq. (X)</th>
                          <th className="py-1.5 font-mono">Altura suelo (Z)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {sheet.items.map((item) => (
                          <tr key={`row-${item.id}`} className="hover:bg-muted/30">
                            <td className="py-1.5 pr-3 font-medium text-foreground">
                              <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-muted mr-1.5">
                                {item.shortCode}
                              </span>
                              {item.label}
                              {item.isProjectedFloorDrain ? ' (suelo junto a pared)' : ''}
                            </td>
                            <td className="py-1.5 pr-3 text-muted-foreground">
                              {item.circuitOrTubeSpec}
                            </td>
                            <td className="py-1.5 pr-3 font-mono font-semibold text-foreground">
                              {item.xFromLeftCm.toFixed(1)} cm
                            </td>
                            <td className="py-1.5 font-mono font-semibold text-foreground">
                              {item.heightFromFloorCm.toFixed(0)} cm
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}

export default WallElevationsView;
