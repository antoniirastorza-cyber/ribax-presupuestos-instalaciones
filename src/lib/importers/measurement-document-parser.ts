import Papa from 'papaparse';
import readXlsxFile, { type Row } from 'read-excel-file/universal';
import Decimal from 'decimal.js';
import { GoogleGenAI } from '@google/genai';
import { roundMoney, toDecimal } from '../math/money';
import type { BreakdownComponent, Chapter, Discipline, LineItem } from '../../types/domain';

export interface MeasurementColumnMapping {
  chapterCol?: string;
  codeCol?: string;
  descriptionCol: string;
  unitCol?: string;
  quantityCol: string;
  unitCostCol?: string;
  hoursCol?: string;
}

export interface ParsedMeasurementRow {
  id: string;
  sheetName?: string;
  chapterName: string;
  discipline: Discipline;
  code: string;
  description: string;
  unit: string;
  quantity: number;
  unitMaterialCost: number;
  hoursPerUnit: number;
  totalHours: number;
  included: boolean;
  sourceHint?: 'imported_hours' | 'estimated_yield' | 'ai_reconciled';
}

export interface ParsedSheetRaw {
  name: string;
  headers: string[];
  headerRowIndex: number;
  rawRows: string[][];
  autoMapping: MeasurementColumnMapping;
}

export interface MeasurementDocumentParseResult {
  fileName: string;
  fileType: 'excel' | 'csv' | 'pdf';
  sheets: ParsedSheetRaw[];
  selectedSheet: string;
  rows: ParsedMeasurementRow[];
  warnings: string[];
  rawTextPreview?: string;
}

export interface BuildChaptersFromMeasurementOptions {
  mode: 'labor_only' | 'complete';
  rateMode: 'single' | 'by_trade';
  singleHourlyRate: number;
  tradeRates?: {
    electricidad: number;
    fontaneria: number;
    climatizacion: number;
    general: number;
  };
  existingChapterCount?: number;
}

export interface BuildChaptersFromMeasurementResult {
  chapters: Chapter[];
  totalHours: number;
  totalLaborCost: number;
  totalMaterialCost: number;
}

const DEFAULT_TRADE_RATES = {
  electricidad: 28,
  fontaneria: 27.5,
  climatizacion: 32,
  general: 27,
};

