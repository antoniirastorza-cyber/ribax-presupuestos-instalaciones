import type { Chapter, Discipline, Estimate } from '../../types/domain';
import { recalculateEstimateFinancials } from '../math/pricing-ladder';

export const DEFAULT_CHAPTER_NAMES: Record<Discipline, string> = {
  electricidad: 'Instalación Eléctrica e Iluminación (REBT)',
  fontaneria: 'Fontanería, Evacuación y ACS (CTE DB-HS)',
  climatizacion: 'Climatización, Ventilación y Aerotermia (RITE)',
  general: 'Partidas Generales y Trabajos Auxiliares',
};

export interface CreateChapterOptions {
  discipline: Discipline;
  customName?: string;
}

/**
 * Builds a new Chapter with sequential code (`C01`, `C02`, ...) and collision-free ID.
 */
export function buildNewChapter(
  existingChapters: Chapter[],
  options: CreateChapterOptions
): Chapter {
  const safeChapters = Array.isArray(existingChapters) ? existingChapters : [];
  let maxCodeNum = 0;

  for (const ch of safeChapters) {
    const match = /^C(\d+)$/i.exec((ch.code || '').trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxCodeNum) {
        maxCodeNum = parsed;
      }
    }
  }

  const nextNum = Math.max(safeChapters.length, maxCodeNum) + 1;
  const code = `C${nextNum < 10 ? '0' : ''}${nextNum}`;
  const trimmedName = (options.customName || '').trim();
  const name = trimmedName || DEFAULT_CHAPTER_NAMES[options.discipline] || 'Nuevo Capítulo';
  const rand = Math.random().toString(36).slice(2, 7);

  return {
    id: `chap-${Date.now()}-${rand}`,
    code,
    name,
    discipline: options.discipline,
    items: [],
    subtotalCost: 0,
    subtotalPrice: 0,
  };
}

/**
 * Immutably appends a predefined or custom chapter to an Estimate and recalculates REA financials.
 */
export function appendChapterToEstimate(
  estimate: Estimate,
  options: CreateChapterOptions
): { estimate: Estimate; chapter: Chapter } {
  const currentChapters = Array.isArray(estimate.chapters) ? estimate.chapters : [];
  const chapter = buildNewChapter(currentChapters, options);
  const updatedEstimate = recalculateEstimateFinancials({
    ...estimate,
    chapters: [...currentChapters, chapter],
  });

  return {
    estimate: updatedEstimate,
    chapter,
  };
}
