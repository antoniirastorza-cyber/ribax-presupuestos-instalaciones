import { GoogleGenAI } from '@google/genai';
import type {
  AiAuditReview,
  AiAuditSuggestion,
  AuditCategory,
  Estimate,
} from '../../types/domain';
import type { TechnicalAuditReport } from '../../lib/audit/technical-audit';
import { LocalSettingsRepository } from '../storage/local-repository';

const settingsRepo = new LocalSettingsRepository();
const GEMINI_AUDIT_MODEL = 'gemini-2.5-flash';

export interface AnonymizedAuditPayload {
  propertyType: string;
  hasBasementGarage: boolean;
  hasCommonAreas: boolean;
  levelsCount: number;
  unitsCount: number;
  vatType: string;
  materialCostRatioPct: number;
  chapters: Array<{
    code: string;
    name: string;
    discipline: string;
    items: Array<{
      name: string;
      discipline: string;
      zone: string;
      quantity: number;
      unit: string;
      normativeReference?: string;
      mechanismGama?: string;
      roomDimensions?: {
        areaM2?: number;
        heightM?: number;
        estimatedFrigorias?: number;
        estimatedKw?: number;
      };
    }>;
  }>;
  deterministicFindings: Array<{
    category: AuditCategory;
    severity: string;
    normativeRef: string;
    title: string;
    affectedChapterOrRoom?: string;
  }>;
}

/**
 * Resolves the Gemini API key from Vite env or LocalSettingsRepository
 * (same source used by PlanBlueprintAnalyzerModal).
 */
export async function getConfiguredGeminiApiKey(): Promise<string> {
  const envKey =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) || ''
      : '';
  if (envKey.trim()) {
    return envKey.trim();
  }

  try {
    const settings = await settingsRepo.getSettings();
    return (settings.geminiApiKey || '').trim();
  } catch {
    return '';
  }
}

export async function saveGeminiApiKey(key: string): Promise<void> {
  const current = await settingsRepo.getSettings();
  await settingsRepo.saveSettings({
    ...current,
    geminiApiKey: key.trim(),
  });
}

export async function clearGeminiApiKey(): Promise<void> {
  const current = await settingsRepo.getSettings();
  await settingsRepo.saveSettings({
    ...current,
    geminiApiKey: '',
  });
}

export function isGeminiKeyFromEnv(): boolean {
  const envKey =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) || ''
      : '';
  return Boolean(envKey.trim());
}

export async function testGeminiApiKey(
  explicitApiKey?: string
): Promise<{ ok: boolean; message: string }> {
  const apiKey = (explicitApiKey ?? (await getConfiguredGeminiApiKey())).trim();
  if (!apiKey) {
    return {
      ok: false,
      message: 'Introduce una clave API de Gemini antes de probar la conexión.',
    };
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: GEMINI_AUDIT_MODEL,
      contents: [{ text: 'Responde únicamente OK.' }],
    });
    const text = (response.text || '').trim();
    if (text) {
      return {
        ok: true,
        message: `Conexión verificada correctamente con ${GEMINI_AUDIT_MODEL}.`,
      };
    }
    return {
      ok: true,
      message: `Respuesta recibida desde ${GEMINI_AUDIT_MODEL}.`,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Error de autenticación o red.';
    return {
      ok: false,
      message: `No se pudo validar la clave con Gemini: ${errMsg}`,
    };
  }
}

/**
 * Builds a strictly anonymized structural/technical summary of the estimate
 * (no client names, NIF/CIF, phone, email, street address, or installer data).
 */
export function buildAnonymizedAuditPayload(
  estimate: Estimate,
  report: TechnicalAuditReport
): AnonymizedAuditPayload {
  const structure = estimate.project.buildingStructure;
  const levels = structure?.levels ?? [];
  const unitsCount = levels.reduce((acc, lvl) => acc + lvl.units.length, 0);

  return {
    propertyType: structure?.propertyType || 'single_flat',
    hasBasementGarage: Boolean(structure?.hasBasementGarage),
    hasCommonAreas: Boolean(structure?.hasCommonAreas),
    levelsCount: levels.length,
    unitsCount,
    vatType: estimate.financials.vatType,
    materialCostRatioPct: Math.round(
      (estimate.financials.materialCostRatio || 0) * 10000
    ) / 100,
    chapters: estimate.chapters.map((chap) => ({
      code: chap.code,
      name: chap.name,
      discipline: chap.discipline,
      items: chap.items.map((it) => ({
        name: it.name,
        discipline: it.discipline,
        zone: it.locationPath || it.zone || 'General',
        quantity: it.quantity,
        unit: it.unit,
        normativeReference: it.normativeReference,
        mechanismGama: it.mechanismGama,
        roomDimensions: it.roomDimensions
          ? {
              areaM2: it.roomDimensions.areaM2,
              heightM: it.roomDimensions.heightM,
              estimatedFrigorias: it.roomDimensions.estimatedFrigorias,
              estimatedKw: it.roomDimensions.estimatedKw,
            }
          : undefined,
      })),
    })),
    deterministicFindings: report.findings
      .filter((f) => f.severity !== 'ok')
      .map((f) => ({
        category: f.category,
        severity: f.severity,
        normativeRef: f.normativeRef,
        title: f.title,
        affectedChapterOrRoom: f.affectedChapterOrRoom,
      })),
  };
}