function normText(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Parses numbers in either Spanish format ("1.250,50", "507,56") or standard dot format ("12.5", "0.75"),
 * keeping up to 4 decimal places for quantities and hourly yields.
 */
export function parseMeasurementNumber(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }

  const str = String(raw).trim();
  if (!str || str === '-' || str === '--') return 0;

  let cleaned = str.replace(/[€$£%\s]/g, '').replace(/(hrs?|h|ud|uds|m2|m3|ml|m)$/i, '');

  if (cleaned.includes('.') && cleaned.includes(',')) {
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    cleaned = cleaned.replace(',', '.');
  }

  cleaned = cleaned.replace(/[^0-9.-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return 0;

  try {
    const dec = new Decimal(cleaned);
    if (!dec.isFinite()) return 0;
    return dec.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
  } catch {
    return 0;
  }
}

export function classifyMeasurementDiscipline(text: string): Discipline {
  const n = normText(text);

  if (
    /clima|frigor|split|conducto|fancoil|fan coil|vrv|vrf|aeroterm|bomba de calor|recuperador|difusor|rejilla|extraccion|ventilacion|maquina interior|unidad exterior|refrigerante|cobre frigor|aislante armaflex|desague condens|calefac|radiador|suelo radiante|caldera/.test(
      n
    )
  ) {
    return 'climatizacion';
  }

  if (
    /electr|rebt|cuadro|cgmp|pia\b|iga\b|diferencial|cable|conductor|magneto|luminaria|led|punto de luz|enchufe|base 2p|interruptor|conmutador|cruzamiento|toma tierra|tubo corrug|bandeja portacable|mecanismo|acompa|ict\b/.test(
      n
    )
  ) {
    return 'electricidad';
  }

  if (
    /fontan|saneam|desague|bajante|pvc\b|multicapa|pex|polipropileno|ppr|inodoro|lavabo|ducha|banera|fregadero|grifo|llave de corte|contador agua|grupo presion|acs\b|agua fria|calentador|termo|bote sifon|arqueta/.test(
      n
    )
  ) {
    return 'fontaneria';
  }

  return 'general';
}

export function normalizeMeasurementUnit(raw: string): string {
  const n = normText(raw).replace(/\./g, '');
  if (!n) return 'ud';
  if (['ml', 'm', 'metro', 'metros', 'mts', 'mt'].includes(n)) return 'm';
  if (['m2', 'm²', 'm^2', 'mq'].includes(n)) return 'm²';
  if (['m3', 'm³', 'm^3'].includes(n)) return 'm³';
  if (['h', 'hr', 'hrs', 'hora', 'horas'].includes(n)) return 'h';
  if (['pa', 'gl', 'global', 'alzada', 'partida'].includes(n)) return 'pa';
  if (['kg', 'kgs', 'kilo', 'kilos'].includes(n)) return 'kg';
  if (['u', 'un', 'und', 'ud', 'uds', 'unidad', 'unidades', 'pto', 'ptos', 'cjto'].includes(n)) {
    return 'ud';
  }
  return raw.trim() || 'ud';
}

export function estimateDefaultLaborYield(
  description: string,
  unit: string,
  discipline: Discipline
): number {
  const n = normText(description);
  const u = normalizeMeasurementUnit(unit);

  if (u === 'h') return 1;

  if (u === 'm') {
    if (/bandeja|conducto chapa|fibra|climaver/.test(n)) return 0.45;
    if (/linea frigor|cobre frigor|bitubo|tuberia/.test(n)) return 0.35;
    if (/bajante|pvc|desague|colector/.test(n)) return 0.3;
    if (/cable|conductor|tubo/.test(n)) return 0.18;
    return 0.25;
  }

  if (u === 'm²') {
    if (/conducto|fibra|chapa|suelo radiante/.test(n)) return 0.55;
    return 0.4;
  }

  if (u === 'pa') {
    if (/puesta en marcha|legalizacion|certificado|pruebas|equilibrado/.test(n)) return 6;
    return 4;
  }

  // Unit 'ud' (default)
  if (discipline === 'climatizacion') {
    if (/vrf|vrv|enfriadora|rooftop|bomba de calor|aeroterm|caldera/.test(n)) return 12;
    if (/exterior|condensadora|recuperador|uta/.test(n)) return 8;
    if (/split|cassette|fancoil|conductos|unidad interior|evaporadora/.test(n)) return 5;
    if (/termostato|sonda|rejilla|difusor|compuerta/.test(n)) return 0.75;
    return 2.5;
  }

  if (discipline === 'electricidad') {
    if (/cgmp|cuadro general|subcuadro/.test(n)) return 6;
    if (/enchufe|base|interruptor|conmutador|toma|luminaria|foco|downlight/.test(n)) return 0.65;
    return 1.25;
  }

  if (discipline === 'fontaneria') {
    if (/termo|calentador|grupo de presion|bomba/.test(n)) return 4;
    if (/inodoro|banera|plato ducha|mampara/.test(n)) return 2.5;
    if (/lavabo|fregadero|grifo|llave|desague|toma|sifon/.test(n)) return 1.2;
    return 1.5;
  }

  return 1.5;
}

export function isSubtotalOrNoiseRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return true;

  const joined = normText(nonEmpty.join(' '));

  if (/^[-_=*.\s]+$/.test(joined)) return true;

  // Subtotal / Summary / Total lines
  if (
    /^(subtotal|sub-total|total\b|suma y sigue|suma anterior|base imponible|total presupuesto|total ejecucion|total capitulo|importe total|iva\b|descuento)/.test(
      joined
    ) ||
    /\b(subtotal capitulo|total capitulo|total del capitulo|total medicion|total presupuesto|suma parcial)\b/.test(
      joined
    )
  ) {
    return true;
  }

  return false;
}

function isRepeatedHeaderRow(cells: string[]): boolean {
  const joined = normText(cells.filter(Boolean).join(' '));
  const hasDesc = /\b(descripcion|concepto|partida|designacion|nombre)\b/.test(joined);
  const hasQty = /\b(cantidad|medicion|cant\.?|uds?\.?|horas)\b/.test(joined);
  return hasDesc && hasQty;
}

export function detectHeaderRowIndex(matrix: string[][]): number {
  const limit = Math.min(matrix.length, 30);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < limit; i++) {
    const row = matrix[i].map((c) => normText(c || ''));
    if (row.filter(Boolean).length < 2) continue;

    let score = 0;
    for (const cell of row) {
      if (!cell) continue;
      if (/(codigo|cod|ref|apartado|partida)/.test(cell)) score += 2;
      if (/(descripcion|concepto|denominacion|designacion|detalle|titulo|trabajos)/.test(cell)) {
        score += 3;
      }
      if (/(unidad|ud\b|uds\b|uom|medida)/.test(cell)) score += 2;
      if (/(cantidad|cant\b|medicion|total uds|numero|num)/.test(cell)) score += 3;
      if (/(horas|rendimiento|h\/ud|mano de obra)/.test(cell)) score += 2;
      if (/(capitulo|seccion|bloque|zona)/.test(cell)) score += 1;
      if (/(precio|coste|importe|pvp)/.test(cell)) score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestScore >= 4 ? bestIdx : 0;
}

export function detectMeasurementColumns(headers: string[]): MeasurementColumnMapping {
  let chapterCol: string | undefined;
  let codeCol: string | undefined;
  let descriptionCol = '';
  let unitCol: string | undefined;
  let quantityCol = '';
  let unitCostCol: string | undefined;
  let hoursCol: string | undefined;

  for (const h of headers) {
    const n = normText(h);
    if (!n) continue;

    if (!chapterCol && /(capitulo|seccion|grupo|bloque|sistema|gremio)/.test(n)) {
      chapterCol = h;
    } else if (!codeCol && /(^cod|codigo|ref|nº|numero|clave)/.test(n)) {
      codeCol = h;
    } else if (
      !descriptionCol &&
      /(descripcion|concepto|denominacion|designacion|nombre|detalle|partida|articulo|trabajos)/.test(
        n
      )
    ) {
      descriptionCol = h;
    } else if (!unitCol && /(^ud$|^uds$|^un$|^u$|unidad|uom|medida)/.test(n)) {
      unitCol = h;
    } else if (
      !quantityCol &&
      /(cantidad|^cant\.?$|medicion|unidades|total ud|uds\.? totales)/.test(n)
    ) {
      quantityCol = h;
    } else if (
      !hoursCol &&
      /(^h$|^hrs$|horas totales|horas|rendimiento|h\/ud|tiempo)/.test(n)
    ) {
      hoursCol = h;
    } else if (
      !unitCostCol &&
      /(precio|coste|pvp|importe ud|precio ud|material)/.test(n)
    ) {
      unitCostCol = h;
    }
  }

  if (!descriptionCol) {
    descriptionCol = headers[1] || headers[0] || 'Descripción';
  }
  if (!quantityCol) {
    const fallbackQty = headers.find(
      (h) => h !== descriptionCol && h !== codeCol && h !== chapterCol && h !== unitCol
    );
    quantityCol = fallbackQty || headers[2] || headers[1] || 'Cantidad';
  }

  return {
    chapterCol,
    codeCol,
    descriptionCol,
    unitCol,
    quantityCol,
    unitCostCol,
    hoursCol,
  };
}

function rowLooksLikeChapterBanner(
  cells: string[],
  descIdx: number,
  codeIdx: number,
  qtyIdx: number
): string | null {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0 || nonEmpty.length > 3) return null;

  const qtyRaw = qtyIdx >= 0 ? (cells[qtyIdx] || '').trim() : '';
  const qtyVal = qtyRaw ? parseMeasurementNumber(qtyRaw) : 0;
  if (qtyRaw && qtyVal > 0) return null;

  const descCandidate = descIdx >= 0 ? (cells[descIdx] || '').trim() : '';
  const codeCandidate = codeIdx >= 0 ? (cells[codeIdx] || '').trim() : '';
  const primaryText = descCandidate || nonEmpty.join(' ');
  const combined =
    codeCandidate && descCandidate && codeCandidate !== descCandidate
      ? `${codeCandidate} ${descCandidate}`
      : primaryText;

  const n = normText(combined);
  if (!n || n.length < 3) return null;
  if (isSubtotalOrNoiseRow(cells)) return null;

  const explicitChapter =
    /^(cap[ií]tulo|cap\.?|apartado|secci[oó]n|\d{1,2}(\.\d{1,2})?[\s.-]+[a-záéíóúñ])/i.test(
      combined.trim()
    );
  const singleTextColumn = nonEmpty.length === 1 && primaryText.length >= 4 && !/^\d+([.,]\d+)?$/.test(primaryText);
  const uppercaseBanner =
    nonEmpty.length <= 2 && primaryText === primaryText.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3,}/.test(primaryText);

  if (explicitChapter || singleTextColumn || uppercaseBanner) {
    return combined
      .replace(/^cap[ií]tulo\s*[\d.:-]*\s*/i, '')
      .replace(/^\d{1,2}(?:\.\d{1,2})?\s*[-.:)]*\s*/, '')
      .trim() || combined.trim();
  }

  return null;
}

