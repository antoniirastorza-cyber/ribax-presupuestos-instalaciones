import Decimal from 'decimal.js';
import type {
  BreakdownComponent,
  Chapter,
  Discipline,
  Estimate,
  LineItem,
} from '../../types/domain';
import type {
  FloorLevel,
  FloorplanProject,
  MepElement2D,
  Room2D,
} from '../../features/floorplan-sandbox/types/floorplan';
import {
  calculatePolygonAreaM2,
  isPointInPolygon,
} from '../../features/floorplan-sandbox/lib/geometry';
import { computeFloorplanRouting } from '../../features/floorplan-sandbox/lib/routing-engine';
import {
  BASE_COMPONENTS_CATALOG,
  applyAdminCostsToLineItems,
  getEffectiveLaborRate,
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
  roomsTouched: number;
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

const TRADE_META: Record<'elec' | 'font' | 'frig', { id: string; name: string }> = {
  elec: { id: 'lr-elec', name: 'Oficial 1ª Electricista' },
  font: { id: 'lr-font', name: 'Oficial 1ª Fontanero' },
  frig: { id: 'lr-frig', name: 'Oficial 1ª Frigorista / Climatización' },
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
    listPrice: unitCost,
    discountPct: 0,
    priceSource: 'Base Mercado',
  };
}

function makeLaborComponent(
  itemId: string,
  trade: 'elec' | 'font' | 'frig',
  yieldHours: number,
  idx: number,
  adminContext?: CatalogAdminContext,
  laborOnlyMode = false
): BreakdownComponent {
  const meta = TRADE_META[trade];
  const unitCost = getEffectiveLaborRate(adminContext, meta.id, laborOnlyMode);
  const totalCost = roundMoney(toDecimal(yieldHours).times(toDecimal(unitCost)));

  return {
    id: `${itemId}-mo-${idx}`,
    resourceId: meta.id,
    resourceName: meta.name,
    kind: 'labor',
    unit: 'h',
    yieldQuantity: yieldHours,
    unitCost,
    totalCost,
  };
}

interface DraftFloorplanLineSpec {
  idKey: string;
  baseCode: string;
  name: string;
  description: string;
  unit: string;
  quantity: number;
  discipline: Discipline;
  normativeReference: string;
  materials: Array<{ resourceId: string; yieldQuantity: number }>;
  laborTrade: 'elec' | 'font' | 'frig';
  laborHoursPerUnit: number;
  levelId: string;
  levelName: string;
  zone: string;
  locationPath: string;
  roomDimensions?: LineItem['roomDimensions'];
}

function roundQuantity2(val: Decimal): number {
  return val.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

function buildLineItemFromSpec(
  spec: DraftFloorplanLineSpec,
  assignedCode: string,
  stamp: string,
  adminContext?: CatalogAdminContext,
  laborOnlyMode = false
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
      spec.materials.length + 1,
      adminContext,
      laborOnlyMode
    ),
  ];

  const unitCost = sumMoney(...components.map((c) => c.totalCost));
  const totalCost = multiplyMoney(unitCost, spec.quantity);

  return {
    id: itemId,
    code: assignedCode,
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
    levelId: spec.levelId,
    levelName: spec.levelName,
    zone: spec.zone,
    locationPath: spec.locationPath,
    roomDimensions: spec.roomDimensions,
    sourceOrigin: 'floorplan',
  };
}

interface RoomTakeoffBucket {
  bucketKey: string;
  floor: FloorLevel;
  room?: Room2D;
  zoneName: string;
  locationPath: string;
  areaM2: number;
  mepElements: MepElement2D[];
  elecC1GrossDec: Decimal;
  elecC2GrossDec: Decimal;
  waterAfGrossDec: Decimal;
  waterAcsGrossDec: Decimal;
  drain32GrossDec: Decimal;
  drain40GrossDec: Decimal;
  drain50GrossDec: Decimal;
  drain110GrossDec: Decimal;
  climaRefrigGrossDec: Decimal;
  climaHeatingGrossDec: Decimal;
  plumbingFixingsCount: number;
  climaFixingsCount: number;
}

function createRoomBucket(
  bucketKey: string,
  floor: FloorLevel,
  zoneName: string,
  room?: Room2D
): RoomTakeoffBucket {
  const areaM2 = room
    ? roundQuantity2(toDecimal(calculatePolygonAreaM2(room.polygon)))
    : 0;
  return {
    bucketKey,
    floor,
    room,
    zoneName,
    locationPath: `${floor.name} › ${zoneName}`,
    areaM2,
    mepElements: [],
    elecC1GrossDec: toDecimal(0),
    elecC2GrossDec: toDecimal(0),
    waterAfGrossDec: toDecimal(0),
    waterAcsGrossDec: toDecimal(0),
    drain32GrossDec: toDecimal(0),
    drain40GrossDec: toDecimal(0),
    drain50GrossDec: toDecimal(0),
    drain110GrossDec: toDecimal(0),
    climaRefrigGrossDec: toDecimal(0),
    climaHeatingGrossDec: toDecimal(0),
    plumbingFixingsCount: 0,
    climaFixingsCount: 0,
  };
}

