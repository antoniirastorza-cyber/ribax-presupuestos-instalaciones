import Decimal from 'decimal.js';
import type {
  AiAuditReview,
  BuildingStructure,
  Chapter,
  ClientAgent,
  Discipline,
  Estimate,
  FinancialLadder,
  FinancialScenarioId,
  InstallerAgent,
  LegalTerms,
  LineItem,
  MaterialDiscountPolicy,
  MechanismGama,
  ProjectInfo,
  VatRegimeType,
} from '../../types/domain';
import {
  roundMoney,
  sumMoney,
  toDecimal,
} from '../math/money';
import {
  calculateChapterProfitability,
  calculateFinancialScenarios,
  calculatePricingLadder,
  extractEstimateCostBreakdown,
  recalculateEstimateFinancials,
  type ChapterProfitabilityRow,
  type EstimateCostBreakdown,
  type FinancialScenarioComparison,
} from '../math/pricing-ladder';
import {
  checkAeatReducedVatEligibility,
  type AeatVatCheckResult,
} from '../math/aeat-iva';
import {
  runTechnicalAudit,
  type TechnicalAuditFinding,
  type TechnicalAuditReport,
} from '../audit/technical-audit';
import {
  DEFAULT_LEGAL_TERMS,
  type AdminSettings,
  type MaterialOverrideConfig,
} from '../../services/storage/admin-settings';
import {
  calculatePolygonAreaM2,
  getPolygonCentroid,
  getWallSegments,
} from '../../features/floorplan-sandbox/lib/geometry';
import {
  MEP_CATALOG_BY_TYPE,
  resolveRoomHasFalseCeiling,
} from '../../features/floorplan-sandbox/lib/mep-catalog';
import { computeFloorplanRouting } from '../../features/floorplan-sandbox/lib/routing-engine';
import {
  buildFloorWallElevations,
  type WallElevationSheet,
} from '../../features/floorplan-sandbox/lib/wall-elevation-builder';
import type {
  DrainDiameterMm,
  MepTrade,
  OpeningKind,
  Point2D,
  RouteLineKind,
  RoutingMode,
} from '../../features/floorplan-sandbox/types/floorplan';

// ── TIPOS Y OPCIONES DE PRESENTACIÓN ────────────────────────────────────────

export type ClientPdfGrouping = 'chapter' | 'room';
export type ClientPdfPriceDetail = 'detailed' | 'chapter_subtotals';

export interface FloorplanPdfSnapshotItem {
  id: string;
  floorName: string;
  mode: '2d' | '3d' | 'elevation';
  label: string;
  dataUrl: string;
  createdAt: string;
}

export interface FloorplanSummaryMetrics {
  floorCount: number;
  roomCount: number;
  totalAreaM2: number;
  falseCeilingRooms: number;
  chaseRooms: number;
  mepCount: number;
  snapshotCount: number;
  lastSyncedAt?: string;
}

export interface WorkOrderWallStakeoutRow {
  floorName: string;
  roomName: string;
  wallLabel: string;
  ceilingModeLabel: string;
  elementLabel: string;
  circuitOrTubeSpec: string;
  xFromLeftCm: number;
  heightFromFloorCm: number;
}

export interface WorkOrderVectorFloorRoom {
  id: string;
  name: string;
  polygon: Point2D[];
  centroid: Point2D;
  areaM2: number;
  hasFalseCeiling: boolean;
}