export type GeminiAuditResult =
  | { ok: true; review: AiAuditReview }
  | {
      ok: false;
      reason: 'no_api_key' | 'network_or_api_error';
      message: string;
    };

function normalizeCategory(raw: unknown): AuditCategory | 'general' {
  if (
    raw === 'rebt' ||
    raw === 'cte' ||
    raw === 'rite' ||
    raw === 'fiscal_coherence'
  ) {
    return raw;
  }
  return 'general';
}

function normalizePriority(raw: unknown): 'alta' | 'media' | 'baja' {
  if (raw === 'alta' || raw === 'media' || raw === 'baja') {
    return raw;
  }
  return 'media';
}

/**
 * Optional on-demand review using Gemini (`@google/genai`).
 * Never throws; degrades gracefully when no API key or internet connection exists.
 */
export async function requestGeminiAuditReview(
  estimate: Estimate,
  report: TechnicalAuditReport,
  explicitApiKey?: string
): Promise<GeminiAuditResult> {
  const apiKey = (explicitApiKey ?? (await getConfiguredGeminiApiKey())).trim();
  if (!apiKey) {
    return {
      ok: false,
      reason: 'no_api_key',
      message:
        'No hay ninguna clave API de Gemini configurada. Puedes continuar perfectamente al Paso 5 con la auditoría normativa local, o añadir tu clave para recibir sugerencias adicionales de IA.',
    };
  }

  const payload = buildAnonymizedAuditPayload(estimate, report);

  const prompt = `
Actúa como Ingeniero Jefe de Instalaciones en España (REBT, CTE DB-HS, RITE) revisando un presupuesto técnico de obra antes de enviarlo al cliente.
Recibes un resumen ANONIMIZADO del presupuesto (capítulos, estancias, partidas y hallazgos automáticos ya detectados).

Tu objetivo NO es repetir lo que ya detectó el motor determinista, sino aportar valor práctico detectando posibles olvidos típicos de obra, incompatibilidades entre oficios, elementos auxiliares olvidados (ej. puesta a tierra, boletín/CIE, pasamuros, sellados, aislamiento, pruebas de estanqueidad, sincronización entre fontanería y electricidad en cocinas/baños, etc.) o imprevistos a aclarar antes de firmar.

Responde ÚNICAMENTE con un JSON válido con esta estructura:
{
  "summary": "Valoración general breve (2-3 frases) del alcance y madurez técnica del presupuesto.",
  "suggestions": [
    {
      "category": "rebt" | "cte" | "rite" | "fiscal_coherence" | "general",
      "priority": "alta" | "media" | "baja",
      "title": "Título breve de la recomendación",
      "detail": "Explicación práctica y accionable para el instalador",
      "affectedZone": "Estancia o capítulo afectado (opcional)"
    }
  ]
}

Limita la lista a un máximo de 6 sugerencias concretas y útiles.

DATOS DEL PRESUPUESTO (ANONIMIZADOS):
${JSON.stringify(payload, null, 2)}
`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: GEMINI_AUDIT_MODEL,
      contents: [{ text: prompt }],
      config: {
        responseMimeType: 'application/json',
      },
    });

    const responseText = response.text || '';
    let parsed: { summary?: unknown; suggestions?: unknown };
    try {
      parsed = JSON.parse(responseText);
    } catch {
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return {
          ok: false,
          reason: 'network_or_api_error',
          message:
            'Gemini devolvió una respuesta no estructurada. Puedes reintentar o continuar al Paso 5 con la auditoría local.',
        };
      }
      parsed = JSON.parse(jsonMatch[0]);
    }

    const rawSuggestions = Array.isArray(parsed.suggestions)
      ? parsed.suggestions
      : [];

    const suggestions: AiAuditSuggestion[] = rawSuggestions
      .slice(0, 6)
      .map((item: Record<string, unknown>, idx: number) => ({
        id: `ai-sug-${Date.now()}-${idx}`,
        category: normalizeCategory(item?.category),
        priority: normalizePriority(item?.priority),
        title:
          typeof item?.title === 'string' && item.title.trim()
            ? item.title.trim()
            : 'Recomendación técnica',
        detail:
          typeof item?.detail === 'string' && item.detail.trim()
            ? item.detail.trim()
            : 'Revisar compatibilidad de partida en obra.',
        affectedZone:
          typeof item?.affectedZone === 'string' && item.affectedZone.trim()
            ? item.affectedZone.trim()
            : undefined,
      }));

    return {
      ok: true,
      review: {
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim()
            : 'Revisión técnica complementaria con IA completada.',
        suggestions,
        generatedAt: new Date().toISOString(),
        modelUsed: GEMINI_AUDIT_MODEL,
      },
    };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Error de conexión con Gemini.';
    return {
      ok: false,
      reason: 'network_or_api_error',
      message: `No se pudo completar la consulta opcional a Gemini (${errMsg}). La auditoría normativa local sigue plenamente operativa y puedes continuar al Paso 5.`,
    };
  }
}