function resolveElementRoomId(el: MepElement2D, rooms: Room2D[]): string | null {
  if (el.roomId && rooms.some((r) => r.id === el.roomId)) {
    return el.roomId;
  }
  const hit = rooms.find((r) => isPointInPolygon({ x: el.x, y: el.y }, r.polygon));
  return hit ? hit.id : null;
}

function distributeTotalDeltaToBuckets(
  buckets: RoomTakeoffBucket[],
  targetTotal: number,
  getter: (b: RoomTakeoffBucket) => Decimal,
  setter: (b: RoomTakeoffBucket, nextVal: Decimal) => void,
  fallbackBucket: RoomTakeoffBucket
): void {
  const targetDec = toDecimal(targetTotal);
  let currentSum = toDecimal(0);
  let heaviestBucket: RoomTakeoffBucket | null = null;
  let heaviestVal = toDecimal(-1);

  for (const b of buckets) {
    const val = getter(b);
    currentSum = currentSum.plus(val);
    if (val.greaterThan(heaviestVal)) {
      heaviestVal = val;
      heaviestBucket = b;
    }
  }

  const delta = targetDec.minus(currentSum).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (delta.abs().lessThanOrEqualTo(0.01)) return;

  const recipient =
    heaviestBucket && heaviestVal.greaterThan(0) ? heaviestBucket : fallbackBucket;
  const nextVal = Decimal.max(0, getter(recipient).plus(delta));
  setter(recipient, nextVal);
}

function countMep(elements: MepElement2D[], predicate: (el: MepElement2D) => boolean): number {
  return elements.filter(predicate).length;
}

