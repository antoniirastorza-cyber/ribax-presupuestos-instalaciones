import { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Zap,
  Droplet,
  Flame,
  Scale,
  Sparkles,
  Loader2,
  Check,
  RotateCcw,
  FileText,
  Info,
  Settings,
  Box,
} from 'lucide-react';
import type { AuditCategory, Estimate } from '../../types/domain';
import { cn } from '../../lib/utils';
import {
  runTechnicalAudit,
  type TechnicalAuditFinding,
} from '../../lib/audit/technical-audit';
import {
  getConfiguredGeminiApiKey,
  requestGeminiAuditReview,
} from '../../services/ai/audit-assistant';
import { DictationTextarea } from '../ui/SmartInputs';

interface Step4Props {
  estimate: Estimate;
  onUpdateEstimate: (updater: (prev: Estimate) => Estimate) => void;
  onNavigateToStep: (stepId: number) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
  onOpenAdminAi?: () => void;
  adminSettingsRefreshKey?: number;
}

type CategoryFilter = 'all' | AuditCategory;

const CATEGORY_TABS: Array<{
  id: CategoryFilter;
  label: string;
}> = [
  { id: 'all', label: 'Todos' },
  { id: 'rebt', label: 'Electricidad (REBT)' },
  { id: 'cte', label: 'Fontanería (CTE)' },
  { id: 'rite', label: 'Climatización (RITE)' },
  { id: 'fiscal_coherence', label: 'Fiscal y Coherencia' },
];

function CategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: AuditCategory;
  className?: string;
}) {
  if (category === 'rebt') {
    return <Zap className={cn(className, 'text-amber-500')} />;
  }
  if (category === 'cte') {
    return <Droplet className={cn(className, 'text-sky-500')} />;
  }
  if (category === 'rite') {
    return <Flame className={cn(className, 'text-emerald-500')} />;
  }
  return <Scale className={cn(className, 'text-primary')} />;
}