export interface WorkOrderVectorFloorOpening {
  id: string;
  kind: OpeningKind;
  x: number;
  y: number;
  widthCm: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface WorkOrderVectorFloorMepMarker {
  id: string;
  shortCode: string;
  trade: MepTrade;
  x: number;
  y: number;
}

export interface WorkOrderVectorFloorRoute {
  id: string;
  trade: MepTrade;
  kind: RouteLineKind;
  points: Point2D[];
  diameterMm?: DrainDiameterMm;
}

export interface WorkOrderVectorFloorPlan {
  floorId: string;
  floorName: string;
  routingMode: RoutingMode;
  totalAreaM2: number;
  rooms: WorkOrderVectorFloorRoom[];
  openings: WorkOrderVectorFloorOpening[];
  mepMarkers: WorkOrderVectorFloorMepMarker[];
  routes: WorkOrderVectorFloorRoute[];
}

export interface WorkOrderVectorWallElevation {
  floorName: string;
  sheet: WallElevationSheet;
}

export interface WorkOrderPdfOptions {
  includePassThroughWalls?: boolean;
}

export interface WorkOrderFloorplanAnnex {
  summary: FloorplanSummaryMetrics;
  snapshots: FloorplanPdfSnapshotItem[];
  wallStakeoutRows: WorkOrderWallStakeoutRow[];
  vectorFloorPlans: WorkOrderVectorFloorPlan[];
  vectorElevations: WorkOrderVectorWallElevation[];
  totalElevationsWithItemsCount: number;
  totalElevationsAllCount: number;
  includePassThroughWalls: boolean;
}

export interface ClientPdfOptions {
  groupBy: ClientPdfGrouping;
  priceDetail: ClientPdfPriceDetail;
  includeDraftWatermark?: boolean;
  includeFloorplanViews?: boolean;
  includeElevationViewsInClient?: boolean;
  scenarioOverride?: FinancialScenarioId;
  filenameSuffix?: string;
}

export interface InternalStudyPdfOptions {
  scenarioOverride?: FinancialScenarioId;
  filenameSuffix?: string;
}

export interface PdfScenarioMeta {
  activeScenario: FinancialScenarioId;
  contingencyPct: number;
  label: string;
}

export interface VatClauseInfo {
  vatType: VatRegimeType;
  vatPercentage: number;
  label: string;
  shortLabel: string;
  legalClause: string;
}

export interface PdfHeaderMeta {
  referenceNumber: string;
  title: string;
  description?: string;
  issueDateFormatted: string;
  validUntilDateFormatted: string;
  validityDays: number;
  siteAddressFull: string;
  buildingSummary: string;
  status: Estimate['status'];
  installer: InstallerAgent;
  client: ClientAgent;
}

// ── MODELO 1: PRESUPUESTO CLIENTE (SIN COSTES INTERNOS NI MÁRGENES) ─────────

export interface ClientPdfLineItem {
  id: string;
  code: string;
  name: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  discipline: Discipline;
  locationLabel: string;
  normativeReference?: string;
  gamaLabel?: string;
}

export interface ClientPdfSection {
  id: string;
  code: string;
  title: string;
  subtitle?: string;
  items: ClientPdfLineItem[];
  subtotalPrice: number;
}

export interface ClientPdfTotals {
  chaptersSubtotal: number;
  commercialDiscountPercentage: number;
  commercialDiscountAmount: number;
  netTaxBase: number;
  vatPercentage: number;
  vatAmount: number;
  totalWithTax: number;
}

export interface ClientPdfData {
  documentTitle: string;
  options: ClientPdfOptions;
  meta: PdfHeaderMeta;
  isLaborOnlyMode: boolean;
  scenarioInfo: PdfScenarioMeta;
  sections: ClientPdfSection[];
  totals: ClientPdfTotals;
  vatClause: VatClauseInfo;
  legalTerms: LegalTerms;
  floorplanViews: FloorplanPdfSnapshotItem[];
  auditStatus: {
    isReadyForPdf: boolean;
    criticalCount: number;
  };
}

// ── MODELO 2: ESTUDIO INTERNO Y RENTABILIDAD (CONFIDENCIAL) ─────────────────

export interface InternalStudyComponentRow {
  id: string;
  resourceId: string;
  resourceName: string;
  kind: 'material' | 'labor' | 'machinery';
  unit: string;
  yieldQuantity: number;
  totalQuantityInEstimate: number;
  supplierPvpPrice: number | null;
  supplierDiscountPercent: number | null;
  priceSourceLabel?: string | null;
  unitNetCost: number;
  unitTotalCostInLine: number;
  totalLineCost: number;
}

export interface InternalStudyLineItem {
  id: string;
  code: string;
  name: string;
  unit: string;
  quantity: number;
  locationLabel: string;
  discipline: Discipline;
  unitDirectCost: number;
  totalDirectCost: number;
  unitSalePrice: number;
  totalSalePrice: number;
  marginAmount: number;
  components: InternalStudyComponentRow[];
}

export interface InternalStudyChapter {
  id: string;
  code: string;
  name: string;
  discipline: Discipline;
  directCost: number;
  allocatedNetTaxBase: number;
  marginAmount: number;
  marginOnSalePercentage: number;
  items: InternalStudyLineItem[];
}

export interface InternalStudyPdfData {
  confidentialBanner: string;
  meta: PdfHeaderMeta;
  isLaborOnlyMode: boolean;
  scenarioInfo: PdfScenarioMeta;
  scenarioComparison: FinancialScenarioComparison;
  costBreakdown: EstimateCostBreakdown;
  financials: FinancialLadder;
  chapterProfitability: ChapterProfitabilityRow[];
  aeatCheck: AeatVatCheckResult;
  vatClause: VatClauseInfo;
  chapters: InternalStudyChapter[];
  auditReport: TechnicalAuditReport;
  technicalNotes: string;
  aiReview?: AiAuditReview;
  floorplanSummary?: FloorplanSummaryMetrics;
}

// ── MODELO 3: HOJA DE OBRA PARA OPERARIOS (ESTRICTAMENTE SIN PRECIOS) ───────

export interface WorkOrderTaskItem {
  id: string;
  code: string;
  chapterCode: string;
  chapterName: string;
  discipline: Discipline;
  name: string;
  description: string;
  unit: string;
  quantity: number;
  locationLabel: string;
  technicalTags: string[];
  normativeReference?: string;
  materialSpecs: Array<{
    name: string;
    unit: string;
    totalQuantity: number;
  }>;
}

export interface WorkOrderLocationGroup {
  id: string;
  locationLabel: string;
  sortOrder: number;
  tasks: WorkOrderTaskItem[];
}

export interface ConsolidatedMaterialRow {
  key: string;
  name: string;
  unit: string;
  totalQuantity: number;
  disciplines: Discipline[];
  locations: string[];
}

export interface ConsolidatedMachineryRow {
  key: string;
  name: string;
  unit: string;
  totalQuantity: number;
  locations: string[];
}

export interface ConsolidatedLaborRow {
  tradeCategory: string;
  totalHours: number;
  estimatedWorkdays8h: number;
  sharePercentage: number;
}

export interface WorkOrderAuditAlert {
  id: string;
  category: 'rebt' | 'cte' | 'rite';
  severity: 'critical' | 'warning';
  normativeRef: string;
  title: string;
  description: string;
  affectedZone?: string;
  acknowledged: boolean;
}

export interface WorkOrderChapterLaborRow {
  chapterCode: string;
  chapterName: string;
  totalHours: number;
  estimatedWorkdays8h: number;
}

export interface WorkOrderPdfData {
  documentTitle: string;
  noPriceNotice: string;
  meta: PdfHeaderMeta;
  isLaborOnlyMode: boolean;
  locationGroups: WorkOrderLocationGroup[];
  consolidatedMaterials: ConsolidatedMaterialRow[];
  consolidatedMachinery: ConsolidatedMachineryRow[];
  laborByTrade: ConsolidatedLaborRow[];
  laborByChapter: WorkOrderChapterLaborRow[];
  totalLaborHours: number;
  auditAlerts: WorkOrderAuditAlert[];
  technicalNotes: string;
  floorplanAnnex?: WorkOrderFloorplanAnnex;
}

// ── MODELO DE RESPALDO JSON LOCAL-FIRST ─────────────────────────────────────

export interface EstimateJsonBackupPayload {
  format: 'ribax-estimate-backup';
  schemaVersion: '1.0.0';
  exportedAt: string;
  estimate: Estimate;
}

// ── UTILIDADES DE TEXTO Y FORMATO PARA PDF ──────────────────────────────────

const PROPERTY_TYPE_LABELS: Record<NonNullable<BuildingStructure['propertyType']>, string> = {
  single_flat: 'Piso / Vivienda individual',
  duplex: 'Dúplex / Vivienda dos plantas',
  house: 'Casa / Chalet unifamiliar',
  building: 'Edificio completo / Comunidad',
  commercial_industrial: 'Local comercial / Nave industrial',
};

const DISCIPLINE_LABELS: Record<Discipline, string> = {
  electricidad: 'Electricidad (REBT)',
  fontaneria: 'Fontanería y Saneamiento (CTE)',
  climatizacion: 'Climatización / HVAC (RITE)',
  general: 'Instalaciones Generales',
};

const GAMA_LABELS: Record<MechanismGama, string> = {
  baja: 'Gama Básica',
  media: 'Gama Media',
  alta: 'Gama Alta / Diseño',
};

const STATUS_LABELS: Record<Estimate['status'], string> = {
  draft: 'Borrador',
  sent: 'Enviado',
  reviewed: 'Revisado',
  approved: 'Aprobado',
  rejected: 'Rechazado',
  in_progress: 'En ejecución',
  completed: 'Finalizado',
};

export function getDisciplineLabel(discipline: Discipline): string {
  return DISCIPLINE_LABELS[discipline] ?? 'General';
}

export function getStatusLabel(status: Estimate['status']): string {
  return STATUS_LABELS[status] ?? 'Borrador';
}

/**
 * Normalizes text for jsPDF built-in Helvetica WinAnsiEncoding while preserving
 * Spanish characters (áéíóúüñÁÉÍÓÚÜÑ, º, ª, €, Ø, ², ³, ¿, ¡).
 */
export function sanitizePdfText(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw
    .replace(/\u00a0|\u202f/g, ' ')
    .replace(/[✓✔]/g, '[OK]')
    .replace(/[✗✘]/g, '[X]')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/↔/g, '<->')
    .replace(/›/g, '>')
    .replace(/‹/g, '<')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≈/g, '~')
    .replace(/≠/g, '!=')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    // Remove astral/emoji codepoints not supported by PDF standard fonts
    .replace(/[\u{10000}-\u{10FFFF}]/gu, '')
    .trim();
}

export function formatDateEs(isoOrDate: string | Date): string {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    return new Date().toLocaleDateString('es-ES');
  }
  return date.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function addDaysToDate(isoDate: string, days: number): Date {
  const base = new Date(isoDate);
  const safeBase = Number.isNaN(base.getTime()) ? new Date() : base;
  const copy = new Date(safeBase.getTime());
  copy.setDate(copy.getDate() + Math.max(0, Math.round(days || 0)));
  return copy;
}

