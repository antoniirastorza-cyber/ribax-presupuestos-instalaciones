import type {
  DrainDiameterMm,
  DrainMount,
  FloorLevel,
  MepElement2D,
  MepElementType,
  MepMountTarget,
  MepTrade,
  OpeningKind,
  Room2D,
  RoomType,
  SwitchRockerFunction,
} from '../types/floorplan';

export interface MepCatalogItem {
  type: MepElementType;
  trade: MepTrade;
  label: string;
  shortCode: string;
  mount: MepMountTarget;
  defaultHeightCm: number;
  defaultLengthCm?: number;
  defaultWidthCm?: number;
  defaultIp44?: boolean;
  defaultDrainMount?: DrainMount;
  defaultDrainDiameterMm?: DrainDiameterMm;
  description: string;
}

export const TRADE_META: Record<
  MepTrade,
  { label: string; color: string; bgClass: string; badgeClass: string }
> = {
  electricidad: {
    label: 'Electricidad',
    color: '#2563eb',
    bgClass: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
    badgeClass: 'bg-blue-600 text-white',
  },
  fontaneria: {
    label: 'Fontanería',
    color: '#0891b2',
    bgClass: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
    badgeClass: 'bg-cyan-600 text-white',
  },
  climatizacion: {
    label: 'Climatización',
    color: '#ea580c',
    bgClass: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30',
    badgeClass: 'bg-orange-600 text-white',
  },
};