export function Step4TechnicalAudit({
  estimate,
  onUpdateEstimate,
  onNavigateToStep,
  onPrevStep,
  onNextStep,
  onOpenAdminAi,
  adminSettingsRefreshKey = 0,
}: Step4Props) {
  const [selectedFilter, setSelectedFilter] = useState<CategoryFilter>('all');

  // Optional Gemini AI Review states (API key centralized in Admin)
  const [hasApiKey, setHasApiKey] = useState<boolean>(false);
  const [isAnalyzingAi, setIsAnalyzingAi] = useState<boolean>(false);
  const [aiStatusMessage, setAiStatusMessage] = useState<{
    type: 'info' | 'error' | 'success';
    text: string;
  } | null>(null);

  // Check if Gemini key exists in Admin / env
  useEffect(() => {
    let active = true;
    async function loadKeyStatus() {
      const key = await getConfiguredGeminiApiKey();
      if (!active) return;
      setHasApiKey(Boolean(key));
    }
    loadKeyStatus();
    return () => {
      active = false;
    };
  }, [adminSettingsRefreshKey]);

  // Deterministic Technical Audit Report
  const auditReport = useMemo(() => runTechnicalAudit(estimate), [estimate]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: auditReport.findings.length,
      rebt: 0,
      cte: 0,
      rite: 0,
      fiscal_coherence: 0,
    };
    for (const f of auditReport.findings) {
      counts[f.category] += 1;
    }
    return counts;
  }, [auditReport.findings]);

  const filteredFindings = useMemo(() => {
    if (selectedFilter === 'all') return auditReport.findings;
    return auditReport.findings.filter((f) => f.category === selectedFilter);
  }, [auditReport.findings, selectedFilter]);

  const acknowledgedIds = useMemo(
    () => new Set(estimate.technicalAudit?.acknowledgedFindingIds ?? []),
    [estimate.technicalAudit?.acknowledgedFindingIds]
  );

  const floorplanFindings = useMemo(
    () => auditReport.findings.filter((f) => f.source === 'floorplan'),
    [auditReport.findings]
  );

  const hasFloorplanContent = Boolean(
    estimate.floorplanProject &&
      (estimate.floorplanProject.rooms.length > 0 ||
        estimate.floorplanProject.mepElements.length > 0)
  );

  const handleFixInFloorplan = () => {
    onUpdateEstimate((prev) => ({
      ...prev,
      activeMeasurementMode: 'modeB',
    }));
    onNavigateToStep(2);
  };

  // Toggle warning acknowledgement (persisted automatically in IndexedDB)
  const handleToggleAcknowledge = (findingId: string) => {
    onUpdateEstimate((prev) => {
      const currentAudit = prev.technicalAudit ?? {
        acknowledgedFindingIds: [],
        technicalNotes: '',
      };
      const currentSet = new Set(currentAudit.acknowledgedFindingIds);
      if (currentSet.has(findingId)) {
        currentSet.delete(findingId);
      } else {
        currentSet.add(findingId);
      }
      return {
        ...prev,
        technicalAudit: {
          ...currentAudit,
          acknowledgedFindingIds: Array.from(currentSet),
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  // Update technical notes (persisted automatically in IndexedDB)
  const handleNotesChange = (notes: string) => {
    onUpdateEstimate((prev) => {
      const currentAudit = prev.technicalAudit ?? {
        acknowledgedFindingIds: [],
        technicalNotes: '',
      };
      return {
        ...prev,
        technicalAudit: {
          ...currentAudit,
          technicalNotes: notes,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  const handleRunGeminiReview = async () => {
    setIsAnalyzingAi(true);
    setAiStatusMessage(null);

    const result = await requestGeminiAuditReview(estimate, auditReport);

    if (result.ok) {
      onUpdateEstimate((prev) => {
        const currentAudit = prev.technicalAudit ?? {
          acknowledgedFindingIds: [],
          technicalNotes: '',
        };
        return {
          ...prev,
          technicalAudit: {
            ...currentAudit,
            lastAiReview: result.review,
            updatedAt: new Date().toISOString(),
          },
        };
      });
      setAiStatusMessage({
        type: 'success',
        text: 'Revisión complementaria con Gemini completada y guardada en el presupuesto.',
      });
    } else {
      setAiStatusMessage({
        type: 'info',
        text: result.message,
      });
    }

    setIsAnalyzingAi(false);
  };

  const lastAiReview = estimate.technicalAudit?.lastAiReview;

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-8">
      {/* CABECERA DEL PASO 4 */}
      <div className="bg-card text-card-foreground border border-border rounded-xl p-5 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            Paso 4: Auditoría Técnica y Coherencia Previa al PDF
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Verificación automática de normativa REBT, CTE DB-HS, RITE, integridad de partidas y regla fiscal AEAT antes de emitir los 3 documentos PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onPrevStep}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs sm:text-sm font-semibold transition-colors shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver a Márgenes</span>
          </button>
          <button
            type="button"
            onClick={onNextStep}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs sm:text-sm font-semibold hover:opacity-90 transition-opacity shadow-xs"
          >
            <span>Continuar a PDFs</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* SEMÁFORO TÉCNICO (4 KPI CARDS) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className={cn(
            'p-4 rounded-xl border shadow-xs',
            auditReport.criticalCount > 0
              ? 'border-destructive/40 bg-destructive/10'
              : 'border-border bg-card'
          )}
        >
          <span className="text-xs text-muted-foreground block font-medium mb-1">
            Bloqueos / Críticos
          </span>
          <div className="flex items-center gap-2">
            <ShieldAlert
              className={cn(
                'w-5 h-5',
                auditReport.criticalCount > 0
                  ? 'text-destructive'
                  : 'text-muted-foreground'
              )}
            />
            <span
              className={cn(
                'text-2xl font-black font-mono',
                auditReport.criticalCount > 0
                  ? 'text-destructive'
                  : 'text-foreground'
              )}
            >
              {auditReport.criticalCount}
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground block mt-1">
            {auditReport.criticalCount > 0
              ? 'Requiere corrección antes de emitir'
              : 'Sin incidencias críticas'}
          </span>
        </div>

        <div
          className={cn(
            'p-4 rounded-xl border shadow-xs',
            auditReport.warningCount > 0
              ? 'border-amber-500/30 bg-amber-500/10'
              : 'border-border bg-card'
          )}
        >
          <span className="text-xs text-muted-foreground block font-medium mb-1">
            Advertencias Activas
          </span>
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={cn(
                'w-5 h-5',
                auditReport.warningCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-muted-foreground'
              )}
            />
            <span
              className={cn(
                'text-2xl font-black font-mono',
                auditReport.warningCount > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-foreground'
              )}
            >
              {auditReport.warningCount}
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground block mt-1">
            {auditReport.acknowledgedCount} revisada(s) / justificada(s)
          </span>
        </div>

        <div className="p-4 bg-card border border-border rounded-xl shadow-xs">
          <span className="text-xs text-muted-foreground block font-medium mb-1">
            Controles Verificados OK
          </span>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
            <span className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400">
              {auditReport.okCount}
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground block mt-1">
            Comprobaciones normativas superadas
          </span>
        </div>

        <div
          className={cn(
            'p-4 rounded-xl border shadow-xs',
            auditReport.isReadyForPdf
              ? 'border-emerald-500/40 bg-emerald-500/10'
              : 'border-destructive/40 bg-destructive/10'
          )}
        >
          <span className="text-xs text-muted-foreground block font-medium mb-1">
            Estado Emisión PDF
          </span>
          <span
            className={cn(
              'text-base sm:text-lg font-extrabold block leading-tight mt-1',
              auditReport.isReadyForPdf
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-destructive'
            )}
          >
            {auditReport.isReadyForPdf
              ? 'Apto para emitir PDF'
              : 'Revisión obligatoria'}
          </span>
          <span className="text-[11px] text-muted-foreground block mt-1">
            {auditReport.isReadyForPdf
              ? auditReport.warningCount > 0
                ? 'Sin críticos (revisa advertencias)'
                : 'Todos los controles críticos en verde'
              : `Corrige ${auditReport.criticalCount} punto(s) crítico(s)`}
          </span>
        </div>
      </div>

      {/* BLOQUE ESPACIAL 2D/3D: AUDITORÍA DEL PLANO (SI HAY MODO B ACTIVO) */}
      {hasFloorplanContent && (
        <section className="bg-card border border-primary/25 rounded-xl p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Box className="w-5 h-5 text-primary" />
                <h2 className="text-base font-bold">
                  Auditoría Espacial del Plano 2D/3D (REBT ITC-BT-27 · CTE DB-HS 5)
                </h2>
              </div>
              <p className="text-xs text-muted-foreground">
                Validación geométrica automática sobre volúmenes húmedos de baño, distancias a grifos, cajas de registro y evacuación en árbol.
              </p>
            </div>

            <button
              type="button"
              onClick={handleFixInFloorplan}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity shrink-0 shadow-xs"
            >
              <Box className="w-3.5 h-3.5" />
              <span>Corregir en Plano 2D/3D</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {floorplanFindings.map((finding) => (
              <div
                key={`spatial-${finding.id}`}
                className={cn(
                  'p-3.5 rounded-xl border text-xs space-y-1',
                  finding.severity === 'critical'
                    ? 'border-destructive/40 bg-destructive/5'
                    : finding.severity === 'warning'
                    ? 'border-amber-500/40 bg-amber-500/5'
                    : 'border-emerald-500/30 bg-emerald-500/5'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold px-2 py-0.5 rounded bg-card border border-border">
                      {finding.normativeRef}
                    </span>
                    <span className="font-bold text-foreground">{finding.title}</span>
                  </div>
                  {finding.severity !== 'ok' && (
                    <button
                      type="button"
                      onClick={handleFixInFloorplan}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Abrir en Plano 2D/3D →
                    </button>
                  )}
                </div>
                <p className="text-muted-foreground leading-relaxed">{finding.description}</p>
                {finding.suggestedFix && finding.severity !== 'ok' && (
                  <p className="text-[11px] text-foreground/90 font-medium pt-0.5">
                    Solución recomendada: {finding.suggestedFix}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* BLOQUE PRINCIPAL: AUDITORÍA NORMATIVA DETERMINISTA */}
      <section className="bg-card border border-border rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
          <div>
            <h2 className="text-base font-bold">
              1. Informe Normativo y Coherencia REA / AEAT
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Evaluación local determinista sobre las partidas, descompuestos y datos reales del presupuesto activo.
            </p>
          </div>

          {/* Filtros por disciplina */}
          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_TABS.map((tab) => {
              const active = selectedFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedFilter(tab.id)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5',
                    active
                      ? 'bg-primary text-primary-foreground border-primary shadow-2xs'
                      : 'bg-background border-border text-muted-foreground hover:text-foreground hover:bg-muted/40'
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      'px-1.5 py-0.2 rounded-full text-[10px] font-mono',
                      active
                        ? 'bg-primary-foreground/20 text-primary-foreground'
                        : 'bg-muted text-foreground'
                    )}
                  >
                    {categoryCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Lista de hallazgos */}
        {filteredFindings.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-border text-center text-sm text-muted-foreground">
            No hay hallazgos ni controles registrados para el filtro seleccionado.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredFindings.map((finding: TechnicalAuditFinding) => {
              const isAcknowledged =
                finding.severity === 'warning' &&
                (finding.acknowledged || acknowledgedIds.has(finding.id));

              return (
                <div
                  key={finding.id}
                  className={cn(
                    'p-4 rounded-xl border transition-all space-y-2.5',
                    finding.severity === 'critical'
                      ? 'border-destructive/40 bg-destructive/5'
                      : finding.severity === 'warning'
                      ? isAcknowledged
                        ? 'border-border bg-muted/20 opacity-85'
                        : 'border-amber-500/40 bg-amber-500/5'
                      : 'border-emerald-500/25 bg-emerald-500/5'
                  )}
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      {/* Badges de severidad, norma y estancia */}
                      <div className="flex flex-wrap items-center gap-2">
                        <CategoryIcon category={finding.category} />

                        {finding.severity === 'critical' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-destructive text-destructive-foreground">
                            <ShieldAlert className="w-3 h-3" />
                            Crítico
                          </span>
                        )}
                        {finding.severity === 'warning' && !isAcknowledged && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                            <AlertTriangle className="w-3 h-3" />
                            Advertencia
                          </span>
                        )}
                        {finding.severity === 'warning' && isAcknowledged && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-muted text-muted-foreground border border-border">
                            <Check className="w-3 h-3 text-emerald-500" />
                            Revisado / Justificado
                          </span>
                        )}
                        {finding.severity === 'ok' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                            <CheckCircle2 className="w-3 h-3" />
                            Verificado
                          </span>
                        )}

                        <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-card border border-border text-foreground">
                          {finding.normativeRef}
                        </span>

                        {finding.affectedChapterOrRoom && (
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-primary/10 text-primary border border-primary/20 truncate max-w-[260px]">
                            {finding.affectedChapterOrRoom}
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm font-bold text-foreground">
                        {finding.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                        {finding.description}
                      </p>
                    </div>

                    {/* Acciones por hallazgo */}
                    {finding.severity !== 'ok' && (
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            finding.source === 'floorplan'
                              ? handleFixInFloorplan()
                              : onNavigateToStep(finding.targetStep)
                          }
                          className={cn(
                            'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 border',
                            finding.severity === 'critical'
                              ? 'bg-destructive text-destructive-foreground border-destructive hover:opacity-90'
                              : 'bg-card hover:bg-muted text-foreground border-border'
                          )}
                        >
                          <span>
                            {finding.source === 'floorplan'
                              ? 'Corregir en Plano 2D/3D'
                              : `Ir a corregir (Paso ${finding.targetStep})`}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>

                        {finding.severity === 'warning' && (
                          <button
                            type="button"
                            onClick={() => handleToggleAcknowledge(finding.id)}
                            className={cn(
                              'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 border',
                              isAcknowledged
                                ? 'bg-muted text-muted-foreground border-border hover:text-foreground'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                            )}
                          >
                            {isAcknowledged ? (
                              <>
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Desmarcar</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Marcar como revisado / justificado</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* BLOQUE 2: REVISIÓN INTELIGENTE OPCIONAL CON GEMINI */}
      <section className="bg-card border border-primary/25 rounded-xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-border">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="w-5 h-5 text-primary" />
              <h2 className="text-base font-bold">
                2. Revisión Inteligente Opcional con IA (Gemini)
              </h2>
              {hasApiKey ? (
                <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-500/30">
                  <CheckCircle2 className="w-3 h-3" />
                  IA Disponible
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold border border-amber-500/30">
                  IA No disponible — Configurar en Admin
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Envía un resumen técnico anonimizado (sin datos personales del cliente ni de tu empresa) para detectar posibles olvidos de obra, incompatibilidades o imprevistos a contemplar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!hasApiKey && onOpenAdminAi && (
              <button
                type="button"
                onClick={onOpenAdminAi}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground transition-colors"
              >
                <Settings className="w-3.5 h-3.5 text-primary" />
                <span>Configurar en Admin</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRunGeminiReview}
              disabled={!hasApiKey || isAnalyzingAi}
              title={
                hasApiKey
                  ? 'Ejecutar revisión complementaria con Gemini'
                  : 'Configura la clave API de Gemini en el panel Admin para habilitar esta función'
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs sm:text-sm font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity shadow-xs"
            >
              {isAnalyzingAi ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analizando con Gemini...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Analizar posibles olvidos con IA (Gemini)</span>
                </>
              )}
            </button>
          </div>
        </div>

        {!hasApiKey && (
          <div className="p-3 rounded-xl border border-border bg-muted/30 text-xs text-muted-foreground flex items-center gap-2">
            <Info className="w-4 h-4 shrink-0 text-primary" />
            <span>
              La clave API de Gemini se gestiona de forma centralizada desde el panel{' '}
              <strong className="text-foreground">Admin → IA y Seguridad</strong>. No bloquea la auditoría local ni el paso a PDFs.
            </span>
          </div>
        )}

        {/* Mensaje de estado / degradación elegante */}
        {aiStatusMessage && (
          <div
            className={cn(
              'p-3.5 rounded-xl border text-xs flex items-start gap-2.5',
              aiStatusMessage.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : aiStatusMessage.type === 'error'
                ? 'border-destructive/40 bg-destructive/10 text-destructive'
                : 'border-sky-500/30 bg-sky-500/10 text-sky-900 dark:text-sky-300'
            )}
          >
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{aiStatusMessage.text}</span>
          </div>
        )}

        {/* Resultado de última revisión IA */}
        {lastAiReview ? (
          <div className="space-y-4 pt-1">
            <div className="p-4 rounded-xl bg-primary/5 border border-primary/20 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span className="font-bold text-primary uppercase tracking-wider">
                  Resumen de revisión IA ({lastAiReview.modelUsed})
                </span>
                <span>
                  Generado:{' '}
                  {new Date(lastAiReview.generatedAt).toLocaleString('es-ES')}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-foreground leading-relaxed">
                {lastAiReview.summary}
              </p>
            </div>

            {lastAiReview.suggestions.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {lastAiReview.suggestions.map((sug) => (
                  <div
                    key={sug.id}
                    className="p-3.5 rounded-xl border border-border bg-background space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          'text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider',
                          sug.priority === 'alta'
                            ? 'bg-destructive/15 text-destructive'
                            : sug.priority === 'media'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                            : 'bg-muted text-muted-foreground'
                        )}
                      >
                        Prioridad {sug.priority}
                      </span>
                      {sug.affectedZone && (
                        <span className="text-[11px] text-muted-foreground font-medium truncate max-w-[180px]">
                          {sug.affectedZone}
                        </span>
                      )}
                    </div>
                    <h4 className="text-xs sm:text-sm font-bold text-foreground">
                      {sug.title}
                    </h4>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {sug.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground italic">
            Aún no se ha ejecutado ninguna revisión con IA en este presupuesto. Es completamente opcional y no bloquea la emisión de PDFs.
          </p>
        )}
      </section>

      {/* BLOQUE 3: NOTAS TÉCNICAS INTERNAS DE AUDITORÍA (DICTADO + PERSISTENCIA) */}
      <section className="bg-card border border-border rounded-xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary" />
            <h2 className="text-base font-bold">
              3. Notas Técnicas e Incidencias de Obra (Uso Interno / Estudio)
            </h2>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Guardado automático en IndexedDB • Dictado por voz disponible
          </span>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="audit-technical-notes"
            className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Observaciones de auditoría o aclaraciones técnicas para el equipo
          </label>
          <DictationTextarea
            id="audit-technical-notes"
            rows={4}
            value={estimate.technicalAudit?.technicalNotes ?? ''}
            onChange={handleNotesChange}
            placeholder="Ej. El cliente conserva su cuadro eléctrico actual en pasillo; el termo eléctrico ya existe en galería y no requiere sustitución..."
            dictationTitle="Dictar notas técnicas de auditoría"
          />
        </div>

        {/* Navegación inferior */}
        <div className="pt-4 border-t border-border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={onPrevStep}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground font-semibold text-sm transition-colors shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver a Paso 3: Márgenes e IVA</span>
          </button>

          <button
            type="button"
            onClick={onNextStep}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity shadow-xs"
          >
            <span>Continuar a Paso 5: Emisión de PDFs</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
}
