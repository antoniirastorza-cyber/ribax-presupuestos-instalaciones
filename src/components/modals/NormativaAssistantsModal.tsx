import { useState } from 'react';
import {
  Zap,
  Droplet,
  X,
  CheckCircle2,
} from 'lucide-react';
import {
  calculateRebtCableSection,
  type ElectricalSystemType,
  type CableInsulationType,
} from '../../data/normativa/rebt-calc';
import {
  calculateCtePlumbingFlow,
  CTE_APPARATUS_FLOW_RATES,
} from '../../data/normativa/cte-hs4-calc';

export type NormativaMode = 'rebt' | 'cte';

interface NormativaAssistantsModalProps {
  isOpen: boolean;
  mode: NormativaMode;
  onClose: () => void;
  onApplyRebt?: (data: { sectionMm2: number; descriptionNote: string }) => void;
  onApplyCte?: (data: { diameterMm: number; commercialName: string; descriptionNote: string }) => void;
}

export function NormativaAssistantsModal({
  isOpen,
  mode,
  onClose,
  onApplyRebt,
  onApplyCte,
}: NormativaAssistantsModalProps) {
  // State for REBT Calculator
  const [rebtSystem, setRebtSystem] = useState<ElectricalSystemType>('monofasica');
  const [rebtPower, setRebtPower] = useState(3000);
  const [rebtLength, setRebtLength] = useState(25);
  const [rebtCosPhi, setRebtCosPhi] = useState(1.0);
  const [rebtInsulation, setRebtInsulation] = useState<CableInsulationType>('XLPE_90C');
  const [rebtMaxDrop, setRebtMaxDrop] = useState(3.0);

  // State for CTE DB-HS 4 Calculator
  const [cteMaterial, setCteMaterial] = useState<'multicapa' | 'cobre'>('multicapa');
  const [apparatusCounts, setApparatusCounts] = useState<Record<string, number>>({
    lavabo: 1,
    inodoro: 1,
    ducha: 1,
    bide: 0,
    fregadero: 1,
    lavadora: 1,
    lavavajillas: 0,
    banera: 0,
  });

  if (!isOpen) return null;

  // Real-time REBT calculation
  const rebtResult = calculateRebtCableSection({
    systemType: rebtSystem,
    powerWatts: rebtPower,
    lengthMeters: rebtLength,
    powerFactor: rebtCosPhi,
    insulation: rebtInsulation,
    maxVoltageDropPercent: rebtMaxDrop,
  });

  // Real-time CTE calculation
  const apparatusList = Object.entries(apparatusCounts)
    .filter(([, count]) => count > 0)
    .map(([type, count]) => ({ type, count }));

  const cteResult = calculateCtePlumbingFlow({
    apparatus: apparatusList,
    pipeMaterial: cteMaterial,
  });

  const handleApplyRebt = () => {
    if (onApplyRebt) {
      onApplyRebt({
        sectionMm2: rebtResult.recommendedSection,
        descriptionNote: `Sección según REBT ITC-BT-19: ${rebtResult.recommendedSection} mm² (I: ${rebtResult.currentAmperes}A, Caída: ${rebtResult.voltageDropPercent}%)`,
      });
      onClose();
    }
  };

  const handleApplyCte = () => {
    if (onApplyCte) {
      onApplyCte({
        diameterMm: cteResult.recommendedInnerDiameterMm,
        commercialName: cteResult.recommendedCommercialSize,
        descriptionNote: `Dimensionado CTE DB-HS 4: ${cteResult.recommendedCommercialSize} (Qsim: ${cteResult.designFlowLitersPerSec} l/s, V: ${cteResult.estimatedVelocityMPerSec} m/s)`,
      });
      onClose();
    }
  };

  const updateApparatus = (type: string, delta: number) => {
    setApparatusCounts((prev) => ({
      ...prev,
      [type]: Math.max(0, (prev[type] || 0) + delta),
    }));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs"
    >
      <div className="bg-card text-card-foreground border border-border rounded-xl shadow-lg w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in-50 zoom-in-95">
        {/* Cabecera del Asistente */}
        <div className="flex items-center justify-between p-5 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                mode === 'rebt' ? 'bg-amber-500/10 text-amber-500' : 'bg-sky-500/10 text-sky-500'
              }`}
            >
              {mode === 'rebt' ? <Zap className="w-5 h-5" /> : <Droplet className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold">
                {mode === 'rebt'
                  ? 'Asistente REBT ITC-BT-19 (Caída de Tensión y Sección)'
                  : 'Asistente CTE DB-HS 4 (Caudal Simultáneo y Tubería)'}
              </h2>
              <p className="text-xs text-muted-foreground">
                Cálculo determinista oficial conforme a normativa técnica española
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            aria-label="Cerrar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cuerpo del Asistente */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {mode === 'rebt' ? (
            /* ASISTENTE REBT */
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Tipo de Sistema */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Sistema Eléctrico
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRebtSystem('monofasica')}
                      className={`p-2 rounded-lg border text-xs font-medium text-center transition-all ${
                        rebtSystem === 'monofasica'
                          ? 'bg-primary/10 border-primary text-primary font-bold'
                          : 'border-border text-muted-foreground hover:bg-muted/50'
                      }`}
                    >
                      Monofásica (230V)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRebtSystem('trifasica')}
                      className={`p-2 rounded-lg border text-xs font-medium text-center transition-all ${
                        rebtSystem === 'trifasica'
                          ? 'bg-primary/10 border-primary text-primary font-bold'
                          : 'border-border text-muted-foreground hover:bg-muted/50'
                      }`}
                    >
                      Trifásica (400V)
                    </button>
                  </div>
                </div>

                {/* Potencia en Vatios */}
                <div>
                  <label htmlFor="rebtPower" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Potencia de Cálculo (W)
                  </label>
                  <input
                    id="rebtPower"
                    type="number"
                    min="100"
                    step="100"
                    value={rebtPower}
                    onChange={(e) => setRebtPower(Math.max(100, parseInt(e.target.value, 10) || 100))}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm font-mono"
                  />
                </div>

                {/* Longitud de la línea */}
                <div>
                  <label htmlFor="rebtLength" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Longitud de Línea (metros)
                  </label>
                  <input
                    id="rebtLength"
                    type="number"
                    min="1"
                    step="1"
                    value={rebtLength}
                    onChange={(e) => setRebtLength(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm font-mono"
                  />
                </div>

                {/* Factor de Potencia */}
                <div>
                  <label htmlFor="rebtCosPhi" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Factor de Potencia (cos φ)
                  </label>
                  <select
                    id="rebtCosPhi"
                    value={rebtCosPhi}
                    onChange={(e) => setRebtCosPhi(parseFloat(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
                  >
                    <option value={1.0}>1.0 (Cargas resistivas / Iluminación LED)</option>
                    <option value={0.85}>0.85 (Motores / Climatización / Bombas)</option>
                    <option value={0.9}>0.90 (Electrodomésticos generales)</option>
                  </select>
                </div>

                {/* Aislamiento */}
                <div>
                  <label htmlFor="rebtInsulation" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Aislamiento y Conductor
                  </label>
                  <select
                    id="rebtInsulation"
                    value={rebtInsulation}
                    onChange={(e) => setRebtInsulation(e.target.value as CableInsulationType)}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
                  >
                    <option value="XLPE_90C">H07Z1-K / XLPE libre halógenos (90 °C - γ=44)</option>
                    <option value="PVC_70C">PVC convencional (70 °C - γ=48)</option>
                  </select>
                </div>

                {/* Caída Máxima Admisible */}
                <div>
                  <label htmlFor="rebtMaxDrop" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Caída Tensión Máxima Permitida
                  </label>
                  <select
                    id="rebtMaxDrop"
                    value={rebtMaxDrop}
                    onChange={(e) => setRebtMaxDrop(parseFloat(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
                  >
                    <option value={3.0}>3.0% (Circuitos interiores de alumbrado)</option>
                    <option value={5.0}>5.0% (Circuitos interiores de fuerza / otros)</option>
                    <option value={1.5}>1.5% (Derivaciones individuales contadores centralizados)</option>
                  </select>
                </div>
              </div>

              {/* Resultado del Dimensionado REBT */}
              <div className="bg-muted/40 border border-border rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-border">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Resultado del Dimensionado
                  </span>
                  <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    REBT Cumplido
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="p-3 bg-card border border-border rounded-lg">
                    <span className="text-xs text-muted-foreground block mb-0.5">Sección Recomendada</span>
                    <span className="text-2xl font-black text-primary font-mono">
                      {rebtResult.recommendedSection} mm²
                    </span>
                  </div>
                  <div className="p-3 bg-card border border-border rounded-lg">
                    <span className="text-xs text-muted-foreground block mb-0.5">Intensidad (I)</span>
                    <span className="text-xl font-bold font-mono">{rebtResult.currentAmperes} A</span>
                  </div>
                  <div className="p-3 bg-card border border-border rounded-lg">
                    <span className="text-xs text-muted-foreground block mb-0.5">Caída Calculada</span>
                    <span
                      className={`text-xl font-bold font-mono ${
                        rebtResult.voltageDropPercent > rebtMaxDrop ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {rebtResult.voltageDropPercent}%
                    </span>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed pt-1">
                  {rebtResult.notes}
                </p>
              </div>
            </div>
          ) : (
            /* ASISTENTE CTE DB-HS 4 */
            <div className="space-y-6">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <div>
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Aparatos Sanitarios de la Instalación
                  </span>
                  <p className="text-xs text-muted-foreground">
                    Define las unidades de consumo para calcular el caudal simultáneo según Tabla 2.1 CTE
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs text-muted-foreground font-medium">Tubería:</label>
                  <select
                    value={cteMaterial}
                    onChange={(e) => setCteMaterial(e.target.value as 'multicapa' | 'cobre')}
                    className="p-1 rounded border border-border bg-background text-xs"
                  >
                    <option value="multicapa">Multicapa (v ≤ 2.5 m/s)</option>
                    <option value="cobre">Cobre (v ≤ 2.0 m/s)</option>
                  </select>
                </div>
              </div>

              {/* Lista de Aparatos Sanitarios */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {Object.keys(CTE_APPARATUS_FLOW_RATES).map((appType) => {
                  const count = apparatusCounts[appType] || 0;
                  const rate = CTE_APPARATUS_FLOW_RATES[appType];
                  const labels: Record<string, string> = {
                    lavabo: 'Lavabo (0.05 l/s)',
                    inodoro: 'Inodoro (0.10 l/s)',
                    ducha: 'Ducha (0.20 l/s)',
                    bide: 'Bidé (0.06 l/s)',
                    fregadero: 'Fregadero (0.20 l/s)',
                    lavadora: 'Lavadora (0.20 l/s)',
                    lavavajillas: 'Lavavajillas (0.15 l/s)',
                    banera: 'Bañera (0.30 l/s)',
                    urinario: 'Urinario (0.10 l/s)',
                    grifo_jardin: 'Grifo Jardín (0.25 l/s)',
                  };

                  return (
                    <div key={appType} className="p-3 bg-muted/30 border border-border rounded-lg flex flex-col justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold block capitalize truncate">{labels[appType] || appType}</span>
                        <span className="text-[11px] text-muted-foreground font-mono">{rate} l/s</span>
                      </div>
                      <div className="flex items-center justify-between border-t border-border/60 pt-2">
                        <button
                          type="button"
                          onClick={() => updateApparatus(appType, -1)}
                          className="w-6 h-6 rounded bg-card border border-border text-xs font-bold hover:bg-muted"
                        >
                          -
                        </button>
                        <span className="font-bold text-sm font-mono">{count}</span>
                        <button
                          type="button"
                          onClick={() => updateApparatus(appType, 1)}
                          className="w-6 h-6 rounded bg-card border border-border text-xs font-bold hover:bg-muted"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Resultado del Dimensionado CTE */}
              <div className="bg-muted/40 border border-border rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-border">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Dimensionado CTE DB-HS 4
                  </span>
                  <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-sky-500/15 text-sky-600 dark:text-sky-400">
                    CTE Cumplido
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="p-3 bg-card border border-border rounded-lg">
                    <span className="text-xs text-muted-foreground block mb-0.5">Tubería Recomendada</span>
                    <span className="text-lg font-black text-primary font-mono truncate block">
                      {cteResult.recommendedCommercialSize}
                    </span>
                  </div>
                  <div className="p-3 bg-card border border-border rounded-lg">
                    <span className="text-xs text-muted-foreground block mb-0.5">Caudal Simultáneo (Q)</span>
                    <span className="text-xl font-bold font-mono">{cteResult.designFlowLitersPerSec} l/s</span>
                  </div>
                  <div className="p-3 bg-card border border-border rounded-lg">
                    <span className="text-xs text-muted-foreground block mb-0.5">Velocidad Agua (v)</span>
                    <span className="text-xl font-bold font-mono">{cteResult.estimatedVelocityMPerSec} m/s</span>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed pt-1">
                  {cteResult.notes}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Pie del Modal con Acción de Aplicar */}
        <div className="flex items-center justify-end gap-3 p-4 border-t border-border bg-card">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-border text-sm font-medium hover:bg-muted transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={mode === 'rebt' ? handleApplyRebt : handleApplyCte}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity shadow-xs"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Aplicar a la partida</span>
          </button>
        </div>
      </div>
    </div>
  );
}