export const MEP_CATALOG: MepCatalogItem[] = [
  // Electricidad
  {
    type: 'cgmp',
    trade: 'electricidad',
    label: 'Cuadro General (CGMP)',
    shortCode: 'CGMP',
    mount: 'wall',
    defaultHeightCm: 160,
    defaultWidthCm: 45,
    description: 'Cuadro general de mando y protección (REBT)',
  },
  {
    type: 'socket_1',
    trade: 'electricidad',
    label: 'Enchufe Simple (1)',
    shortCode: 'E1',
    mount: 'wall',
    defaultHeightCm: 30,
    description: 'Base de toma de corriente 16A 2P+T',
  },
  {
    type: 'socket_2',
    trade: 'electricidad',
    label: 'Enchufe Doble (2)',
    shortCode: 'E2',
    mount: 'wall',
    defaultHeightCm: 30,
    description: 'Mecanismo doble toma 16A 2P+T',
  },
  {
    type: 'socket_3',
    trade: 'electricidad',
    label: 'Enchufe Triple (3)',
    shortCode: 'E3',
    mount: 'wall',
    defaultHeightCm: 30,
    description: 'Mecanismo triple toma 16A 2P+T',
  },
  {
    type: 'socket_4',
    trade: 'electricidad',
    label: 'Enchufe Cuádruple (4)',
    shortCode: 'E4',
    mount: 'wall',
    defaultHeightCm: 30,
    description: 'Bloque cuádruple tomas 16A 2P+T',
  },
  {
    type: 'switch_1',
    trade: 'electricidad',
    label: 'Interruptor Simple',
    shortCode: 'I1',
    mount: 'wall',
    defaultHeightCm: 110,
    description: 'Interruptor unipolar 10AX',
  },
  {
    type: 'switch_2',
    trade: 'electricidad',
    label: 'Interruptor Doble',
    shortCode: 'I2',
    mount: 'wall',
    defaultHeightCm: 110,
    description: 'Doble interruptor 10AX',
  },
  {
    type: 'double_mixed',
    trade: 'electricidad',
    label: 'Mecanismo Doble Mixto (2 teclas)',
    shortCode: 'DMX',
    mount: 'wall',
    defaultHeightCm: 110,
    description: '1 caja universal con 2 teclas configurables (ej. Interruptor + Conmutador)',
  },
  {
    type: 'commutator',
    trade: 'electricidad',
    label: 'Conmutador / Cruzamiento',
    shortCode: 'CON',
    mount: 'wall',
    defaultHeightCm: 110,
    description: 'Mando de alumbrado desde varios puntos',
  },
  {
    type: 'pushbutton',
    trade: 'electricidad',
    label: 'Pulsador',
    shortCode: 'PUL',
    mount: 'wall',
    defaultHeightCm: 110,
    description: 'Pulsador timbre o telerruptor',
  },
  {
    type: 'light_point',
    trade: 'electricidad',
    label: 'Punto de Luz / Downlight',
    shortCode: 'LUZ',
    mount: 'ceiling',
    defaultHeightCm: 260,
    description: 'Luminaria o punto de luz en techo',
  },
  {
    type: 'led_strip',
    trade: 'electricidad',
    label: 'Tira LED',
    shortCode: 'LED',
    mount: 'wall',
    defaultHeightCm: 140,
    defaultLengthCm: 150,
    description: 'Tramo lineal de iluminación LED sobre pared',
  },
  {
    type: 'junction_box',
    trade: 'electricidad',
    label: 'Caja de Registro',
    shortCode: 'REG',
    mount: 'wall',
    defaultHeightCm: 230,
    description: 'Caja de derivación y empalme',
  },

  // Fontanería
  {
    type: 'water_af_acs',
    trade: 'fontaneria',
    label: 'Toma AF+ACS',
    shortCode: 'AF+C',
    mount: 'wall',
    defaultHeightCm: 60,
    description: 'Acometida agua fría y caliente sanitaria',
  },
  {
    type: 'water_af_only',
    trade: 'fontaneria',
    label: 'Toma Solo AF (Lavadora/Lavav.)',
    shortCode: 'AF',
    mount: 'wall',
    defaultHeightCm: 60,
    description: 'Toma simple agua fría para electrodoméstico',
  },
  {
    type: 'drain_pvc',
    trade: 'fontaneria',
    label: 'Desagüe Pared (Lavabo / Fregadero)',
    shortCode: 'DES',
    mount: 'wall',
    defaultHeightCm: 50,
    defaultDrainMount: 'wall',
    defaultDrainDiameterMm: 40,
    description: 'Toma de evacuación en pared a 50 cm (Ø40 baño / Ø50 cocina)',
  },
  {
    type: 'wc_drain',
    trade: 'fontaneria',
    label: 'Inodoro / WC (Ø110 suelo)',
    shortCode: 'WC',
    mount: 'floor',
    defaultHeightCm: 0,
    defaultLengthCm: 65,
    defaultWidthCm: 38,
    defaultDrainMount: 'floor',
    defaultDrainDiameterMm: 110,
    description: 'Evacuación directa en suelo Ø110 mm hacia bajante (CTE DB-HS 5)',
  },
  {
    type: 'bidet_drain',
    trade: 'fontaneria',
    label: 'Bidé (Ø40 suelo)',
    shortCode: 'BID',
    mount: 'floor',
    defaultHeightCm: 0,
    defaultLengthCm: 54,
    defaultWidthCm: 36,
    defaultDrainMount: 'floor',
    defaultDrainDiameterMm: 40,
    description: 'Desagüe sanitario en suelo Ø40 mm hacia bote sifónico o colector',
  },
  {
    type: 'siphon_box',
    trade: 'fontaneria',
    label: 'Bote Sifónico (Ø50 suelo)',
    shortCode: 'BSIF',
    mount: 'floor',
    defaultHeightCm: 0,
    defaultLengthCm: 14,
    defaultWidthCm: 14,
    defaultDrainMount: 'floor',
    defaultDrainDiameterMm: 50,
    description: 'Colector sifónico de suelo que agrupa ducha/lavabo/bidé y sale en Ø50',
  },
  {
    type: 'main_drain_downspout',
    trade: 'fontaneria',
    label: 'Bajante / Salida Desagüe Principal (Ø110)',
    shortCode: 'BAJ',
    mount: 'floor',
    defaultHeightCm: 0,
    defaultLengthCm: 20,
    defaultWidthCm: 20,
    defaultDrainMount: 'floor',
    defaultDrainDiameterMm: 110,
    description: 'Bajante general Ø110 mm / punto oficial de salida de evacuación de la vivienda',
  },
  {
    type: 'shutoff_valve',
    trade: 'fontaneria',
    label: 'Llave de Corte',
    shortCode: 'LLV',
    mount: 'wall',
    defaultHeightCm: 110,
    description: 'Llave de paso empotrada o vista',
  },
  {
    type: 'boiler_heater',
    trade: 'fontaneria',
    label: 'Caldera / Termo / Aerotermia',
    shortCode: 'ACS',
    mount: 'wall',
    defaultHeightCm: 150,
    defaultWidthCm: 45,
    description: 'Equipo de producción ACS / calefacción',
  },
  {
    type: 'manifold',
    trade: 'fontaneria',
    label: 'Colector',
    shortCode: 'COL',
    mount: 'wall',
    defaultHeightCm: 120,
    defaultWidthCm: 50,
    description: 'Colector de distribución multicapa/PEX',
  },
  {
    type: 'bathtub_shower',
    trade: 'fontaneria',
    label: 'Bañera / Plato de Ducha',
    shortCode: 'DUCH',
    mount: 'floor',
    defaultHeightCm: 0,
    defaultLengthCm: 140,
    defaultWidthCm: 75,
    defaultIp44: true,
    defaultDrainMount: 'floor',
    defaultDrainDiameterMm: 40,
    description: 'Zona húmeda ITC-BT-27 (bañera o ducha) con desagüe Ø40 en suelo',
  },

  // Climatización
  {
    type: 'split_indoor',
    trade: 'climatizacion',
    label: 'Split Interior',
    shortCode: 'SPL',
    mount: 'wall',
    defaultHeightCm: 225,
    defaultWidthCm: 85,
    description: 'Unidad interior mural de climatización',
  },
  {
    type: 'outdoor_unit',
    trade: 'climatizacion',
    label: 'Unidad Exterior',
    shortCode: 'UEX',
    mount: 'floor',
    defaultHeightCm: 30,
    defaultWidthCm: 80,
    defaultLengthCm: 35,
    defaultIp44: true,
    description: 'Condensadora exterior',
  },
  {
    type: 'radiator',
    trade: 'climatizacion',
    label: 'Radiador',
    shortCode: 'RAD',
    mount: 'wall',
    defaultHeightCm: 15,
    defaultWidthCm: 80,
    description: 'Emisor térmico de agua / eléctrico',
  },
  {
    type: 'thermostat',
    trade: 'climatizacion',
    label: 'Termostato',
    shortCode: 'TER',
    mount: 'wall',
    defaultHeightCm: 150,
    description: 'Termostato ambiente de zona',
  },
];

