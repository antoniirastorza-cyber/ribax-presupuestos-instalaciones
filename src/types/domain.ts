/**
 * REA (Resources - Events - Agents) Domain Model for RIBAX
 * Standards: Spain Electrical (REBT), Plumbing (CTE DB-HS 4/5), HVAC (RITE)
 */

import type { FloorplanProject } from '../features/floorplan-sandbox/types/floorplan';

export type Discipline = 'electricidad' | 'fontaneria' | 'climatizacion' | 'general';
export type MechanismGama = 'baja' | 'media' | 'alta';
export type LineItemSourceOrigin =
  | 'manual'
  | 'room_configurator'
  | 'measurement_import'
  | 'floorplan';
export type MeasurementWorkspaceMode = 'modeA' | 'modeB';
export type EstimateStepNumber = 1 | 2 | 3 | 4 | 5;
export type EstimateStatus =
  | 'draft'
  | 'sent'
  | 'reviewed'
  | 'approved'
  | 'rejected'
  | 'in_progress'
  | 'completed';

export type UserRole = 'superadmin' | 'admin' | 'user';

export interface UserPermissions {
  canViewAllEstimates: boolean;
  canEditAllEstimates: boolean;
  canAccessAdminCatalog: boolean;
  canAccessAdminCompanies: boolean;
  canAccessCloudAndAi: boolean;
  canManageUsers: boolean;
}

export interface UserProfileRecord {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string | null;
  role: UserRole;
  permissions: UserPermissions;
  active: boolean;
  createdAt: string;
  lastLoginAt: string;
  updatedAt: string;
}