export function parseMeasurementMatrix(
  matrix: Array<Array<unknown>>,
  options: {
    sheetName?: string;
    mappingOverrides?: Partial<MeasurementColumnMapping>;
    defaultChapterName?: string;
  } = {}
): {
  headers: string[];
  headerRowIndex: number;
  autoMapping: MeasurementColumnMapping;
  rows: ParsedMeasurementRow[];
  warnings: string[];
} {
  const stringMatrix: string[][] = matrix.map((r) =>
    r.map((cell) => (cell !== null && cell !== undefined ? String(cell).trim() : ''))
  );

  if (stringMatrix.length === 0) {
    return {
      headers: [],
      headerRowIndex: 0,
      autoMapping: { descriptionCol: 'Descripción', quantityCol: 'Cantidad' },
      rows: [],
      warnings: ['La hoja o tabla está vacía.'],
    };
  }

  const headerRowIndex = detectHeaderRowIndex(stringMatrix);
  const rawHeaderRow = stringMatrix[headerRowIndex] ?? [];
  const headers = rawHeaderRow.map((h, i) => h || `Columna_${i + 1}`);
  const autoMapping = detectMeasurementColumns(headers);
  const mapping: MeasurementColumnMapping = {
    ...autoMapping,
    ...options.mappingOverrides,
  };

  const chapterIdx = mapping.chapterCol ? headers.indexOf(mapping.chapterCol) : -1;
  const codeIdx = mapping.codeCol ? headers.indexOf(mapping.codeCol) : -1;
  const descIdx = headers.indexOf(mapping.descriptionCol);
  const unitIdx = mapping.unitCol ? headers.indexOf(mapping.unitCol) : -1;
  const qtyIdx = headers.indexOf(mapping.quantityCol);
  const costIdx = mapping.unitCostCol ? headers.indexOf(mapping.unitCostCol) : -1;
  const hoursIdx = mapping.hoursCol ? headers.indexOf(mapping.hoursCol) : -1;

  let currentChapter =
    options.defaultChapterName?.trim() ||
    (options.sheetName && options.sheetName !== 'Hoja1' && options.sheetName !== 'Sheet1'
      ? options.sheetName
      : 'Medición General');

  const rows: ParsedMeasurementRow[] = [];
  const warnings: string[] = [];

  for (let i = headerRowIndex + 1; i < stringMatrix.length; i++) {
    const cells = stringMatrix[i];
    if (isSubtotalOrNoiseRow(cells) || isRepeatedHeaderRow(cells)) {
      continue;
    }

    const bannerChapter =
      chapterIdx < 0 ? rowLooksLikeChapterBanner(cells, descIdx, codeIdx, qtyIdx) : null;
    if (bannerChapter) {
      currentChapter = bannerChapter;
      continue;
    }

    const explicitChapter = chapterIdx >= 0 ? (cells[chapterIdx] || '').trim() : '';
    if (explicitChapter) {
      currentChapter = explicitChapter;
    }

    const code = codeIdx >= 0 ? (cells[codeIdx] || '').trim() : '';
    const description = descIdx >= 0 ? (cells[descIdx] || '').trim() : '';
    if (!description) continue;

    const rawQty = qtyIdx >= 0 ? cells[qtyIdx] : '';
    const quantity = parseMeasurementNumber(rawQty);
    if (quantity <= 0) continue;

    const unit = normalizeMeasurementUnit(unitIdx >= 0 ? cells[unitIdx] || 'ud' : 'ud');
    const unitMaterialCost = costIdx >= 0 ? roundMoney(parseMeasurementNumber(cells[costIdx])) : 0;
    const discipline = classifyMeasurementDiscipline(`${currentChapter} ${description}`);

    const rawHoursVal = hoursIdx >= 0 ? parseMeasurementNumber(cells[hoursIdx]) : 0;
    let hoursPerUnit: number;
    let totalHours: number;
    let sourceHint: ParsedMeasurementRow['sourceHint'];

    if (rawHoursVal > 0) {
      // If column header looks like total hours vs unit yield, resolve cleanly
      const hoursHeader = mapping.hoursCol ? normText(mapping.hoursCol) : '';
      if (hoursHeader.includes('total') && !hoursHeader.includes('h/ud')) {
        totalHours = toDecimal(rawHoursVal).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
        hoursPerUnit = toDecimal(totalHours)
          .dividedBy(toDecimal(quantity))
          .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
          .toNumber();
      } else {
        hoursPerUnit = rawHoursVal;
        totalHours = toDecimal(quantity)
          .times(toDecimal(hoursPerUnit))
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toNumber();
      }
      sourceHint = 'imported_hours';
    } else {
      hoursPerUnit = estimateDefaultLaborYield(description, unit, discipline);
      totalHours = toDecimal(quantity)
        .times(toDecimal(hoursPerUnit))
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toNumber();
      sourceHint = 'estimated_yield';
    }

    rows.push({
      id: `meas-${options.sheetName ? normText(options.sheetName).replace(/\W+/g, '') : 'doc'}-${rows.length + 1}-${i}`,
      sheetName: options.sheetName,
      chapterName: currentChapter,
      discipline,
      code: code || `M.${rows.length + 1}`,
      description,
      unit,
      quantity,
      unitMaterialCost,
      hoursPerUnit,
      totalHours,
      included: true,
      sourceHint,
    });
  }

  if (rows.length === 0) {
    warnings.push(
      'No se detectaron partidas con cantidad > 0. Revisa el mapeo manual de columnas (Descripción y Cantidad).'
    );
  }

  return {
    headers,
    headerRowIndex,
    autoMapping,
    rows,
    warnings,
  };
}