export const MEP_CATALOG_BY_TYPE: Record<MepElementType, MepCatalogItem> = MEP_CATALOG.reduce(
  (acc, item) => {
    acc[item.type] = item;
    return acc;
  },
  {} as Record<MepElementType, MepCatalogItem>
);

export function getDefaultMepHeightCm(
  type: MepElementType,
  roomType?: RoomType,
  ceilingHeightCm = 260
): number {
  const item = MEP_CATALOG_BY_TYPE[type];
  if (!item) return 110;

  if (
    (type === 'socket_1' ||
      type === 'socket_2' ||
      type === 'socket_3' ||
      type === 'socket_4') &&
    roomType === 'cocina'
  ) {
    return 110;
  }

  if (type === 'water_af_acs' || type === 'water_af_only') {
    if (roomType === 'bano') return 105;
    if (roomType === 'cocina') return 60;
    return 60;
  }

  if (type === 'light_point') {
    return ceilingHeightCm;
  }

  if (type === 'junction_box') {
    return Math.max(210, ceilingHeightCm - 30);
  }

  if (type === 'split_indoor') {
    return Math.max(200, ceilingHeightCm - 35);
  }

  if (type === 'led_strip') {
    return roomType === 'cocina' ? 140 : Math.max(210, ceilingHeightCm - 15);
  }

  return item.defaultHeightCm;
}

export const DRAIN_ELEMENT_TYPES = new Set<MepElementType>([
  'drain_pvc',
  'wc_drain',
  'bidet_drain',
  'siphon_box',
  'bathtub_shower',
]);

export function isDrainElementType(type: MepElementType): boolean {
  return DRAIN_ELEMENT_TYPES.has(type);
}

export function getDefaultDrainMount(type: MepElementType): DrainMount {
  if (type === 'drain_pvc') return 'wall';
  return 'floor';
}

export function getDefaultDrainDiameterMm(
  type: MepElementType,
  roomType?: RoomType
): DrainDiameterMm {
  if (type === 'wc_drain') return 110;
  if (type === 'siphon_box') return 50;
  if (type === 'bidet_drain' || type === 'bathtub_shower') return 40;
  if (type === 'drain_pvc') {
    return roomType === 'cocina' ? 50 : 40;
  }
  return 40;
}

