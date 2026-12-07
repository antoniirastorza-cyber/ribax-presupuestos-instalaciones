import Decimal from 'decimal.js';
import type {
  BreakdownComponent,
  Chapter,
  Discipline,
  Estimate,
  LineItem,
} from '../../types/domain';
import type {
  FloorplanProject,
  MepElement2D,
} from '../../features/floorplan-sandbox/types/floorplan';
import { calculatePolygonAreaM2 } from '../../features/floorplan-sandbox/lib/geometry';
import { computeFloorplanRouting } from '../../features/floorplan-sandbox/lib/routing-engine';
import {
  BASE_COMPONENTS_CATALOG,
  applyAdminCostsToLineItems,
  type BaseCatalogComponent,
  type CatalogAdminContext,
} from '../catalog/base-catalog';
import { multiplyMoney, roundMoney, sumMoney, toDecimal } from '../math/money';
import { recalculateEstimateFinancials } from '../math/pricing-ladder';

export type FloorplanSyncMode = 'replace_floorplan_items' | 'append';

export interface FloorplanSyncOptions {
  mode?: FloorplanSyncMode;
  adminContext?: CatalogAdminContext;
}

export interface FloorplanSyncSummary {
  itemsGenerated: number;
  chaptersTouched: Discipline[];
  totalFloors: number;
  totalAreaM2: number;
  replacedFloorplanItems: number;
}

export interface FloorplanSyncResult {
  estimate: Estimate;
  summary: FloorplanSyncSummary;
}

const CATALOG_BY_ID = new Map<string, BaseCatalogComponent>(
  BASE_COMPONENTS_CATALOG.map((c) => [c.resourceId, c])
);

const DEFAULT_LABOR_RATES_MAP: Record<'elec' | 'font' | 'frig', { id: string; name: string; rate: number }> = {
  elec: { id: 'lr-elec', name: 'Oficial 1ª Electricista', rate: 28.0 },
  font: { id: 'lr-font', name: 'Oficial 1ª Fontanero', rate: 27.5 },
  frig: { id: 'lr-frig', name: 'Oficial 1ª Frigorista / Climatización', rate: 32.0 },
};

const CHAPTER_DEFAULTS: Record<Discipline, { name: string }> = {
  electricidad: { name: 'Instalación Eléctrica (Plano 2D/3D · REBT)' },
  fontaneria: { name: 'Fontanería, ACS y Saneamiento (Plano 2D/3D · CTE)' },
  climatizacion: { name: 'Climatización y Calefacción (Plano 2D/3D · RITE)' },
  general: { name: 'Instalaciones Generales (Plano 2D/3D)' },
};

function makeMatComponent(
  itemId: string,
  resourceId: string,
  yieldQuantity: number,
  idx: number
): BreakdownComponent {
  const catalogItem = CATALOG_BY_ID.get(resourceId);
  const resourceName = catalogItem?.name ?? resourceId;
  const unit = catalogItem?.unit ?? 'ud';
  const unitCost = roundMoney(catalogItem?.baseMarketPrice ?? 0);
  const totalCost = roundMoney(toDecimal(yieldQuantity).times(toDecimal(unitCost)));

  return {
    id: `${itemId}-mat-${idx}`,
    resourceId,
    resourceName,
    kind: 'material',
    unit,
    yieldQuantity,
    unitCost,
    totalCost,
  };
}

function makeLaborComponent(
  itemId: string,
  trade: 'elec' | 'font' | 'frig',
  yieldHours: number,
  idx: number
): BreakdownComponent {
  const def = DEFAULT_LABOR_RATES_MAP[trade];
  const unitCost = roundMoney(def.rate);
  const totalCost = roundMoney(toDecimal(yieldHours).times(toDecimal(unitCost)));

  return {
    id: `${itemId}-mo-${idx}`,
    resourceId: def.id,
    resourceName: def.name,
    kind: 'labor',
    unit: 'h',
    yieldQuantity: yieldHours,
    unitCost,
    totalCost,
  };
}

interface DraftFloorplanLineSpec {
  idKey: string;
  code: string;
  name: string;
  description: string;
  unit: string;
  quantity: number;
  discipline: Discipline;
  normativeReference: string;
  materials: Array<{ resourceId: string; yieldQuantity: number }>;
  laborTrade: 'elec' | 'font' | 'frig';
  laborHoursPerUnit: number;
  roomDimensions?: LineItem['roomDimensions'];
}