function buildSpecsForBucket(
  bucket: RoomTakeoffBucket,
  projectRoomsCount: number,
  projectTotalSockets: number,
  projectTotalAreaM2: number
): DraftFloorplanLineSpec[] {
  const specs: DraftFloorplanLineSpec[] = [];
  const { floor, zoneName, locationPath } = bucket;
  const locProps = {
    levelId: floor.id,
    levelName: floor.name,
    zone: zoneName,
    locationPath,
  };
  const safeSlug = bucket.bucketKey.replace(/[^a-zA-Z0-9_-]/g, '');
  const roomMep = bucket.mepElements;
  const ceilingNote = bucket.room?.hasFalseCeiling
    ? 'sobre falso techo'
    : 'en roza por paramento';

  // ── 1. ELECTRICIDAD (REBT) ────────────────────────────────────────────────
  const elecC1M = roundQuantity2(bucket.elecC1GrossDec);
  if (elecC1M > 0) {
    specs.push({
      idKey: `${safeSlug}-el-c1`,
      baseCode: 'PL-EL-01',
      name: `Canalización y cableado Circuito C1 Alumbrado (${zoneName})`,
      description: `Tubo corrugado M16 libre de halógenos y conductores H07Z1-K 3×1,5 mm² ${ceilingNote} según plano en ${zoneName}.`,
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
      ...locProps,
    });
  }

  const elecC2M = roundQuantity2(bucket.elecC2GrossDec);
  if (elecC2M > 0) {
    specs.push({
      idKey: `${safeSlug}-el-c2`,
      baseCode: 'PL-EL-02',
      name: `Canalización y cableado Circuito C2 Fuerza / Tomas (${zoneName})`,
      description: `Tubo corrugado M20 libre de halógenos y conductores H07Z1-K 3×2,5 mm² ${ceilingNote} según plano en ${zoneName}.`,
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
      ...locProps,
    });
  }

  const cgmpCount = countMep(roomMep, (m) => m.type === 'cgmp');
  if (cgmpCount > 0) {
    const useElevada = projectRoomsCount >= 6 || projectTotalSockets > 20;
    specs.push({
      idKey: `${safeSlug}-el-cgmp`,
      baseCode: 'PL-EL-03',
      name: useElevada
        ? `Cuadro General CGMP Electrificación Elevada (${zoneName})`
        : `Cuadro General CGMP Electrificación Básica (${zoneName})`,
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
      ...locProps,
    });
  }

  const regCount = countMep(roomMep, (m) => m.type === 'junction_box');
  if (regCount > 0) {
    specs.push({
      idKey: `${safeSlug}-el-reg`,
      baseCode: 'PL-EL-04',
      name: `Cajas de registro y derivación empotradas (${zoneName})`,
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
      ...locProps,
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
      roomMep,
      (m) => m.type === sDef.type && Boolean(m.ip44) === sDef.ip44
    );
    if (qty > 0) {
      specs.push({
        idKey: `${safeSlug}-${sDef.idKey}`,
        baseCode: sDef.code,
        name: `${sDef.name} (${zoneName})`,
        description: `Suministro, caja de mecanismo y conexionado en ${zoneName}.`,
        unit: 'ud',
        quantity: qty,
        discipline: 'electricidad',
        normativeReference: sDef.ip44 ? 'REBT ITC-BT-27 / ITC-BT-25' : 'REBT ITC-BT-25',
        materials: [{ resourceId: sDef.resourceId, yieldQuantity: 1 }],
        laborTrade: 'elec',
        laborHoursPerUnit: sDef.hours,
        ...locProps,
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
    const qty = countMep(roomMep, (m) => m.type === mDef.type);
    if (qty > 0) {
      specs.push({
        idKey: `${safeSlug}-${mDef.idKey}`,
        baseCode: mDef.code,
        name: `${mDef.name} (${zoneName})`,
        description: `Montaje y conexionado de ${mDef.name.toLowerCase()} en ${zoneName}.`,
        unit: 'ud',
        quantity: qty,
        discipline: 'electricidad',
        normativeReference: 'REBT ITC-BT-25',
        materials: [{ resourceId: mDef.resourceId, yieldQuantity: 1 }],
        laborTrade: 'elec',
        laborHoursPerUnit: mDef.hours,
        ...locProps,
      });
    }
  }

  const lightCount = countMep(roomMep, (m) => m.type === 'light_point');
  if (lightCount > 0) {
    specs.push({
      idKey: `${safeSlug}-el-light`,
      baseCode: 'PL-EL-14',
      name: `Punto de luz y luminaria LED (${zoneName})`,
      description: `Luminaria LED con driver y conexión desde circuito C1 en ${zoneName}.`,
      unit: 'ud',
      quantity: lightCount,
      discipline: 'electricidad',
      normativeReference: 'REBT ITC-BT-25',
      materials: [{ resourceId: 'res-lum-downlight', yieldQuantity: 1 }],
      laborTrade: 'elec',
      laborHoursPerUnit: 0.35,
      ...locProps,
    });
  }

  const ledStrips = roomMep.filter((m) => m.type === 'led_strip');
  if (ledStrips.length > 0) {
    let ledMetersDec = toDecimal(0);
    for (const st of ledStrips) {
      ledMetersDec = ledMetersDec.plus(Math.max(1, (st.lengthCm ?? 150) / 100));
    }
    const ledMeters = roundQuantity2(ledMetersDec);
    const driverYield = new Decimal(ledStrips.length)
      .dividedBy(Math.max(1, ledMeters))
      .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
      .toNumber();
    specs.push({
      idKey: `${safeSlug}-el-led`,
      baseCode: 'PL-EL-15',
      name: `Tira LED 24V con perfil aluminio y driver (${zoneName})`,
      description: `Iluminación lineal LED en ${zoneName} con perfil opal y fuente 24V.`,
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
      ...locProps,
    });
  }

  // ── 2. FONTANERÍA, ACS Y EVACUACIÓN (CTE DB-HS 4 / HS 5) ─────────────────
  const waterAfM = roundQuantity2(bucket.waterAfGrossDec);
  if (waterAfM > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-af`,
      baseCode: 'PL-FO-01',
      name: `Red Agua Fría (AF) multicapa Ø16/20 mm (${zoneName})`,
      description: `Tubería multicapa aislada con accesorios de prensar en ${zoneName}.`,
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
      ...locProps,
    });
  }

  const waterAcsM = roundQuantity2(bucket.waterAcsGrossDec);
  if (waterAcsM > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-acs`,
      baseCode: 'PL-FO-02',
      name: `Red Agua Caliente Sanitaria (ACS) multicapa Ø20 mm (${zoneName})`,
      description: `Tubería multicapa preaislada para ACS en ${zoneName}.`,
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
      ...locProps,
    });
  }

  const afAcsCount = countMep(roomMep, (m) => m.type === 'water_af_acs');
  if (afAcsCount > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-toma-afacs`,
      baseCode: 'PL-FO-03',
      name: `Punto de toma de agua fría y caliente AF+ACS (${zoneName})`,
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
      ...locProps,
    });
  }

  const afOnlyCount = countMep(roomMep, (m) => m.type === 'water_af_only');
  if (afOnlyCount > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-toma-af`,
      baseCode: 'PL-FO-04',
      name: `Punto de toma Solo Agua Fría Solo AF (${zoneName})`,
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
      ...locProps,
    });
  }

  const drainDiameters: Array<{
    qty: number;
    idKey: string;
    code: string;
    name: string;
    resourceId: string;
    hours: number;
  }> = [
    {
      qty: roundQuantity2(bucket.drain32GrossDec),
      idKey: 'fo-pvc-32',
      code: 'PL-FO-05',
      name: `Red evacuación PVC serie B Ø32 mm (${zoneName})`,
      resourceId: 'res-pvc-32',
      hours: 0.2,
    },
    {
      qty: roundQuantity2(bucket.drain40GrossDec),
      idKey: 'fo-pvc-40',
      code: 'PL-FO-06',
      name: `Red evacuación PVC serie B Ø40 mm (${zoneName})`,
      resourceId: 'res-pvc-40',
      hours: 0.22,
    },
    {
      qty: roundQuantity2(bucket.drain50GrossDec),
      idKey: 'fo-pvc-50',
      code: 'PL-FO-07',
      name: `Colector evacuación PVC serie B Ø50 mm (${zoneName})`,
      resourceId: 'res-pvc-50',
      hours: 0.25,
    },
    {
      qty: roundQuantity2(bucket.drain110GrossDec),
      idKey: 'fo-pvc-110',
      code: 'PL-FO-08',
      name: `Colector / manguetón PVC insonorizado Ø110 mm (${zoneName})`,
      resourceId: 'res-pvc-110-bajante',
      hours: 0.35,
    },
  ];

  for (const dDef of drainDiameters) {
    if (dDef.qty > 0) {
      specs.push({
        idKey: `${safeSlug}-${dDef.idKey}`,
        baseCode: dDef.code,
        name: dDef.name,
        description: `Tubería de desagüe y piezas de enlace con pendiente mínima 1,5-2% según CTE DB-HS 5.`,
        unit: 'm',
        quantity: dDef.qty,
        discipline: 'fontaneria',
        normativeReference: 'CTE DB-HS 5',
        materials: [{ resourceId: dDef.resourceId, yieldQuantity: 1 }],
        laborTrade: 'font',
        laborHoursPerUnit: dDef.hours,
        ...locProps,
      });
    }
  }

  const siphonCount = countMep(roomMep, (m) => m.type === 'siphon_box');
  if (siphonCount > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-bote`,
      baseCode: 'PL-FO-09',
      name: `Bote sifónico empotrable PVC Ø50/110 mm (${zoneName})`,
      description: 'Bote sifónico registrable conectado a ramales Ø32/40 y salida Ø50.',
      unit: 'ud',
      quantity: siphonCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 5',
      materials: [{ resourceId: 'res-bote-sifonico', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 0.65,
      ...locProps,
    });
  }

  const downspoutCount = countMep(
    roomMep,
    (m) => m.type === 'main_drain_downspout'
  );
  if (downspoutCount > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-bajante`,
      baseCode: 'PL-FO-10',
      name: `Bajante / Salida desagüe principal Ø110 mm (${zoneName})`,
      description:
        'Conexión vertical a bajante general de evacuación PVC insonorizado Ø110 mm.',
      unit: 'ud',
      quantity: downspoutCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 5',
      materials: [{ resourceId: 'res-pvc-110-bajante', yieldQuantity: 2.6 }],
      laborTrade: 'font',
      laborHoursPerUnit: 1.2,
      ...locProps,
    });
  }

  const valveCount = countMep(roomMep, (m) => m.type === 'shutoff_valve');
  if (valveCount > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-llaves`,
      baseCode: 'PL-FO-11',
      name: `Llaves de corte empotradas AF / ACS (${zoneName})`,
      description: 'Válvula de corte de esfera empotrable con florón cromado.',
      unit: 'ud',
      quantity: valveCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4',
      materials: [{ resourceId: 'res-valve-esfera', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 0.35,
      ...locProps,
    });
  }

  const boilerCount = countMep(roomMep, (m) => m.type === 'boiler_heater');
  if (boilerCount > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-termo`,
      baseCode: 'PL-FO-12',
      name: `Termo eléctrico / Productor ACS mural (${zoneName})`,
      description: 'Equipo productor de ACS conectado a red AF/ACS con válvula de seguridad.',
      unit: 'ud',
      quantity: boilerCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4 / DB-HE 4',
      materials: [{ resourceId: 'res-termo_electrico', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 2.5,
      ...locProps,
    });
  }

  const manifoldCount = countMep(roomMep, (m) => m.type === 'manifold');
  if (manifoldCount > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-colector`,
      baseCode: 'PL-FO-13',
      name: `Colector distribuidor de latón AF/ACS (${zoneName})`,
      description: 'Colector modular de fontanería en registro con válvulas por circuito.',
      unit: 'ud',
      quantity: manifoldCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4',
      materials: [{ resourceId: 'res-colector-font', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 1.5,
      ...locProps,
    });
  }

  if (bucket.plumbingFixingsCount > 0) {
    specs.push({
      idKey: `${safeSlug}-fo-fix`,
      baseCode: 'PL-FO-14',
      name: `Fijaciones, grapas y abrazaderas fontanería/PVC (${zoneName})`,
      description: 'Soportería completa calculada sobre longitudes reales de tubería.',
      unit: 'ud',
      quantity: bucket.plumbingFixingsCount,
      discipline: 'fontaneria',
      normativeReference: 'CTE DB-HS 4 / HS 5',
      materials: [{ resourceId: 'res-fijacion-font', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 0.04,
      ...locProps,
    });
  }

  // ── 3. CLIMATIZACIÓN Y CALEFACCIÓN (RITE) ─────────────────────────────────
  const splitCount = countMep(roomMep, (m) => m.type === 'split_indoor');
  const climaRefrigM = roundQuantity2(bucket.climaRefrigGrossDec);

  if (splitCount > 0) {
    const refAreaM2 = bucket.areaM2 > 0 ? bucket.areaM2 : Math.max(12, projectTotalAreaM2);
    const estKw = roundQuantity2(toDecimal(Math.max(10, refAreaM2)).times(0.11));
    const estFg = Math.round(estKw * 860);
    specs.push({
      idKey: `${safeSlug}-cl-split`,
      baseCode: 'PL-CL-01',
      name: `Unidad interior Split pared Inverter (${zoneName})`,
      description: `Unidad interior mural con placa de fijación en ${zoneName} (${refAreaM2} m², ~${estFg} fg/h).`,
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
      ...locProps,
      roomDimensions: { areaM2: refAreaM2, estimatedKw: estKw, estimatedFrigorias: estFg },
    });

    const condMeters = roundQuantity2(
      toDecimal(Math.max(3 * splitCount, roundQuantity2(bucket.climaRefrigGrossDec.times(0.5))))
    );
    specs.push({
      idKey: `${safeSlug}-cl-cond`,
      baseCode: 'PL-CL-04',
      name: `Red de drenaje de condensados PVC/flexible (${zoneName})`,
      description: `Evacuación de condensados de ${zoneName} con pendiente continua y sifón.`,
      unit: 'm',
      quantity: condMeters,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.3',
      materials: [{ resourceId: 'res-clima-drenaje-condensados', yieldQuantity: 1 }],
      laborTrade: 'frig',
      laborHoursPerUnit: 0.15,
      ...locProps,
    });
  }

  const outdoorCount = countMep(roomMep, (m) => m.type === 'outdoor_unit');
  if (outdoorCount > 0) {
    specs.push({
      idKey: `${safeSlug}-cl-ext`,
      baseCode: 'PL-CL-02',
      name: `Unidad condensadora exterior Inverter (${zoneName})`,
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
      ...locProps,
    });
  }

  if (climaRefrigM > 0) {
    specs.push({
      idKey: `${safeSlug}-cl-refrig`,
      baseCode: 'PL-CL-03',
      name: `Línea frigorífica bitubo cobre aislado (${zoneName})`,
      description: 'Tendido de línea frigorífica y cable de interconexión según plano.',
      unit: 'm',
      quantity: climaRefrigM,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.2',
      materials: [{ resourceId: 'res-copper-refrig', yieldQuantity: 1 }],
      laborTrade: 'frig',
      laborHoursPerUnit: 0.25,
      ...locProps,
    });
  }

  const radiatorCount = countMep(roomMep, (m) => m.type === 'radiator');
  if (radiatorCount > 0) {
    specs.push({
      idKey: `${safeSlug}-cl-rad`,
      baseCode: 'PL-CL-05',
      name: `Emisor / Radiador aluminio inyectado (${zoneName})`,
      description: 'Suministro y montaje de radiador sobre soportes murales con llave y detentor.',
      unit: 'ud',
      quantity: radiatorCount,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.2',
      materials: [{ resourceId: 'res-clima-radiador', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 1.2,
      ...locProps,
    });
  }

  const climaHeatM = roundQuantity2(bucket.climaHeatingGrossDec);
  if (climaHeatM > 0) {
    specs.push({
      idKey: `${safeSlug}-cl-heat-pipe`,
      baseCode: 'PL-CL-06',
      name: `Tubería multicapa ida y retorno calefacción (${zoneName})`,
      description: 'Circuito de distribución térmica aislado según trazado en plano.',
      unit: 'm',
      quantity: climaHeatM,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.2',
      materials: [{ resourceId: 'res-tubo-multi-16', yieldQuantity: 1 }],
      laborTrade: 'font',
      laborHoursPerUnit: 0.2,
      ...locProps,
    });
  }

  const thermostatCount = countMep(roomMep, (m) => m.type === 'thermostat');
  if (thermostatCount > 0) {
    specs.push({
      idKey: `${safeSlug}-cl-term`,
      baseCode: 'PL-CL-07',
      name: `Termostato / Cronotermostato digital (${zoneName})`,
      description: 'Control de zona y regulación térmica RITE instalado en pared.',
      unit: 'ud',
      quantity: thermostatCount,
      discipline: 'climatizacion',
      normativeReference: 'RITE IT 1.2.4',
      materials: [{ resourceId: 'res-clima-termostato', yieldQuantity: 1 }],
      laborTrade: 'elec',
      laborHoursPerUnit: 0.45,
      ...locProps,
    });
  }

  if (bucket.climaFixingsCount > 0) {
    specs.push({
      idKey: `${safeSlug}-cl-fix`,
      baseCode: 'PL-CL-08',
      name: `Fijaciones y abrazaderas isofónicas clima (${zoneName})`,
      description: 'Abrazaderas, tacos y tornillería calculada sobre longitudes reales.',
      unit: 'ud',
      quantity: bucket.climaFixingsCount,
      discipline: 'climatizacion',
      normativeReference: 'RITE',
      materials: [{ resourceId: 'res-fijacion-clima', yieldQuantity: 1 }],
      laborTrade: 'frig',
      laborHoursPerUnit: 0.04,
      ...locProps,
    });
  }

  return specs;
}

/**
 * Calcula las mediciones reales por planta y estancia del `FloorplanProject`,
 * genera partidas trazables y editables en Modo A (`sourceOrigin: 'floorplan'`)
 * con tarifas Admin / Solo Mano de Obra y recalcula la escalera REA.
 */
export function syncFloorplanToEstimate(
  estimate: Estimate,
  floorplanProject: FloorplanProject,
  options: FloorplanSyncOptions = {}
): FloorplanSyncResult {
  const mode: FloorplanSyncMode = options.mode ?? 'replace_floorplan_items';
  const contingencyPercent = floorplanProject.contingencyPercent ?? 10;
  const laborOnlyMode = Boolean(estimate.financials.laborOnlyMode);

  let totalAreaDec = toDecimal(0);
  for (const room of floorplanProject.rooms) {
    totalAreaDec = totalAreaDec.plus(calculatePolygonAreaM2(room.polygon));
  }
  const totalAreaM2 = roundQuantity2(totalAreaDec);
  const projectTotalSockets = countMep(floorplanProject.mepElements, (m) =>
    m.type.startsWith('socket_')
  );

  const allBuckets: RoomTakeoffBucket[] = [];

  for (const floor of floorplanProject.floors) {
    const fRooms = floorplanProject.rooms.filter((r) => r.floorId === floor.id);
    const fOpenings = floorplanProject.openings.filter((o) => o.floorId === floor.id);
    const fMep = floorplanProject.mepElements.filter((m) => m.floorId === floor.id);

    if (fRooms.length === 0 && fMep.length === 0) {
      continue;
    }

    const routing = computeFloorplanRouting(
      floor,
      fRooms,
      fOpenings,
      fMep,
      contingencyPercent
    );
    const t = routing.takeoff.totals;

    const bucketByRoomId = new Map<string, RoomTakeoffBucket>();
    for (const room of fRooms) {
      const b = createRoomBucket(
        `${floor.id}-${room.id}`,
        floor,
        room.name,
        room
      );
      bucketByRoomId.set(room.id, b);
    }

    const generalZoneName =
      fRooms.length === 0 ? 'Medición General' : 'Troncales / General';
    const generalBucket = createRoomBucket(
      `${floor.id}-general`,
      floor,
      generalZoneName
    );
    const floorBuckets = [...bucketByRoomId.values(), generalBucket];

    const mepById = new Map<string, MepElement2D>();
    for (const el of fMep) {
      mepById.set(el.id, el);
      const rId = resolveElementRoomId(el, fRooms);
      const target = (rId && bucketByRoomId.get(rId)) || generalBucket;
      target.mepElements.push(el);
    }

    for (const seg of routing.segments) {
      const targetEl = seg.toElementId ? mepById.get(seg.toElementId) : undefined;
      const roomIdFromEl = targetEl ? resolveElementRoomId(targetEl, fRooms) : null;
      let targetRoomId = seg.wallRef?.roomId ?? roomIdFromEl;
      if (!targetRoomId && seg.points.length > 0) {
        const lastPt = seg.points[seg.points.length - 1];
        targetRoomId =
          fRooms.find((r) => isPointInPolygon(lastPt, r.polygon))?.id ?? null;
      }

      const targetBucket =
        (targetRoomId && bucketByRoomId.get(targetRoomId)) || generalBucket;
      const grossDec = toDecimal(seg.grossMeters);

      switch (seg.kind) {
        case 'elec_c1_lighting':
          targetBucket.elecC1GrossDec = targetBucket.elecC1GrossDec.plus(grossDec);
          break;
        case 'elec_c2_sockets':
          targetBucket.elecC2GrossDec = targetBucket.elecC2GrossDec.plus(grossDec);
          break;
        case 'water_af':
          targetBucket.waterAfGrossDec = targetBucket.waterAfGrossDec.plus(grossDec);
          break;
        case 'water_acs':
          targetBucket.waterAcsGrossDec = targetBucket.waterAcsGrossDec.plus(grossDec);
          break;
        case 'drain_pvc': {
          const diam = seg.diameterMm ?? 40;
          if (diam === 32) {
            targetBucket.drain32GrossDec = targetBucket.drain32GrossDec.plus(grossDec);
          } else if (diam === 50) {
            targetBucket.drain50GrossDec = targetBucket.drain50GrossDec.plus(grossDec);
          } else if (diam === 110) {
            targetBucket.drain110GrossDec = targetBucket.drain110GrossDec.plus(grossDec);
          } else {
            targetBucket.drain40GrossDec = targetBucket.drain40GrossDec.plus(grossDec);
          }
          break;
        }
        case 'clima_refrig':
          targetBucket.climaRefrigGrossDec =
            targetBucket.climaRefrigGrossDec.plus(grossDec);
          break;
        case 'clima_heating':
          targetBucket.climaHeatingGrossDec =
            targetBucket.climaHeatingGrossDec.plus(grossDec);
          break;
      }
    }

    // Reconciliar al céntimo/centímetro con los totales exactos de la planta
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.elecC1GrossM,
      (b) => b.elecC1GrossDec,
      (b, v) => {
        b.elecC1GrossDec = v;
      },
      generalBucket
    );
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.elecC2GrossM,
      (b) => b.elecC2GrossDec,
      (b, v) => {
        b.elecC2GrossDec = v;
      },
      generalBucket
    );
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.waterAfGrossM,
      (b) => b.waterAfGrossDec,
      (b, v) => {
        b.waterAfGrossDec = v;
      },
      generalBucket
    );
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.waterAcsGrossM,
      (b) => b.waterAcsGrossDec,
      (b, v) => {
        b.waterAcsGrossDec = v;
      },
      generalBucket
    );
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.drainPvcByDiameter?.d32GrossM ?? 0,
      (b) => b.drain32GrossDec,
      (b, v) => {
        b.drain32GrossDec = v;
      },
      generalBucket
    );
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.drainPvcByDiameter?.d40GrossM ?? t.drainPvcGrossM,
      (b) => b.drain40GrossDec,
      (b, v) => {
        b.drain40GrossDec = v;
      },
      generalBucket
    );
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.drainPvcByDiameter?.d50GrossM ?? 0,
      (b) => b.drain50GrossDec,
      (b, v) => {
        b.drain50GrossDec = v;
      },
      generalBucket
    );
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.drainPvcByDiameter?.d110GrossM ?? 0,
      (b) => b.drain110GrossDec,
      (b, v) => {
        b.drain110GrossDec = v;
      },
      generalBucket
    );
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.climaRefrigGrossM,
      (b) => b.climaRefrigGrossDec,
      (b, v) => {
        b.climaRefrigGrossDec = v;
      },
      generalBucket
    );
    distributeTotalDeltaToBuckets(
      floorBuckets,
      t.climaHeatingGrossM,
      (b) => b.climaHeatingGrossDec,
      (b, v) => {
        b.climaHeatingGrossDec = v;
      },
      generalBucket
    );

    // Repartir fijaciones proporcionalmente a metros reales de cada estancia
    const totalPlumbingM = floorBuckets.reduce(
      (acc, b) =>
        acc.plus(b.waterAfGrossDec).plus(b.waterAcsGrossDec).plus(b.drain32GrossDec).plus(b.drain40GrossDec).plus(b.drain50GrossDec).plus(b.drain110GrossDec),
      toDecimal(0)
    );
    if (t.plumbingFixingsCount > 0) {
      let assigned = 0;
      const eligible = floorBuckets.filter((b) =>
        b.waterAfGrossDec
          .plus(b.waterAcsGrossDec)
          .plus(b.drain32GrossDec)
          .plus(b.drain40GrossDec)
          .plus(b.drain50GrossDec)
          .plus(b.drain110GrossDec)
          .greaterThan(0)
      );
      if (eligible.length === 0 || totalPlumbingM.lessThanOrEqualTo(0)) {
        generalBucket.plumbingFixingsCount = t.plumbingFixingsCount;
      } else {
        eligible.forEach((b, idx) => {
          if (idx === eligible.length - 1) {
            b.plumbingFixingsCount = Math.max(0, t.plumbingFixingsCount - assigned);
          } else {
            const mSum = b.waterAfGrossDec
              .plus(b.waterAcsGrossDec)
              .plus(b.drain32GrossDec)
              .plus(b.drain40GrossDec)
              .plus(b.drain50GrossDec)
              .plus(b.drain110GrossDec);
            const share = Math.round(
              mSum.dividedBy(totalPlumbingM).times(t.plumbingFixingsCount).toNumber()
            );
            b.plumbingFixingsCount = share;
            assigned += share;
          }
        });
      }
    }

    const totalClimaM = floorBuckets.reduce(
      (acc, b) => acc.plus(b.climaRefrigGrossDec).plus(b.climaHeatingGrossDec),
      toDecimal(0)
    );
    if (t.climaFixingsCount > 0) {
      let assigned = 0;
      const eligible = floorBuckets.filter((b) =>
        b.climaRefrigGrossDec.plus(b.climaHeatingGrossDec).greaterThan(0)
      );
      if (eligible.length === 0 || totalClimaM.lessThanOrEqualTo(0)) {
        generalBucket.climaFixingsCount = t.climaFixingsCount;
      } else {
        eligible.forEach((b, idx) => {
          if (idx === eligible.length - 1) {
            b.climaFixingsCount = Math.max(0, t.climaFixingsCount - assigned);
          } else {
            const mSum = b.climaRefrigGrossDec.plus(b.climaHeatingGrossDec);
            const share = Math.round(
              mSum.dividedBy(totalClimaM).times(t.climaFixingsCount).toNumber()
            );
            b.climaFixingsCount = share;
            assigned += share;
          }
        });
      }
    }

    allBuckets.push(...floorBuckets);
  }

  const allSpecs: DraftFloorplanLineSpec[] = [];
  const roomsTouchedSet = new Set<string>();

  for (const bucket of allBuckets) {
    const bucketSpecs = buildSpecsForBucket(
      bucket,
      floorplanProject.rooms.length,
      projectTotalSockets,
      totalAreaM2
    );
    if (bucketSpecs.length > 0) {
      if (bucket.room) {
        roomsTouchedSet.add(bucket.locationPath);
      }
      allSpecs.push(...bucketSpecs);
    }
  }

  // Numerar códigos secuenciales retrocompatibles (el primero sin sufijo, siguientes .2, .3...)
  const codeCountMap = new Map<string, number>();
  const stamp = Date.now().toString(36);
  let generatedItems: LineItem[] = allSpecs.map((spec) => {
    const seen = (codeCountMap.get(spec.baseCode) ?? 0) + 1;
    codeCountMap.set(spec.baseCode, seen);
    const assignedCode = seen === 1 ? spec.baseCode : `${spec.baseCode}.${seen}`;
    return buildLineItemFromSpec(
      spec,
      assignedCode,
      stamp,
      options.adminContext,
      laborOnlyMode
    );
  });

  if (options.adminContext) {
    generatedItems = applyAdminCostsToLineItems(
      generatedItems,
      options.adminContext,
      { laborOnlyMode }
    ).items;
  }

  // Fusión idempotente con capítulos existentes (limpia también partidas legacy de Medición Global)
  let replacedFloorplanItems = 0;
  let workingChapters: Chapter[] = estimate.chapters.map((chap) => {
    if (mode === 'replace_floorplan_items') {
      const kept = chap.items.filter((it) => {
        const isLegacyGlobal =
          it.locationPath === 'Plano 2D/3D › Medición Global' &&
          it.code.startsWith('PL-');
        return it.sourceOrigin !== 'floorplan' && !isLegacyGlobal;
      });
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
      roomsTouched: roomsTouchedSet.size,
      totalAreaM2,
      replacedFloorplanItems,
    },
  };
}