export function resolveElementDrainMount(
  el: Pick<MepElement2D, 'type' | 'drainMount'>
): DrainMount {
  return el.drainMount ?? getDefaultDrainMount(el.type);
}

export function resolveElementDrainDiameterMm(
  el: Pick<MepElement2D, 'type' | 'drainDiameterMm'>,
  roomType?: RoomType
): DrainDiameterMm {
  return el.drainDiameterMm ?? getDefaultDrainDiameterMm(el.type, roomType);
}

export function isDownspoutMepElement(el: Pick<MepElement2D, 'type'>): boolean {
  return el.type === 'main_drain_downspout';
}

export function resolveRoomHasFalseCeiling(
  room: Pick<Room2D, 'hasFalseCeiling'> | undefined,
  floor: Pick<FloorLevel, 'routingMode'>
): boolean {
  if (room?.hasFalseCeiling !== undefined) return room.hasFalseCeiling;
  return (floor.routingMode ?? 'floor') === 'ceiling';
}

export function resolveRoomFalseCeilingHeightCm(
  room: Pick<Room2D, 'ceilingHeightCm' | 'hasFalseCeiling' | 'falseCeilingHeightCm'> | undefined,
  floor: Pick<FloorLevel, 'defaultCeilingHeightCm' | 'falseCeilingHeightCm' | 'routingMode'>
): number {
  const roomCeiling = room?.ceilingHeightCm ?? floor.defaultCeilingHeightCm;
  if (room?.hasFalseCeiling === true) {
    if (room.falseCeilingHeightCm && room.falseCeilingHeightCm > 0) {
      return Math.min(roomCeiling - 5, room.falseCeilingHeightCm);
    }
    if (floor.falseCeilingHeightCm && floor.falseCeilingHeightCm > 0) {
      return Math.min(roomCeiling - 5, floor.falseCeilingHeightCm);
    }
    return Math.max(210, roomCeiling - 15);
  }
  if (floor.falseCeilingHeightCm && floor.falseCeilingHeightCm > 0) {
    return floor.falseCeilingHeightCm;
  }
  return roomCeiling;
}

export const ROOM_TYPE_PRESETS: Record<
  RoomType,
  { label: string; color: string; defaultWallThicknessCm: number }
> = {
  salon: { label: 'Salón / Comedor', color: '#3b82f6', defaultWallThicknessCm: 12 },
  cocina: { label: 'Cocina', color: '#f59e0b', defaultWallThicknessCm: 12 },
  bano: { label: 'Baño / Aseo', color: '#06b6d4', defaultWallThicknessCm: 10 },
  dormitorio: { label: 'Dormitorio', color: '#8b5cf6', defaultWallThicknessCm: 10 },
  pasillo: { label: 'Pasillo / Distribuidor', color: '#64748b', defaultWallThicknessCm: 10 },
  local: { label: 'Local Comercial', color: '#10b981', defaultWallThicknessCm: 15 },
  nave: { label: 'Nave Industrial', color: '#f97316', defaultWallThicknessCm: 20 },
  cuadro: { label: 'Cuarto Técnico / Cuadro', color: '#ec4899', defaultWallThicknessCm: 12 },
  otro: { label: 'Otra Estancia', color: '#6366f1', defaultWallThicknessCm: 12 },
};

export const SWITCH_ROCKER_LABELS: Record<SwitchRockerFunction, string> = {
  interruptor: 'Interruptor',
  conmutador: 'Conmutador',
  cruzamiento: 'Cruzamiento',
  pulsador: 'Pulsador',
};

export const OPENING_PRESETS: Record<
  OpeningKind,
  { label: string; widthCm: number; depthCm: number; heightCm: number; sillHeightCm: number }
> = {
  door: { label: 'Puerta de paso', widthCm: 82, depthCm: 12, heightCm: 203, sillHeightCm: 0 },
  passage: {
    label: 'Hueco sin puerta (Paso abierto)',
    widthCm: 90,
    depthCm: 12,
    heightCm: 210,
    sillHeightCm: 0,
  },
  window: { label: 'Ventana', widthCm: 120, depthCm: 15, heightCm: 120, sillHeightCm: 95 },
  pillar: { label: 'Pilar estructural', widthCm: 35, depthCm: 35, heightCm: 260, sillHeightCm: 0 },
  downspout: { label: 'Bajante', widthCm: 20, depthCm: 20, heightCm: 260, sillHeightCm: 0 },
};