function buildLineItemFromSpec(
  spec: DraftFloorplanLineSpec,
  stamp: string
): LineItem {
  const itemId = `fp-${spec.idKey}-${stamp}`;
  const components: BreakdownComponent[] = [
    ...spec.materials.map((m, idx) =>
      makeMatComponent(itemId, m.resourceId, m.yieldQuantity, idx + 1)
    ),
    makeLaborComponent(
      itemId,
      spec.laborTrade,
      spec.laborHoursPerUnit,
      spec.materials.length + 1
    ),
  ];

  const unitCost = sumMoney(...components.map((c) => c.totalCost));
  const totalCost = multiplyMoney(unitCost, spec.quantity);

  return {
    id: itemId,
    code: spec.code,
    name: spec.name,
    description: spec.description,
    unit: spec.unit,
    quantity: spec.quantity,
    unitCost,
    unitPrice: unitCost,
    totalCost,
    totalPrice: totalCost,
    discipline: spec.discipline,
    components,
    normativeReference: spec.normativeReference,
    levelName: 'Plano 2D/3D',
    zone: 'Medición de Plano',
    locationPath: 'Plano 2D/3D › Medición Global',
    roomDimensions: spec.roomDimensions,
    sourceOrigin: 'floorplan',
  };
}

function roundQuantity2(val: Decimal): number {
  return val.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

function countMep(elements: MepElement2D[], predicate: (el: MepElement2D) => boolean): number {
  return elements.filter(predicate).length;
}

/**
 * Calcula las mediciones reales sobre todas las plantas del `FloorplanProject`,
 * genera partidas trazables (`sourceOrigin: 'floorplan'`) mapeadas al catálogo
 * oficial, aplica tarifas Admin / Solo Mano de Obra y recalcula la escalera REA.
 */
export function syncFloorplanToEstimate(
  estimate: Estimate,
  floorplanProject: FloorplanProject,
  options: FloorplanSyncOptions = {}
): FloorplanSyncResult {
  const mode: FloorplanSyncMode = options.mode ?? 'replace_floorplan_items';
  const contingencyPercent = floorplanProject.contingencyPercent ?? 10;

  let totalAreaDec = toDecimal(0);
  let elecC1GrossDec = toDecimal(0);
  let elecC2GrossDec = toDecimal(0);
  let waterAfGrossDec = toDecimal(0);
  let waterAcsGrossDec = toDecimal(0);
  let drain32GrossDec = toDecimal(0);
  let drain40GrossDec = toDecimal(0);
  let drain50GrossDec = toDecimal(0);
  let drain110GrossDec = toDecimal(0);
  let drainFallbackGrossDec = toDecimal(0);
  let climaRefrigGrossDec = toDecimal(0);
  let climaHeatingGrossDec = toDecimal(0);
  let plumbingFixingsTotal = 0;
  let climaFixingsTotal = 0;

  for (const floor of floorplanProject.floors) {
    const fRooms = floorplanProject.rooms.filter((r) => r.floorId === floor.id);
    const fOpenings = floorplanProject.openings.filter((o) => o.floorId === floor.id);
    const fMep = floorplanProject.mepElements.filter((m) => m.floorId === floor.id);

    for (const room of fRooms) {
      totalAreaDec = totalAreaDec.plus(calculatePolygonAreaM2(room.polygon));
    }

    const routing = computeFloorplanRouting(
      floor,
      fRooms,
      fOpenings,
      fMep,
      contingencyPercent
    );
    const t = routing.takeoff.totals;

    elecC1GrossDec = elecC1GrossDec.plus(t.elecC1GrossM);
    elecC2GrossDec = elecC2GrossDec.plus(t.elecC2GrossM);
    waterAfGrossDec = waterAfGrossDec.plus(t.waterAfGrossM);
    waterAcsGrossDec = waterAcsGrossDec.plus(t.waterAcsGrossM);
    if (t.drainPvcByDiameter) {
      drain32GrossDec = drain32GrossDec.plus(t.drainPvcByDiameter.d32GrossM);
      drain40GrossDec = drain40GrossDec.plus(t.drainPvcByDiameter.d40GrossM);
      drain50GrossDec = drain50GrossDec.plus(t.drainPvcByDiameter.d50GrossM);
      drain110GrossDec = drain110GrossDec.plus(t.drainPvcByDiameter.d110GrossM);
    } else {
      drainFallbackGrossDec = drainFallbackGrossDec.plus(t.drainPvcGrossM);
    }
    climaRefrigGrossDec = climaRefrigGrossDec.plus(t.climaRefrigGrossM);
    climaHeatingGrossDec = climaHeatingGrossDec.plus(t.climaHeatingGrossM);
    plumbingFixingsTotal += t.plumbingFixingsCount;
    climaFixingsTotal += t.climaFixingsCount;
  }

  const totalAreaM2 = roundQuantity2(totalAreaDec);
  const allMep = floorplanProject.mepElements;
  const specs: DraftFloorplanLineSpec[] = [];

  // ── 1. ELECTRICIDAD (REBT) ────────────────────────────────────────────────
  const elecC1M = roundQuantity2(elecC1GrossDec);
  if (elecC1M > 0) {
    specs.push({
      idKey: 'el-c1',
      code: 'PL-EL-01',
      name: 'Canalización y cableado Circuito C1 Alumbrado (1,5 mm²)',
      description:
        'Tubo corrugado M16 libre de halógenos y terna de conductores H07Z1-K 3×1,5 mm² según trazado en plano.',
      unit: 'm',
      quantity: elecC1M,
      discipline: 'electricidad',
      normativeReference: 'REBT ITC-BT-19 / ITC-BT-25',
      materials: [
        { resourceId: 'res-tubo-m16', yieldQuantity: 1 },
        { resourceId: 'res-cable-15', yieldQuantity: 3 },
      ],
      laborTrade: 'elec',
      laborHoursPerUnit: 0.12,
    });
  }

  const elecC2M = roundQuantity2(elecC2GrossDec);
  if (elecC2M > 0) {
    specs.push({
      idKey: 'el-c2',
      code: 'PL-EL-02',
      name: 'Canalización y cableado Circuito C2 Fuerza / Tomas (2,5 mm²)',
      description:
        'Tubo corrugado M20 libre de halógenos y terna de conductores H07Z1-K 3×2,5 mm² según trazado en plano.',
      unit: 'm',
      quantity: elecC2M,
      discipline: 'electricidad',
      normativeReference: 'REBT ITC-BT-19 / ITC-BT-25',
      materials: [
        { resourceId: 'res-tubo-m20', yieldQuantity: 1 },
        { resourceId: 'res-cable-25', yieldQuantity: 3 },
      ],
      laborTrade: 'elec',
      laborHoursPerUnit: 0.14,
    });
  }

  const cgmpCount = countMep(allMep, (m) => m.type === 'cgmp');
  if (cgmpCount > 0) {
    const totalSockets = countMep(allMep, (m) => m.type.startsWith('socket_'));
    const useElevada = floorplanProject.rooms.length >= 6 || totalSockets > 20;
    specs.push({
      idKey: 'el-cgmp',
      code: 'PL-EL-03',
      name: useElevada
        ? 'Cuadro General de Mando y Protección CGMP (Electrificación Elevada)'
        : 'Cuadro General de Mando y Protección CGMP (Electrificación Básica)',
      description:
        'Suministro, montaje y conexionado de envolvente CGMP con IGA, diferencial y PIAs según REBT.',
      unit: 'ud',
      quantity: cgmpCount,
      discipline: 'electricidad',
      normativeReference: 'REBT ITC-BT-17 / ITC-BT-25',
      materials: [
        {
          resourceId: useElevada ? 'res-cgmp-elevada' : 'res-cgmp-basica',
          yieldQuantity: 1,
        },
      ],
      laborTrade: 'elec',
      laborHoursPerUnit: 3.5,
    });
  }

  const regCount = countMep(allMep, (m) => m.type === 'junction_box');
  if (regCount > 0) {
    specs.push({
      idKey: 'el-reg',
      code: 'PL-EL-04',
      name: 'Cajas de registro y derivación empotradas con bornas',
      description:
        'Caja empotrable 100×100×45 mm con regletas/bornas de conexión rápida para circuitos C1/C2.',
      unit: 'ud',
      quantity: regCount,
      discipline: 'electricidad',
      normativeReference: 'REBT ITC-BT-21',
      materials: [
        { resourceId: 'res-caja-reg-100', yieldQuantity: 1 },
        { resourceId: 'res-regleta-conex', yieldQuantity: 3 },
      ],
      laborTrade: 'elec',
      laborHoursPerUnit: 0.35,
    });
  }

  const socketCounts: Array<{
    type: MepElement2D['type'];
    ip44: boolean;
    idKey: string;
    code: string;
    name: string;
    resourceId: string;
    hours: number;
  }> = [
    {
      type: 'socket_1',
      ip44: false,
      idKey: 'el-s1',
      code: 'PL-EL-05',
      name: 'Base de enchufe simple 16A 250V empotrada',
      resourceId: 'res-enchufe-std-media',
      hours: 0.25,
    },
    {
      type: 'socket_1',
      ip44: true,
      idKey: 'el-s1-ip44',
      code: 'PL-EL-05B',
      name: 'Base de enchufe simple estanca IP44 16A (zona húmeda)',
      resourceId: 'res-enchufe-ip44-media',
      hours: 0.28,
    },
    {
      type: 'socket_2',
      ip44: false,
      idKey: 'el-s2',
      code: 'PL-EL-06',
      name: 'Base doble de enchufe 16A 250V con marco doble',
      resourceId: 'res-enchufe2-std-media',
      hours: 0.35,
    },
    {
      type: 'socket_2',
      ip44: true,
      idKey: 'el-s2-ip44',
      code: 'PL-EL-06B',
      name: 'Base doble de enchufe estanca IP44 16A (zona húmeda)',
      resourceId: 'res-enchufe2-ip44-media',
      hours: 0.38,
    },
    {
      type: 'socket_3',
      ip44: false,
      idKey: 'el-s3',
      code: 'PL-EL-07',
      name: 'Base triple de enchufe 16A 250V con marco triple',
      resourceId: 'res-enchufe3-std-media',
      hours: 0.45,
    },
    {
      type: 'socket_3',
      ip44: true,
      idKey: 'el-s3-ip44',
      code: 'PL-EL-07B',
      name: 'Base triple de enchufe estanca IP44 16A (zona húmeda)',
      resourceId: 'res-enchufe3-ip44-media',
      hours: 0.48,
    },
    {
      type: 'socket_4',
      ip44: false,
      idKey: 'el-s4',
      code: 'PL-EL-08',
      name: 'Base cuádruple de enchufe 16A 250V con marco cuádruple',
      resourceId: 'res-enchufe4-std-media',
      hours: 0.55,
    },
    {
      type: 'socket_4',
      ip44: true,
      idKey: 'el-s4-ip44',
      code: 'PL-EL-08B',
      name: 'Base cuádruple de enchufe estanca IP44 16A (zona húmeda)',
      resourceId: 'res-enchufe4-ip44-media',
      hours: 0.58,
    },
  ];

  for (const sDef of socketCounts) {
    const qty = countMep(
      allMep,
      (m) => m.type === sDef.type && Boolean(m.ip44) === sDef.ip44
    );
    if (qty > 0) {
      specs.push({
        idKey: sDef.idKey,
        code: sDef.code,
        name: sDef.name,
        description: `Suministro, caja de mecanismo y conexionado de ${sDef.name.toLowerCase()} según plano.`,
        unit: 'ud',
        quantity: qty,
        discipline: 'electricidad',
        normativeReference: sDef.ip44 ? 'REBT ITC-BT-27 / ITC-BT-25' : 'REBT ITC-BT-25',
        materials: [{ resourceId: sDef.resourceId, yieldQuantity: 1 }],
        laborTrade: 'elec',
        laborHoursPerUnit: sDef.hours,
      });
    }
  }

  const mechanismDefs: Array<{
    type: MepElement2D['type'];
    idKey: string;
    code: string;
    name: string;
    resourceId: string;
    hours: number;
  }> = [
    {
      type: 'switch_1',
      idKey: 'el-sw1',
      code: 'PL-EL-09',
      name: 'Interruptor simple 10AX 250V empotrado',
      resourceId: 'res-mec-simple',
      hours: 0.22,
    },
    {
      type: 'switch_2',
      idKey: 'el-sw2',
      code: 'PL-EL-10',
      name: 'Mecanismo doble tecla 10AX 250V empotrado',
      resourceId: 'res-mec-doble-media',
      hours: 0.28,
    },
    {
      type: 'double_mixed',
      idKey: 'el-dmx',
      code: 'PL-EL-11',
      name: 'Mecanismo doble mixto / doble función 10AX',
      resourceId: 'res-mec-doble-mixto',
      hours: 0.35,
    },
    {
      type: 'commutator',
      idKey: 'el-conm',
      code: 'PL-EL-12',
      name: 'Mecanismo conmutador 10AX 250V con marco',
      resourceId: 'res-mec-conmutador',
      hours: 0.28,
    },
    {
      type: 'pushbutton',
      idKey: 'el-puls',
      code: 'PL-EL-13',
      name: 'Pulsador alumbrado / timbre 10AX 250V',
      resourceId: 'res-mec-pulsador',
      hours: 0.22,
    },
  ];

  for (const mDef of mechanismDefs) {
    const qty = countMep(allMep, (m) => m.type === mDef.type);
    if (qty > 0) {
      specs.push({
        idKey: mDef.idKey,
        code: mDef.code,
        name: mDef.name,
        description: `Montaje y conexionado de ${mDef.name.toLowerCase()} en ubicación de plano.`,
        unit: 'ud',
        quantity: qty,
        discipline: 'electricidad',
        normativeReference: 'REBT ITC-BT-25',
        materials: [{ resourceId: mDef.resourceId, yieldQuantity: 1 }],
        laborTrade: 'elec',
        laborHoursPerUnit: mDef.hours,
      });
    }
  }

  const lightCount = countMep(allMep, (m) => m.type === 'light_point');
  if (lightCount > 0) {
    specs.push({
      idKey: 'el-light',
      code: 'PL-EL-14',
      name: 'Punto de luz y luminaria LED empotrable / techo',
      description: 'Luminaria LED con driver y conexión desde circuito de alumbrado C1.',
      unit: 'ud',
      quantity: lightCount,
      discipline: 'electricidad',
      normativeReference: 'REBT ITC-BT-25',
      materials: [{ resourceId: 'res-lum-downlight', yieldQuantity: 1 }],
      laborTrade: 'elec',
      laborHoursPerUnit: 0.35,
    });
  }

  const ledStrips = allMep.filter((m) => m.type === 'led_strip');
  if (ledStrips.length > 0) {
    let ledMetersDec = toDecimal(0);
    for (const st of ledStrips) {
      const mLen = Math.max(1, (st.lengthCm ?? 150) / 100);
      ledMetersDec = ledMetersDec.plus(mLen);
    }
    const ledMeters = roundQuantity2(ledMetersDec);
    const driverYield = new Decimal(ledStrips.length)
      .dividedBy(Math.max(1, ledMeters))
      .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
      .toNumber();
    specs.push({
      idKey: 'el-led',
      code: 'PL-EL-15',
      name: 'Tira LED 24V con perfil de aluminio y driver',
      description: 'Instalación de tira LED lineal en foseado o mueble con perfil opal y fuente 24V.',
      unit: 'm',
      quantity: ledMeters,
      discipline: 'electricidad',
      normativeReference: 'REBT ITC-BT-36',
      materials: [
        { resourceId: 'res-tira-led', yieldQuantity: 1 },
        { resourceId: 'res-perfil-led-alu', yieldQuantity: 1 },
        { resourceId: 'res-driver-led', yieldQuantity: driverYield },
      ],
      laborTrade: 'elec',
      laborHoursPerUnit: 0.3,
    });
  }

  // ── 2. FONTANERÍA, ACS Y EVACUACIÓN (CTE DB-HS 4 / HS 5) ─────────────────
  const waterAfM = roundQuantity2(waterAfGrossDec);
  if (waterAfM > 0) {
    specs.push({
      idKey: 'fo-af',
      code: 'PL-FO-01',
      name: 'Red distribución Agua Fría (AF) multicapa aislado Ø16/20 mm',
      description:
        'Tubería multicapa aislada con accesorios de prensar y protección en pasos según trazado en plano.',
      unit: 'm',
      quantity: waterAfM,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4',
      materials: [
        { resourceId: 'res-tubo-multi-16', yieldQuantity: 1 },
        { resourceId: 'res-codo-prensado', yieldQuantity: 0.4 },
      ],
      laborTrade: 'font',
      laborHoursPerUnit: 0.18,
    });
  }

  const waterAcsM = roundQuantity2(waterAcsGrossDec);
  if (waterAcsM > 0) {
    specs.push({
      idKey: 'fo-acs',
      code: 'PL-FO-02',
      name: 'Red distribución Agua Caliente Sanitaria (ACS) multicapa aislado Ø20 mm',
      description:
        'Tubería multicapa preaislada para ACS con accesorios de prensar según trazado en plano.',
      unit: 'm',
      quantity: waterAcsM,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4 / RITE',
      materials: [
        { resourceId: 'res-tubo-multi-20', yieldQuantity: 1 },
        { resourceId: 'res-codo-prensado', yieldQuantity: 0.4 },
      ],
      laborTrade: 'font',
      laborHoursPerUnit: 0.18,
    });
  }

  const afAcsCount = countMep(allMep, (m) => m.type === 'water_af_acs');
  if (afAcsCount > 0) {
    specs.push({
      idKey: 'fo-toma-afacs',
      code: 'PL-FO-03',
      name: 'Punto de toma de agua fría y caliente (AF+ACS)',
      description:
        'Toma doble AF+ACS empotrada con 2 codos terminales con placa y 2 llaves de escuadra cromadas.',
      unit: 'ud',
      quantity: afAcsCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4',
      materials: [
        { resourceId: 'res-font-pt', yieldQuantity: 2 },
        { resourceId: 'res-valvula-escuadra', yieldQuantity: 2 },
      ],
      laborTrade: 'font',
      laborHoursPerUnit: 0.55,
    });
  }

  const afOnlyCount = countMep(allMep, (m) => m.type === 'water_af_only');
  if (afOnlyCount > 0) {
    specs.push({
      idKey: 'fo-toma-af',
      code: 'PL-FO-04',
      name: 'Punto de toma Solo Agua Fría (Solo AF)',
      description:
        'Toma individual Solo AF empotrada con codo terminal con placa y llave de escuadra cromada.',
      unit: 'ud',
      quantity: afOnlyCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4',
      materials: [
        { resourceId: 'res-font-pt-af', yieldQuantity: 1 },
        { resourceId: 'res-valvula-escuadra', yieldQuantity: 1 },
      ],
      laborTrade: 'font',
      laborHoursPerUnit: 0.35,
    });
  }

  const drainD32M = roundQuantity2(drain32GrossDec);
  const drainD40M = roundQuantity2(drain40GrossDec.plus(drainFallbackGrossDec));
  const drainD50M = roundQuantity2(drain50GrossDec);
  const drainD110M = roundQuantity2(drain110GrossDec);

  const drainDiameters: Array<{
    qty: number;
    idKey: string;
    code: string;
    name: string;
    resourceId: string;
    hours: number;
  }> = [
    {
      qty: drainD32M,
      idKey: 'fo-pvc-32',
      code: 'PL-FO-05',
      name: 'Red de evacuación PVC serie B Ø32 mm (lavabos / bidés)',
      resourceId: 'res-pvc-32',
      hours: 0.2,
    },
    {
      qty: drainD40M,
      idKey: 'fo-pvc-40',
      code: 'PL-FO-06',
      name: 'Red de evacuación PVC serie B Ø40 mm (duchas / fregaderos)',
      resourceId: 'res-pvc-40',
      hours: 0.22,
    },
    {
      qty: drainD50M,
      idKey: 'fo-pvc-50',
      code: 'PL-FO-07',
      name: 'Red colector evacuación PVC serie B Ø50 mm',
      resourceId: 'res-pvc-50',
      hours: 0.25,
    },
    {
      qty: drainD110M,
      idKey: 'fo-pvc-110',
      code: 'PL-FO-08',
      name: 'Colector / manguetón evacuación PVC insonorizado Ø110 mm (WC y general)',
      resourceId: 'res-pvc-110-bajante',
      hours: 0.35,
    },
  ];

  for (const dDef of drainDiameters) {
    if (dDef.qty > 0) {
      specs.push({
        idKey: dDef.idKey,
        code: dDef.code,
        name: dDef.name,
        description: `Tubería de desagüe y piezas de enlace con pendiente mínima 1,5-2% según árbol CTE DB-HS 5.`,
        unit: 'm',
        quantity: dDef.qty,
        discipline: 'fontaneria',
        normativeReference: 'CTE DB-HS 5',
        materials: [{ resourceId: dDef.resourceId, yieldQuantity: 1 }],
        laborTrade: 'font',
        laborHoursPerUnit: dDef.hours,
      });
    }
  }

  const siphonCount = countMep(allMep, (m) => m.type === 'siphon_box');
  if (siphonCount > 0) {
    specs.push({
      idKey: 'fo-bote',
      code: 'PL-FO-09',
      name: 'Bote sifónico empotrable PVC Ø50/110 mm con tapa cromada',
      description: 'Bote sifónico de baño registrable conectado a ramales Ø32/40 y salida Ø50.',
      unit: 'ud',
      quantity: siphonCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 5',
      materials: [{ resourceId: 'res-bote-sifonico', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 0.65,
    });
  }

  const downspoutCount = countMep(allMep, (m) => m.type === 'main_drain_downspout');
  if (downspoutCount > 0) {
    specs.push({
      idKey: 'fo-bajante',
      code: 'PL-FO-10',
      name: 'Bajante / Acometida salida de desagüe principal Ø110 mm',
      description:
        'Conexión vertical a bajante general de evacuación PVC insonorizado Ø110 mm con derivación.',
      unit: 'ud',
      quantity: downspoutCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 5',
      materials: [{ resourceId: 'res-pvc-110-bajante', yieldQuantity: 2.6 }],
      laborTrade: 'font',
      laborHoursPerUnit: 1.2,
    });
  }

  const valveCount = countMep(allMep, (m) => m.type === 'shutoff_valve');
  if (valveCount > 0) {
    specs.push({
      idKey: 'fo-llaves',
      code: 'PL-FO-11',
      name: 'Llaves de corte empotradas de estancia (AF / ACS)',
      description: 'Válvula de corte de esfera empotrable con florón cromado en local húmedo.',
      unit: 'ud',
      quantity: valveCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4',
      materials: [{ resourceId: 'res-valve-esfera', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 0.35,
    });
  }

  const boilerCount = countMep(allMep, (m) => m.type === 'boiler_heater');
  if (boilerCount > 0) {
    specs.push({
      idKey: 'fo-termo',
      code: 'PL-FO-12',
      name: 'Termo eléctrico / Productor ACS mural instalado',
      description: 'Equipo productor de ACS conectado a red AF/ACS con válvula de seguridad.',
      unit: 'ud',
      quantity: boilerCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4 / DB-HE 4',
      materials: [{ resourceId: 'res-termo_electrico', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 2.5,
    });
  }

  const manifoldCount = countMep(allMep, (m) => m.type === 'manifold');
  if (manifoldCount > 0) {
    specs.push({
      idKey: 'fo-colector',
      code: 'PL-FO-13',
      name: 'Colector distribuidor de latón AF/ACS con válvulas',
      description: 'Colector modular de fontanería en armario/registro con válvulas por circuito.',
      unit: 'ud',
      quantity: manifoldCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4',
      materials: [{ resourceId: 'res-colector-font', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 1.5,
    });
  }

  if (plumbingFixingsTotal > 0) {
    specs.push({
      idKey: 'fo-fix',
      code: 'PL-FO-14',
      name: 'Fijaciones, grapas y abrazaderas para tubería de fontanería/PVC',
      description: 'Soportería completa (grapa/abrazadera, taco y tornillo) calculada sobre longitudes reales.',
      unit: 'ud',
      quantity: plumbingFixingsTotal,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4 / HS 5',
      materials: [{ resourceId: 'res-fijacion-font', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 0.04,
    });
  }

  // ── 3. CLIMATIZACIÓN Y CALEFACCIÓN (RITE) ─────────────────────────────────
  const splitCount = countMep(allMep, (m) => m.type === 'split_indoor');
  const climaRefrigM = roundQuantity2(climaRefrigGrossDec);

  if (splitCount > 0) {
    const estKw = roundQuantity2(toDecimal(Math.max(12, totalAreaM2)).times(0.11));
    const estFg = Math.round(estKw * 860);
    specs.push({
      idKey: 'cl-split',
      code: 'PL-CL-01',
      name: 'Unidad interior Split pared Inverter (2,5-3,5 kW)',
      description: `Suministro e instalación de unidad interior mural con placa de fijación (${totalAreaM2} m², ~${estFg} fg/h).`,
      unit: 'ud',
      quantity: splitCount,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.1 / IT 1.2',
      materials: [
        { resourceId: 'res-clima-split-pared', yieldQuantity: 1 },
        { resourceId: 'res-soporte-clima', yieldQuantity: 0.5 },
      ],
      laborTrade: 'frig',
      laborHoursPerUnit: 2.5,
      roomDimensions:
        totalAreaM2 > 0
          ? { areaM2: totalAreaM2, estimatedKw: estKw, estimatedFrigorias: estFg }
          : undefined,
    });
  }

  const outdoorCount = countMep(allMep, (m) => m.type === 'outdoor_unit');
  if (outdoorCount > 0) {
    specs.push({
      idKey: 'cl-ext',
      code: 'PL-CL-02',
      name: 'Unidad condensadora exterior Inverter con soportes y silentblocks',
      description: 'Instalación de unidad exterior sobre escuadras antivibratorias, vacío y carga.',
      unit: 'ud',
      quantity: outdoorCount,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.2',
      materials: [
        { resourceId: 'res-clima-unidad-exterior', yieldQuantity: 1 },
        { resourceId: 'res-soporte-clima', yieldQuantity: 1 },
      ],
      laborTrade: 'frig',
      laborHoursPerUnit: 2.0,
    });
  }

  if (climaRefrigM > 0) {
    specs.push({
      idKey: 'cl-refrig',
      code: 'PL-CL-03',
      name: 'Línea frigorífica bitubo cobre aislado 1/4"-3/8"',
      description: 'Tendido de línea frigorífica y cable de interconexión según recorrido en plano.',
      unit: 'm',
      quantity: climaRefrigM,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.2',
      materials: [{ resourceId: 'res-copper-refrig', yieldQuantity: 1 }],
      laborTrade: 'frig',
      laborHoursPerUnit: 0.25,
    });
  }

  if (splitCount > 0) {
    const condMeters = roundQuantity2(
      toDecimal(Math.max(3 * splitCount, roundQuantity2(climaRefrigGrossDec.times(0.5))))
    );
    specs.push({
      idKey: 'cl-cond',
      code: 'PL-CL-04',
      name: 'Red de drenaje de condensados PVC/flexible Ø20-32 mm',
      description: 'Evacuación de condensados de unidades interiores con pendiente continua y sifón.',
      unit: 'm',
      quantity: condMeters,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.3',
      materials: [{ resourceId: 'res-clima-drenaje-condensados', yieldQuantity: 1 }],
      laborTrade: 'frig',
      laborHoursPerUnit: 0.15,
    });
  }

  const radiatorCount = countMep(allMep, (m) => m.type === 'radiator');
  if (radiatorCount > 0) {
    specs.push({
      idKey: 'cl-rad',
      code: 'PL-CL-05',
      name: 'Emisor / Radiador aluminio inyectado con llave y detentor',
      description: 'Suministro y montaje de radiador sobre soportes murales y valvulería completa.',
      unit: 'ud',
      quantity: radiatorCount,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.2',
      materials: [{ resourceId: 'res-clima-radiador', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 1.2,
    });
  }

  const climaHeatM = roundQuantity2(climaHeatingGrossDec);
  if (climaHeatM > 0) {
    specs.push({
      idKey: 'cl-heat-pipe',
      code: 'PL-CL-06',
      name: 'Tubería multicapa ida y retorno calefacción / climatización',
      description: 'Circuito de distribución térmica aislado según trazado en plano.',
      unit: 'm',
      quantity: climaHeatM,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.2',
      materials: [{ resourceId: 'res-tubo-multi-16', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 0.2,
    });
  }

  const thermostatCount = countMep(allMep, (m) => m.type === 'thermostat');
  if (thermostatCount > 0) {
    specs.push({
      idKey: 'cl-term',
      code: 'PL-CL-07',
      name: 'Termostato / Cronotermostato digital programable',
      description: 'Control de zona y regulación térmica RITE instalado en pared.',
      unit: 'ud',
      quantity: thermostatCount,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.2.4',
      materials: [{ resourceId: 'res-clima-termostato', yieldQuantity: 1 }],
      laborTrade: 'elec',
      laborHoursPerUnit: 0.45,
    });
  }

  if (climaFixingsTotal > 0) {
    specs.push({
      idKey: 'cl-fix',
      code: 'PL-CL-08',
      name: 'Fijaciones y abrazaderas isofónicas para líneas de clima',
      description: 'Abrazaderas, tacos y tornillería calculada por metro lineal de instalación.',
      unit: 'ud',
      quantity: climaFixingsTotal,
      discipline: 'climatizacion',
      normativeReference: 'RITE',
      materials: [{ resourceId: 'res-fijacion-clima', yieldQuantity: 1 }],
      laborTrade: 'frig',
      laborHoursPerUnit: 0.04,
    });
  }

  const stamp = Date.now().toString(36);
  let generatedItems: LineItem[] = specs.map((spec) =>
    buildLineItemFromSpec(spec, stamp)
  );

  // Aplicar tarifas netas de proveedor activo y precio/hora de Admin
  if (options.adminContext) {
    generatedItems = applyAdminCostsToLineItems(
      generatedItems,
      options.adminContext
    ).items;
  }

  // Respetar modalidad Solo Mano de Obra (materiales a 0 € manteniendo cantidades de acopio)
  if (estimate.financials.laborOnlyMode) {
    generatedItems = generatedItems.map((item) => {
      const nextComps = item.components.map((comp) =>
        comp.kind === 'material'
          ? { ...comp, unitCost: 0, totalCost: 0 }
          : comp
      );
      const unitCost = sumMoney(...nextComps.map((c) => c.totalCost));
      return {
        ...item,
        unitCost,
        totalCost: multiplyMoney(unitCost, item.quantity),
        components: nextComps,
      };
    });
  }

  // Fusión idempotente con capítulos existentes
  let replacedFloorplanItems = 0;
  let workingChapters: Chapter[] = estimate.chapters.map((chap) => {
    if (mode === 'replace_floorplan_items') {
      const kept = chap.items.filter((it) => it.sourceOrigin !== 'floorplan');
      replacedFloorplanItems += chap.items.length - kept.length;
      return { ...chap, items: kept };
    }
    return { ...chap, items: [...chap.items] };
  });

  const chaptersTouchedSet = new Set<Discipline>();

  for (const item of generatedItems) {
    chaptersTouchedSet.add(item.discipline);
    let targetIdx = workingChapters.findIndex(
      (ch) => ch.discipline === item.discipline
    );

    if (targetIdx === -1) {
      const nextNum = workingChapters.length + 1;
      const newChap: Chapter = {
        id: `chap-fp-${item.discipline}`,
        code: `C${String(nextNum).padStart(2, '0')}`,
        name: CHAPTER_DEFAULTS[item.discipline].name,
        discipline: item.discipline,
        items: [],
        subtotalCost: 0,
        subtotalPrice: 0,
      };
      workingChapters = [...workingChapters, newChap];
      targetIdx = workingChapters.length - 1;
    }

    const targetChap = workingChapters[targetIdx];
    workingChapters[targetIdx] = {
      ...targetChap,
      items: [...targetChap.items, item],
    };
  }

  // Limpiar capítulos auto-creados del plano que hayan quedado vacíos
  workingChapters = workingChapters.filter(
    (ch) => !(ch.id.startsWith('chap-fp-') && ch.items.length === 0)
  );

  const nowIso = new Date().toISOString();
  const nextEstimate = recalculateEstimateFinancials({
    ...estimate,
    chapters: workingChapters,
    floorplanProject,
    floorplanLastSyncedAt: nowIso,
    project: {
      ...estimate.project,
      updatedAt: nowIso,
    },
  });

  return {
    estimate: nextEstimate,
    summary: {
      itemsGenerated: generatedItems.length,
      chaptersTouched: Array.from(chaptersTouchedSet),
      totalFloors: floorplanProject.floors.length,
      totalAreaM2,
      replacedFloorplanItems,
    },
  };
}
