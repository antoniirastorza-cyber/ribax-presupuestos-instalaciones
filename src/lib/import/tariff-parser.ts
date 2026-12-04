import Papa from 'papaparse';
import { readSheet, type Row } from 'read-excel-file/universal';
import Decimal from 'decimal.js';
import { roundMoney } from '../math/money';
import { calculateDirectCost } from '../math/pricing-ladder';
import type { Discipline, MaterialResource } from '../../types/domain';

export interface TariffColumnMapping {
  referenceCol: string;
  descriptionCol: string;
  brandCol?: string;
  costPriceCol: string;
  discountCol?: string;
  unitCol?: string;
  disciplineCol?: string;
}

export interface ParsedTariffItem {
  code: string;
  name: string;
  brand?: string;
  unit: string;
  costPrice: number;
  supplierDiscount: number;
  netCost: number;
  discipline: Discipline;
}

export interface TariffParseResult {
  items: ParsedTariffItem[];
  headers: string[];
  totalRows: number;
  validRows: number;
  errors: string[];
}

/**
 * Parses a Spanish formatted number (e.g. "1.250,50 €", "12,50", "25%") to a clean number
 */
export function parseSpanishNumber(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }

  const str = raw.toString().trim();
  if (!str || str === '-') return 0;

  // Remove currency symbols, percent, and outer spaces
  let cleaned = str.replace(/[€$£%]/g, '').trim();

  // If both dot and comma exist (e.g. "1.250,50"): dot is thousands, comma is decimal
  if (cleaned.includes('.') && cleaned.includes(',')) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    // Only comma exists (e.g. "12,50"): comma is decimal
    cleaned = cleaned.replace(',', '.');
  }

  // Remove any remaining unwanted characters except digits, dot and minus
  cleaned = cleaned.replace(/[^0-9.-]/g, '');

  try {
    const dec = new Decimal(cleaned || 0);
    return dec.isFinite() ? roundMoney(dec) : 0;
  } catch {
    return 0;
  }
}

/**
 * Auto-detects column names from header list based on common distributor naming conventions
 */
export function detectColumnMapping(headers: string[]): TariffColumnMapping {
  const norm = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  let referenceCol = '';
  let descriptionCol = '';
  let brandCol: string | undefined;
  let costPriceCol = '';
  let discountCol: string | undefined;
  let unitCol: string | undefined;
  let disciplineCol: string | undefined;

  for (const h of headers) {
    const n = norm(h);

    // Reference
    if (!referenceCol && (n.includes('ref') || n.includes('codigo') || n.includes('cod') || n.includes('articulo'))) {
      referenceCol = h;
    }
    // Description
    else if (!descriptionCol && (n.includes('desc') || n.includes('concepto') || n.includes('nombre') || n.includes('denominacion'))) {
      descriptionCol = h;
    }
    // Brand / Manufacturer
    else if (!brandCol && (n.includes('marca') || n.includes('fabricante') || n.includes('proveedor'))) {
      brandCol = h;
    }
    // Cost / Tariff Price
    else if (!costPriceCol && (n.includes('pvp') || n.includes('tarifa') || n.includes('precio') || n.includes('coste') || n.includes('importe'))) {
      costPriceCol = h;
    }
    // Discount
    else if (!discountCol && (n.includes('dto') || n.includes('descuento') || n.includes('%') || n.includes('rebaja'))) {
      discountCol = h;
    }
    // Unit of measurement
    else if (!unitCol && (n.includes('ud') || n.includes('unidad') || n.includes('medida') || n.includes('uom'))) {
      unitCol = h;
    }
    // Discipline / Family
    else if (!disciplineCol && (n.includes('familia') || n.includes('gremio') || n.includes('tipo') || n.includes('disciplina'))) {
      disciplineCol = h;
    }
  }

  return {
    referenceCol: referenceCol || headers[0] || 'Referencia',
    descriptionCol: descriptionCol || headers[1] || 'Descripcion',
    brandCol,
    costPriceCol: costPriceCol || headers[2] || 'PVP',
    discountCol,
    unitCol,
    disciplineCol,
  };
}

function resolveDiscipline(raw?: string | null): Discipline {
  if (!raw) return 'general';
  const n = raw.toLowerCase();
  if (n.includes('elec') || n.includes('luz')) return 'electricidad';
  if (n.includes('font') || n.includes('agua') || n.includes('sanit')) return 'fontaneria';
  if (n.includes('clim') || n.includes('aire') || n.includes('calef') || n.includes('rite')) return 'climatizacion';
  return 'general';
}

/**
 * Parses CSV tariff content string
 */
