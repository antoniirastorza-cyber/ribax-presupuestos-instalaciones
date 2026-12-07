import { useEffect, useMemo, useState } from 'react';
import Decimal from 'decimal.js';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  Filter,
  Info,
  Loader2,
  Sliders,
  Sparkles,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type { Chapter, Discipline, Estimate } from '../../types/domain';
import { cn } from '../../lib/utils';
import { formatCurrency, roundMoney, toDecimal } from '../../lib/math/money';
import { getEffectiveLaborRate } from '../../lib/catalog/base-catalog';
import {
  LocalAdminSettingsService,
  DEFAULT_LABOR_RATES,
  type AdminSettings,
} from '../../services/storage/admin-settings';
import { getConfiguredGeminiApiKey } from '../../services/ai/audit-assistant';
import { validateSpanishTaxId } from '../../lib/validation/spanish-tax-id';
import {
  buildChaptersFromMeasurementRows,
  classifyMeasurementDiscipline,
  parseMeasurementCsv,
  parseMeasurementExcel,
  parseMeasurementMatrix,
  parseMeasurementPdf,
  reconcileMeasurementWithGemini,
  type MeasurementColumnMapping,
  type MeasurementDocumentParseResult,
  type ParsedMeasurementRow,
} from '../../lib/importers/measurement-document-parser';
import { NumericInput } from '../ui/SmartInputs';

export interface ImportMeasurementApplyPayload {
  chapters: Chapter[];
  replaceExisting: boolean;
  laborOnlyMode: boolean;
  applyIsp0: boolean;
  summaryText: string;
}

interface ImportMeasurementDocModalProps {
  isOpen: boolean;
  onClose: () => void;
  estimate: Estimate;
  onApplyImport: (payload: ImportMeasurementApplyPayload) => void;
}

const adminService = new LocalAdminSettingsService();

