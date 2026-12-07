import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileJson,
  FileSpreadsheet,
  HardHat,
  Layers,
  Lock,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type { Estimate, FinancialScenarioId } from '../../types/domain';
import { cn } from '../../lib/utils';
import { formatCurrency } from '../../lib/math/money';
import { calculateFinancialScenarios } from '../../lib/math/pricing-ladder';
import { runTechnicalAudit } from '../../lib/audit/technical-audit';
import {
  LocalAdminSettingsService,
  type AdminSettings,
} from '../../services/storage/admin-settings';
import {
  buildClientPdfData,
  buildInternalStudyPdfData,
  buildWorkOrderPdfData,
  formatNumberEs,
  parseEstimateBackupJson,
  serializeEstimateBackupJson,
  type ClientPdfGrouping,
  type ClientPdfOptions,
  type ClientPdfPriceDetail,
} from '../../lib/pdf/pdf-data-builder';
import {
  buildSafeFilename,
  createPdfPreviewUrl,
  downloadPdfResult,
  generateClientEstimatePdf,
  generateInternalStudyPdf,
  generateWorkOrderPdf,
  revokePdfPreviewUrl,
  type GeneratedPdfResult,
  type PdfDocumentKind,
} from '../../lib/pdf/pdf-generator';

interface Step5PdfExportProps {
  estimate: Estimate;
  onReplaceEstimate: (imported: Estimate) => Promise<void> | void;
  onNavigateToStep: (stepId: number) => void;
  onPrevStep: () => void;
  adminSettingsRefreshKey?: number;
}

interface PreviewModalState {
  result: GeneratedPdfResult;
  url: string;
}

const adminService = new LocalAdminSettingsService();