export function parseMeasurementCsv(
  csvContent: string,
  options: {
    fileName?: string;
    mappingOverrides?: Partial<MeasurementColumnMapping>;
  } = {}
): MeasurementDocumentParseResult {
  const parsed = Papa.parse<string[]>(csvContent, {
    header: false,
    skipEmptyLines: false,
    delimiter: '',
  });

  const matrix: string[][] = Array.isArray(parsed.data) ? parsed.data : [];
  const result = parseMeasurementMatrix(matrix, {
    sheetName: 'CSV',
    mappingOverrides: options.mappingOverrides,
    defaultChapterName: 'Medición Importada',
  });

  return {
    fileName: options.fileName || 'medicion.csv',
    fileType: 'csv',
    sheets: [
      {
        name: 'CSV',
        headers: result.headers,
        headerRowIndex: result.headerRowIndex,
        rawRows: matrix,
        autoMapping: result.autoMapping,
      },
    ],
    selectedSheet: 'CSV',
    rows: result.rows,
    warnings: result.warnings,
    rawTextPreview: csvContent.slice(0, 6000),
  };
}

export async function parseMeasurementExcel(
  fileOrBuffer: File | ArrayBuffer,
  options: {
    fileName?: string;
    sheetFilter?: string;
    mappingOverrides?: Partial<MeasurementColumnMapping>;
  } = {}
): Promise<MeasurementDocumentParseResult> {
  const sheetsRaw = await readXlsxFile(fileOrBuffer);
  if (!sheetsRaw || sheetsRaw.length === 0) {
    return {
      fileName: options.fileName || 'medicion.xlsx',
      fileType: 'excel',
      sheets: [],
      selectedSheet: '',
      rows: [],
      warnings: ['El archivo Excel no contiene hojas válidas.'],
    };
  }

  const parsedSheets: ParsedSheetRaw[] = [];
  const allRows: ParsedMeasurementRow[] = [];
  const warnings: string[] = [];

  for (const sheetEntry of sheetsRaw) {
    const matrix: Row[] = sheetEntry.data || [];
    const parsed = parseMeasurementMatrix(matrix as Array<Array<unknown>>, {
      sheetName: sheetEntry.sheet,
      mappingOverrides: options.mappingOverrides,
      defaultChapterName: sheetEntry.sheet,
    });

    parsedSheets.push({
      name: sheetEntry.sheet,
      headers: parsed.headers,
      headerRowIndex: parsed.headerRowIndex,
      rawRows: matrix.map((r) => r.map((c) => (c !== null && c !== undefined ? String(c) : ''))),
      autoMapping: parsed.autoMapping,
    });

    if (!options.sheetFilter || options.sheetFilter === '__ALL__' || options.sheetFilter === sheetEntry.sheet) {
      allRows.push(...parsed.rows);
      if (parsed.rows.length === 0 && parsed.warnings.length > 0 && options.sheetFilter === sheetEntry.sheet) {
        warnings.push(...parsed.warnings);
      }
    }
  }

  if (allRows.length === 0 && warnings.length === 0) {
    warnings.push(
      'No se encontraron partidas con medición numérica válida en las hojas seleccionadas.'
    );
  }

  const selectedSheet =
    options.sheetFilter && (options.sheetFilter === '__ALL__' || parsedSheets.some((s) => s.name === options.sheetFilter))
      ? options.sheetFilter
      : parsedSheets.length > 1
      ? '__ALL__'
      : parsedSheets[0]?.name || '';

  return {
    fileName: options.fileName || (fileOrBuffer instanceof File ? fileOrBuffer.name : 'medicion.xlsx'),
    fileType: 'excel',
    sheets: parsedSheets,
    selectedSheet,
    rows: allRows,
    warnings,
    rawTextPreview: allRows
      .slice(0, 80)
      .map((r) => `${r.chapterName} | ${r.code} | ${r.description} | ${r.quantity} ${r.unit}`)
      .join('\n'),
  };
}