export function parseCsvTariff(
  csvContent: string,
  mappingOverrides?: Partial<TariffColumnMapping>
): TariffParseResult {
  const parsed = Papa.parse<Record<string, string>>(csvContent, {
    header: true,
    skipEmptyLines: 'greedy',
    delimiter: '', // auto-detect delimiter (, or ; or \t)
  });

  const headers = parsed.meta.fields || [];
  const mapping: TariffColumnMapping = {
    ...detectColumnMapping(headers),
    ...mappingOverrides,
  };

  const items: ParsedTariffItem[] = [];
  const errors: string[] = [];

  for (let i = 0; i < parsed.data.length; i++) {
    const row = parsed.data[i];
    const code = (row[mapping.referenceCol] || '').trim();
    const name = (row[mapping.descriptionCol] || '').trim();
    const rawPrice = row[mapping.costPriceCol];
    const costPrice = parseSpanishNumber(rawPrice);

    // Skip empty lines or rows without description or with zero price
    if (!name || costPrice <= 0) continue;
    const supplierDiscount = mapping.discountCol ? parseSpanishNumber(row[mapping.discountCol]) : 0;
    const brand = mapping.brandCol ? (row[mapping.brandCol] || '').trim() : undefined;
    const unit = mapping.unitCol && (row[mapping.unitCol] || '').trim() ? (row[mapping.unitCol] || '').trim() : 'ud';
    const discipline = resolveDiscipline(mapping.disciplineCol ? row[mapping.disciplineCol] : undefined);

    // Calculate net cost after supplier discount
    const netCost = calculateDirectCost({
      tariffPrice: costPrice,
      supplierDiscount,
      wasteRatio: 1.0,
    });

    if (name || code) {
      items.push({
        code: code || `MAT-${items.length + 1}`,
        name: name || code,
        brand: brand || undefined,
        unit,
        costPrice,
        supplierDiscount,
        netCost,
        discipline,
      });
    }
  }

  return {
    items,
    headers,
    totalRows: parsed.data.length,
    validRows: items.length,
    errors,
  };
}

/**
 * Parses XLSX Excel file or ArrayBuffer
 */
export async function parseExcelTariff(
  fileOrBuffer: File | ArrayBuffer,
  mappingOverrides?: Partial<TariffColumnMapping>
): Promise<TariffParseResult> {
  const rows: Row[] = await readSheet(fileOrBuffer);
  if (!rows || rows.length === 0) {
    return { items: [], headers: [], totalRows: 0, validRows: 0, errors: ['El archivo Excel está vacío'] };
  }

  const rawHeaders = rows[0].map((cell) => (cell !== null && cell !== undefined ? cell.toString().trim() : ''));
  const headers = rawHeaders.filter(Boolean);
  const mapping: TariffColumnMapping = {
    ...detectColumnMapping(headers),
    ...mappingOverrides,
  };

  const refIdx = headers.indexOf(mapping.referenceCol);
  const descIdx = headers.indexOf(mapping.descriptionCol);
  const priceIdx = headers.indexOf(mapping.costPriceCol);
  const brandIdx = mapping.brandCol ? headers.indexOf(mapping.brandCol) : -1;
  const dtoIdx = mapping.discountCol ? headers.indexOf(mapping.discountCol) : -1;
  const unitIdx = mapping.unitCol ? headers.indexOf(mapping.unitCol) : -1;
  const discIdx = mapping.disciplineCol ? headers.indexOf(mapping.disciplineCol) : -1;

  const items: ParsedTariffItem[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const code = refIdx >= 0 && row[refIdx] !== null ? row[refIdx].toString().trim() : '';
    const name = descIdx >= 0 && row[descIdx] !== null ? row[descIdx].toString().trim() : '';
    const rawPrice = priceIdx >= 0 ? row[priceIdx] : 0;
    const costPrice = parseSpanishNumber(rawPrice as string | number);

    if (!name || costPrice <= 0) continue;
    const supplierDiscount = dtoIdx >= 0 ? parseSpanishNumber(row[dtoIdx] as string | number) : 0;
    const brand = brandIdx >= 0 && row[brandIdx] !== null ? row[brandIdx].toString().trim() : undefined;
    const unit = unitIdx >= 0 && row[unitIdx] !== null ? row[unitIdx].toString().trim() : 'ud';
    const discipline = resolveDiscipline(discIdx >= 0 ? (row[discIdx] as string) : undefined);

    const netCost = calculateDirectCost({
      tariffPrice: costPrice,
      supplierDiscount,
      wasteRatio: 1.0,
    });

    items.push({
      code: code || `MAT-${items.length + 1}`,
      name: name || code,
      brand: brand || undefined,
      unit: unit || 'ud',
      costPrice,
      supplierDiscount,
      netCost,
      discipline,
    });
  }

  return {
    items,
    headers,
    totalRows: rows.length - 1,
    validRows: items.length,
    errors: [],
  };
}

/**
 * Converts parsed tariff items into REA MaterialResource domain entities
 */
export function toMaterialResources(items: ParsedTariffItem[]): MaterialResource[] {
  return items.map((item, index) => ({
    id: `mat-${Date.now()}-${index}`,
    code: item.code,
    name: item.name,
    brand: item.brand,
    unit: item.unit,
    discipline: item.discipline,
    kind: 'material' as const,
    costPrice: item.costPrice,
    supplierDiscount: item.supplierDiscount,
    wasteRatio: 1.05, // 5% de merma por defecto para material de obra
    description: item.brand ? `${item.brand} - ${item.name}` : item.name,
  }));
}

/**
 * Generates official clean CSV template with headers
 */
export function generateTariffCsvTemplate(): string {
  return 'Referencia;Descripcion;Marca;PVP;Descuento;Unidad;Gremio\n';
}
