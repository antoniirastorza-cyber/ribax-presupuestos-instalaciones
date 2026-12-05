import { AlertTriangle, CheckCircle2, Ruler, ShieldAlert, ShieldCheck } from 'lucide-react';
import { NumericInput } from '../../../components/ui/SmartInputs';
import type {
  FloorLevel,
  FloorplanQuantityTakeoff,
  NormativeAlert,
  RoutingMode,
} from '../types/floorplan';
import { TRADE_META } from '../lib/mep-catalog';

interface NormativeTakeoffTabProps {
  activeFloor: FloorLevel;
  contingencyPercent: number;
  alerts: NormativeAlert[];
  takeoff: FloorplanQuantityTakeoff;
  onChangeRoutingMode: (mode: RoutingMode) => void;
  onChangeContingency: (percent: number) => void;
  onFocusAlert: (alert: NormativeAlert) => void;
  onEnableIp44: (elementId: string) => void;
}

const CONTINGENCY_PRESETS = [0, 10, 12, 15, 20] as const;

export function NormativeTakeoffTab({
  activeFloor,
  contingencyPercent,
  alerts,
  takeoff,
  onChangeRoutingMode,
  onChangeContingency,
  onFocusAlert,
  onEnableIp44,
}: NormativeTakeoffTabProps) {
  const routingMode: RoutingMode = activeFloor.routingMode ?? 'floor';
  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;
  const warningCount = alerts.filter((a) => a.severity === 'warning').length;
  const nonZeroLines = takeoff.lines.filter(
    (l) => l.netQuantity > 0 || l.grossQuantity > 0
  );

  return (
    <div className="space-y-4">
      {/* ── MODO DE TENDIDO Y MARGEN DE IMPREVISTOS ── */}
      <div className="space-y-2.5 p-2.5 rounded-lg border border-border bg-muted/20">
        <div>
          <label className="block text-[11px] font-semibold text-foreground mb-1">
            Tipo de techo / Tendido ({activeFloor.name})
          </label>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => onChangeRoutingMode('floor')}
              className={`py-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors ${
                routingMode === 'floor'
                  ? 'border-primary bg-primary/15 text-primary font-semibold'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              Sin falso techo (Rozas)
            </button>
            <button
              type="button"
              onClick={() => onChangeRoutingMode('ceiling')}
              className={`py-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors ${
                routingMode === 'ceiling'
                  ? 'border-primary bg-primary/15 text-primary font-semibold'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              Con falso techo
            </button>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-foreground mb-1">
            Factor de imprevistos / despuntes
          </label>
          <NumericInput
            value={contingencyPercent}
            onChange={onChangeContingency}
            min={0}
            max={50}
            suffix="%"
          />
          <div className="flex flex-wrap gap-1 mt-1.5">
            {CONTINGENCY_PRESETS.map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => onChangeContingency(pct)}
                className={`px-2 py-0.5 rounded border text-[11px] font-mono transition-colors ${
                  contingencyPercent === pct
                    ? 'border-primary bg-primary/15 text-primary font-semibold'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                }`}
              >
                +{pct}%
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── ALERTAS NORMATIVAS EN TIEMPO REAL ── */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-primary" />
            Auditoría Normativa
          </h4>
          <div className="flex items-center gap-1 text-[10px] font-mono">
            {criticalCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-destructive/15 text-destructive font-bold">
                {criticalCount} crít.
              </span>
            )}
            {warningCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">
                {warningCount} av.
              </span>
            )}
          </div>
        </div>

        {alerts.length === 0 ? (
          <div className="p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Sin incidencias normativas detectadas en la planta actual.</span>
          </div>
        ) : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
            {alerts.map((alert) => {
              const isCritical = alert.severity === 'critical';
              return (
                <div
                  key={alert.id}
                  className={`p-2 rounded-lg border text-xs space-y-1 transition-colors ${
                    isCritical
                      ? 'border-destructive/50 bg-destructive/10'
                      : 'border-amber-500/40 bg-amber-500/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onFocusAlert(alert)}
                    className="w-full text-left space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          isCritical
                            ? 'text-destructive'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {alert.normativeRef}
                      </span>
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isCritical ? 'text-destructive' : 'text-amber-500'
                        }`}
                      />
                    </div>
                    <p className="font-semibold text-foreground leading-snug">
                      {alert.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {alert.description}
                    </p>
                  </button>

                  {alert.quickAction?.kind === 'enable-ip44' && (
                    <button
                      type="button"
                      onClick={() => onEnableIp44(alert.quickAction!.elementId)}
                      className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-600 text-white text-[11px] font-semibold hover:bg-cyan-700"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      Activar IP44
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── MEDICIONES CALCULADAS (NETO VS CON IMPREVISTOS) ── */}
      <div className="space-y-2 pt-2 border-t border-border">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Ruler className="w-3.5 h-3.5 text-primary" />
            Mediciones Calculadas
          </h4>
          <span className="text-[10px] font-mono text-muted-foreground">
            +{contingencyPercent}% imprev.
          </span>
        </div>

        {nonZeroLines.length === 0 ? (
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Coloca elementos MEP en el plano para calcular los metros reales de cableado, tuberías y fijaciones.
          </p>
        ) : (
          <div className="rounded-lg border border-border overflow-hidden">
            <table className="w-full text-[11px]">
              <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                <tr>
                  <th className="text-left px-2 py-1.5 font-medium">Partida</th>
                  <th className="text-right px-2 py-1.5 font-medium">Neto</th>
                  <th className="text-right px-2 py-1.5 font-medium">+{contingencyPercent}%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-background">
                {nonZeroLines.map((line) => (
                  <tr key={line.code} className="hover:bg-muted/30">
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: TRADE_META[line.trade].color }}
                        />
                        <span className="font-medium text-foreground leading-tight">
                          {line.label}
                        </span>
                      </div>
                      <div className="text-[10px] text-muted-foreground pl-3.5">
                        {line.spec}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono text-muted-foreground whitespace-nowrap">
                      {line.unit === 'm'
                        ? `${line.netQuantity.toFixed(2)} m`
                        : `${line.netQuantity} ud`}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono font-bold text-foreground whitespace-nowrap">
                      {line.unit === 'm'
                        ? `${line.grossQuantity.toFixed(2)} m`
                        : `${line.grossQuantity} ud`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