export async function parseMeasurementPdf(
  fileOrBuffer: File | ArrayBuffer,
  options: { fileName?: string } = {}
): Promise<MeasurementDocumentParseResult> {
  const { extractPdfMeasurementLines } = await import('./pdf-text-extractor');
  const extracted = await extractPdfMeasurementLines(fileOrBuffer);

  const matrixResult = parseMeasurementMatrix(extracted.rows, {
    sheetName: 'PDF',
    defaultChapterName: 'Medición PDF',
  });

  // Fallback line-based parser when PDF columns were collapsed into single strings
  let finalRows = matrixResult.rows;
  if (finalRows.length === 0 && extracted.fullText.trim()) {
    const lines = extracted.fullText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const fallbackRows: ParsedMeasurementRow[] = [];
    let currentChapter = 'Medición PDF';

    for (const line of lines) {
      if (isSubtotalOrNoiseRow([line])) continue;

      const chapMatch = line.match(/^(?:cap[ií]tulo|apartado)\s*[\d.:-]*\s*(.+)$/i);
      if (chapMatch && chapMatch[1]) {
        currentChapter = chapMatch[1].trim();
        continue;
      }

      const itemMatch = line.match(
        /^(?:([A-Z0-9._-]{2,14})\s+)?(.{6,}?)\s+(ud|uds|m|ml|m2|m²|h|pa)\s+([0-9]+(?:[.,][0-9]+)?)(?:\s+([0-9]+(?:[.,][0-9]+)?))?$/i
      );
      if (itemMatch) {
        const code = (itemMatch[1] || `PDF.${fallbackRows.length + 1}`).trim();
        const description = itemMatch[2].trim();
        const unit = normalizeMeasurementUnit(itemMatch[3]);
        const quantity = parseMeasurementNumber(itemMatch[4]);
        const unitMaterialCost = itemMatch[5] ? roundMoney(parseMeasurementNumber(itemMatch[5])) : 0;
        if (quantity > 0) {
          const discipline = classifyMeasurementDiscipline(`${currentChapter} ${description}`);
          const hoursPerUnit = estimateDefaultLaborYield(description, unit, discipline);
          const totalHours = toDecimal(quantity)
            .times(toDecimal(hoursPerUnit))
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
            .toNumber();
          fallbackRows.push({
            id: `pdf-line-${fallbackRows.length + 1}`,
            sheetName: 'PDF',
            chapterName: currentChapter,
            discipline,
            code,
            description,
            unit,
            quantity,
            unitMaterialCost,
            hoursPerUnit,
            totalHours,
            included: true,
            sourceHint: 'estimated_yield',
          });
        }
      }
    }
    finalRows = fallbackRows;
  }

  return {
    fileName: options.fileName || (fileOrBuffer instanceof File ? fileOrBuffer.name : 'medicion.pdf'),
    fileType: 'pdf',
    sheets: [
      {
        name: 'PDF',
        headers: matrixResult.headers,
        headerRowIndex: matrixResult.headerRowIndex,
        rawRows: extracted.rows,
        autoMapping: matrixResult.autoMapping,
      },
    ],
    selectedSheet: 'PDF',
    rows: finalRows,
    warnings:
      finalRows.length === 0
        ? [
            'No se pudo detectar una tabla estándar en el PDF. Si el PDF es escaneado o complejo, usa "Estructurar / Conciliar con IA (Gemini)".',
          ]
        : [],
    rawTextPreview: extracted.fullText.slice(0, 12000),
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const parts = result.split(',');
      resolve(parts[1] || '');
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo adjunto.'));
    reader.readAsDataURL(file);
  });
}