export function formatNumberEs(value: number, maxDecimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('es-ES', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatBuildingStructureSummary(structure?: BuildingStructure): string {
  if (!structure) return 'Inmueble estándar (sin desglose estructural)';
  const typeLabel = PROPERTY_TYPE_LABELS[structure.propertyType] ?? 'Inmueble';
  const levelsCount = structure.levels.length;
  const unitsCount = structure.levels.reduce((acc, lvl) => acc + lvl.units.length, 0);
  const extras: string[] = [];
  if (levelsCount > 0) {
    extras.push(`${levelsCount} ${levelsCount === 1 ? 'planta' : 'plantas'}`);
  }
  if (unitsCount > 0) {
    extras.push(`${unitsCount} ${unitsCount === 1 ? 'unidad' : 'unidades'}`);
  }
  if (structure.hasBasementGarage) extras.push('Garaje/Sótano');
  if (structure.hasCommonAreas) {
    extras.push(structure.commonAreaName?.trim() || 'Zonas Comunes');
  }
  return extras.length > 0 ? `${typeLabel} (${extras.join(' · ')})` : typeLabel;
}

export function getVatLegalClause(
  vatType: VatRegimeType,
  clientSuppliedMaterials = false
): VatClauseInfo {
  if (vatType === 'reducido_10') {
    const materialsNote = clientSuppliedMaterials
      ? 'Los materiales principales son aportados directamente por el cliente, tributando la ejecución de obra al tipo reducido.'
      : 'El coste de los materiales aportados por el instalador no excede del 40% de la Base Imponible.';
    return {
      vatType,
      vatPercentage: 10,
      label: 'IVA Reducido 10% — Renovación y reparación de vivienda',
      shortLabel: 'IVA Reducido 10%',
      legalClause:
        `Tipo impositivo reducido del 10% aplicable conforme al Art. 91.Uno.2.10º de la Ley 37/1992 del IVA ` +
        `(obras de renovación y reparación en viviendas particulares o comunidades de propietarios con antigüedad superior a 2 años). ` +
        `${materialsNote} El cliente declara el cumplimiento de dichos requisitos legales.`,
    };
  }

  if (vatType === 'isp_0') {
    return {
      vatType,
      vatPercentage: 0,
      label: 'IVA 0% — Inversión del Sujeto Pasivo',
      shortLabel: 'IVA 0% (ISP)',
      legalClause:
        'Operación con Inversión del Sujeto Pasivo conforme al Art. 84.Uno.2º.f de la Ley 37/1992 del IVA. ' +
        'Ejecución de obra de instalación destinada a empresario o profesional en el marco de urbanización, construcción o rehabilitación, ' +
        'correspondiendo al destinatario la autorrepercusión e ingreso del impuesto previa declaración escrita.',
    };
  }

  return {
    vatType: 'general_21',
    vatPercentage: 21,
    label: 'IVA General 21%',
    shortLabel: 'IVA General 21%',
    legalClause:
      'Operación sujeta al tipo impositivo general del 21% vigente conforme al Art. 90 de la Ley 37/1992 del Impuesto sobre el Valor Añadido.',
  };
}

export function resolveEffectiveLegalTerms(
  estimate: Estimate,
  adminSettings?: AdminSettings
): LegalTerms {
  const base = adminSettings?.legalTermsTemplate ?? DEFAULT_LEGAL_TERMS;
  const override = estimate.legalTerms;
  if (!override) {
    return {
      ...base,
      exclusions: [...(base.exclusions || [])],
      customClauses: [...(base.customClauses || [])],
    };
  }

  return {
    validityDays: override.validityDays ?? base.validityDays,
    equipmentWarrantyMonths: override.equipmentWarrantyMonths ?? base.equipmentWarrantyMonths,
    workmanshipWarrantyMonths:
      override.workmanshipWarrantyMonths ?? base.workmanshipWarrantyMonths,
    exclusions:
      Array.isArray(override.exclusions) && override.exclusions.length > 0
        ? [...override.exclusions]
        : [...(base.exclusions || [])],
    paymentTerms: override.paymentTerms?.trim() ? override.paymentTerms : base.paymentTerms,
    extraWorksClause: override.extraWorksClause?.trim()
      ? override.extraWorksClause
      : base.extraWorksClause,
    customClauses:
      Array.isArray(override.customClauses) && override.customClauses.length > 0
        ? [...override.customClauses]
        : [...(base.customClauses || [])],
  };
}

function buildHeaderMeta(estimate: Estimate, legalTerms: LegalTerms): PdfHeaderMeta {
  const validityDays = legalTerms.validityDays || estimate.project.validUntilDays || 30;
  const issueIso = estimate.project.updatedAt || estimate.project.createdAt || new Date().toISOString();
  const validUntilDate = addDaysToDate(issueIso, validityDays);

  const addrParts = [
    estimate.project.siteAddress,
    estimate.project.postalCode,
    estimate.project.city,
  ]
    .map((p) => (p || '').trim())
    .filter(Boolean);

  return {
    referenceNumber: estimate.project.referenceNumber || 'PRE-SIN-REF',
    title: estimate.project.title?.trim() || 'Presupuesto de Instalaciones Técnicas',
    description: estimate.project.description?.trim() || undefined,
    issueDateFormatted: formatDateEs(issueIso),
    validUntilDateFormatted: formatDateEs(validUntilDate),
    validityDays,
    siteAddressFull: addrParts.join(', ') || 'Ubicación pendiente de especificar',
    buildingSummary: formatBuildingStructureSummary(estimate.project.buildingStructure),
    status: estimate.status,
    installer: estimate.installer,
    client: estimate.client,
  };
}

// ── CÁLCULO Y REPARTO EXACTO AL CÉNTIMO (DECIMAL.JS) ────────────────────────

interface AllocatedLineItem {
  chapterId: string;
  chapterCode: string;
  chapterName: string;
  chapterDiscipline: Discipline;
  item: LineItem;
  directCost: number;
  unitDirectCost: number;
  unitSalePrice: number;
  totalSalePrice: number;
  locationLabel: string;
}

export interface EstimateSaleAllocation {
  costBreakdown: EstimateCostBreakdown;
  liveFinancials: FinancialLadder;
  allocatedItems: AllocatedLineItem[];
  chapterSubtotals: Map<string, number>;
}

function computeItemExactDirectCost(
  item: LineItem,
  useSaleListPriceForMaterials = false
): number {
  const qtyDec = toDecimal(item.quantity);
  if (item.components.length > 0) {
    let itemMatUnit = toDecimal(0);
    let itemLabUnit = toDecimal(0);
    let itemMachUnit = toDecimal(0);

    for (const comp of item.components) {
      const effectiveRate =
        useSaleListPriceForMaterials &&
        comp.kind === 'material' &&
        comp.listPrice !== undefined &&
        comp.listPrice > comp.unitCost
          ? comp.listPrice
          : comp.unitCost;
      const compCostUnit = toDecimal(comp.yieldQuantity).times(toDecimal(effectiveRate));
      if (comp.kind === 'material') {
        itemMatUnit = itemMatUnit.plus(compCostUnit);
      } else if (comp.kind === 'labor') {
        itemLabUnit = itemLabUnit.plus(compCostUnit);
      } else {
        itemMachUnit = itemMachUnit.plus(compCostUnit);
      }
    }

    const itemMat = roundMoney(itemMatUnit.times(qtyDec));
    const itemLab = roundMoney(itemLabUnit.times(qtyDec));
    const itemMach = roundMoney(itemMachUnit.times(qtyDec));
    return sumMoney(itemMat, itemLab, itemMach);
  }
  return item.totalCost > 0 ? roundMoney(item.totalCost) : 0;
}

export function resolveItemLocationLabel(item: LineItem): string {
  const path = (item.locationPath || '').trim();
  if (path) return path;

  const parts = [item.levelName, item.unitName, item.zone]
    .map((v) => (v || '').trim())
    .filter(Boolean);
  if (parts.length > 0) return parts.join(' > ');

  return 'General / Sin estancia asignada';
}

function resolveEstimateForScenario(
  estimate: Estimate,
  scenarioOverride?: FinancialScenarioId
): Estimate {
  if (!scenarioOverride) return estimate;
  return {
    ...estimate,
    financials: {
      ...estimate.financials,
      activeScenario: scenarioOverride,
    },
  };
}

function resolveScenarioMeta(financials: FinancialLadder): PdfScenarioMeta {
  const contingencyPct = financials.contingencyPct ?? 0;
  const activeScenario: FinancialScenarioId =
    financials.activeScenario ?? (contingencyPct > 0 ? 'with_contingency' : 'base');
  const pctLabel = formatNumberEs(contingencyPct);
  const label =
    activeScenario === 'with_contingency' && contingencyPct > 0
      ? `Escenario con ${pctLabel}% de Imprevistos`
      : contingencyPct > 0
      ? `Escenario Base (0% Imprevistos aplicados; referencia ${pctLabel}% disponible)`
      : 'Escenario Base';

  return {
    activeScenario,
    contingencyPct,
    label,
  };
}

function resolveIsLaborOnly(
  financials: FinancialLadder,
  costBreakdown: EstimateCostBreakdown
): boolean {
  if (financials.laborOnlyMode) return true;
  return Boolean(
    financials.clientSuppliedMaterials &&
      costBreakdown.materialCostTotal === 0 &&
      costBreakdown.laborCostTotal > 0
  );
}

/**
 * Computes live REA financial ladder and allocates `grossSaleSubtotal` across all
 * line items proportionally to their direct cost using Decimal.js, reconciling any
 * rounding cent so that:
 * - sum(chapters.subtotalPrice) === liveFinancials.grossSaleSubtotal
 * - grossSaleSubtotal - commercialDiscountAmount === liveFinancials.netTaxBase
 */
export function allocateEstimateSalePrices(
  estimate: Estimate,
  scenarioOverride?: FinancialScenarioId
): EstimateSaleAllocation {
  const effectiveEstimate = resolveEstimateForScenario(estimate, scenarioOverride);
  const costBreakdown = extractEstimateCostBreakdown(effectiveEstimate.chapters);
  const contingencyPct = effectiveEstimate.financials.contingencyPct ?? 0;
  const activeScenario: FinancialScenarioId =
    effectiveEstimate.financials.activeScenario ??
    (contingencyPct > 0 ? 'with_contingency' : 'base');
  const laborOnlyMode = Boolean(effectiveEstimate.financials.laborOnlyMode);
  const materialDiscountPolicy: MaterialDiscountPolicy =
    effectiveEstimate.financials.materialDiscountPolicy ?? 'retain_discount_on_pvp';
  const liveFinancials = calculatePricingLadder({
    directCostTotal: costBreakdown.directCostTotal,
    materialCostTotal: costBreakdown.materialCostTotal,
    grossMaterialCostTotal: costBreakdown.grossMaterialCostTotal,
    laborCostTotal: costBreakdown.laborCostTotal,
    laborHoursTotal: costBreakdown.laborHoursTotal,
    machineryCostTotal: costBreakdown.machineryCostTotal,
    indirectCostPercentage: effectiveEstimate.financials.indirectCostPercentage,
    contingencyPct,
    activeScenario,
    laborOnlyMode,
    materialDiscountPolicy,
    overheadPercentage: effectiveEstimate.financials.overheadPercentage,
    industrialProfitPercentage: effectiveEstimate.financials.industrialProfitPercentage,
    commercialDiscountPercentage:
      effectiveEstimate.financials.commercialDiscountPercentage ?? 0,
    vatType: effectiveEstimate.financials.vatType,
    clientSuppliedMaterials: effectiveEstimate.financials.clientSuppliedMaterials,
    aeatIsNaturalPersonOrCommunity:
      effectiveEstimate.financials.aeatIsNaturalPersonOrCommunity ?? true,
    aeatDwellingOverTwoYears:
      effectiveEstimate.financials.aeatDwellingOverTwoYears ?? true,
  });

  const grossSaleSubtotal = roundMoney(
    liveFinancials.grossSaleSubtotal ?? liveFinancials.netTaxBase
  );
  const grossSaleDec = toDecimal(grossSaleSubtotal);
  const useSaleDirect = materialDiscountPolicy === 'retain_discount_on_pvp' && !laborOnlyMode;
  const totalWeightDec = toDecimal(
    useSaleDirect ? costBreakdown.saleDirectCostTotal : costBreakdown.directCostTotal
  );

  const flatItems: AllocatedLineItem[] = [];
  const itemWeights: number[] = [];
  for (const chap of estimate.chapters) {
    for (const item of chap.items) {
      const directCost = computeItemExactDirectCost(item, false);
      const saleWeight = useSaleDirect
        ? computeItemExactDirectCost(item, true)
        : directCost;
      const unitDirectCost =
        item.quantity > 0
          ? roundMoney(toDecimal(directCost).dividedBy(toDecimal(item.quantity)))
          : roundMoney(item.unitCost);

      const totalSalePrice =
        totalWeightDec.greaterThan(0) && grossSaleDec.greaterThan(0)
          ? roundMoney(grossSaleDec.times(toDecimal(saleWeight)).dividedBy(totalWeightDec))
          : 0;

      itemWeights.push(saleWeight);
      flatItems.push({
        chapterId: chap.id,
        chapterCode: chap.code,
        chapterName: chap.name,
        chapterDiscipline: chap.discipline,
        item,
        directCost,
        unitDirectCost,
        unitSalePrice: 0,
        totalSalePrice,
        locationLabel: resolveItemLocationLabel(item),
      });
    }
  }

  // Reconcile any penny rounding residual so sum(totalSalePrice) === grossSaleSubtotal
  if (flatItems.length > 0 && totalWeightDec.greaterThan(0) && grossSaleDec.greaterThan(0)) {
    const sumAllocated = sumMoney(...flatItems.map((it) => it.totalSalePrice));
    const residual = roundMoney(grossSaleDec.minus(toDecimal(sumAllocated)));

    if (residual !== 0) {
      let targetIdx = 0;
      let foundUnitOne = false;
      for (let i = 0; i < flatItems.length; i++) {
        const isUnitOne = toDecimal(flatItems[i].item.quantity).equals(1);
        if (isUnitOne && (!foundUnitOne || itemWeights[i] > itemWeights[targetIdx])) {
          targetIdx = i;
          foundUnitOne = true;
        } else if (!foundUnitOne && itemWeights[i] > itemWeights[targetIdx]) {
          targetIdx = i;
        }
      }
      flatItems[targetIdx].totalSalePrice = roundMoney(
        toDecimal(flatItems[targetIdx].totalSalePrice).plus(residual)
      );
    }
  }

  for (const entry of flatItems) {
    entry.unitSalePrice =
      entry.item.quantity > 0
        ? roundMoney(toDecimal(entry.totalSalePrice).dividedBy(toDecimal(entry.item.quantity)))
        : 0;
  }

  const chapterSubtotals = new Map<string, number>();
  for (const chap of estimate.chapters) {
    const chapSum = sumMoney(
      ...flatItems.filter((it) => it.chapterId === chap.id).map((it) => it.totalSalePrice)
    );
    chapterSubtotals.set(chap.id, chapSum);
  }

  return {
    costBreakdown,
    liveFinancials,
    allocatedItems: flatItems,
    chapterSubtotals,
  };
}

function getLocationSortKey(
  item: LineItem,
  buildingStructure?: BuildingStructure
): number {
  if (!buildingStructure || buildingStructure.levels.length === 0) {
    return Number.MAX_SAFE_INTEGER;
  }
  const levelIdx = buildingStructure.levels.findIndex(
    (lvl) =>
      (item.levelId && lvl.id === item.levelId) ||
      (item.levelName && lvl.name.toLowerCase() === item.levelName.toLowerCase())
  );
  if (levelIdx === -1) return Number.MAX_SAFE_INTEGER - 1;
  const lvl = buildingStructure.levels[levelIdx];
  const unitIdx = lvl.units.findIndex(
    (u) =>
      (item.unitId && u.id === item.unitId) ||
      (item.unitName && u.name.toLowerCase() === item.unitName.toLowerCase())
  );
  return lvl.orderIndex * 1000 + (unitIdx >= 0 ? unitIdx : 999);
}

function buildFloorplanSummaryMetrics(
  estimate: Estimate
): FloorplanSummaryMetrics | undefined {
  const fp = estimate.floorplanProject;
  if (!fp) return undefined;
  const snapshots = fp.snapshots ?? [];
  if (fp.rooms.length === 0 && fp.mepElements.length === 0 && snapshots.length === 0) {
    return undefined;
  }

  let areaDec = toDecimal(0);
  let falseCeilingRooms = 0;
  let chaseRooms = 0;
  const floorById = new Map(fp.floors.map((fl) => [fl.id, fl]));

  for (const room of fp.rooms) {
    areaDec = areaDec.plus(calculatePolygonAreaM2(room.polygon));
    const floor = floorById.get(room.floorId) ?? fp.floors[0];
    if (floor && resolveRoomHasFalseCeiling(room, floor)) {
      falseCeilingRooms += 1;
    } else {
      chaseRooms += 1;
    }
  }

  return {
    floorCount: fp.floors.length,
    roomCount: fp.rooms.length,
    totalAreaM2: areaDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    falseCeilingRooms,
    chaseRooms,
    mepCount: fp.mepElements.length,
    snapshotCount: snapshots.length,
    lastSyncedAt: estimate.floorplanLastSyncedAt,
  };
}

// ── CONSTRUCTOR PDF 1: CLIENTE ──────────────────────────────────────────────

export function buildClientPdfData(
  estimate: Estimate,
  options: Partial<ClientPdfOptions> = {},
  adminSettings?: AdminSettings,
  auditReport?: TechnicalAuditReport
): ClientPdfData {
  const resolvedOptions: ClientPdfOptions = {
    groupBy: options.groupBy ?? 'chapter',
    priceDetail: options.priceDetail ?? 'detailed',
    includeDraftWatermark: options.includeDraftWatermark,
    includeFloorplanViews: options.includeFloorplanViews,
    includeElevationViewsInClient: options.includeElevationViewsInClient,
    scenarioOverride: options.scenarioOverride,
    filenameSuffix: options.filenameSuffix,
  };

  const legalTerms = resolveEffectiveLegalTerms(estimate, adminSettings);
  const meta = buildHeaderMeta(estimate, legalTerms);
  const allocation = allocateEstimateSalePrices(estimate, resolvedOptions.scenarioOverride);
  const audit = auditReport ?? runTechnicalAudit(estimate);
  const isLaborOnlyMode = resolveIsLaborOnly(
    allocation.liveFinancials,
    allocation.costBreakdown
  );
  const scenarioInfo = resolveScenarioMeta(allocation.liveFinancials);

  const toClientItem = (entry: AllocatedLineItem): ClientPdfLineItem => ({
    id: entry.item.id,
    code: entry.item.code,
    name: entry.item.name,
    description: entry.item.description,
    unit: entry.item.unit,
    quantity: entry.item.quantity,
    unitPrice: entry.unitSalePrice,
    totalPrice: entry.totalSalePrice,
    discipline: entry.item.discipline,
    locationLabel: entry.locationLabel,
    normativeReference: entry.item.normativeReference,
    gamaLabel: entry.item.mechanismGama ? GAMA_LABELS[entry.item.mechanismGama] : undefined,
  });

  let sections: ClientPdfSection[] = [];

  if (resolvedOptions.groupBy === 'room') {
    const roomMap = new Map<
      string,
      {
        title: string;
        sortOrder: number;
        items: ClientPdfLineItem[];
      }
    >();

    for (const entry of allocation.allocatedItems) {
      const label = entry.locationLabel;
      const existing = roomMap.get(label);
      const sortOrder = getLocationSortKey(entry.item, estimate.project.buildingStructure);
      const clientItem = toClientItem(entry);
      if (existing) {
        existing.items.push(clientItem);
        existing.sortOrder = Math.min(existing.sortOrder, sortOrder);
      } else {
        roomMap.set(label, {
          title: label,
          sortOrder,
          items: [clientItem],
        });
      }
    }

    const orderedRooms = Array.from(roomMap.values()).sort(
      (a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, 'es')
    );

    sections = orderedRooms.map((room, idx) => ({
      id: `room-${idx + 1}`,
      code: `E${String(idx + 1).padStart(2, '0')}`,
      title: room.title,
      subtitle: `${room.items.length} ${room.items.length === 1 ? 'partida' : 'partidas'}`,
      items: room.items,
      subtotalPrice: sumMoney(...room.items.map((it) => it.totalPrice)),
    }));
  } else {
    sections = estimate.chapters.map((chap: Chapter) => {
      const chapEntries = allocation.allocatedItems.filter((it) => it.chapterId === chap.id);
      const items = chapEntries.map(toClientItem);
      return {
        id: chap.id,
        code: chap.code,
        title: chap.name,
        subtitle: getDisciplineLabel(chap.discipline),
        items,
        subtotalPrice: allocation.chapterSubtotals.get(chap.id) ?? 0,
      };
    });
  }

  const chaptersSubtotal = sumMoney(...sections.map((s) => s.subtotalPrice));
  const commercialDiscountPercentage =
    allocation.liveFinancials.commercialDiscountPercentage ?? 0;
  const commercialDiscountAmount =
    allocation.liveFinancials.commercialDiscountAmount ?? 0;

  const allFpSnapshots = estimate.floorplanProject?.snapshots ?? [];
  const floorplanViews: FloorplanPdfSnapshotItem[] = resolvedOptions.includeFloorplanViews
    ? allFpSnapshots
        .filter((snap) =>
          resolvedOptions.includeElevationViewsInClient
            ? true
            : snap.mode === '2d' || snap.mode === '3d'
        )
        .map((snap) => ({
          id: snap.id,
          floorName: snap.floorName,
          mode: snap.mode,
          label: snap.label,
          dataUrl: snap.dataUrl,
          createdAt: snap.createdAt,
        }))
    : [];

  return {
    documentTitle: 'PRESUPUESTO DE INSTALACIONES',
    options: resolvedOptions,
    meta,
    isLaborOnlyMode,
    scenarioInfo,
    sections,
    totals: {
      chaptersSubtotal,
      commercialDiscountPercentage,
      commercialDiscountAmount,
      netTaxBase: allocation.liveFinancials.netTaxBase,
      vatPercentage: allocation.liveFinancials.vatPercentage,
      vatAmount: allocation.liveFinancials.vatAmount,
      totalWithTax: allocation.liveFinancials.totalWithTax,
    },
    vatClause: getVatLegalClause(
      allocation.liveFinancials.vatType,
      allocation.liveFinancials.clientSuppliedMaterials
    ),
    legalTerms,
    floorplanViews,
    auditStatus: {
      isReadyForPdf: audit.isReadyForPdf,
      criticalCount: audit.criticalCount,
    },
  };
}

// ── CONSTRUCTOR PDF 2: ESTUDIO INTERNO Y RENTABILIDAD ───────────────────────

function findMaterialOverride(
  resourceId: string,
  resourceName: string,
  overrides: MaterialOverrideConfig[]
): MaterialOverrideConfig | undefined {
  if (overrides.length === 0) return undefined;
  const byId = overrides.find((ov) => ov.resourceId === resourceId);
  if (byId) return byId;
  const norm = resourceName.trim().toLowerCase();
  return overrides.find((ov) => ov.name.trim().toLowerCase() === norm);
}

export function buildInternalStudyPdfData(
  estimate: Estimate,
  adminSettings?: AdminSettings,
  auditReport?: TechnicalAuditReport,
  options: InternalStudyPdfOptions = {}
): InternalStudyPdfData {
  const effectiveEstimate = resolveEstimateForScenario(estimate, options.scenarioOverride);
  const legalTerms = resolveEffectiveLegalTerms(effectiveEstimate, adminSettings);
  const meta = buildHeaderMeta(effectiveEstimate, legalTerms);
  const allocation = allocateEstimateSalePrices(effectiveEstimate, options.scenarioOverride);
  const audit = auditReport ?? runTechnicalAudit(effectiveEstimate);
  const isLaborOnlyMode = resolveIsLaborOnly(
    allocation.liveFinancials,
    allocation.costBreakdown
  );
  const scenarioInfo = resolveScenarioMeta(allocation.liveFinancials);
  const scenarioComparison = calculateFinancialScenarios(effectiveEstimate);
  const overrides = adminSettings?.materialOverrides ?? [];
  const supplierNameById = new Map(
    (adminSettings?.suppliers ?? []).map((s) => [s.id, s.name])
  );
  const activeSelections = adminSettings?.activeSupplierSelections ?? {};

  const chapterProfitability = calculateChapterProfitability(
    estimate.chapters,
    allocation.liveFinancials
  );
  const profByChapterId = new Map(
    chapterProfitability.map((row) => [row.chapterId, row])
  );

  const aeatCheck = checkAeatReducedVatEligibility({
    netTaxBase: allocation.liveFinancials.netTaxBase,
    materialCost: allocation.costBreakdown.materialCostTotal,
    clientSuppliedMaterials: allocation.liveFinancials.clientSuppliedMaterials,
    isNaturalPersonOrCommunity:
      allocation.liveFinancials.aeatIsNaturalPersonOrCommunity ?? true,
    isDwellingOverTwoYears: allocation.liveFinancials.aeatDwellingOverTwoYears ?? true,
  });

  const chapters: InternalStudyChapter[] = estimate.chapters.map((chap) => {
    const chapEntries = allocation.allocatedItems.filter((it) => it.chapterId === chap.id);
    const prof = profByChapterId.get(chap.id);

    const items: InternalStudyLineItem[] = chapEntries.map((entry) => {
      const { item } = entry;
      const qtyDec = toDecimal(item.quantity);

      const components: InternalStudyComponentRow[] = item.components.map((comp) => {
        const hasCompDiscount =
          comp.kind === 'material' &&
          comp.listPrice !== undefined &&
          ((comp.discountPct ?? 0) > 0 || comp.listPrice > comp.unitCost);
        const override =
          comp.kind === 'material' && !hasCompDiscount
            ? findMaterialOverride(comp.resourceId, comp.resourceName, overrides)
            : undefined;
        const unitTotalInLine = roundMoney(
          toDecimal(comp.yieldQuantity).times(toDecimal(comp.unitCost))
        );
        const totalLineCost = roundMoney(toDecimal(unitTotalInLine).times(qtyDec));
        const totalQty = toDecimal(comp.yieldQuantity)
          .times(qtyDec)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toNumber();

        let supplierPvpPrice: number | null = null;
        let supplierDiscountPercent: number | null = null;
        let priceSourceLabel: string | null = null;

        if (hasCompDiscount && comp.listPrice !== undefined) {
          supplierPvpPrice = roundMoney(comp.listPrice);
          supplierDiscountPercent = roundMoney(comp.discountPct ?? 0);
          priceSourceLabel = comp.priceSource || 'Base Mercado';
        } else if (override) {
          supplierPvpPrice = roundMoney(override.pvpPrice);
          supplierDiscountPercent = roundMoney(override.discountPercent);
          const selSupId = activeSelections[comp.resourceId];
          priceSourceLabel =
            selSupId && selSupId !== 'base'
              ? supplierNameById.get(selSupId) || 'Base Mercado'
              : 'Base Mercado';
        }

        return {
          id: comp.id,
          resourceId: comp.resourceId,
          resourceName: comp.resourceName,
          kind: comp.kind,
          unit: comp.unit,
          yieldQuantity: comp.yieldQuantity,
          totalQuantityInEstimate: totalQty,
          supplierPvpPrice,
          supplierDiscountPercent,
          priceSourceLabel,
          unitNetCost: roundMoney(comp.unitCost),
          unitTotalCostInLine: unitTotalInLine,
          totalLineCost,
        };
      });

      return {
        id: item.id,
        code: item.code,
        name: item.name,
        unit: item.unit,
        quantity: item.quantity,
        locationLabel: entry.locationLabel,
        discipline: item.discipline,
        unitDirectCost: entry.unitDirectCost,
        totalDirectCost: entry.directCost,
        unitSalePrice: entry.unitSalePrice,
        totalSalePrice: entry.totalSalePrice,
        marginAmount: roundMoney(
          toDecimal(entry.totalSalePrice).minus(toDecimal(entry.directCost))
        ),
        components,
      };
    });

    return {
      id: chap.id,
      code: chap.code,
      name: chap.name,
      discipline: chap.discipline,
      directCost: prof?.directCost ?? 0,
      allocatedNetTaxBase: prof?.netTaxBase ?? 0,
      marginAmount: prof?.marginAmount ?? 0,
      marginOnSalePercentage: prof?.marginOnSalePercentage ?? 0,
      items,
    };
  });

  return {
    confidentialBanner: 'DOCUMENTO CONFIDENCIAL — USO INTERNO (NO ENTREGAR AL CLIENTE)',
    meta,
    isLaborOnlyMode,
    scenarioInfo,
    scenarioComparison,
    costBreakdown: allocation.costBreakdown,
    financials: allocation.liveFinancials,
    chapterProfitability,
    aeatCheck,
    vatClause: getVatLegalClause(
      allocation.liveFinancials.vatType,
      allocation.liveFinancials.clientSuppliedMaterials
    ),
    chapters,
    auditReport: audit,
    technicalNotes: (estimate.technicalAudit?.technicalNotes ?? '').trim(),
    aiReview: estimate.technicalAudit?.lastAiReview,
    floorplanSummary: buildFloorplanSummaryMetrics(estimate),
  };
}

// ── CONSTRUCTOR PDF 3: HOJA DE OBRA (SIN PRECIOS) ───────────────────────────

function normalizeMaterialKey(name: string, unit: string): string {
  const cleanName = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
  const cleanUnit = unit.trim().toLowerCase();
  return `${cleanName}::${cleanUnit}`;
}

function classifyTradeCategory(resourceName: string, discipline: Discipline): string {
  const text = resourceName.toLowerCase();
  if (/ayudante|pe[oó]n/.test(text)) return 'Ayudante / Peón';
  if (/frigor|clima|t[eé]rmic|conduct/.test(text)) return 'Frigorista / Climatización';
  if (/fontan|tubero|calefac|sanitar/.test(text)) return 'Fontanero';
  if (/electric|rebt/.test(text)) return 'Electricista';

  if (discipline === 'electricidad') return 'Electricista';
  if (discipline === 'fontaneria') return 'Fontanero';
  if (discipline === 'climatizacion') return 'Frigorista / Climatización';
  return 'Técnico / Instalador';
}

function buildWorkOrderTechnicalTags(item: LineItem): string[] {
  const tags: string[] = [];
  const text = `${item.name} ${item.description} ${item.normativeReference || ''}`.toLowerCase();

  if (item.mechanismGama) {
    tags.push(GAMA_LABELS[item.mechanismGama]);
  }
  if (/ip\s*44|ip\s*54|ip\s*55|ip\s*65|estanc/.test(text)) {
    tags.push('Protección estanca IP44+');
  }
  if (/af\s*\+\s*acs|agua fr[ií]a y caliente|af\/acs/.test(text)) {
    tags.push('Toma AF + ACS (2 codos)');
  } else if (/solo.*agua fr[ií]a|solo\s*af\b/.test(text)) {
    tags.push('Toma Solo AF (1 codo)');
  }
  if (item.roomDimensions?.areaM2) {
    const dimBits = [`${formatNumberEs(item.roomDimensions.areaM2)} m²`];
    if (item.roomDimensions.estimatedFrigorias) {
      dimBits.push(`${formatNumberEs(item.roomDimensions.estimatedFrigorias, 0)} fg/h`);
    }
    if (item.roomDimensions.estimatedKw) {
      dimBits.push(`${formatNumberEs(item.roomDimensions.estimatedKw)} kW`);
    }
    tags.push(dimBits.join(' · '));
  }
  if (item.normativeReference?.trim()) {
    tags.push(item.normativeReference.trim());
  }
  return tags;
}

/**
 * Strips any accidental currency amounts from free-text descriptions/notes before
 * placing them onto the strictly price-free Work Order document.
 */
function stripPricesFromWorkOrderText(text: string): string {
  return text
    .replace(/\d+(?:[.,]\d+)?\s*€/g, '[importe omitido]')
    .replace(/€\s*\d+(?:[.,]\d+)?/g, '[importe omitido]')
    .trim();
}

export function buildWorkOrderPdfData(
  estimate: Estimate,
  auditReport?: TechnicalAuditReport,
  options: WorkOrderPdfOptions = {}
): WorkOrderPdfData {
  const includePassThroughWalls = Boolean(options.includePassThroughWalls);
  const legalTerms = resolveEffectiveLegalTerms(estimate);
  const meta = buildHeaderMeta(estimate, legalTerms);
  const audit = auditReport ?? runTechnicalAudit(estimate);

  const locationGroupMap = new Map<string, WorkOrderLocationGroup>();
  const materialMap = new Map<
    string,
    {
      key: string;
      name: string;
      unit: string;
      totalQtyDec: Decimal;
      disciplines: Set<Discipline>;
      locations: Set<string>;
    }
  >();
  const machineryMap = new Map<
    string,
    {
      key: string;
      name: string;
      unit: string;
      totalQtyDec: Decimal;
      locations: Set<string>;
    }
  >();
  const laborHoursMap = new Map<string, Decimal>();
  const chapterHoursList: WorkOrderChapterLaborRow[] = [];

  for (const chap of estimate.chapters) {
    let chapHoursDec = toDecimal(0);
    for (const item of chap.items) {
      const locationLabel = resolveItemLocationLabel(item);
      const sortOrder = getLocationSortKey(item, estimate.project.buildingStructure);
      const qtyDec = toDecimal(item.quantity);
      const itemDiscipline = item.discipline || chap.discipline;

      const materialSpecs: WorkOrderTaskItem['materialSpecs'] = [];

      for (const comp of item.components) {
        const requiredDec = qtyDec
          .times(toDecimal(comp.yieldQuantity))
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

        if (comp.kind === 'material') {
          const requiredNum = requiredDec.toNumber();
          materialSpecs.push({
            name: comp.resourceName,
            unit: comp.unit,
            totalQuantity: requiredNum,
          });

          const mKey = normalizeMaterialKey(comp.resourceName, comp.unit);
          const existingMat = materialMap.get(mKey);
          if (existingMat) {
            existingMat.totalQtyDec = existingMat.totalQtyDec.plus(requiredDec);
            existingMat.disciplines.add(itemDiscipline);
            existingMat.locations.add(locationLabel);
          } else {
            materialMap.set(mKey, {
              key: mKey,
              name: comp.resourceName.trim(),
              unit: comp.unit.trim() || 'ud',
              totalQtyDec: requiredDec,
              disciplines: new Set([itemDiscipline]),
              locations: new Set([locationLabel]),
            });
          }
        } else if (comp.kind === 'labor') {
          const trade = classifyTradeCategory(comp.resourceName, itemDiscipline);
          const prevHours = laborHoursMap.get(trade) ?? toDecimal(0);
          laborHoursMap.set(trade, prevHours.plus(requiredDec));
          chapHoursDec = chapHoursDec.plus(requiredDec);
        } else if (comp.kind === 'machinery') {
          const maKey = normalizeMaterialKey(comp.resourceName, comp.unit);
          const existingMach = machineryMap.get(maKey);
          if (existingMach) {
            existingMach.totalQtyDec = existingMach.totalQtyDec.plus(requiredDec);
            existingMach.locations.add(locationLabel);
          } else {
            machineryMap.set(maKey, {
              key: maKey,
              name: comp.resourceName.trim(),
              unit: comp.unit.trim() || 'ud',
              totalQtyDec: requiredDec,
              locations: new Set([locationLabel]),
            });
          }
        }
      }

      const task: WorkOrderTaskItem = {
        id: item.id,
        code: item.code,
        chapterCode: chap.code,
        chapterName: chap.name,
        discipline: itemDiscipline,
        name: stripPricesFromWorkOrderText(item.name),
        description: stripPricesFromWorkOrderText(item.description),
        unit: item.unit,
        quantity: item.quantity,
        locationLabel,
        technicalTags: buildWorkOrderTechnicalTags(item),
        normativeReference: item.normativeReference,
        materialSpecs,
      };

      const existingGroup = locationGroupMap.get(locationLabel);
      if (existingGroup) {
        existingGroup.tasks.push(task);
        existingGroup.sortOrder = Math.min(existingGroup.sortOrder, sortOrder);
      } else {
        locationGroupMap.set(locationLabel, {
          id: `wo-loc-${locationGroupMap.size + 1}`,
          locationLabel,
          sortOrder,
          tasks: [task],
        });
      }
    }

    const chHours = chapHoursDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
    if (chHours > 0) {
      chapterHoursList.push({
        chapterCode: chap.code,
        chapterName: stripPricesFromWorkOrderText(chap.name),
        totalHours: chHours,
        estimatedWorkdays8h: chapHoursDec
          .dividedBy(8)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toNumber(),
      });
    }
  }

  const locationGroups = Array.from(locationGroupMap.values()).sort(
    (a, b) => a.sortOrder - b.sortOrder || a.locationLabel.localeCompare(b.locationLabel, 'es')
  );

  const consolidatedMaterials: ConsolidatedMaterialRow[] = Array.from(materialMap.values())
    .map((m) => ({
      key: m.key,
      name: m.name,
      unit: m.unit,
      totalQuantity: m.totalQtyDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      disciplines: Array.from(m.disciplines),
      locations: Array.from(m.locations),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const consolidatedMachinery: ConsolidatedMachineryRow[] = Array.from(machineryMap.values())
    .map((m) => ({
      key: m.key,
      name: m.name,
      unit: m.unit,
      totalQuantity: m.totalQtyDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      locations: Array.from(m.locations),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  let totalHoursDec = toDecimal(0);
  for (const hrs of laborHoursMap.values()) {
    totalHoursDec = totalHoursDec.plus(hrs);
  }
  const totalLaborHours = totalHoursDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();

  const laborByTrade: ConsolidatedLaborRow[] = Array.from(laborHoursMap.entries())
    .map(([tradeCategory, hrsDec]) => {
      const totalHours = hrsDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
      const estimatedWorkdays8h = hrsDec
        .dividedBy(8)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toNumber();
      const sharePercentage = totalHoursDec.greaterThan(0)
        ? hrsDec
            .dividedBy(totalHoursDec)
            .times(100)
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
            .toNumber()
        : 0;
      return {
        tradeCategory,
        totalHours,
        estimatedWorkdays8h,
        sharePercentage,
      };
    })
    .sort((a, b) => b.totalHours - a.totalHours);

  // Exclude fiscal_coherence findings because they contain prices/margins/euros
  const auditAlerts: WorkOrderAuditAlert[] = audit.findings
    .filter(
      (f: TechnicalAuditFinding) =>
        (f.category === 'rebt' || f.category === 'cte' || f.category === 'rite') &&
        f.severity !== 'ok'
    )
    .map((f) => ({
      id: f.id,
      category: f.category as 'rebt' | 'cte' | 'rite',
      severity: f.severity as 'critical' | 'warning',
      normativeRef: f.normativeRef,
      title: stripPricesFromWorkOrderText(f.title),
      description: stripPricesFromWorkOrderText(f.description),
      affectedZone: f.affectedChapterOrRoom,
      acknowledged: f.acknowledged,
    }));

  const isLaborOnlyMode = Boolean(
    estimate.financials.laborOnlyMode ||
      (estimate.financials.clientSuppliedMaterials && consolidatedMaterials.length === 0)
  );

  const fpSummary = buildFloorplanSummaryMetrics(estimate);
  let floorplanAnnex: WorkOrderFloorplanAnnex | undefined;

  if (fpSummary && estimate.floorplanProject) {
    const fp = estimate.floorplanProject;
    const contingencyPct = fp.contingencyPercent ?? 10;
    const snapshots: FloorplanPdfSnapshotItem[] = (fp.snapshots ?? []).map((snap) => ({
      id: snap.id,
      floorName: stripPricesFromWorkOrderText(snap.floorName),
      mode: snap.mode,
      label: stripPricesFromWorkOrderText(snap.label),
      dataUrl: snap.dataUrl,
      createdAt: snap.createdAt,
    }));

    const wallStakeoutRows: WorkOrderWallStakeoutRow[] = [];
    const vectorFloorPlans: WorkOrderVectorFloorPlan[] = [];
    const allVectorElevations: WorkOrderVectorWallElevation[] = [];

    for (const floor of fp.floors) {
      const fRooms = fp.rooms.filter((r) => r.floorId === floor.id);
      const fOpenings = fp.openings.filter((o) => o.floorId === floor.id);
      const fMep = fp.mepElements.filter((m) => m.floorId === floor.id);
      if (fRooms.length === 0 && fMep.length === 0) continue;

      const routing = computeFloorplanRouting(
        floor,
        fRooms,
        fOpenings,
        fMep,
        contingencyPct
      );

      if (fRooms.length > 0) {
        let floorAreaDec = toDecimal(0);
        const wallSegsByRoomId = new Map(
          fRooms.map((rm) => [rm.id, getWallSegments(rm.polygon)])
        );
        const vectorRooms: WorkOrderVectorFloorRoom[] = fRooms.map((room) => {
          const areaM2 = toDecimal(calculatePolygonAreaM2(room.polygon))
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
            .toNumber();
          floorAreaDec = floorAreaDec.plus(areaM2);
          return {
            id: room.id,
            name: stripPricesFromWorkOrderText(room.name),
            polygon: room.polygon,
            centroid: getPolygonCentroid(room.polygon),
            areaM2,
            hasFalseCeiling: resolveRoomHasFalseCeiling(room, floor),
          };
        });

        vectorFloorPlans.push({
          floorId: floor.id,
          floorName: stripPricesFromWorkOrderText(floor.name),
          routingMode: floor.routingMode ?? 'floor',
          totalAreaM2: floorAreaDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
          rooms: vectorRooms,
          openings: fOpenings
            .filter((op) => op.kind === 'door' || op.kind === 'passage' || op.kind === 'window')
            .map((op) => {
              const seg =
                op.roomId && op.wallIndex !== undefined
                  ? wallSegsByRoomId.get(op.roomId)?.[op.wallIndex]
                  : undefined;
              let ux = 1;
              let uy = 0;
              if (seg && seg.lengthCm > 0) {
                ux = (seg.end.x - seg.start.x) / seg.lengthCm;
                uy = (seg.end.y - seg.start.y) / seg.lengthCm;
              }
              const half = Math.max(15, op.widthCm / 2);
              return {
                id: op.id,
                kind: op.kind,
                x: op.x,
                y: op.y,
                widthCm: op.widthCm,
                x1: op.x - ux * half,
                y1: op.y - uy * half,
                x2: op.x + ux * half,
                y2: op.y + uy * half,
              };
            }),
          mepMarkers: fMep.map((el) => ({
            id: el.id,
            shortCode: MEP_CATALOG_BY_TYPE[el.type]?.shortCode ?? 'MEP',
            trade: el.trade,
            x: el.x,
            y: el.y,
          })),
          routes: routing.segments
            .filter((seg) => seg.points.length >= 2)
            .map((seg) => ({
              id: seg.id,
              trade: seg.trade,
              kind: seg.kind,
              points: seg.points,
              diameterMm: seg.diameterMm,
            })),
        });
      }

      if (fRooms.length > 0 && fMep.length > 0) {
        const sheets = buildFloorWallElevations(
          floor,
          fRooms,
          fOpenings,
          fMep,
          routing
        );

        for (const sheet of sheets) {
          const sanitizedSheet: WallElevationSheet = {
            ...sheet,
            roomName: stripPricesFromWorkOrderText(sheet.roomName),
            wallLabel: stripPricesFromWorkOrderText(sheet.wallLabel),
            openings: sheet.openings.map((op) => ({
              ...op,
              label: stripPricesFromWorkOrderText(op.label),
            })),
            items: sheet.items.map((it) => ({
              ...it,
              label: stripPricesFromWorkOrderText(it.label),
              circuitOrTubeSpec: stripPricesFromWorkOrderText(it.circuitOrTubeSpec),
            })),
            routes: sheet.routes.map((rt) => ({
              ...rt,
              label: stripPricesFromWorkOrderText(rt.label),
            })),
            sharedChases: sheet.sharedChases.map((sc) => ({
              ...sc,
              spec: stripPricesFromWorkOrderText(sc.spec),
            })),
          };

          allVectorElevations.push({
            floorName: stripPricesFromWorkOrderText(floor.name),
            sheet: sanitizedSheet,
          });

          for (const item of sanitizedSheet.items) {
            wallStakeoutRows.push({
              floorName: stripPricesFromWorkOrderText(floor.name),
              roomName: sanitizedSheet.roomName,
              wallLabel: sanitizedSheet.wallLabel,
              ceilingModeLabel: sanitizedSheet.hasFalseCeiling ? 'Falso techo' : 'Rozas',
              elementLabel: `${item.shortCode} · ${item.label}`,
              circuitOrTubeSpec: item.circuitOrTubeSpec,
              xFromLeftCm: Math.round(item.xFromLeftCm),
              heightFromFloorCm: Math.round(item.heightFromFloorCm),
            });
          }
        }
      }
    }

    // Ordenar estancias con mecanismos primero y por estancia/pared
    allVectorElevations.sort((a, b) => {
      const aHas = a.sheet.items.length > 0 ? 0 : 1;
      const bHas = b.sheet.items.length > 0 ? 0 : 1;
      if (aHas !== bHas) return aHas - bHas;
      const floorCmp = a.floorName.localeCompare(b.floorName, 'es');
      if (floorCmp !== 0) return floorCmp;
      const roomCmp = a.sheet.roomName.localeCompare(b.sheet.roomName, 'es');
      if (roomCmp !== 0) return roomCmp;
      return a.sheet.wallIndex - b.sheet.wallIndex;
    });

    const elevationsWithItems = allVectorElevations.filter(
      (ev) => ev.sheet.items.length > 0
    );
    const selectedVectorElevations =
      !includePassThroughWalls && elevationsWithItems.length > 0
        ? elevationsWithItems
        : allVectorElevations;

    if (
      snapshots.length > 0 ||
      wallStakeoutRows.length > 0 ||
      vectorFloorPlans.length > 0 ||
      selectedVectorElevations.length > 0
    ) {
      floorplanAnnex = {
        summary: fpSummary,
        snapshots,
        wallStakeoutRows,
        vectorFloorPlans,
        vectorElevations: selectedVectorElevations,
        totalElevationsWithItemsCount: elevationsWithItems.length,
        totalElevationsAllCount: allVectorElevations.length,
        includePassThroughWalls,
      };
    }
  }

  return {
    documentTitle: 'ORDEN DE TRABAJO / HOJA DE OBRA',
    noPriceNotice:
      'DOCUMENTO TÉCNICO PARA EJECUCIÓN EN OBRA — SIN VALORACIÓN ECONÓMICA NI PRECIOS',
    meta,
    isLaborOnlyMode,
    locationGroups,
    consolidatedMaterials,
    consolidatedMachinery,
    laborByTrade,
    laborByChapter: chapterHoursList,
    totalLaborHours,
    auditAlerts,
    technicalNotes: stripPricesFromWorkOrderText(
      estimate.technicalAudit?.technicalNotes ?? ''
    ),
    floorplanAnnex,
  };
}

// ── RESPALDO LOCAL-FIRST JSON (EXPORTAR / IMPORTAR EXPEDIENTE) ──────────────

export function serializeEstimateBackupJson(estimate: Estimate): string {
  const payload: EstimateJsonBackupPayload = {
    format: 'ribax-estimate-backup',
    schemaVersion: '1.0.0',
    exportedAt: new Date().toISOString(),
    estimate,
  };
  return JSON.stringify(payload, null, 2);
}

function isValidEstimateCandidate(obj: unknown): obj is Estimate {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as Record<string, unknown>;
  const project = candidate.project as Record<string, unknown> | undefined;
  const client = candidate.client as Record<string, unknown> | undefined;
  const installer = candidate.installer as Record<string, unknown> | undefined;
  const financials = candidate.financials as Record<string, unknown> | undefined;

  return (
    typeof candidate.id === 'string' &&
    Boolean(project && typeof project === 'object' && typeof project.referenceNumber === 'string') &&
    Boolean(client && typeof client === 'object') &&
    Boolean(installer && typeof installer === 'object') &&
    Array.isArray(candidate.chapters) &&
    Boolean(financials && typeof financials === 'object')
  );
}

export function parseEstimateBackupJson(rawJson: string): Estimate {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('El archivo seleccionado no contiene un JSON válido.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Estructura de respaldo JSON no reconocida.');
  }

  const record = parsed as Record<string, unknown>;
  let candidate: unknown = null;

  if (record.format === 'ribax-estimate-backup' && isValidEstimateCandidate(record.estimate)) {
    candidate = record.estimate;
  } else if (isValidEstimateCandidate(record)) {
    candidate = record;
  } else if (Array.isArray(record.estimates) && isValidEstimateCandidate(record.estimates[0])) {
    candidate = record.estimates[0];
  }

  if (!candidate || !isValidEstimateCandidate(candidate)) {
    throw new Error(
      'El JSON no corresponde a un presupuesto válido de RIBAX (faltan proyecto, capítulos o datos REA).'
    );
  }

  const projectInfo: ProjectInfo = {
    ...candidate.project,
    updatedAt: new Date().toISOString(),
  };

  return recalculateEstimateFinancials({
    ...candidate,
    project: projectInfo,
  });
}