export function Step5PdfExport({
  estimate,
  onReplaceEstimate,
  onNavigateToStep,
  onPrevStep,
  adminSettingsRefreshKey = 0,
}: Step5PdfExportProps) {
  const [adminSettings, setAdminSettings] = useState<AdminSettings | undefined>(
    undefined
  );

  // Opciones configurables del PDF Cliente
  const [clientGrouping, setClientGrouping] =
    useState<ClientPdfGrouping>('chapter');
  const [clientPriceDetail, setClientPriceDetail] =
    useState<ClientPdfPriceDetail>('detailed');
  const [includeClientFloorplanViews, setIncludeClientFloorplanViews] =
    useState(true);
  const [includeClientElevations, setIncludeClientElevations] =
    useState(false);
  const [includePassThroughWalls, setIncludePassThroughWalls] =
    useState(false);

  // Confirmación explícita para emitir borradores cuando hay críticos en Paso 4
  const [allowDraftWithCriticals, setAllowDraftWithCriticals] = useState(false);

  // Estado de previsualización PDF
  const [previewState, setPreviewState] = useState<PreviewModalState | null>(
    null
  );
  const previewUrlRef = useRef<string | null>(null);
  const [busyKind, setBusyKind] = useState<PdfDocumentKind | null>(null);
  const [pdfFeedback, setPdfFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Estado de respaldo JSON Local-First
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [jsonStatus, setJsonStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Cargar configuración Admin (condiciones legales, garantías y tarifas)
  useEffect(() => {
    let active = true;
    async function loadAdmin() {
      try {
        const loaded = await adminService.getAdminSettings();
        if (active) {
          setAdminSettings(loaded);
        }
      } catch (err) {
        console.error('Error al cargar configuración de Admin en Paso 5:', err);
      }
    }
    loadAdmin();
    return () => {
      active = false;
    };
  }, [adminSettingsRefreshKey, estimate.legalTerms]);

  // Limpiar Blob URL al desmontar
  useEffect(() => {
    return () => {
      revokePdfPreviewUrl(previewUrlRef.current);
      previewUrlRef.current = null;
    };
  }, []);

  const auditReport = useMemo(() => runTechnicalAudit(estimate), [estimate]);

  const criticalFindings = useMemo(
    () => auditReport.findings.filter((f) => f.severity === 'critical'),
    [auditReport.findings]
  );

  // Escenario seleccionado para emisión en Paso 5 (null = sigue al escenario activo del presupuesto)
  const [scenarioOverrideState, setScenarioOverrideState] =
    useState<FinancialScenarioId | null>(null);

  const contingencyPct = estimate.financials.contingencyPct ?? 0;
  const selectedScenario: FinancialScenarioId =
    contingencyPct <= 0
      ? 'base'
      : scenarioOverrideState ??
        estimate.financials.activeScenario ??
        'with_contingency';

  const scenarioComparison = useMemo(
    () => calculateFinancialScenarios(estimate),
    [estimate]
  );

  const planSnapshots = useMemo(
    () => estimate.floorplanProject?.snapshots ?? [],
    [estimate.floorplanProject?.snapshots]
  );
  const plan2d3dCount = useMemo(
    () => planSnapshots.filter((s) => s.mode === '2d' || s.mode === '3d').length,
    [planSnapshots]
  );
  const planElevationCount = useMemo(
    () => planSnapshots.filter((s) => s.mode === 'elevation').length,
    [planSnapshots]
  );

  const clientOptions: ClientPdfOptions = useMemo(
    () => ({
      groupBy: clientGrouping,
      priceDetail: clientPriceDetail,
      includeDraftWatermark: !auditReport.isReadyForPdf,
      includeFloorplanViews: includeClientFloorplanViews && planSnapshots.length > 0,
      includeElevationViewsInClient: includeClientElevations,
      scenarioOverride: contingencyPct > 0 ? selectedScenario : undefined,
    }),
    [
      clientGrouping,
      clientPriceDetail,
      auditReport.isReadyForPdf,
      includeClientFloorplanViews,
      includeClientElevations,
      planSnapshots.length,
      contingencyPct,
      selectedScenario,
    ]
  );

  // Modelos preparados en tiempo real para resúmenes exactos en tarjetas
  const clientPreviewData = useMemo(
    () =>
      buildClientPdfData(estimate, clientOptions, adminSettings, auditReport),
    [estimate, clientOptions, adminSettings, auditReport]
  );

  const internalPreviewData = useMemo(
    () =>
      buildInternalStudyPdfData(estimate, adminSettings, auditReport, {
        scenarioOverride: contingencyPct > 0 ? selectedScenario : undefined,
      }),
    [estimate, adminSettings, auditReport, contingencyPct, selectedScenario]
  );

  const workOrderPreviewData = useMemo(
    () =>
      buildWorkOrderPdfData(estimate, auditReport, {
        includePassThroughWalls,
      }),
    [estimate, auditReport, includePassThroughWalls]
  );

  const canEmit = auditReport.isReadyForPdf || allowDraftWithCriticals;

  const closePreviewModal = () => {
    revokePdfPreviewUrl(previewUrlRef.current);
    previewUrlRef.current = null;
    setPreviewState(null);
  };

  const buildPdfByKind = (kind: PdfDocumentKind): GeneratedPdfResult => {
    const suffixTag =
      contingencyPct > 0
        ? selectedScenario === 'with_contingency'
          ? `Imprevistos_${String(contingencyPct).replace('.', '_')}pct`
          : 'Escenario_Base'
        : undefined;

    if (kind === 'client') {
      return generateClientEstimatePdf(
        estimate,
        {
          ...clientOptions,
          filenameSuffix: suffixTag ? `Cliente_${suffixTag}` : undefined,
        },
        adminSettings,
        auditReport
      );
    }
    if (kind === 'internal') {
      return generateInternalStudyPdf(estimate, adminSettings, auditReport, {
        scenarioOverride: contingencyPct > 0 ? selectedScenario : undefined,
        filenameSuffix: suffixTag ? `Estudio_Interno_${suffixTag}` : undefined,
      });
    }
    return generateWorkOrderPdf(estimate, auditReport, {
      includePassThroughWalls,
    });
  };

  const handleDownloadBothScenarios = () => {
    if (!canEmit || contingencyPct <= 0) return;
    setBusyKind('client');
    setPdfFeedback(null);
    try {
      const pctSlug = String(contingencyPct).replace('.', '_');
      const baseRes = generateClientEstimatePdf(
        estimate,
        {
          ...clientOptions,
          scenarioOverride: 'base',
          filenameSuffix: 'Cliente_Escenario_Base',
        },
        adminSettings,
        auditReport
      );
      const contRes = generateClientEstimatePdf(
        estimate,
        {
          ...clientOptions,
          scenarioOverride: 'with_contingency',
          filenameSuffix: `Cliente_Imprevistos_${pctSlug}pct`,
        },
        adminSettings,
        auditReport
      );
      downloadPdfResult(baseRes);
      downloadPdfResult(contRes);
      setPdfFeedback({
        type: 'success',
        text: `Descargados ambos escenarios Cliente: "${baseRes.filename}" y "${contRes.filename}".`,
      });
    } catch (err) {
      console.error('Error al descargar ambos escenarios:', err);
      setPdfFeedback({
        type: 'error',
        text: 'Error al generar los dos escenarios PDF.',
      });
    } finally {
      setBusyKind(null);
    }
  };

  const handlePreviewPdf = (kind: PdfDocumentKind) => {
    if (!canEmit) return;
    setBusyKind(kind);
    setPdfFeedback(null);
    try {
      const result = buildPdfByKind(kind);
      const url = createPdfPreviewUrl(result);
      revokePdfPreviewUrl(previewUrlRef.current);
      previewUrlRef.current = url;
      setPreviewState({ result, url });
    } catch (err) {
      console.error('Error al generar previsualización PDF:', err);
      setPdfFeedback({
        type: 'error',
        text: 'No se pudo generar la previsualización del PDF. Revisa los datos del presupuesto.',
      });
    } finally {
      setBusyKind(null);
    }
  };

  const handleDownloadPdf = (kind: PdfDocumentKind) => {
    if (!canEmit) return;
    setBusyKind(kind);
    setPdfFeedback(null);
    try {
      const result = buildPdfByKind(kind);
      downloadPdfResult(result);
      setPdfFeedback({
        type: 'success',
        text: `Documento "${result.filename}" generado (${result.pageCount} ${
          result.pageCount === 1 ? 'página' : 'páginas'
        }) y descargado.`,
      });
    } catch (err) {
      console.error('Error al descargar PDF:', err);
      setPdfFeedback({
        type: 'error',
        text: 'Error al generar el PDF para descarga.',
      });
    } finally {
      setBusyKind(null);
    }
  };

  const handleExportJson = () => {
    setJsonStatus(null);
    try {
      const jsonContent = serializeEstimateBackupJson(estimate);
      const filename = buildSafeFilename(
        estimate.project.referenceNumber,
        'Respaldo',
        'json'
      );
      const blob = new Blob([jsonContent], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setJsonStatus({
        type: 'success',
        text: `Copia JSON exportada como "${filename}".`,
      });
    } catch (err) {
      console.error('Error al exportar JSON:', err);
      setJsonStatus({
        type: 'error',
        text: 'No se pudo exportar la copia de seguridad JSON.',
      });
    }
  };

  const handleImportJsonChange = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setJsonStatus(null);
    try {
      const rawText = await file.text();
      const importedEstimate = parseEstimateBackupJson(rawText);
      await onReplaceEstimate(importedEstimate);
      setAllowDraftWithCriticals(false);
      setJsonStatus({
        type: 'success',
        text: `Presupuesto "${importedEstimate.project.referenceNumber}" importado y guardado en IndexedDB.`,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo importar el archivo JSON seleccionado.';
      setJsonStatus({
        type: 'error',
        text: message,
      });
    }
  };

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-8">
      {/* CABECERA DEL PASO 5 */}
      <div className="bg-card text-card-foreground border border-border rounded-xl p-5 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <FileCheck2 className="w-5 h-5 text-primary" />
            Paso 5: Emisión de los 3 PDFs Oficiales y Respaldo Local
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Genera al instante el Presupuesto para Cliente, el Estudio Interno de rentabilidad y la Hoja de Obra sin precios, además de respaldos JSON locales.
          </p>
        </div>

        <button
          type="button"
          onClick={onPrevStep}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs sm:text-sm font-semibold transition-colors shadow-2xs shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a Auditoría</span>
        </button>
      </div>

      {/* AVISO DE AUDITORÍA DEL PASO 4 */}
      {auditReport.isReadyForPdf ? (
        <section
          aria-label="Estado de auditoría técnica"
          className="p-5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm sm:text-base font-bold text-emerald-900 dark:text-emerald-200">
                Auditoría Técnica y Fiscal superada — Listo para emitir PDFs
              </h2>
              <p className="text-xs sm:text-sm text-emerald-800/90 dark:text-emerald-300/90">
                {auditReport.okCount} controles verificados correctamente y 0 incidencias críticas.
                {auditReport.warningCount > 0 &&
                  ` Hay ${auditReport.warningCount} advertencia(s) técnica(s) activa(s) que también quedarán reflejadas en Estudio Interno y Hoja de Obra.`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateToStep(4)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-600/30 bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors shrink-0"
          >
            <span>Ver informe en Paso 4</span>
          </button>
        </section>
      ) : (
        <section
          aria-label="Incidencias críticas de auditoría"
          className="p-5 rounded-xl border border-destructive/50 bg-destructive/10 space-y-4"
        >
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-destructive shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-sm sm:text-base font-bold text-destructive">
                  Atención: {criticalFindings.length}{' '}
                  {criticalFindings.length === 1
                    ? 'incidencia crítica detectada'
                    : 'incidencias críticas detectadas'}{' '}
                  en Auditoría Técnica
                </h2>
                <p className="text-xs sm:text-sm text-foreground/90">
                  Se recomienda resolver los bloqueos antes de entregar documentos oficiales al cliente.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateToStep(4)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-destructive text-destructive-foreground text-xs sm:text-sm font-semibold hover:opacity-90 transition-opacity shrink-0"
            >
              <span>Revisar en Paso 4</span>
            </button>
          </div>

          <ul className="space-y-1.5 pl-9 list-disc text-xs sm:text-sm text-foreground">
            {criticalFindings.map((finding) => (
              <li key={finding.id}>
                <span className="font-semibold">{finding.title}</span>{' '}
                <span className="text-muted-foreground">
                  ({finding.normativeRef})
                </span>
              </li>
            ))}
          </ul>

          <div className="pt-3 border-t border-destructive/20 flex items-center gap-2.5 pl-1">
            <input
              id="confirm-draft-pdf-emission"
              type="checkbox"
              checked={allowDraftWithCriticals}
              onChange={(e) => setAllowDraftWithCriticals(e.target.checked)}
              className="w-4 h-4 rounded border-border accent-destructive cursor-pointer"
            />
            <label
              htmlFor="confirm-draft-pdf-emission"
              className="text-xs sm:text-sm font-medium text-foreground cursor-pointer select-none"
            >
              Entiendo las incidencias críticas y quiero emitir los PDFs igualmente en modo borrador
            </label>
          </div>
        </section>
      )}

      {/* FEEDBACK DE GENERACIÓN PDF */}
      {pdfFeedback && (
        <div
          className={cn(
            'p-3.5 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-3',
            pdfFeedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
              : 'border-destructive/40 bg-destructive/10 text-destructive'
          )}
        >
          <span>{pdfFeedback.text}</span>
          <button
            type="button"
            onClick={() => setPdfFeedback(null)}
            className="p-1 rounded hover:bg-background/40"
            aria-label="Cerrar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SELECTOR DE ESCENARIO Y MODO SOLO MANO DE OBRA */}
      {(contingencyPct > 0 || clientPreviewData.isLaborOnlyMode) && (
        <section className="bg-card border border-border rounded-xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                <h2 className="text-sm font-bold text-foreground">
                  Opciones de Emisión Activas
                </h2>
                {clientPreviewData.isLaborOnlyMode && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30">
                    Modalidad: Solo Mano de Obra
                  </span>
                )}
              </div>
              {contingencyPct > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Elige si quieres emitir los PDFs con el <strong>Escenario Base (0%)</strong> o con el <strong>{formatNumberEs(contingencyPct)}% de Imprevistos</strong>, o descarga ambas ofertas para el cliente.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Los documentos Cliente y Estudio Interno reflejan explícitamente la modalidad Solo Mano de Obra (materiales aportados por cliente/contrata).
                </p>
              )}
            </div>

            {contingencyPct > 0 && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex p-1 rounded-xl bg-muted/50 border border-border text-xs">
                  <button
                    type="button"
                    onClick={() => setScenarioOverrideState('base')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg font-semibold transition-colors',
                      selectedScenario === 'base'
                        ? 'bg-primary text-primary-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Base: {formatCurrency(scenarioComparison.base.netTaxBase)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setScenarioOverrideState('with_contingency')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg font-semibold transition-colors',
                      selectedScenario === 'with_contingency'
                        ? 'bg-primary text-primary-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    +{formatNumberEs(contingencyPct)}% Imp.:{' '}
                    {formatCurrency(scenarioComparison.withContingency.netTaxBase)}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!canEmit || busyKind !== null}
                  onClick={handleDownloadBothScenarios}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold disabled:opacity-50 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar ambos escenarios (Cliente)</span>
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 3 TARJETAS DE EMISIÓN DE PDF */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* TARJETA 1: PRESUPUESTO CLIENTE */}
        <article className="bg-card border border-border rounded-xl p-5 shadow-xs flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-primary block">
                    Documento 1 · Comercial
                  </span>
                  <h2 className="text-base font-bold text-foreground">
                    Presupuesto para Cliente
                  </h2>
                </div>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                _Cliente.pdf
              </span>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Oferta formal sin costes internos ni descuentos de proveedor. Incluye cláusula fiscal AEAT ({clientPreviewData.vatClause.shortLabel}), garantías de Admin y caja de aceptación y firma.
            </p>

            {/* Resumen cifras reales */}
            <div className="p-3 rounded-lg bg-muted/40 border border-border space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Base Imponible:</span>
                <span className="font-mono font-semibold text-foreground">
                  {formatCurrency(clientPreviewData.totals.netTaxBase)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  IVA ({clientPreviewData.totals.vatPercentage}%):
                </span>
                <span className="font-mono font-semibold text-foreground">
                  {formatCurrency(clientPreviewData.totals.vatAmount)}
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-border">
                <span className="font-bold text-foreground">Total Cliente:</span>
                <span className="font-mono font-extrabold text-primary">
                  {formatCurrency(clientPreviewData.totals.totalWithTax)}
                </span>
              </div>
            </div>

            {/* Opciones de presentación PDF Cliente */}
            <div className="space-y-3 pt-1">
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-primary" />
                  Agrupar presupuesto por
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setClientGrouping('chapter')}
                    className={cn(
                      'px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors text-center',
                      clientGrouping === 'chapter'
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background border-border text-foreground hover:bg-muted'
                    )}
                  >
                    Capítulos (Gremio)
                  </button>
                  <button
                    type="button"
                    onClick={() => setClientGrouping('room')}
                    className={cn(
                      'px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors text-center',
                      clientGrouping === 'room'
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background border-border text-foreground hover:bg-muted'
                    )}
                  >
                    Estancias / Plantas
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-primary" />
                  Nivel de detalle de precios
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setClientPriceDetail('detailed')}
                    className={cn(
                      'px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors text-center',
                      clientPriceDetail === 'detailed'
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background border-border text-foreground hover:bg-muted'
                    )}
                  >
                    Desglose con PVP
                  </button>
                  <button
                    type="button"
                    onClick={() => setClientPriceDetail('chapter_subtotals')}
                    className={cn(
                      'px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors text-center',
                      clientPriceDetail === 'chapter_subtotals'
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background border-border text-foreground hover:bg-muted'
                    )}
                  >
                    Solo subtotales
                  </button>
                </div>
              </div>

              {planSnapshots.length > 0 && (
                <div className="p-2.5 rounded-lg border border-primary/25 bg-primary/5 space-y-2">
                  <label className="flex items-start gap-2 text-xs font-semibold text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeClientFloorplanViews}
                      onChange={(e) => setIncludeClientFloorplanViews(e.target.checked)}
                      className="mt-0.5 w-3.5 h-3.5 accent-primary cursor-pointer"
                    />
                    <span>
                      Incluir vistas 2D / 3D del plano en el PDF del Cliente ({plan2d3dCount})
                    </span>
                  </label>
                  {includeClientFloorplanViews && planElevationCount > 0 && (
                    <label className="flex items-start gap-2 pl-5 text-[11px] text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeClientElevations}
                        onChange={(e) => setIncludeClientElevations(e.target.checked)}
                        className="mt-0.5 w-3.5 h-3.5 accent-primary cursor-pointer"
                      />
                      <span>
                        Incluir también alzados de pared ({planElevationCount}) (por defecto van solo en Hoja de Obra)
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-border flex items-center gap-2">
            <button
              type="button"
              disabled={!canEmit || busyKind !== null}
              onClick={() => handlePreviewPdf('client')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Eye className="w-4 h-4" />
              <span>Previsualizar PDF</span>
            </button>
            <button
              type="button"
              disabled={!canEmit || busyKind !== null}
              onClick={() => handleDownloadPdf('client')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity shadow-xs"
            >
              <Download className="w-4 h-4" />
              <span>Descargar PDF</span>
            </button>
          </div>
        </article>

        {/* TARJETA 2: ESTUDIO INTERNO Y RENTABILIDAD */}
        <article className="bg-card border border-border rounded-xl p-5 shadow-xs flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
                  <TrendingUp className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-destructive flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    Documento 2 · Confidencial
                  </span>
                  <h2 className="text-base font-bold text-foreground">
                    Estudio Interno REA
                  </h2>
                </div>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                _Estudio_Interno.pdf
              </span>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Uso exclusivo de gerencia y estudio técnico. Desglosa costes directos, descuentos de proveedor, escalera REA completa (CD, CI, GG, BI), regla AEAT 40% y notas del Paso 4.
            </p>

            <div className="p-3 rounded-lg bg-muted/40 border border-border space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Coste Directo (CD):</span>
                <span className="font-mono font-semibold text-foreground">
                  {formatCurrency(internalPreviewData.financials.directCost)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Margen Bruto Real:</span>
                <span className="font-mono font-semibold text-foreground">
                  {formatCurrency(
                    internalPreviewData.financials.grossMarginAmount ?? 0
                  )}{' '}
                  ({formatNumberEs(internalPreviewData.financials.grossMarginOnSalePercentage ?? 0)}%)
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-border">
                <span className="font-bold text-foreground">Beneficio Neto Real:</span>
                <span
                  className={cn(
                    'font-mono font-extrabold',
                    (internalPreviewData.financials.netProfitAmount ?? 0) < 0
                      ? 'text-destructive'
                      : 'text-emerald-600 dark:text-emerald-400'
                  )}
                >
                  {formatCurrency(
                    internalPreviewData.financials.netProfitAmount ?? 0
                  )}{' '}
                  ({formatNumberEs(internalPreviewData.financials.netProfitOnSalePercentage ?? 0)}%)
                </span>
              </div>
            </div>

            <div className="p-3 rounded-lg border border-destructive/25 bg-destructive/5 text-[11px] text-foreground space-y-1">
              <span className="font-bold text-destructive block uppercase tracking-wider">
                Incluye en cabecera:
              </span>
              <span>
                DOCUMENTO CONFIDENCIAL — USO INTERNO (NO ENTREGAR AL CLIENTE)
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-border flex items-center gap-2">
            <button
              type="button"
              disabled={!canEmit || busyKind !== null}
              onClick={() => handlePreviewPdf('internal')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Eye className="w-4 h-4" />
              <span>Previsualizar PDF</span>
            </button>
            <button
              type="button"
              disabled={!canEmit || busyKind !== null}
              onClick={() => handleDownloadPdf('internal')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity shadow-xs"
            >
              <Download className="w-4 h-4" />
              <span>Descargar PDF</span>
            </button>
          </div>
        </article>

        {/* TARJETA 3: HOJA DE OBRA PARA OPERARIOS */}
        <article className="bg-card border border-border rounded-xl p-5 shadow-xs flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <HardHat className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">
                    Documento 3 · Operarios
                  </span>
                  <h2 className="text-base font-bold text-foreground">
                    Hoja / Orden de Obra
                  </h2>
                </div>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                _Hoja_Obra.pdf
              </span>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Estrictamente SIN precios ni euros. Ordenado por Planta / Vivienda / Estancia con gamas, IP44, tomas AF/ACS, acopio consolidado para almacén y previsión de horas por oficio.
            </p>

            <div className="p-3 rounded-lg bg-muted/40 border border-border space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Zonas / Estancias:</span>
                <span className="font-mono font-semibold text-foreground">
                  {workOrderPreviewData.locationGroups.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Líneas en acopio almacén:</span>
                <span className="font-mono font-semibold text-foreground">
                  {workOrderPreviewData.consolidatedMaterials.length}
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-border">
                <span className="font-bold text-foreground">Horas totales previstas:</span>
                <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                  {formatNumberEs(workOrderPreviewData.totalLaborHours)} h
                </span>
              </div>
            </div>

            <div className="p-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5 text-[11px] text-foreground space-y-1">
              <span className="font-bold text-emerald-700 dark:text-emerald-400 block uppercase tracking-wider">
                Garantía de privacidad:
              </span>
              <span>
                0 importes en euros · Incluye casillas de control de ejecución y firma del técnico.
              </span>
              {workOrderPreviewData.floorplanAnnex && (
                <div className="pt-1.5 space-y-1.5">
                  <span className="block font-semibold text-emerald-800 dark:text-emerald-300">
                    + Anexo Gráfico Automático:{' '}
                    {workOrderPreviewData.floorplanAnnex.vectorFloorPlans.length}{' '}
                    plano(s) 2D,{' '}
                    {workOrderPreviewData.floorplanAnnex.vectorElevations.length}{' '}
                    alzado(s) de pared con rozas
                    {workOrderPreviewData.floorplanAnnex.snapshots.length > 0
                      ? ` y ${workOrderPreviewData.floorplanAnnex.snapshots.length} captura(s) extra`
                      : ''}
                    .
                  </span>
                  {workOrderPreviewData.floorplanAnnex.totalElevationsAllCount >
                    workOrderPreviewData.floorplanAnnex.totalElevationsWithItemsCount && (
                    <label className="flex items-start gap-2 text-[11px] text-muted-foreground cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includePassThroughWalls}
                        onChange={(e) => setIncludePassThroughWalls(e.target.checked)}
                        className="mt-0.5 w-3.5 h-3.5 accent-emerald-600 cursor-pointer"
                      />
                      <span>
                        Incluir también paredes solo de paso de rozas (+
                        {workOrderPreviewData.floorplanAnnex.totalElevationsAllCount -
                          workOrderPreviewData.floorplanAnnex.totalElevationsWithItemsCount}{' '}
                        más)
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-border flex items-center gap-2">
            <button
              type="button"
              disabled={!canEmit || busyKind !== null}
              onClick={() => handlePreviewPdf('work_order')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Eye className="w-4 h-4" />
              <span>Previsualizar PDF</span>
            </button>
            <button
              type="button"
              disabled={!canEmit || busyKind !== null}
              onClick={() => handleDownloadPdf('work_order')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity shadow-xs"
            >
              <Download className="w-4 h-4" />
              <span>Descargar PDF</span>
            </button>
          </div>
        </article>
      </div>

      {/* BLOQUE DE RESPALDO LOCAL-FIRST (JSON) */}
      <section className="bg-card border border-border rounded-xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold flex items-center gap-2">
              <FileJson className="w-5 h-5 text-primary" />
              Respaldo Local-First del Expediente (JSON)
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Exporta el presupuesto completo en JSON para archivarlo o abrirlo en otro ordenador, o importa una copia JSON previa directamente en tu base de datos IndexedDB.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs sm:text-sm font-semibold transition-colors shadow-2xs"
            >
              <Download className="w-4 h-4 text-primary" />
              <span>Exportar copia JSON del presupuesto</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-secondary text-secondary-foreground hover:opacity-90 text-xs sm:text-sm font-semibold transition-opacity shadow-2xs"
            >
              <Upload className="w-4 h-4" />
              <span>Importar presupuesto JSON</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJsonChange}
              className="hidden"
              aria-label="Seleccionar archivo JSON de presupuesto"
            />
          </div>
        </div>

        {jsonStatus && (
          <div
            className={cn(
              'p-3.5 rounded-xl border text-xs sm:text-sm',
              jsonStatus.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : 'border-destructive/40 bg-destructive/10 text-destructive'
            )}
          >
            {jsonStatus.text}
          </div>
        )}
      </section>

      {/* NAVEGACIÓN INFERIOR */}
      <div className="pt-2 flex items-center justify-between">
        <button
          type="button"
          onClick={onPrevStep}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground font-semibold text-sm transition-colors shadow-2xs"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a Paso 4: Auditoría Técnica</span>
        </button>

        <span className="text-xs text-muted-foreground hidden sm:inline">
          Referencia activa: <code className="font-mono text-foreground">{estimate.project.referenceNumber}</code>
        </span>
      </div>

      {/* MODAL SEGURO DE PREVISUALIZACIÓN DE PDF (BLOB URL REVOCABLE) */}
      {previewState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Previsualización de ${previewState.result.filename}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/85 backdrop-blur-xs"
        >
          <div className="w-full max-w-5xl h-[88vh] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border bg-muted/30 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-foreground">
                  {previewState.result.filename}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {previewState.result.pageCount}{' '}
                  {previewState.result.pageCount === 1 ? 'página' : 'páginas'} · Vista previa local generada en tu navegador
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    window.open(previewState.url, '_blank', 'noopener,noreferrer');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir en nueva pestaña</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadPdfResult(previewState.result)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={closePreviewModal}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                  aria-label="Cerrar previsualización"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-muted/20">
              <iframe
                title={`Vista previa ${previewState.result.filename}`}
                src={previewState.url}
                className="w-full h-full border-0"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
