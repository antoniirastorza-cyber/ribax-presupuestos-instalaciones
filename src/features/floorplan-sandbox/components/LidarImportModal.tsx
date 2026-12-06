import { useState, type ChangeEvent } from 'react';
import { AlertCircle, CheckCircle2, FileJson, Upload, X } from 'lucide-react';
import type { Opening2D, Room2D } from '../types/floorplan';
import { parseLidarScanJson } from '../lib/importers';
import { calculatePolygonAreaM2 } from '../lib/geometry';

interface LidarImportModalProps {
  floorId: string;
  onClose: () => void;
  onImport: (rooms: Room2D[], openings: Opening2D[]) => void;
}

export function LidarImportModal({ floorId, onClose, onImport }: LidarImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);

  const parsedResult = rawText.trim() ? parseLidarScanJson(rawText, floorId) : null;

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-xl border border-border bg-card text-card-foreground shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30">
          <div className="flex items-center gap-2">
            <FileJson className="w-4 h-4 text-primary" />
            <h2 className="text-sm font-semibold">
              Importar escaneo LiDAR (Apple RoomPlan / OpenPlan3D JSON)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-muted text-muted-foreground"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Sube un archivo <code className="px-1 py-0.5 rounded bg-muted">.json</code> exportado
            desde <strong>Apple RoomPlan</strong> (<code className="px-1 py-0.5 rounded bg-muted">CapturedRoom</code> /{' '}
            <code className="px-1 py-0.5 rounded bg-muted">CapturedStructure</code> con{' '}
            <code className="px-1 py-0.5 rounded bg-muted">walls</code>,{' '}
            <code className="px-1 py-0.5 rounded bg-muted">doors</code>,{' '}
            <code className="px-1 py-0.5 rounded bg-muted">windows</code>) o en formato{' '}
            <strong>OpenPlan3D JSON</strong>. Se convertirá automáticamente a escala real en cm.
          </p>

          <label className="flex items-center justify-center gap-2 p-3 rounded-lg border border-dashed border-border bg-muted/20 hover:bg-muted/40 cursor-pointer text-xs font-medium text-foreground transition-colors">
            <Upload className="w-4 h-4 text-primary" />
            <span>{fileName ? `Archivo cargado: ${fileName}` : 'Seleccionar archivo .json de escaneo'}</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          <div>
            <label className="block text-xs text-muted-foreground mb-1">
              O pega aquí el contenido JSON:
            </label>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={7}
              placeholder='{ "walls": [...], "doors": [...], "windows": [...] }'
              className="w-full p-2.5 rounded-lg border border-border bg-background text-foreground font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          {parsedResult && !parsedResult.ok && (
            <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-destructive">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{parsedResult.error}</span>
              </div>
              <p className="text-muted-foreground pl-5">{parsedResult.hint}</p>
            </div>
          )}

          {parsedResult && parsedResult.ok && (
            <div className="space-y-2">
              <div className="p-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{parsedResult.summary}</span>
                </div>

                {parsedResult.stats && (
                  <div className="flex flex-wrap gap-1.5 pl-5 text-[11px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 font-semibold">
                      Estancias: {parsedResult.stats.roomsCount}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-background/80 border border-border text-foreground">
                      Puertas: {parsedResult.stats.doorsCount}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-background/80 border border-border text-foreground">
                      Ventanas: {parsedResult.stats.windowsCount}
                    </span>
                    {parsedResult.stats.passagesCount > 0 && (
                      <span className="px-2 py-0.5 rounded bg-background/80 border border-border text-foreground">
                        Pasos: {parsedResult.stats.passagesCount}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-background/80 border border-border text-foreground">
                      Techo: {(parsedResult.stats.ceilingHeightCm / 100).toFixed(2).replace('.', ',')} m
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pl-5">
                  {parsedResult.rooms.map((r) => (
                    <span
                      key={r.id}
                      className="px-2 py-0.5 rounded bg-background/80 border border-border font-mono text-[11px]"
                    >
                      {r.name}: {calculatePolygonAreaM2(r.polygon).toFixed(2)} m² (
                      {r.polygon.length} paredes)
                    </span>
                  ))}
                </div>
              </div>

              {parsedResult.reviewHint && (
                <div className="p-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{parsedResult.reviewHint}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border bg-muted/20">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!parsedResult?.ok}
            onClick={() => {
              if (parsedResult?.ok) {
                onImport(parsedResult.rooms, parsedResult.openings);
                onClose();
              }
            }}
            className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-40"
          >
            Importar al plano
          </button>
        </div>
      </div>
    </div>
  );
}
