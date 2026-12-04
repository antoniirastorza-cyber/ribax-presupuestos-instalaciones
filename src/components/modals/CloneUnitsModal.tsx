import { useState, useMemo } from 'react';
import { X, Copy, CheckCircle2, ArrowRight } from 'lucide-react';
import type { Chapter, LineItem } from '../../types/domain';
import type { BuildingLocation } from '../../lib/configurator/building-structure';
import { cloneItemsToUnit } from '../../lib/configurator/building-structure';
import { formatCurrency } from '../../lib/math/money';

interface CloneUnitsModalProps {
  isOpen: boolean;
  onClose: () => void;
  chapters: Chapter[];
  locations: BuildingLocation[];
  onCloneSuccess: (clonedItemsByChapter: Record<string, LineItem[]>) => void;
}

export function CloneUnitsModal({
  isOpen,
  onClose,
  chapters,
  locations,
  onCloneSuccess,
}: CloneUnitsModalProps) {
  // Select source unit and target unit
  const [sourceLocId, setSourceLocId] = useState<string>(locations[0]?.id || '');
  const [targetLocId, setTargetLocId] = useState<string>(locations[1]?.id || locations[0]?.id || '');

  // Find source items matching source unit
  const sourceItemsByChapter = useMemo(() => {
    const map: Record<string, LineItem[]> = {};
    const srcLoc = locations.find((l) => l.id === sourceLocId);
    if (!srcLoc) return map;

    for (const chap of chapters) {
      const matching = chap.items.filter(
        (it) => it.unitId === srcLoc.unitId || it.locationPath?.includes(srcLoc.path)
      );
      if (matching.length > 0) {
        map[chap.id] = matching;
      }
    }
    return map;
  }, [chapters, locations, sourceLocId]);

  const totalSourceItemsCount = useMemo(() => {
    return Object.values(sourceItemsByChapter).reduce((acc, items) => acc + items.length, 0);
  }, [sourceItemsByChapter]);

  const totalSourceCost = useMemo(() => {
    return Object.values(sourceItemsByChapter).reduce(
      (acc, items) => acc + items.reduce((sub, it) => sub + it.totalCost, 0),
      0
    );
  }, [sourceItemsByChapter]);

  const handleConfirmClone = () => {
    const targetLoc = locations.find((l) => l.id === targetLocId);
    if (!targetLoc || totalSourceItemsCount === 0) return;

    const clonedByChap: Record<string, LineItem[]> = {};

    for (const [chapId, items] of Object.entries(sourceItemsByChapter)) {
      clonedByChap[chapId] = cloneItemsToUnit(items, {
        unitId: targetLoc.unitId,
        unitName: targetLoc.unitName,
        levelId: targetLoc.levelId,
        levelName: targetLoc.levelName,
      });
    }

    onCloneSuccess(clonedByChap);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden my-6 animate-in fade-in zoom-in-95">
        {/* Cabecera */}
        <div className="p-5 border-b border-border bg-muted/30 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <Copy className="w-4 h-4" />
              </div>
              <h2 className="text-lg font-bold">Duplicar Partidas a otra Vivienda o Unidad</h2>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Copia todas las partidas presupuestadas de un piso o local a otra vivienda idéntica del edificio en 1 clic.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cuerpo */}
        <div className="p-5 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            {/* Origen */}
            <div className="space-y-1.5 p-3.5 rounded-xl border border-border bg-card">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                1. Vivienda / Unidad de Origen:
              </label>
              <select
                value={sourceLocId}
                onChange={(e) => setSourceLocId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background text-foreground font-semibold"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    📍 {loc.path}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-muted-foreground block pt-1">
                Contiene {totalSourceItemsCount} partidas ({formatCurrency(totalSourceCost)})
              </span>
            </div>

            {/* Destino */}
            <div className="space-y-1.5 p-3.5 rounded-xl border border-primary/30 bg-primary/5">
              <label className="text-xs font-bold text-primary uppercase tracking-wider block">
                2. Vivienda / Unidad de Destino:
              </label>
              <select
                value={targetLocId}
                onChange={(e) => setTargetLocId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background text-foreground font-semibold"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id} disabled={loc.id === sourceLocId}>
                    📍 {loc.path} {loc.id === sourceLocId ? '(Origen actual)' : ''}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-primary block pt-1">
                Recibirá las partidas clonadas adaptadas a su planta
              </span>
            </div>
          </div>

          {/* Resumen de Partidas que se van a duplicar */}
          <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold">Partidas a duplicar ({totalSourceItemsCount}):</span>
              <span className="font-mono font-bold text-primary">{formatCurrency(totalSourceCost)}</span>
            </div>

            {totalSourceItemsCount === 0 ? (
              <p className="text-xs text-muted-foreground py-2 text-center">
                La unidad de origen seleccionada no tiene partidas asignadas todavía. Asigna la ubicación a tus partidas o usa el Configurador de Estancias.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1.5 divide-y divide-border/50">
                {Object.entries(sourceItemsByChapter).map(([chapId, items]) => {
                  const chap = chapters.find((c) => c.id === chapId);
                  return (
                    <div key={chapId} className="pt-1.5 first:pt-0">
                      <span className="text-[10px] font-bold text-muted-foreground uppercase block mb-1">
                        {chap?.name}:
                      </span>
                      {items.map((it) => (
                        <div
                          key={it.id}
                          className="text-xs flex items-center justify-between py-0.5 text-muted-foreground"
                        >
                          <span className="truncate max-w-[320px]">
                            {it.code} • {it.name} {it.zone ? `(📍 ${it.zone})` : ''}
                          </span>
                          <span className="font-mono font-medium text-foreground">
                            {it.quantity} {it.unit}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Pie */}
        <div className="p-4 border-t border-border bg-muted/20 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirmClone}
            disabled={totalSourceItemsCount === 0 || sourceLocId === targetLocId}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50 shadow-xs"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Duplicar {totalSourceItemsCount} partidas</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