export async function reconcileMeasurementWithGemini(params: {
  documentText: string;
  existingRows: ParsedMeasurementRow[];
  blueprintFile?: File | null;
  apiKey: string;
}): Promise<{ rows: ParsedMeasurementRow[]; notes: string[] }> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });

  const existingSummary = params.existingRows
    .slice(0, 120)
    .map(
      (r) =>
        `${r.chapterName} | ${r.code} | ${r.description} | ${r.quantity} ${r.unit} | ${r.hoursPerUnit} h/ud`
    )
    .join('\n');

  const prompt = `
Eres Ingeniero Técnico de Instalaciones en España (REBT, CTE DB-HS4, RITE).
Recibes un texto extraído de una medición de obra y, opcionalmente, un plano adjunto para conciliar partidas.
Extrae o refina la lista completa de capítulos y partidas con unidades reales y un rendimiento realista de mano de obra (hoursPerUnit en horas por unidad).

Responde ÚNICAMENTE con JSON válido:
{
  "notes": ["Nota técnica de conciliación o verificación respecto al plano..."],
  "items": [
    {
      "chapterName": "Equipos",
      "code": "CLI.01",
      "description": "Montaje unidad exterior VRV 12 CV en cubierta",
      "discipline": "climatizacion" | "electricidad" | "fontaneria" | "general",
      "unit": "ud" | "m" | "m²" | "h" | "pa",
      "quantity": 2,
      "unitMaterialCost": 0,
      "hoursPerUnit": 8.5
    }
  ]
}

TEXTO DEL DOCUMENTO:
${params.documentText.slice(0, 12000)}

FILAS DETECTADAS LOCALMENTE:
${existingSummary || '(ninguna)'}
`;

  const contents: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: prompt },
  ];

  if (params.blueprintFile) {
    const base64Data = await fileToBase64(params.blueprintFile);
    contents.push({
      inlineData: {
        mimeType: params.blueprintFile.type || 'application/pdf',
        data: base64Data,
      },
    });
  }

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents,
    config: {
      responseMimeType: 'application/json',
    },
  });

  const text = response.text || '';
  let parsed: {
    notes?: unknown[];
    items?: Array<{
      chapterName?: string;
      code?: string;
      description?: string;
      discipline?: Discipline;
      unit?: string;
      quantity?: number;
      unitMaterialCost?: number;
      hoursPerUnit?: number;
    }>;
  };

  try {
    parsed = JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error('Gemini no devolvió un JSON estructurado válido.');
    }
    parsed = JSON.parse(match[0]);
  }

  const items = Array.isArray(parsed.items) ? parsed.items : [];
  if (items.length === 0) {
    return {
      rows: params.existingRows,
      notes: ['La IA no devolvió nuevas partidas; se mantienen las extraídas localmente.'],
    };
  }

  const mappedRows: ParsedMeasurementRow[] = items
    .filter((it) => it.description && Number(it.quantity) > 0)
    .map((it, idx) => {
      const chapterName = (it.chapterName || 'Medición Conciliada').trim();
      const description = (it.description || '').trim();
      const unit = normalizeMeasurementUnit(it.unit || 'ud');
      const quantity = parseMeasurementNumber(it.quantity);
      const discipline: Discipline =
        it.discipline &&
        ['electricidad', 'fontaneria', 'climatizacion', 'general'].includes(it.discipline)
          ? it.discipline
          : classifyMeasurementDiscipline(`${chapterName} ${description}`);
      const hoursPerUnit =
        typeof it.hoursPerUnit === 'number' && it.hoursPerUnit > 0
          ? toDecimal(it.hoursPerUnit).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber()
          : estimateDefaultLaborYield(description, unit, discipline);
      const totalHours = toDecimal(quantity)
        .times(toDecimal(hoursPerUnit))
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toNumber();

      return {
        id: `ai-meas-${Date.now()}-${idx}`,
        sheetName: 'IA',
        chapterName,
        discipline,
        code: (it.code || `M.${idx + 1}`).trim(),
        description,
        unit,
        quantity,
        unitMaterialCost:
          typeof it.unitMaterialCost === 'number' && it.unitMaterialCost > 0
            ? roundMoney(it.unitMaterialCost)
            : 0,
        hoursPerUnit,
        totalHours,
        included: true,
        sourceHint: 'ai_reconciled',
      };
    });

  const notes = Array.isArray(parsed.notes)
    ? parsed.notes.map((n) => String(n)).filter(Boolean)
    : [];

  return {
    rows: mappedRows.length > 0 ? mappedRows : params.existingRows,
    notes,
  };
}