export interface PendingUserInvite {
  email: string;
  displayName?: string;
  role: UserRole;
  permissions: UserPermissions;
  active: boolean;
  invitedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RoomDimensions {
  areaM2?: number;
  heightM?: number;
  volumeM3?: number;
  estimatedFrigorias?: number;
  estimatedKw?: number;
}

// ── REA: AGENTS ─────────────────────────────────────────────────────────────

export interface ClientAgent {
  id: string;
  name: string;
  nifCif: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  postalCode: string;
}

export interface InstallerAgent {
  id: string;
  companyName: string;
  cif: string;
  installerNumber: string; // Número de registro de instalador autorizado
  specialties: Discipline[];
  email: string;
  phone: string;
  address: string;
  city: string;
  postalCode: string;
  bankAccount?: string;
  logoDataUrl?: string;
  logoWidthPx?: number;
  logoHeightPx?: number;
}

// ── REA: RESOURCES ──────────────────────────────────────────────────────────

export type ResourceKind = 'material' | 'labor' | 'machinery';

export interface BaseResource {
  id: string;
  code: string;
  name: string;
  unit: string; // m, m², m³, ud, h, pa
  discipline: Discipline;
  kind: ResourceKind;
  costPrice: number; // Precio base de adquisición o coste hora bruto
  description?: string;
}

export interface MaterialResource extends BaseResource {
  kind: 'material';
  brand?: string;
  reference?: string;
  supplierName?: string;
  supplierDiscount: number; // Porcentaje de descuento sobre tarifa (0 a 100)
  wasteRatio: number; // Factor de merma / desperdicio km (ej. 1.05 = 5% merma)
}

export interface LaborResource extends BaseResource {
  kind: 'labor';
  categoryRole: 'oficial_1' | 'oficial_2' | 'ayudante' | 'peon' | 'tecnico';
  hourlyRate: number; // Coste empresa por hora
}

export interface MachineryResource extends BaseResource {
  kind: 'machinery';
  ratePerDayOrUnit: number;
}

export type EconomicResource = MaterialResource | LaborResource | MachineryResource;

// ── DESCOMPUESTOS & PARTIDAS ───────────────────────────────────────────────

export interface BreakdownComponent {
  id: string;
  resourceId: string;
  resourceName: string;
  kind: ResourceKind;
  unit: string;
  yieldQuantity: number; // Rendimiento por unidad de partida
  unitCost: number; // Coste unitario de coste directo (neto adquisición)
  totalCost: number; // yieldQuantity * unitCost
  listPrice?: number; // PVP tarifa sin descuento de distribuidor / Base Mercado
  discountPct?: number; // % descuento comercial (0-95)
  priceSource?: string; // Origen tarifa: 'Base Mercado', 'Saltoki', 'Sonepar', etc.
}

export interface LineItem {
  id: string;
  code: string;
  name: string;
  description: string;
  unit: string;
  quantity: number;
  unitCost: number; // Coste directo unitario (CD)
  unitPrice: number; // Precio de venta unitario (PVU)
  totalCost: number; // quantity * unitCost
  totalPrice: number; // quantity * unitPrice
  discipline: Discipline;
  components: BreakdownComponent[]; // Descompuesto analítico
  parametricAssemblyId?: string; // Si proviene de un kit
  normativeReference?: string; // ej: ITC-BT-19, CTE DB-HS 4
  zone?: string; // Estancia / Zona, ej. "Salón", "Cocina", "Baño Planta Baja", etc.
  levelId?: string; // Id de la planta (ej. "lvl-pb", "lvl-1")
  levelName?: string; // Nombre de la planta (ej. "Planta Baja", "Planta 1ª")
  unitId?: string; // Id de la vivienda/unidad (ej. "u-1a")
  unitName?: string; // Nombre de la vivienda/unidad (ej. "1ºA", "Local 1")
  locationPath?: string; // Ruta completa: ej. "Planta 1ª › Piso 1ºA › Cocina"
  mechanismGama?: MechanismGama; // Gama de mecanismos (baja, media, alta)
  roomDimensions?: RoomDimensions; // Dimensiones y potencia térmica de la estancia
  sourceOrigin?: LineItemSourceOrigin; // Trazabilidad de origen de la partida (Modo A, importador o Modo B 2D/3D)
}

export interface Chapter {
  id: string;
  code: string; // C01, C02...
  name: string;
  discipline: Discipline;
  items: LineItem[];
  subtotalCost: number;
  subtotalPrice: number;
}

// ── ENSAMBLAJES PARAMÉTRICOS (KITS) ────────────────────────────────────────

export interface AssemblyParameterDefinition {
  key: string;
  label: string;
  defaultValue: number;
  min?: number;
  max?: number;
  unit: string;
}

export interface AssemblyComponentRule {
  id: string;
  resource: EconomicResource;
  quantityFormula: string; // Expresión segura evaluada por el motor (ej: "length * 1.05 + 2")
  notes?: string;
}

export interface ParametricAssembly {
  id: string;
  code: string;
  name: string;
  description: string;
  discipline: Discipline;
  parameters: AssemblyParameterDefinition[];
  components: AssemblyComponentRule[];
}

// ── REA: EVENTS (PRESUPUESTO / QUOTE EVENT) ─────────────────────────────────

export type VatRegimeType = 'general_21' | 'reducido_10' | 'isp_0';

export type FinancialScenarioId = 'base' | 'with_contingency';

export type MaterialDiscountPolicy = 'retain_discount_on_pvp' | 'pass_discount_to_client';

export interface FinancialLadder {
  directCost: number; // Suma de costes directos (CD)
  indirectCostPercentage: number; // % CI (ej: 5%)
  indirectCostAmount: number; // CD * % CI
  overheadPercentage: number; // % Gastos Generales (13%)
  overheadAmount: number; // (CD + CI) * % GG
  industrialProfitPercentage: number; // % Beneficio Industrial (6%)
  industrialProfitAmount: number; // (CD + CI) * % BI
  netTaxBase: number; // Base imponible antes de impuestos
  vatType: VatRegimeType;
  vatPercentage: number; // 21, 10 o 0 (ISP)
  vatAmount: number;
  totalWithTax: number;
  materialCostTotal: number; // Coste total de materiales aportados
  materialCostRatio: number; // Ratio de materiales sobre Base Imponible
  isAeatReduced10Valid: boolean; // costeMateriales <= 0.40 * baseImponible y requisitos legales
  clientSuppliedMaterials: boolean; // Si el cliente aporta los materiales
  // Campos extendidos para Paso 3 (Márgenes comerciales, desglose CD y evaluador AEAT)
  laborCostTotal?: number; // Coste total de mano de obra directa
  laborHoursTotal?: number; // Horas totales de mano de obra directa
  machineryCostTotal?: number; // Coste total de maquinaria / equipos / otros CD
  executionCost?: number; // Coste de Ejecución Material = CD + CI
  grossSaleSubtotal?: number; // Subtotal de venta antes de descuento comercial (CD + CI + GG + BI)
  commercialDiscountPercentage?: number; // % descuento comercial global sobre venta
  commercialDiscountAmount?: number; // Importe del descuento comercial global
  grossMarginAmount?: number; // Margen bruto real = Base Imponible - CD
  grossMarginOnSalePercentage?: number; // % margen bruto sobre venta (Base Imponible)
  grossMarginOnCostPercentage?: number; // % margen bruto sobre coste directo (CD)
  netProfitAmount?: number; // Beneficio neto real = Base Imponible - (CD + CI + GG)
  netProfitOnSalePercentage?: number; // % beneficio neto sobre venta (Base Imponible)
  netProfitOnCostPercentage?: number; // % beneficio neto sobre coste empresa (CD + CI + GG)
  aeatIsNaturalPersonOrCommunity?: boolean; // Requisito 1 AEAT: particular o comunidad de propietarios
  aeatDwellingOverTwoYears?: boolean; // Requisito 2 AEAT: vivienda > 2 años
  // Campos Hito 7: Imprevistos de obra, comparador de escenarios y modo Solo Mano de Obra
  contingencyPct?: number; // % de imprevistos configurado (ej: 6%)
  contingencyAmount?: number; // Importe de imprevistos aplicado en el escenario activo
  executionCostWithContingency?: number; // CD + CI + Imprevistos
  activeScenario?: FinancialScenarioId; // 'base' (0% imprevistos) | 'with_contingency'
  laborOnlyMode?: boolean; // true cuando el presupuesto es Solo Mano de Obra (materiales = 0 €)
  // Campos FIX 2.4.4: Retención de descuento de distribuidores/catálogo sobre PVP
  materialDiscountPolicy?: MaterialDiscountPolicy; // default: 'retain_discount_on_pvp'
  grossMaterialCostTotal?: number; // Valor materiales a PVP tarifa antes de descuentos
  materialDiscountSavings?: number; // Ahorro comercial retenido = max(0, grossMaterialCostTotal - materialCostTotal)
  averageMaterialDiscountPct?: number; // % descuento medio efectivo en materiales
  saleDirectCost?: number; // CD base usado para calcular oferta al cliente (PVP mat + MO + MAQ si retiene dto.)
}

// ── ESTRUCTURA DEL INMUEBLE Y CONDICIONES LEGALES ─────────────────────────

export type PropertyType =
  | 'single_flat'
  | 'duplex'
  | 'house'
  | 'building'
  | 'commercial_industrial';

export interface BuildingUnit {
  id: string;
  name: string; // ej. "1ºA", "1ºB", "Local 1", "Piso Principal"
  kind: 'dwelling' | 'commercial' | 'common_area';
}

export interface BuildingLevel {
  id: string;
  name: string; // ej. "Planta Baja", "Planta 1ª", "Planta 2ª", "Ático"
  orderIndex: number;
  units: BuildingUnit[];
}

export interface BuildingStructure {
  propertyType: PropertyType;
  hasBasementGarage: boolean;
  hasCommonAreas: boolean;
  levels: BuildingLevel[];
  commonAreaName?: string; // ej. "Zonas Comunes (Portal, Escalera, Contadores)"
}

export interface LegalTerms {
  validityDays: number;
  equipmentWarrantyMonths: number;
  workmanshipWarrantyMonths: number;
  exclusions: string[];
  paymentTerms: string;
  extraWorksClause: string;
  customClauses?: string[];
}

export interface ProjectInfo {
  id: string;
  referenceNumber: string;
  title: string;
  description?: string;
  siteAddress: string;
  city: string;
  postalCode: string;
  createdAt: string;
  updatedAt: string;
  validUntilDays: number; // típicamente 30 días
  buildingStructure?: BuildingStructure;
}

// ── AUDITORÍA TÉCNICA (PASO 4) ──────────────────────────────────────────────

export type AuditCategory = 'rebt' | 'cte' | 'rite' | 'fiscal_coherence';
export type AuditSeverity = 'critical' | 'warning' | 'ok';

export interface AiAuditSuggestion {
  id: string;
  category: AuditCategory | 'general';
  priority: 'alta' | 'media' | 'baja';
  title: string;
  detail: string;
  affectedZone?: string;
}

export interface AiAuditReview {
  summary: string;
  suggestions: AiAuditSuggestion[];
  generatedAt: string;
  modelUsed: string;
}

export interface TechnicalAuditState {
  acknowledgedFindingIds: string[];
  technicalNotes: string;
  lastAiReview?: AiAuditReview;
  updatedAt?: string;
}

export interface Estimate {
  id: string;
  version: number;
  status: EstimateStatus;
  lastActiveStep?: EstimateStepNumber;
  ownerUid?: string;
  ownerEmail?: string;
  ownerName?: string;
  project: ProjectInfo;
  client: ClientAgent;
  installer: InstallerAgent;
  chapters: Chapter[];
  financials: FinancialLadder;
  legalTerms?: LegalTerms;
  technicalAudit?: TechnicalAuditState;
  activeMeasurementMode?: MeasurementWorkspaceMode;
  floorplanProject?: FloorplanProject;
  floorplanLastSyncedAt?: string;
}
