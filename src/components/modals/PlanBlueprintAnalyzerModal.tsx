import { useState, useEffect } from 'react';
import {
  X,
  FileText,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Key,
  ExternalLink,
  Loader2,
  Trash2,
  Info,
} from 'lucide-react';
import { GoogleGenAI } from '@google/genai';
import type { Chapter, Discipline, LineItem } from '../../types/domain';
import { LocalSettingsRepository } from '../../services/storage/local-repository';
import { formatCurrency, roundMoney } from '../../lib/math/money';

interface DetectedBlueprintItem {
  id: string;
  name: string;
  description: string;
  discipline: Discipline;
  zone: string;
  quantity: number;
  unit: string;
  estimatedUnitCost: number;
  normativeReference?: string;
  selected: boolean;
  targetChapterId?: string;
}

interface BlueprintAnalysisResult {
  summary: string;
  detectedRooms: string[];
  normativeObservations: string[];
  items: DetectedBlueprintItem[];
}

interface PlanBlueprintAnalyzerModalProps {
  isOpen: boolean;
  onClose: () => void;
  chapters: Chapter[];
  onImportItems: (itemsByChapter: Record<string, LineItem[]>) => void;
}

const settingsRepo = new LocalSettingsRepository();

export function PlanBlueprintAnalyzerModal({
  isOpen,
  onClose,
  chapters,
  onImportItems,
}: PlanBlueprintAnalyzerModalProps) {
  const [apiKey, setApiKey] = useState<string>('');
  const [savedApiKey, setSavedApiKey] = useState<string>('');
  const [showKeyPrompt, setShowKeyPrompt] = useState(false);
  const [isSavingKey, setIsSavingKey] = useState(false);

  // File state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);

  // Analysis state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<BlueprintAnalysisResult | null>(null);

  // Load API key from env or IndexedDB settings on mount
  useEffect(() => {
    async function loadKey() {
      const envKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) || '';
      if (envKey.trim()) {
        setSavedApiKey(envKey.trim());
        setApiKey(envKey.trim());
        return;
      }

      try {
        const settings = await settingsRepo.getSettings();
        if (settings.geminiApiKey?.trim()) {
          setSavedApiKey(settings.geminiApiKey.trim());
          setApiKey(settings.geminiApiKey.trim());
        } else {
          setShowKeyPrompt(true);
        }
      } catch (e) {
        console.warn('Error al leer clave Gemini de settings:', e);
      }
    }

    if (isOpen) {
      loadKey();
    }
  }, [isOpen]);

  const handleSaveApiKey = async () => {
    if (!apiKey.trim()) return;
    setIsSavingKey(true);
    try {
      const current = await settingsRepo.getSettings();
      await settingsRepo.saveSettings({
        ...current,
        geminiApiKey: apiKey.trim(),
      });
      setSavedApiKey(apiKey.trim());
      setShowKeyPrompt(false);
      setErrorMsg(null);
    } catch (e) {
      console.error('Error al guardar clave de Gemini:', e);
      setErrorMsg('No se pudo guardar la clave API en el navegador.');
    } finally {
      setIsSavingKey(false);
    }
  };

  const handleFileChange = (file: File) => {
    setSelectedFile(file);
    setErrorMsg(null);
    setAnalysisResult(null);

    if (file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      setFilePreviewUrl(url);
    } else {
      setFilePreviewUrl(null);
    }
  };

  // Convert file to base64
  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        // Strip data:mime/type;base64, prefix
        const base64 = result.split(',')[1];
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  // Call Gemini multimodal model
  const handleAnalyzeWithGemini = async () => {
    const activeKey = savedApiKey || apiKey.trim();
    if (!activeKey) {
      setShowKeyPrompt(true);
      return;
    }
    if (!selectedFile) {
      setErrorMsg('Por favor selecciona un plano en PDF o imagen para analizar.');
      return;
    }

    setIsAnalyzing(true);
    setErrorMsg(null);

    try {
      const base64Data = await fileToBase64(selectedFile);
      const mimeType = selectedFile.type || 'application/pdf';

      const ai = new GoogleGenAI({ apiKey: activeKey });

      const prompt = `
Actúa como Ingeniero Técnico Superior Especialista en Instalaciones de Edificación en España (REBT - Reglamento Electrotécnico para Baja Tensión, CTE DB-HS Salubridad Fontanería, y RITE - Reglamento de Instalaciones Térmicas en los Edificios).

Analiza detalladamente este plano de planta, esquema unifilar o croquis técnico de instalaciones.
Tu tarea es extraer todas las estancias o zonas identificables, los elementos técnicos visibles (mecanismos, tomas, cuadros, luminarias, sanitarios, climatizadores o canalizaciones) y generar las partidas presupuestarias descompuestas.

Responde ÚNICAMENTE con un objeto JSON válido con la siguiente estructura:
{
  "summary": "Resumen técnico de 2-3 frases del plano analizado (tipo de inmueble, superficie estimada, instalaciones detectadas)",
  "detectedRooms": ["Salón", "Cocina", "Baño", "Dormitorio 1"],
  "normativeObservations": [
    "REBT ITC-BT-25: Circuito C4 para lavadora/lavavajillas requiere línea de 4mm² con IGC de 20A.",
    "CTE DB-HS 4: Es obligatoria la colocación de llaves de corte en cada cuarto húmedo."
  ],
  "items": [
    {
      "name": "Nombre descriptivo de la partida",
      "description": "Descripción técnica completa con indicación de normativa, materiales y conexionado",
      "discipline": "electricidad" | "fontaneria" | "climatizacion",
      "zone": "Nombre de la estancia donde se ubica",
      "quantity": 2,
      "unit": "ud" | "m",
      "estimatedUnitCost": 35.50,
      "normativeReference": "REBT ITC-BT-25"
    }
  ]
}

Asegúrate de:
1. Identificar adecuadamente la estancia (zone) para cada partida.
2. Calcular costes directos unitarios realistas según precios de mercado en España (ej. punto de luz conmutado ~30-45€, base enchufe simple ~20-28€, punto agua fría/caliente ~40-60€, split ~200-300€).
3. Proporcionar de 3 a 15 partidas representativas detectadas en el plano.
`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          { text: prompt },
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
        ],
        config: {
          responseMimeType: 'application/json',
        },
      });

      const responseText = response.text || '';
      let parsed: any;
      try {
        parsed = JSON.parse(responseText);
      } catch {
        // Fallback: extract json from code block
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsed = JSON.parse(jsonMatch[0]);
        } else {
          throw new Error('La respuesta de Gemini no contiene un JSON estructurado válido.');
        }
      }

      // Map items with IDs and selection states
      const mappedItems: DetectedBlueprintItem[] = (parsed.items || []).map(
        (it: any, idx: number) => {
          // Find matching chapter by discipline
          const matchedChap = chapters.find((c) => c.discipline === it.discipline) || chapters[0];

          return {
            id: `bp-item-${Date.now()}-${idx}`,
            name: it.name || 'Partida técnica detectada',
            description: it.description || '',
            discipline: (it.discipline as Discipline) || 'electricidad',
            zone: it.zone || 'General',
            quantity: typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : 1,
            unit: it.unit || 'ud',
            estimatedUnitCost:
              typeof it.estimatedUnitCost === 'number' && it.estimatedUnitCost > 0
                ? roundMoney(it.estimatedUnitCost)
                : 25,
            normativeReference: it.normativeReference,
            selected: true,
            targetChapterId: matchedChap ? matchedChap.id : undefined,
          };
        }
      );

      setAnalysisResult({
        summary: parsed.summary || 'Análisis de plano completado con éxito.',
        detectedRooms: Array.isArray(parsed.detectedRooms) ? parsed.detectedRooms : [],
        normativeObservations: Array.isArray(parsed.normativeObservations)
          ? parsed.normativeObservations
          : [],
        items: mappedItems,
      });
    } catch (err: any) {
      console.error('Error durante el análisis del plano con Gemini:', err);
      setErrorMsg(
        err?.message ||
          'Ocurrió un error al procesar el plano con Gemini. Verifica tu clave de API y tu conexión a internet.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Toggle selection
  const handleToggleItem = (id: string) => {
    if (!analysisResult) return;
    setAnalysisResult({
      ...analysisResult,
      items: analysisResult.items.map((it) =>
        it.id === id ? { ...it, selected: !it.selected } : it
      ),
    });
  };

  const handleToggleAll = (select: boolean) => {
    if (!analysisResult) return;
    setAnalysisResult({
      ...analysisResult,
      items: analysisResult.items.map((it) => ({ ...it, selected: select })),
    });
  };

  const handleUpdateItemField = (id: string, field: keyof DetectedBlueprintItem, value: any) => {
    if (!analysisResult) return;
    setAnalysisResult({
      ...analysisResult,
      items: analysisResult.items.map((it) => (it.id === id ? { ...it, [field]: value } : it)),
    });
  };

  // Import to estimate
  const handleConfirmImport = () => {
    if (!analysisResult) return;
    const selected = analysisResult.items.filter((it) => it.selected);
    if (selected.length === 0) return;

    const itemsByChapter: Record<string, LineItem[]> = {};

    for (const item of selected) {
      const chapId =
        item.targetChapterId ||
        chapters.find((c) => c.discipline === item.discipline)?.id ||
        chapters[0]?.id;

      if (!chapId) continue;

      if (!itemsByChapter[chapId]) {
        itemsByChapter[chapId] = [];
      }

      const lineItem: LineItem = {
        id: `bp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        code: `PL.${itemsByChapter[chapId].length + 1}`,
        name: item.name,
        description: item.description,
        unit: item.unit,
        quantity: item.quantity,
        unitCost: item.estimatedUnitCost,
        unitPrice: 0,
        totalCost: roundMoney(item.quantity * item.estimatedUnitCost),
        totalPrice: 0,
        discipline: item.discipline,
        zone: item.zone,
        normativeReference: item.normativeReference,
        components: [
          {
            id: `comp-mat-${Date.now()}`,
            resourceId: 'res-blueprint-mat',
            resourceName: item.name,
            kind: 'material',
            unit: item.unit,
            yieldQuantity: 1,
            unitCost: roundMoney(item.estimatedUnitCost * 0.65),
            totalCost: roundMoney(item.estimatedUnitCost * 0.65),
          },
          {
            id: `comp-mo-${Date.now()}`,
            resourceId: 'res-blueprint-mo',
            resourceName: 'Oficial Instalador Especialista',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: 0.5,
            unitCost: 28.0,
            totalCost: roundMoney(item.estimatedUnitCost * 0.35),
          },
        ],
      };

      itemsByChapter[chapId].push(lineItem);
    }

    onImportItems(itemsByChapter);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-5xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden my-6 max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95">
        {/* Cabecera */}
        <div className="p-5 border-b border-border bg-muted/30 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
              <h2 className="text-lg font-bold">Lector de Planos y Esquemas de Ingeniero (Gemini)</h2>
              <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                IA Multimodal
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Sube un plano de planta, esquema unifilar o croquis (PDF o imagen). Gemini detectará las estancias, partidas técnicas y normativa REBT/CTE.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Contenido con Scroll */}
        <div className="p-5 overflow-y-auto space-y-6 flex-1">
          {/* AVISO DE CONFIGURACIÓN DE API KEY DE GEMINI */}
          {(!savedApiKey || showKeyPrompt) && (
            <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-xs sm:text-sm">
                <Key className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>Configurar Google Gemini API Key</span>
              </div>
              <p className="text-xs leading-relaxed opacity-90">
                Para analizar planos con IA necesitas tu propia clave de la API de Google Gemini (nivel gratuito disponible). Tu clave queda guardada de forma segura en tu navegador local y nunca se envía a servidores externos.
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Pega aquí tu Gemini API Key (AIzaSy...)"
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-amber-500/40 bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-amber-500 font-mono"
                />
                <button
                  type="button"
                  onClick={handleSaveApiKey}
                  disabled={!apiKey.trim() || isSavingKey}
                  className="px-4 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition-colors disabled:opacity-50"
                >
                  {isSavingKey ? 'Guardando...' : 'Guardar Clave'}
                </button>
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-amber-500/40 text-xs font-medium hover:bg-amber-500/20 transition-colors"
                >
                  <span>Obtener clave gratis</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {/* ZONA DE SUBIDA DE PLANO / ESQUEMA */}
          {!analysisResult && (
            <div className="space-y-4">
              <div
                className="border-2 border-dashed border-border hover:border-primary/50 rounded-2xl p-8 text-center bg-card/50 transition-colors cursor-pointer"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    handleFileChange(e.dataTransfer.files[0]);
                  }
                }}
                onClick={() => {
                  const input = document.getElementById('blueprint-file-input') as HTMLInputElement;
                  if (input) input.click();
                }}
              >
                <input
                  id="blueprint-file-input"
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/webp,image/jpg"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleFileChange(e.target.files[0]);
                    }
                  }}
                />

                <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto mb-3">
                  <Upload className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold">Arrastra aquí tu plano o haz clic para seleccionarlo</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Formatos soportados: PDF técnico, planos PNG / JPG, fotos de unifilares o croquis de obra
                </p>
              </div>

              {/* Fichero seleccionado */}
              {selectedFile && (
                <div className="p-3 bg-muted/30 border border-border rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 truncate">
                    <FileText className="w-4 h-4 text-primary shrink-0" />
                    <span className="text-xs font-semibold truncate">{selectedFile.name}</span>
                    <span className="text-[11px] text-muted-foreground">
                      ({(selectedFile.size / 1024).toFixed(0)} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      setFilePreviewUrl(null);
                    }}
                    className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Vista previa de imagen si aplica */}
              {filePreviewUrl && (
                <div className="rounded-xl border border-border overflow-hidden max-h-56 bg-black/5 flex items-center justify-center">
                  <img
                    src={filePreviewUrl}
                    alt="Vista previa del plano"
                    className="max-h-56 object-contain"
                  />
                </div>
              )}

              {/* Botón de Analizar */}
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={handleAnalyzeWithGemini}
                  disabled={!selectedFile || isAnalyzing || !savedApiKey}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50 shadow-xs"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Analizando plano con Gemini...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>Analizar Plano y Extraer Partidas</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* MENSAJE DE ERROR */}
          {errorMsg && (
            <div className="p-4 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* RESULTADOS DEL ANÁLISIS DE GEMINI */}
          {analysisResult && (
            <div className="space-y-6 animate-in fade-in">
              {/* Resumen y Alertas Normativas */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-7 p-4 rounded-xl bg-muted/20 border border-border space-y-2">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Resumen Técnico del Plano
                  </span>
                  <p className="text-xs leading-relaxed">{analysisResult.summary}</p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] text-muted-foreground font-semibold">Estancias detectadas:</span>
                    {analysisResult.detectedRooms.map((r, i) => (
                      <span
                        key={i}
                        className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium"
                      >
                        📍 {r}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="md:col-span-5 p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-300 space-y-2">
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <Info className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Observaciones Normativas (REBT / CTE)</span>
                  </div>
                  <ul className="text-[11px] space-y-1 list-disc list-inside">
                    {analysisResult.normativeObservations.map((obs, i) => (
                      <li key={i}>{obs}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Tabla de Selección Previa con Checkboxes */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold">
                      Partidas Técnicas Detectadas ({analysisResult.items.filter((i) => i.selected).length} de{' '}
                      {analysisResult.items.length} seleccionadas)
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => handleToggleAll(true)}
                      className="text-primary hover:underline font-semibold"
                    >
                      Seleccionar todas
                    </button>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => handleToggleAll(false)}
                      className="text-muted-foreground hover:underline"
                    >
                      Deseleccionar todas
                    </button>
                  </div>
                </div>

                {/* Listado de partidas con checkboxes */}
                <div className="border border-border rounded-xl overflow-hidden divide-y divide-border">
                  {analysisResult.items.map((item) => (
                    <div
                      key={item.id}
                      className={`p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 transition-colors ${
                        item.selected ? 'bg-card' : 'bg-muted/30 opacity-60'
                      }`}
                    >
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={() => handleToggleItem(item.id)}
                          className="mt-1 rounded border-border text-primary focus:ring-primary w-4 h-4 cursor-pointer"
                        />
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-xs text-foreground">{item.name}</span>
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-primary/10 text-primary font-mono uppercase">
                              {item.discipline}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted font-medium text-muted-foreground">
                              📍 {item.zone}
                            </span>
                            {item.normativeReference && (
                              <span className="text-[10px] text-amber-600 dark:text-amber-400 font-mono">
                                {item.normativeReference}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground line-clamp-1">{item.description}</p>
                        </div>
                      </div>

                      {/* Controles de edición rápida de la fila */}
                      <div className="flex items-center gap-3 shrink-0 pl-7 sm:pl-0">
                        {/* Selector de Capítulo de Destino */}
                        <select
                          value={item.targetChapterId || ''}
                          onChange={(e) =>
                            handleUpdateItemField(item.id, 'targetChapterId', e.target.value)
                          }
                          className="px-2 py-1 text-xs rounded border border-border bg-background text-foreground"
                          title="Capítulo al que se incorporará esta partida"
                        >
                          {chapters.map((chap) => (
                            <option key={chap.id} value={chap.id}>
                              {chap.name}
                            </option>
                          ))}
                        </select>

                        {/* Cantidad */}
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="0.1"
                            step="any"
                            value={item.quantity}
                            onChange={(e) =>
                              handleUpdateItemField(
                                item.id,
                                'quantity',
                                parseFloat(e.target.value) || 1
                              )
                            }
                            className="w-16 px-1.5 py-1 text-xs text-right rounded border border-border bg-background font-mono"
                          />
                          <span className="text-xs text-muted-foreground font-mono">{item.unit}</span>
                        </div>

                        {/* Coste Estimado */}
                        <div className="text-right w-24">
                          <span className="text-xs font-mono font-bold text-primary block">
                            {formatCurrency(item.quantity * item.estimatedUnitCost)}
                          </span>
                          <span className="text-[10px] text-muted-foreground font-mono">
                            {formatCurrency(item.estimatedUnitCost)}/u
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Botón para analizar otro plano */}
              <div className="flex justify-between items-center pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAnalysisResult(null);
                    setSelectedFile(null);
                    setFilePreviewUrl(null);
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground underline"
                >
                  Analizar otro plano o esquema
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Pie del Modal */}
        <div className="p-4 border-t border-border bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-muted-foreground text-center sm:text-left">
            Las partidas se incorporarán al presupuesto con su desglose de costes directos y etiquetas de estancia.
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-initial px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold transition-colors"
            >
              Cerrar
            </button>
            {analysisResult && (
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={analysisResult.items.filter((it) => it.selected).length === 0}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-50 shadow-xs"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Importar {analysisResult.items.filter((it) => it.selected).length} partidas seleccionadas
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