/**
 * Converts editable measurement rows into structured RIBAX Chapters & LineItems
 * using strict Decimal.js arithmetic for exact hours and hourly rates.
 */
export function buildChaptersFromMeasurementRows(
  rows: ParsedMeasurementRow[],
  options: BuildChaptersFromMeasurementOptions
): BuildChaptersFromMeasurementResult {
  const includedRows = rows.filter((r) => r.included && r.quantity > 0);
  const tradeRates = options.tradeRates ?? DEFAULT_TRADE_RATES;
  const existingOffset = options.existingChapterCount ?? 0;

  const groupMap = new Map<
    string,
    {
      chapterName: string;
      rows: ParsedMeasurementRow[];
      disciplineCounts: Record<Discipline, number>;
    }
  >();

  for (const row of includedRows) {
    const cleanChap = row.chapterName.trim() || 'Medición General';
    const key = normText(cleanChap);
    let group = groupMap.get(key);
    if (!group) {
      group = {
        chapterName: cleanChap,
        rows: [],
        disciplineCounts: {
          electricidad: 0,
          fontaneria: 0,
          climatizacion: 0,
          general: 0,
        },
      };
      groupMap.set(key, group);
    }
    group.rows.push(row);
    group.disciplineCounts[row.discipline] = (group.disciplineCounts[row.discipline] ?? 0) + 1;
  }

  const chapters: Chapter[] = [];
  let grandTotalHoursDec = toDecimal(0);
  let grandTotalLaborCostDec = toDecimal(0);
  let grandTotalMaterialCostDec = toDecimal(0);

  let chapIndex = 0;
  for (const group of groupMap.values()) {
    chapIndex += 1;
    const chapNumber = existingOffset + chapIndex;
    const chapCode = `C${String(chapNumber).padStart(2, '0')}`;

    // Pick dominant discipline in chapter
    let dominantDiscipline: Discipline = 'general';
    let maxVotes = -1;
    (Object.keys(group.disciplineCounts) as Discipline[]).forEach((disc) => {
      if (disc !== 'general' && group.disciplineCounts[disc] > maxVotes) {
        maxVotes = group.disciplineCounts[disc];
        dominantDiscipline = disc;
      }
    });
    if (maxVotes <= 0) {
      dominantDiscipline = classifyMeasurementDiscipline(group.chapterName);
    }

    const lineItems: LineItem[] = [];
    let chapSubtotalCostDec = toDecimal(0);

    group.rows.forEach((row, idx) => {
      const hourlyRate =
        options.rateMode === 'single'
          ? roundMoney(Math.max(0, options.singleHourlyRate))
          : roundMoney(tradeRates[row.discipline] ?? tradeRates.general);

      const qtyDec = toDecimal(row.quantity);
      const totalHoursDec = toDecimal(row.totalHours);
      // Keep exact totalHours so totalLaborHours equals sum of row totalHours exactly
      const yieldPerUnit = qtyDec.greaterThan(0)
        ? totalHoursDec.dividedBy(qtyDec).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toNumber()
        : 0;

      const tradeLabel =
        row.discipline === 'climatizacion'
          ? 'Oficial Frigorista / Climatización'
          : row.discipline === 'electricidad'
          ? 'Oficial Electricista REBT'
          : row.discipline === 'fontaneria'
          ? 'Oficial Fontanero / Saneamiento'
          : 'Oficial Instalador';

      const laborTotalLineDec = totalHoursDec.times(toDecimal(hourlyRate));
      const laborUnitCompCost = roundMoney(toDecimal(yieldPerUnit).times(toDecimal(hourlyRate)));

      const components: BreakdownComponent[] = [];

      if (options.mode === 'complete' && row.unitMaterialCost > 0) {
        const matUnitCost = roundMoney(row.unitMaterialCost);
        components.push({
          id: `comp-mat-${chapCode}-${idx + 1}`,
          resourceId: `meas-mat-${row.code}`,
          resourceName: `Material: ${row.description}`,
          kind: 'material',
          unit: row.unit,
          yieldQuantity: 1,
          unitCost: matUnitCost,
          totalCost: matUnitCost,
        });
        grandTotalMaterialCostDec = grandTotalMaterialCostDec.plus(
          toDecimal(matUnitCost).times(qtyDec)
        );
      }

      const compLaborTotalCost = roundMoney(toDecimal(yieldPerUnit).times(toDecimal(hourlyRate)));
      components.push({
        id: `comp-mo-${chapCode}-${idx + 1}`,
        resourceId: `meas-mo-${row.discipline}`,
        resourceName: tradeLabel,
        kind: 'labor',
        unit: 'h',
        yieldQuantity: yieldPerUnit,
        unitCost: hourlyRate,
        totalCost: compLaborTotalCost,
      });

      const unitMat = options.mode === 'complete' ? roundMoney(row.unitMaterialCost) : 0;
      const unitDirectCost = roundMoney(toDecimal(unitMat).plus(toDecimal(laborUnitCompCost)));
      const itemTotalCost = roundMoney(
        toDecimal(unitMat).times(qtyDec).plus(laborTotalLineDec)
      );

      grandTotalHoursDec = grandTotalHoursDec.plus(totalHoursDec);
      grandTotalLaborCostDec = grandTotalLaborCostDec.plus(laborTotalLineDec);
      chapSubtotalCostDec = chapSubtotalCostDec.plus(toDecimal(itemTotalCost));

      const itemCode = row.code && !/^M\.\d+$/.test(row.code)
        ? row.code
        : `${chapCode}.${String(idx + 1).padStart(2, '0')}`;

      lineItems.push({
        id: `item-meas-${chapCode}-${idx + 1}-${Date.now()}`,
        code: itemCode,
        name: row.description,
        description:
          options.mode === 'labor_only'
            ? `Solo Mano de Obra (${toDecimal(row.totalHours).toDecimalPlaces(2)} h est. a ${hourlyRate.toFixed(2)} €/h). Materiales aportados por el cliente/contrata.`
            : `Partida importada (${toDecimal(row.totalHours).toDecimalPlaces(2)} h est. de mano de obra).`,
        unit: row.unit,
        quantity: row.quantity,
        unitCost: unitDirectCost,
        unitPrice: unitDirectCost,
        totalCost: itemTotalCost,
        totalPrice: itemTotalCost,
        discipline: row.discipline,
        zone: group.chapterName,
        components,
      });
    });

    const subtotalCost = roundMoney(chapSubtotalCostDec);
    chapters.push({
      id: `chap-meas-${chapCode}-${Date.now()}`,
      code: chapCode,
      name: group.chapterName,
      discipline: dominantDiscipline,
      items: lineItems,
      subtotalCost,
      subtotalPrice: subtotalCost,
    });
  }

  return {
    chapters,
    totalHours: grandTotalHoursDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    totalLaborCost: roundMoney(grandTotalLaborCostDec),
    totalMaterialCost: roundMoney(grandTotalMaterialCostDec),
  };
}