export function ImportMeasurementDocModal({
  isOpen,
  onClose,
  estimate,
  onApplyImport,
}: ImportMeasurementDocModalProps) {
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);

  // Admin rates & optional Gemini key
  const [adminSettings, setAdminSettings] = useState<AdminSettings | null>(null);
  const [geminiApiKey, setGeminiApiKey] = useState<string>('');

  // Step 1: Document & optional blueprint
  const [docFile, setDocFile] = useState<File | null>(null);
  const [blueprintFile, setBlueprintFile] = useState<File | null>(null);
  const [isParsingDoc, setIsParsingDoc] = useState(false);
  const [isReconcilingAi, setIsReconcilingAi] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<MeasurementDocumentParseResult | null>(null);
  const [aiNotes, setAiNotes] = useState<string[]>([]);
  const [showColumnMapper, setShowColumnMapper] = useState(false);
  const [columnOverrides, setColumnOverrides] = useState<Partial<MeasurementColumnMapping>>({});

  // Step 2: Labor-only vs Complete + Hourly rates + Batch yield adjustment
  const [importMode, setImportMode] = useState<'labor_only' | 'complete'>('labor_only');
  const [rateMode, setRateMode] = useState<'single' | 'by_trade'>('single');
  const [singleHourlyRate, setSingleHourlyRate] = useState<number>(37);
  const [applyIsp0, setApplyIsp0] = useState<boolean>(false);

  // Batch yield controls
  const [batchTargetChapter, setBatchTargetChapter] = useState<string>('__ALL__');
  const [batchYieldValue, setBatchYieldValue] = useState<number>(2);
  const [batchScalePct, setBatchScalePct] = useState<number>(100);

  // Step 3: Editable rows & append/replace mode
  const [editableRows, setEditableRows] = useState<ParsedMeasurementRow[]>([]);
  const [chapterFilter, setChapterFilter] = useState<string>('__ALL__');
  const [replaceExisting, setReplaceExisting] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    async function loadMeta() {
      try {
        const [loadedAdmin, loadedKey] = await Promise.all([
          adminService.getAdminSettings(),
          getConfiguredGeminiApiKey(),
        ]);
        if (!active) return;
        setAdminSettings(loadedAdmin);
        setGeminiApiKey(loadedKey);
      } catch {
        // Non-blocking fallback to defaults
      }
    }
    loadMeta();
    return () => {
      active = false;
    };
  }, [isOpen]);

  const clientTaxCheck = useMemo(
    () => validateSpanishTaxId(estimate.client.nifCif),
    [estimate.client.nifCif]
  );
  const isClientCompanyCif =
    clientTaxCheck.isValid &&
    clientTaxCheck.type === 'CIF' &&
    !estimate.client.nifCif.trim().toUpperCase().startsWith('H');

  const tradeRates = useMemo(() => {
    const config = { laborRates: adminSettings?.laborRates ?? DEFAULT_LABOR_RATES };
    const isLaborOnly = importMode === 'labor_only';
    const electrician = getEffectiveLaborRate(config, 'lr-elec', isLaborOnly);
    const plumber = getEffectiveLaborRate(config, 'lr-font', isLaborOnly);
    const hvac = getEffectiveLaborRate(config, 'lr-frig', isLaborOnly);
    return {
      electricidad: electrician,
      fontaneria: plumber,
      climatizacion: hvac,
      general: plumber,
    };
  }, [adminSettings, importMode]);

  const resetAll = () => {
    setWizardStep(1);
    setDocFile(null);
    setBlueprintFile(null);
    setIsParsingDoc(false);
    setIsReconcilingAi(false);
    setParseError(null);
    setParseResult(null);
    setAiNotes([]);
    setShowColumnMapper(false);
    setColumnOverrides({});
    setEditableRows([]);
    setChapterFilter('__ALL__');
    setBatchTargetChapter('__ALL__');
  };

  const handleCloseModal = () => {
    resetAll();
    onClose();
  };

  const handleFileUpload = async (file: File) => {
    setDocFile(file);
    setParseError(null);
    setAiNotes([]);
    setColumnOverrides({});
    setIsParsingDoc(true);

    try {
      const lower = file.name.toLowerCase();
      let result: MeasurementDocumentParseResult;

      if (lower.endsWith('.csv') || file.type === 'text/csv') {
        const text = await file.text();
        result = parseMeasurementCsv(text, { fileName: file.name });
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        result = await parseMeasurementExcel(file, { fileName: file.name });
      } else if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
        result = await parseMeasurementPdf(file, { fileName: file.name });
      } else {
        throw new Error(
          'Formato no soportado. Selecciona un archivo Excel (.xlsx), CSV (.csv) o PDF (.pdf).'
        );
      }

      setParseResult(result);
      setEditableRows(result.rows);
      setChapterFilter('__ALL__');
      setBatchTargetChapter('__ALL__');
      if (isClientCompanyCif && importMode === 'labor_only') {
        setApplyIsp0(true);
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Error al leer el documento de medición. Verifica el formato.';
      setParseError(message);
      setParseResult(null);
      setEditableRows([]);
    } finally {
      setIsParsingDoc(false);
    }
  };

  const handleSheetOrMappingChange = (
    nextSheet: string,
    nextOverrides: Partial<MeasurementColumnMapping>
  ) => {
    if (!parseResult) return;
    setColumnOverrides(nextOverrides);

    const targetSheets =
      nextSheet === '__ALL__'
        ? parseResult.sheets
        : parseResult.sheets.filter((s) => s.name === nextSheet);

    const rebuiltRows: ParsedMeasurementRow[] = [];
    for (const sheet of targetSheets) {
      const parsed = parseMeasurementMatrix(sheet.rawRows, {
        sheetName: sheet.name,
        mappingOverrides: nextOverrides,
        defaultChapterName: sheet.name === 'CSV' || sheet.name === 'PDF' ? 'Medición' : sheet.name,
      });
      rebuiltRows.push(...parsed.rows);
    }

    setParseResult({
      ...parseResult,
      selectedSheet: nextSheet,
      rows: rebuiltRows,
    });
    setEditableRows(rebuiltRows);
  };

  const handleReconcileWithAi = async () => {
    if (!geminiApiKey || !parseResult) return;
    setIsReconcilingAi(true);
    setParseError(null);
    try {
      const docText =
        parseResult.rawTextPreview ||
        editableRows
          .map((r) => `${r.chapterName} | ${r.code} | ${r.description} | ${r.quantity} ${r.unit}`)
          .join('\n');

      const aiRes = await reconcileMeasurementWithGemini({
        documentText: docText,
        existingRows: editableRows,
        blueprintFile,
        apiKey: geminiApiKey,
      });
      setEditableRows(aiRes.rows);
      setAiNotes(aiRes.notes);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'No se pudo conciliar el documento con Gemini.';
      setParseError(message);
    } finally {
      setIsReconcilingAi(false);
    }
  };

  // Distinct detected chapters
  const detectedChapters = useMemo(() => {
    const set = new Set<string>();
    for (const r of editableRows) {
      set.add(r.chapterName);
    }
    return Array.from(set);
  }, [editableRows]);

  const filteredRows = useMemo(() => {
    if (chapterFilter === '__ALL__') return editableRows;
    return editableRows.filter((r) => r.chapterName === chapterFilter);
  }, [editableRows, chapterFilter]);

  // Live totals calculated via buildChaptersFromMeasurementRows (Decimal.js)
  const livePreviewSummary = useMemo(() => {
    const built = buildChaptersFromMeasurementRows(editableRows, {
      mode: importMode,
      rateMode,
      singleHourlyRate,
      tradeRates,
      existingChapterCount: replaceExisting ? 0 : estimate.chapters.length,
    });
    const includedCount = editableRows.filter((r) => r.included && r.quantity > 0).length;
    return {
      ...built,
      includedCount,
      totalCount: editableRows.length,
    };
  }, [
    editableRows,
    importMode,
    rateMode,
    singleHourlyRate,
    tradeRates,
    replaceExisting,
    estimate.chapters.length,
  ]);

  const updateRowField = (
    rowId: string,
    patch: Partial<Pick<ParsedMeasurementRow, 'included' | 'chapterName' | 'quantity' | 'hoursPerUnit' | 'unitMaterialCost' | 'discipline'>>
  ) => {
    setEditableRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const nextQty = patch.quantity !== undefined ? Math.max(0, patch.quantity) : row.quantity;
        const nextYield =
          patch.hoursPerUnit !== undefined ? Math.max(0, patch.hoursPerUnit) : row.hoursPerUnit;
        const nextTotalHours = toDecimal(nextQty)
          .times(toDecimal(nextYield))
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toNumber();
        const nextChapter = patch.chapterName !== undefined ? patch.chapterName : row.chapterName;
        const nextDiscipline: Discipline =
          patch.discipline ??
          (patch.chapterName !== undefined
            ? classifyMeasurementDiscipline(`${nextChapter} ${row.description}`)
            : row.discipline);

        return {
          ...row,
          ...patch,
          quantity: nextQty,
          hoursPerUnit: nextYield,
          totalHours: nextTotalHours,
          chapterName: nextChapter,
          discipline: nextDiscipline,
        };
      })
    );
  };

  const handleApplyBatchYield = () => {
    const cleanYield = Math.max(0, batchYieldValue);
    setEditableRows((prev) =>
      prev.map((row) => {
        if (batchTargetChapter !== '__ALL__' && row.chapterName !== batchTargetChapter) {
          return row;
        }
        const nextTotal = toDecimal(row.quantity)
          .times(toDecimal(cleanYield))
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toNumber();
        return {
          ...row,
          hoursPerUnit: cleanYield,
          totalHours: nextTotal,
        };
      })
    );
  };

  const handleScaleBatchYield = () => {
    const factor = toDecimal(Math.max(10, batchScalePct)).dividedBy(100);
    setEditableRows((prev) =>
      prev.map((row) => {
        if (batchTargetChapter !== '__ALL__' && row.chapterName !== batchTargetChapter) {
          return row;
        }
        const nextYield = toDecimal(row.hoursPerUnit)
          .times(factor)
          .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
          .toNumber();
        const nextTotal = toDecimal(row.quantity)
          .times(toDecimal(nextYield))
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toNumber();
        return {
          ...row,
          hoursPerUnit: nextYield,
          totalHours: nextTotal,
        };
      })
    );
  };

  const handleToggleFilteredSelection = (select: boolean) => {
    const visibleIds = new Set(filteredRows.map((r) => r.id));
    setEditableRows((prev) =>
      prev.map((r) => (visibleIds.has(r.id) ? { ...r, included: select } : r))
    );
  };

  const handleConfirmImport = () => {
    if (livePreviewSummary.chapters.length === 0) return;

    const rateLabel =
      rateMode === 'single'
        ? `${singleHourlyRate.toFixed(2).replace('.', ',')} €/h`
        : 'tarifas por gremio';

    const summaryText = `Importadas ${livePreviewSummary.includedCount} partidas en ${livePreviewSummary.chapters.length} capítulos (${livePreviewSummary.totalHours.toLocaleString('es-ES', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} h a ${rateLabel}, Coste Directo MO: ${formatCurrency(
      livePreviewSummary.totalLaborCost
    )}${importMode === 'labor_only' ? ', Modo Solo Mano de Obra' : ''}).`;

    onApplyImport({
      chapters: livePreviewSummary.chapters,
      replaceExisting,
      laborOnlyMode: importMode === 'labor_only',
      applyIsp0: importMode === 'labor_only' && applyIsp0,
      summaryText,
    });

    resetAll();
    onClose();
  };

  if (!isOpen) return null;

  const activeSheetMeta =
    parseResult?.sheets.find((s) => s.name === parseResult.selectedSheet) ??
    parseResult?.sheets[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Importar Medición Técnica (Excel / CSV / PDF)"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/85 backdrop-blur-xs"
    >
      <div className="w-full max-w-6xl max-h-[92vh] bg-card text-card-foreground border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
        {/* Cabecera del asistente */}
        <div className="px-5 py-4 border-b border-border bg-muted/30 flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <h2 className="text-base sm:text-lg font-bold text-foreground">
                Importar Documento de Medición (Excel / CSV / PDF)
              </h2>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                Paso {wizardStep} de 3
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Convierte mediciones ciegas o listados de obra por capítulos en partidas con horas estimadas, tarifa horaria y modo Solo Mano de Obra.
            </p>
          </div>

          <button
            type="button"
            onClick={handleCloseModal}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            aria-label="Cerrar importador de mediciones"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de progreso de 3 pasos */}
        <div className="px-5 py-2.5 border-b border-border bg-muted/10 flex flex-wrap items-center gap-2 text-xs shrink-0">
          {[
            { id: 1 as const, label: '1. Subir Documento y Columnas' },
            { id: 2 as const, label: '2. Modo MO y Tarifas / Rendimientos' },
            { id: 3 as const, label: '3. Revisar Capítulos e Importar' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={s.id > 1 && editableRows.length === 0}
              onClick={() => setWizardStep(s.id)}
              className={cn(
                'px-3 py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed',
                wizardStep === s.id
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
              )}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Contenido scrolleable */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {parseError && (
            <div className="p-3.5 rounded-xl border border-destructive/40 bg-destructive/10 text-destructive text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {/* ── PASO 1: SUBIR EXCEL / CSV / PDF + PLANO OPCIONAL ── */}
          {wizardStep === 1 && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-7 space-y-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    Documento de Medición (.xlsx, .xls, .csv, .pdf) *
                  </label>
                  <div
                    className="border-2 border-dashed border-border hover:border-primary/60 rounded-2xl p-6 text-center bg-background/60 transition-colors cursor-pointer"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleFileUpload(file);
                    }}
                    onClick={() => {
                      const el = document.getElementById('measurement-doc-input') as HTMLInputElement | null;
                      el?.click();
                    }}
                  >
                    <input
                      id="measurement-doc-input"
                      type="file"
                      accept=".xlsx,.xls,.csv,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) handleFileUpload(file);
                      }}
                    />
                    <div className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto mb-2.5">
                      {isParsingDoc ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <Upload className="w-5 h-5" />
                      )}
                    </div>
                    <p className="text-sm font-bold text-foreground">
                      {docFile
                        ? docFile.name
                        : 'Arrastra aquí tu Excel, CSV o PDF de medición'}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Soporta libros multi-hoja (.xlsx), CSV (`,` o `;`) y mediciones en PDF (extracción local sin coste).
                    </p>
                  </div>
                </div>

                {/* Plano opcional para conciliación IA */}
                <div className="lg:col-span-5 space-y-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    Plano de Obra Opcional (para conciliar)
                  </label>
                  <div
                    className="border-2 border-dashed border-border hover:border-primary/40 rounded-2xl p-6 text-center bg-muted/20 transition-colors cursor-pointer"
                    onClick={() => {
                      const el = document.getElementById('measurement-blueprint-input') as HTMLInputElement | null;
                      el?.click();
                    }}
                  >
                    <input
                      id="measurement-blueprint-input"
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.target.value = '';
                        setBlueprintFile(file);
                      }}
                    />
                    <div className="w-11 h-11 rounded-full bg-muted text-muted-foreground flex items-center justify-center mx-auto mb-2.5">
                      <FileText className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-bold text-foreground">
                      {blueprintFile
                        ? `Plano adjunto: ${blueprintFile.name}`
                        : 'Adjuntar plano PDF / imagen (Opcional)'}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      {geminiApiKey
                        ? 'Disponible conciliación multimodal con Gemini desde Admin.'
                        : 'Extracción local activa (configura tu clave Gemini en Admin si deseas conciliación IA).'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Resultados iniciales del parseo + selector de hoja + mapeo manual */}
              {parseResult && (
                <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span className="font-bold text-foreground">
                        {editableRows.length} partidas detectadas en {detectedChapters.length}{' '}
                        {detectedChapters.length === 1 ? 'capítulo' : 'capítulos'}
                      </span>
                      <span className="text-muted-foreground">
                        ({parseResult.fileType.toUpperCase()})
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {parseResult.sheets.length > 1 && (
                        <select
                          value={parseResult.selectedSheet}
                          onChange={(e) =>
                            handleSheetOrMappingChange(e.target.value, columnOverrides)
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold text-foreground"
                          aria-label="Seleccionar hoja Excel"
                        >
                          <option value="__ALL__">
                            Todas las hojas ({parseResult.sheets.length})
                          </option>
                          {parseResult.sheets.map((s) => (
                            <option key={s.name} value={s.name}>
                              Hoja: {s.name}
                            </option>
                          ))}
                        </select>
                      )}

                      {activeSheetMeta && activeSheetMeta.headers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowColumnMapper((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
                        >
                          <Sliders className="w-3.5 h-3.5 text-primary" />
                          <span>Mapear Columnas</span>
                        </button>
                      )}

                      {geminiApiKey ? (
                        <button
                          type="button"
                          disabled={isReconcilingAi}
                          onClick={handleReconcileWithAi}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20 text-xs font-bold disabled:opacity-50"
                        >
                          {isReconcilingAi ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isReconcilingAi
                              ? 'Conciliando con Gemini...'
                              : 'Estructurar / Conciliar con IA'}
                          </span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full bg-muted text-muted-foreground border border-border">
                          <Info className="w-3 h-3" />
                          Extracción local 100% offline
                        </span>
                      )}
                    </div>
                  </div>

                  {parseResult.warnings.length > 0 && (
                    <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs space-y-1">
                      {parseResult.warnings.map((w, i) => (
                        <p key={i}>• {w}</p>
                      ))}
                    </div>
                  )}

                  {aiNotes.length > 0 && (
                    <div className="p-3 rounded-lg border border-primary/30 bg-primary/5 text-xs space-y-1">
                      <span className="font-bold text-primary block">
                        Notas de Conciliación IA (Gemini):
                      </span>
                      {aiNotes.map((n, i) => (
                        <p key={i} className="text-foreground">
                          • {n}
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Mapeo manual de columnas */}
                  {showColumnMapper && activeSheetMeta && activeSheetMeta.headers.length > 0 && (
                    <div className="p-3.5 rounded-xl border border-border bg-card grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      {[
                        { key: 'descriptionCol' as const, label: 'Descripción *' },
                        { key: 'quantityCol' as const, label: 'Cantidad *' },
                        { key: 'unitCol' as const, label: 'Unidad (ud/m)' },
                        { key: 'chapterCol' as const, label: 'Capítulo / Sección' },
                        { key: 'codeCol' as const, label: 'Código' },
                        { key: 'hoursCol' as const, label: 'Horas / Rendimiento' },
                        { key: 'unitCostCol' as const, label: 'Precio Material Ud.' },
                      ].map((field) => {
                        const currentVal =
                          columnOverrides[field.key] ??
                          activeSheetMeta.autoMapping[field.key] ??
                          '';
                        return (
                          <div key={field.key} className="space-y-1">
                            <label className="text-[11px] font-semibold text-muted-foreground block">
                              {field.label}
                            </label>
                            <select
                              value={currentVal}
                              onChange={(e) => {
                                const val = e.target.value || undefined;
                                handleSheetOrMappingChange(parseResult.selectedSheet, {
                                  ...columnOverrides,
                                  [field.key]: val,
                                });
                              }}
                              className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-foreground text-xs"
                            >
                              <option value="">(Detección automática)</option>
                              {activeSheetMeta.headers.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ── PASO 2: MODO SOLO MANO DE OBRA / COMPLETO + TARIFA Y RENDIMIENTOS ── */}
          {wizardStep === 2 && (
            <div className="space-y-6">
              {/* Selector de modalidad */}
              <div className="space-y-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                  Modalidad Económica del Presupuesto
                </span>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setImportMode('labor_only')}
                    className={cn(
                      'p-4 rounded-xl border text-left transition-all space-y-1.5',
                      importMode === 'labor_only'
                        ? 'border-primary bg-primary/10 ring-1 ring-primary'
                        : 'border-border bg-background hover:bg-muted/40'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-foreground flex items-center gap-2">
                        <Wrench className="w-4 h-4 text-primary" />
                        Solo Mano de Obra (Subcontrata / Sin materiales)
                      </span>
                      {importMode === 'labor_only' && (
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Fija el coste de materiales en <strong>0,00 €</strong>, activa &quot;Materiales aportados por el cliente&quot; y limpia los PDFs de filas de material vacías.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setImportMode('complete')}
                    className={cn(
                      'p-4 rounded-xl border text-left transition-all space-y-1.5',
                      importMode === 'complete'
                        ? 'border-primary bg-primary/10 ring-1 ring-primary'
                        : 'border-border bg-background hover:bg-muted/40'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-foreground flex items-center gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                        Completo (Material + Mano de Obra)
                      </span>
                      {importMode === 'complete' && (
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Mantiene los costes unitarios de material leídos del documento (si existen) junto con las horas de mano de obra.
                    </p>
                  </button>
                </div>

                {importMode === 'labor_only' && isClientCompanyCif && (
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-sky-500/30 bg-sky-500/10 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyIsp0}
                      onChange={(e) => setApplyIsp0(e.target.checked)}
                      className="mt-0.5 rounded text-primary w-4 h-4 shrink-0"
                    />
                    <span>
                      <strong className="text-sky-900 dark:text-sky-300 block">
                        Sugerencia Fiscal: Cliente empresa/contrata ({estimate.client.nifCif}) — Aplicar IVA 0% ISP
                      </strong>
                      <span className="text-muted-foreground">
                        En subcontratas de Solo Mano de Obra para constructora/contrata suele aplicar Inversión del Sujeto Pasivo (Art. 84.Uno.2º.f LIVA).
                      </span>
                    </span>
                  </label>
                )}
              </div>

              {/* Configuración de Tarifa Horaria */}
              <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                      <Clock className="w-4 h-4 text-primary" />
                      Tarifa Horaria de Mano de Obra (€/h)
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Usa una tarifa única para toda la medición (p. ej. 37,00 €/h) o las tarifas por oficio de Admin.
                    </p>
                  </div>

                  <div className="inline-flex p-1 rounded-lg bg-background border border-border">
                    <button
                      type="button"
                      onClick={() => setRateMode('single')}
                      className={cn(
                        'px-3 py-1 rounded text-xs font-semibold transition-colors',
                        rateMode === 'single'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      Tarifa única
                    </button>
                    <button
                      type="button"
                      onClick={() => setRateMode('by_trade')}
                      className={cn(
                        'px-3 py-1 rounded text-xs font-semibold transition-colors',
                        rateMode === 'by_trade'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      Tarifas Admin por gremio
                    </button>
                  </div>
                </div>

                {rateMode === 'single' ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <label htmlFor="single-hourly-rate" className="text-xs font-semibold text-foreground">
                      Precio hora coste directo MO:
                    </label>
                    <div className="w-36">
                      <NumericInput
                        id="single-hourly-rate"
                        mode="decimal"
                        min={1}
                        max={250}
                        value={singleHourlyRate}
                        onChange={(val) => setSingleHourlyRate(val)}
                        suffix="€/h"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[28, 32, 35, 37, 42].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setSingleHourlyRate(preset)}
                          className={cn(
                            'px-2 py-1 rounded text-[11px] font-mono border transition-colors',
                            singleHourlyRate === preset
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-background border-border text-muted-foreground hover:text-foreground'
                          )}
                        >
                          {preset} €/h
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {[
                      { label: 'Electricidad', val: tradeRates.electricidad },
                      { label: 'Fontanería', val: tradeRates.fontaneria },
                      { label: 'Climatización', val: tradeRates.climatizacion },
                      { label: 'General', val: tradeRates.general },
                    ].map((t) => (
                      <div key={t.label} className="p-2.5 rounded-lg border border-border bg-card">
                        <span className="text-muted-foreground block text-[11px]">{t.label}</span>
                        <span className="font-mono font-bold text-foreground">
                          {formatCurrency(t.val)}/h
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Ajuste rápido de rendimientos por capítulo */}
              <div className="p-4 rounded-xl border border-border bg-card space-y-3">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                  Ajuste Rápido de Rendimientos en Lote (h/ud)
                </span>
                <div className="flex flex-wrap items-end gap-3 text-xs">
                  <div className="space-y-1 min-w-[200px]">
                    <label className="text-[11px] font-semibold text-muted-foreground block">
                      Aplicar a capítulo
                    </label>
                    <select
                      value={batchTargetChapter}
                      onChange={(e) => setBatchTargetChapter(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground"
                    >
                      <option value="__ALL__">Todos los capítulos ({editableRows.length})</option>
                      {detectedChapters.map((ch) => (
                        <option key={ch} value={ch}>
                          {ch}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end gap-2">
                    <div className="space-y-1 w-28">
                      <label className="text-[11px] font-semibold text-muted-foreground block">
                        Fijar h/ud
                      </label>
                      <NumericInput
                        mode="decimal"
                        min={0}
                        max={500}
                        value={batchYieldValue}
                        onChange={setBatchYieldValue}
                        suffix="h"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyBatchYield}
                      className="px-3 py-1.5 rounded-lg border border-border bg-muted hover:bg-muted/80 font-semibold text-foreground"
                    >
                      Fijar rendimiento
                    </button>
                  </div>

                  <div className="flex items-end gap-2">
                    <div className="space-y-1 w-28">
                      <label className="text-[11px] font-semibold text-muted-foreground block">
                        Escalar %
                      </label>
                      <NumericInput
                        mode="decimal"
                        min={10}
                        max={500}
                        value={batchScalePct}
                        onChange={setBatchScalePct}
                        suffix="%"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleScaleBatchYield}
                      className="px-3 py-1.5 rounded-lg border border-border bg-muted hover:bg-muted/80 font-semibold text-foreground"
                    >
                      Reescalar horas
                    </button>
                  </div>
                </div>
              </div>

              {/* Resumen en vivo de Total Horas Directas y Coste Directo MO */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl border border-border bg-muted/20">
                  <span className="text-[11px] text-muted-foreground block">Capítulos</span>
                  <span className="text-lg font-black font-mono text-foreground">
                    {livePreviewSummary.chapters.length}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl border border-border bg-muted/20">
                  <span className="text-[11px] text-muted-foreground block">Horas Directas Totales</span>
                  <span className="text-lg font-black font-mono text-primary">
                    {livePreviewSummary.totalHours.toLocaleString('es-ES', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    h
                  </span>
                </div>
                <div className="p-3.5 rounded-xl border border-border bg-muted/20">
                  <span className="text-[11px] text-muted-foreground block">Coste Directo Mano de Obra</span>
                  <span className="text-lg font-black font-mono text-foreground">
                    {formatCurrency(livePreviewSummary.totalLaborCost)}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl border border-border bg-muted/20">
                  <span className="text-[11px] text-muted-foreground block">Coste Materiales</span>
                  <span className="text-lg font-black font-mono text-foreground">
                    {formatCurrency(livePreviewSummary.totalMaterialCost)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* ── PASO 3: PREVISUALIZACIÓN EDITABLE POR CAPÍTULO E IMPORTACIÓN ── */}
          {wizardStep === 3 && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Filter className="w-3.5 h-3.5 text-primary" />
                  <select
                    value={chapterFilter}
                    onChange={(e) => setChapterFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-border bg-background font-semibold text-foreground"
                    aria-label="Filtrar partidas por capítulo"
                  >
                    <option value="__ALL__">
                      Todos los capítulos ({editableRows.length})
                    </option>
                    {detectedChapters.map((ch) => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleToggleFilteredSelection(true)}
                    className="text-primary hover:underline font-semibold"
                  >
                    Seleccionar visibles
                  </button>
                  <span className="text-muted-foreground">•</span>
                  <button
                    type="button"
                    onClick={() => handleToggleFilteredSelection(false)}
                    className="text-muted-foreground hover:underline"
                  >
                    Deseleccionar visibles
                  </button>
                </div>

                {/* Añadir vs Reemplazar capítulos */}
                <div className="inline-flex p-1 rounded-lg bg-muted/50 border border-border text-xs">
                  <button
                    type="button"
                    onClick={() => setReplaceExisting(false)}
                    className={cn(
                      'px-3 py-1 rounded font-semibold transition-colors',
                      !replaceExisting
                        ? 'bg-card text-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Añadir a capítulos actuales
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplaceExisting(true)}
                    className={cn(
                      'px-3 py-1 rounded font-semibold transition-colors',
                      replaceExisting
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Reemplazar capítulos actuales
                  </button>
                </div>
              </div>

              {/* Tabla editable */}
              <div className="border border-border rounded-xl overflow-x-auto max-h-[45vh]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-muted/90 backdrop-blur-xs border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground z-10">
                    <tr>
                      <th className="py-2.5 px-2.5 w-8 text-center">Inc.</th>
                      <th className="py-2.5 px-2.5 min-w-[130px]">Capítulo</th>
                      <th className="py-2.5 px-2.5 min-w-[220px]">Partida</th>
                      <th className="py-2.5 px-2.5 w-14 text-center">Ud.</th>
                      <th className="py-2.5 px-2.5 w-24 text-right">Cantidad</th>
                      <th className="py-2.5 px-2.5 w-24 text-right">Rend. (h/ud)</th>
                      <th className="py-2.5 px-2.5 w-20 text-right">Horas Tot.</th>
                      {importMode === 'complete' && (
                        <th className="py-2.5 px-2.5 w-24 text-right">Mat. Ud. €</th>
                      )}
                      <th className="py-2.5 px-2.5 w-28 text-right">Coste Directo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredRows.map((row) => {
                      const rowRate =
                        rateMode === 'single'
                          ? singleHourlyRate
                          : tradeRates[row.discipline] ?? tradeRates.general;
                      const rowLaborCost = roundMoney(
                        toDecimal(row.totalHours).times(toDecimal(rowRate))
                      );
                      const rowMatCost =
                        importMode === 'complete'
                          ? roundMoney(toDecimal(row.unitMaterialCost).times(toDecimal(row.quantity)))
                          : 0;
                      const rowTotalCost = roundMoney(
                        toDecimal(rowLaborCost).plus(toDecimal(rowMatCost))
                      );

                      return (
                        <tr
                          key={row.id}
                          className={cn(
                            'transition-colors',
                            row.included ? 'bg-card hover:bg-muted/20' : 'bg-muted/30 opacity-55'
                          )}
                        >
                          <td className="py-2 px-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={row.included}
                              onChange={(e) =>
                                updateRowField(row.id, { included: e.target.checked })
                              }
                              className="w-4 h-4 rounded text-primary cursor-pointer"
                            />
                          </td>
                          <td className="py-2 px-2.5">
                            <input
                              type="text"
                              value={row.chapterName}
                              onChange={(e) =>
                                updateRowField(row.id, { chapterName: e.target.value })
                              }
                              className="w-full px-2 py-1 rounded border border-border bg-background text-xs font-medium"
                            />
                          </td>
                          <td className="py-2 px-2.5">
                            <div className="font-semibold text-foreground line-clamp-2">
                              {row.description}
                            </div>
                            <div className="text-[10px] text-muted-foreground font-mono">
                              {row.code} · {row.discipline}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 text-center font-mono text-muted-foreground">
                            {row.unit}
                          </td>
                          <td className="py-2 px-2.5">
                            <NumericInput
                              mode="decimal"
                              min={0}
                              max={100000}
                              value={row.quantity}
                              onChange={(val) => updateRowField(row.id, { quantity: val })}
                            />
                          </td>
                          <td className="py-2 px-2.5">
                            <NumericInput
                              mode="decimal"
                              min={0}
                              max={1000}
                              value={row.hoursPerUnit}
                              onChange={(val) => updateRowField(row.id, { hoursPerUnit: val })}
                            />
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono font-semibold text-primary whitespace-nowrap">
                            {row.totalHours.toLocaleString('es-ES', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            h
                          </td>
                          {importMode === 'complete' && (
                            <td className="py-2 px-2.5">
                              <NumericInput
                                mode="decimal"
                                min={0}
                                max={100000}
                                value={row.unitMaterialCost}
                                onChange={(val) =>
                                  updateRowField(row.id, { unitMaterialCost: val })
                                }
                              />
                            </td>
                          )}
                          <td className="py-2 px-2.5 text-right font-mono font-bold text-foreground whitespace-nowrap">
                            {formatCurrency(rowTotalCost)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Resumen previo a confirmar */}
              <div className="p-3.5 rounded-xl border border-primary/25 bg-primary/5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <span className="font-bold text-foreground block">
                    Resumen a importar: {livePreviewSummary.includedCount} partidas en{' '}
                    {livePreviewSummary.chapters.length} capítulos
                  </span>
                  <span className="text-muted-foreground">
                    Horas totales: <strong>{livePreviewSummary.totalHours.toFixed(2)} h</strong> · Coste MO:{' '}
                    <strong>{formatCurrency(livePreviewSummary.totalLaborCost)}</strong> · Materiales:{' '}
                    <strong>{formatCurrency(livePreviewSummary.totalMaterialCost)}</strong>
                  </span>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-card border border-border">
                  {importMode === 'labor_only' ? 'Modalidad: Solo Mano de Obra' : 'Modalidad: Completo'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Pie del Modal */}
        <div className="px-5 py-3.5 border-t border-border bg-muted/20 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {wizardStep > 1 && (
              <button
                type="button"
                onClick={() => setWizardStep((prev) => (prev === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Anterior</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCloseModal}
              className="px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
            >
              Cancelar
            </button>

            {wizardStep < 3 ? (
              <button
                type="button"
                disabled={editableRows.length === 0}
                onClick={() => setWizardStep((prev) => (prev === 1 ? 2 : 3))}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50"
              >
                <span>Siguiente</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={livePreviewSummary.chapters.length === 0}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50 shadow-xs"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {replaceExisting
                    ? `Reemplazar con ${livePreviewSummary.includedCount} partidas`
                    : `Importar ${livePreviewSummary.includedCount} partidas`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
