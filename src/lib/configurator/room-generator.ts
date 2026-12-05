import type {
  Discipline,
  LineItem,
  BreakdownComponent,
  MechanismGama,
  RoomDimensions,
} from '../../types/domain';
import { roundMoney } from '../math/money';
import Decimal from 'decimal.js';

export type RoomProfile = 'vivienda' | 'comunidad' | 'industrial';

export interface RoomPreset {
  id: string;
  name: string;
  profile: RoomProfile;
  isWetZone: boolean;
  defaultElectrical: {
    simpleSockets: number;
    doubleSockets: number;
    lightPoints: number;
    switchesPerLightPoint: number;
    metersCableRun: number;
  };
  defaultPlumbing: {
    waterPointsColdHot: number;
    waterPointsColdOnly?: number;
    drainPoints: number;
    stopValves: number;
    metersPipeRun: number;
  };
  defaultHvac: {
    splitUnits: number;
    metersRefrigerantLine: number;
    grillesCount: number;
  };
}

export const ROOM_PRESETS: RoomPreset[] = [
  // ── VIVIENDA / RESIDENCIAL ───────────────────────────────────────────────
  {
    id: 'viv-salon',
    name: 'Salón-Comedor',
    profile: 'vivienda',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 4,
      doubleSockets: 2,
      lightPoints: 2,
      switchesPerLightPoint: 2, // Conmutado
      metersCableRun: 25,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 1,
      metersRefrigerantLine: 6,
      grillesCount: 0,
    },
  },
  {
    id: 'viv-cocina',
    name: 'Cocina',
    profile: 'vivienda',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 6, // Circuitos C4, C5
      doubleSockets: 2,
      lightPoints: 2,
      switchesPerLightPoint: 1, // Simple
      metersCableRun: 30,
    },
    defaultPlumbing: {
      waterPointsColdHot: 3, // Fregadero, Lavavajillas, Lavadora
      drainPoints: 3,
      stopValves: 2,
      metersPipeRun: 15,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 0,
    },
  },
  {
    id: 'viv-bano',
    name: 'Baño / Aseo',
    profile: 'vivienda',
    isWetZone: true, // AUTO IP44
    defaultElectrical: {
      simpleSockets: 2,
      doubleSockets: 0,
      lightPoints: 2,
      switchesPerLightPoint: 1,
      metersCableRun: 12,
    },
    defaultPlumbing: {
      waterPointsColdHot: 3, // Lavabo, Inodoro (solo fría), Ducha
      drainPoints: 3,
      stopValves: 2,
      metersPipeRun: 12,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 0,
    },
  },
  {
    id: 'viv-dorm-ppal',
    name: 'Dormitorio Matrimonio',
    profile: 'vivienda',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 4,
      doubleSockets: 1,
      lightPoints: 1,
      switchesPerLightPoint: 3, // Cruzamiento (cabecero 2 lados + entrada)
      metersCableRun: 18,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 1,
      metersRefrigerantLine: 5,
      grillesCount: 0,
    },
  },
  {
    id: 'viv-dorm-indiv',
    name: 'Habitación Individual',
    profile: 'vivienda',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 3,
      doubleSockets: 1,
      lightPoints: 1,
      switchesPerLightPoint: 2, // Conmutado (entrada + cama)
      metersCableRun: 14,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 1,
      metersRefrigerantLine: 4,
      grillesCount: 0,
    },
  },
  {
    id: 'viv-pasillo',
    name: 'Pasillo / Recibidor',
    profile: 'vivienda',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 2,
      doubleSockets: 0,
      lightPoints: 2,
      switchesPerLightPoint: 3, // Cruzamiento a lo largo del pasillo
      metersCableRun: 20,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 0,
    },
  },
  {
    id: 'viv-cuadro',
    name: 'Cuadro General de Mando y Protección',
    profile: 'vivienda',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 1, // Enchufe modular de carril DIN
      doubleSockets: 0,
      lightPoints: 1,
      switchesPerLightPoint: 1,
      metersCableRun: 5,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 0,
    },
  },

  // ── COMUNIDAD / EDIFICIO ──────────────────────────────────────────────────
  {
    id: 'com-portal',
    name: 'Portal de Entrada',
    profile: 'comunidad',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 2,
      doubleSockets: 0,
      lightPoints: 3,
      switchesPerLightPoint: 2,
      metersCableRun: 25,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 0,
    },
  },
  {
    id: 'com-escalera',
    name: 'Escalera Comunitaria',
    profile: 'comunidad',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 1,
      doubleSockets: 0,
      lightPoints: 4, // 1 por descansillo
      switchesPerLightPoint: 4, // Pulsadores con minutero temporizado
      metersCableRun: 35,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 0,
    },
  },
  {
    id: 'com-contadores',
    name: 'Cuarto de Contadores',
    profile: 'comunidad',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 2,
      doubleSockets: 0,
      lightPoints: 2,
      switchesPerLightPoint: 1,
      metersCableRun: 15,
    },
    defaultPlumbing: {
      waterPointsColdHot: 1,
      drainPoints: 1,
      stopValves: 1,
      metersPipeRun: 8,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 0,
    },
  },
  {
    id: 'com-garaje',
    name: 'Garaje Comunitario',
    profile: 'comunidad',
    isWetZone: true, // IP44/IP55 por polvo y humedad
    defaultElectrical: {
      simpleSockets: 3,
      doubleSockets: 1,
      lightPoints: 6,
      switchesPerLightPoint: 2,
      metersCableRun: 60,
    },
    defaultPlumbing: {
      waterPointsColdHot: 1,
      drainPoints: 1,
      stopValves: 1,
      metersPipeRun: 15,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 2,
    },
  },

  // ── INDUSTRIAL / TERCIARIO ────────────────────────────────────────────────
  {
    id: 'ind-nave-gym',
    name: 'Nave / Sala Principal (Gimnasio / Taller)',
    profile: 'industrial',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 8,
      doubleSockets: 4,
      lightPoints: 8, // Campanas LED o pantallas industriales
      switchesPerLightPoint: 2,
      metersCableRun: 80,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 2,
      metersRefrigerantLine: 20,
      grillesCount: 4,
    },
  },
  {
    id: 'ind-despacho',
    name: 'Despacho de Dirección / Oficinas',
    profile: 'industrial',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 6,
      doubleSockets: 3,
      lightPoints: 3,
      switchesPerLightPoint: 1,
      metersCableRun: 30,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 1,
      metersRefrigerantLine: 8,
      grillesCount: 0,
    },
  },
  {
    id: 'ind-reuniones',
    name: 'Sala de Reuniones / Conferencias',
    profile: 'industrial',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 6,
      doubleSockets: 4,
      lightPoints: 4,
      switchesPerLightPoint: 2,
      metersCableRun: 35,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 1,
      metersRefrigerantLine: 10,
      grillesCount: 0,
    },
  },
  {
    id: 'ind-vestuarios',
    name: 'Vestuarios / Aseos Húmedos',
    profile: 'industrial',
    isWetZone: true, // AUTO IP44
    defaultElectrical: {
      simpleSockets: 4,
      doubleSockets: 0,
      lightPoints: 4,
      switchesPerLightPoint: 1,
      metersCableRun: 30,
    },
    defaultPlumbing: {
      waterPointsColdHot: 6, // 4 duchas + 2 lavabos
      drainPoints: 6,
      stopValves: 4,
      metersPipeRun: 30,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 4, // Extracción forzada
    },
  },
  {
    id: 'ind-cuadro-sec',
    name: 'Cuadro Eléctrico Secundario',
    profile: 'industrial',
    isWetZone: false,
    defaultElectrical: {
      simpleSockets: 2,
      doubleSockets: 0,
      lightPoints: 1,
      switchesPerLightPoint: 1,
      metersCableRun: 8,
    },
    defaultPlumbing: {
      waterPointsColdHot: 0,
      drainPoints: 0,
      stopValves: 0,
      metersPipeRun: 0,
    },
    defaultHvac: {
      splitUnits: 0,
      metersRefrigerantLine: 0,
      grillesCount: 0,
    },
  },
];

/**
 * Returns a sensible initial room preset that already populates non-zero defaults
 * for the requested discipline (e.g. bathroom for plumbing, living room for electrical/HVAC).
 */
export function getDefaultPresetForDiscipline(
  discipline: Discipline,
  presets: RoomPreset[] = ROOM_PRESETS
): RoomPreset {
  if (discipline === 'fontaneria') {
    return (
      presets.find((p) => p.id === 'viv-bano') ??
      presets.find((p) => p.defaultPlumbing.waterPointsColdHot > 0) ??
      presets[0]
    );
  }

  if (discipline === 'climatizacion') {
    return (
      presets.find((p) => p.id === 'viv-salon') ??
      presets.find((p) => p.defaultHvac.splitUnits > 0) ??
      presets[0]
    );
  }

  return presets.find((p) => p.id === 'viv-salon') ?? presets[0];
}

// ── LÓGICA DE CONMUTACIÓN ELÉCTRICA AUTOMÁTICA ──────────────────────────────

export interface SwitchingResult {
  simpleSwitches: number;
  twoWaySwitches: number;
  intermediateSwitches: number;
  isStaircaseTimer: boolean;
  typeDescription: string;
  formulaDescription: string;
}

/**
 * Calculates switching mechanisms needed based on the number of control points per light point
 * Rule:
 *  - 1 switch: Simple switch (1 mechanism)
 *  - 2 switches: Conmutado (2 conmutadores)
 *  - 3+ switches: Cruzamiento (2 conmutadores + (n - 2) cruzamientos)
 *  - Staircase mode: Push-buttons + electronic timer relay
 */
export function calculateSwitchingMechanisms(
  numSwitches: number,
  isStaircase = false
): SwitchingResult {
  if (isStaircase && numSwitches >= 2) {
    return {
      simpleSwitches: 0,
      twoWaySwitches: 0,
      intermediateSwitches: 0,
      isStaircaseTimer: true,
      typeDescription: 'Minutero temporizado de escalera con pulsadores',
      formulaDescription: `${numSwitches} pulsadores NA + 1 minutero carril DIN`,
    };
  }

  const n = Math.max(1, Math.round(numSwitches));

  if (n <= 1) {
    return {
      simpleSwitches: 1,
      twoWaySwitches: 0,
      intermediateSwitches: 0,
      isStaircaseTimer: false,
      typeDescription: 'Interruptor simple (1 punto de mando)',
      formulaDescription: '1 interruptor simple 10AX',
    };
  }

  if (n === 2) {
    return {
      simpleSwitches: 0,
      twoWaySwitches: 2,
      intermediateSwitches: 0,
      isStaircaseTimer: false,
      typeDescription: 'Conmutado (2 puntos de mando)',
      formulaDescription: '2 conmutadores 10AX',
    };
  }

  const intermediates = n - 2;
  return {
    simpleSwitches: 0,
    twoWaySwitches: 2,
    intermediateSwitches: intermediates,
    isStaircaseTimer: false,
    typeDescription: `Cruzamiento (${n} puntos de mando)`,
    formulaDescription: `2 conmutadores + ${intermediates} mecanismo(s) de cruzamiento 10AX`,
  };
}

// ── CÁLCULO ESTIMATIVO DE CLIMATIZACIÓN (SUPERFICIE / ALTURA / VOLUMEN) ──

export interface HvacEstimation {
  areaM2: number;
  heightM: number;
  volumeM3: number;
  estimatedFrigorias: number;
  estimatedKw: number;
  label: string;
}

export function calculateHvacCapacity(areaM2: number, heightM = 2.5): HvacEstimation {
  const area = new Decimal(Math.max(0, areaM2));
  const height = new Decimal(Math.max(1, heightM));
  const volume = area.times(height);

  // Regla orientativa en edificación residencial en España:
  // 100 fg/h por m² (para h ~ 2.5m) o 40 fg/h por m³ si la altura es mayor
  const fgFromArea = area.times(100);
  const fgFromVol = volume.times(40);
  const frigoriasDec = Decimal.max(fgFromArea, fgFromVol).round();
  const frigorias = frigoriasDec.toNumber();

  // 1 fg/h = 1.163 W = 0.001163 kW
  const kwDec = frigoriasDec.times(0.001163).toDecimalPlaces(2);
  const kw = kwDec.toNumber();

  return {
    areaM2: area.toDecimalPlaces(1).toNumber(),
    heightM: height.toDecimalPlaces(2).toNumber(),
    volumeM3: volume.toDecimalPlaces(2).toNumber(),
    estimatedFrigorias: frigorias,
    estimatedKw: kw,
    label: `${frigorias.toLocaleString('es-ES')} fg/h (~${kw.toLocaleString('es-ES')} kW)`,
  };
}

// ── ESTIMACIÓN GEOMÉTRICA DE METROS DE CABLE / TUBO POR ESTANCIA ───────────

/**
 * Estimates cable meters for electrical runs based on room geometry.
 * Formula: perimeter + vertical runs (points × height × 0.7) + slack (points × 0.5m)
 */
export function estimateCableMeters(config: {
  lengthM: number;
  widthM: number;
  heightM: number;
  totalPoints: number; // sockets + lights + other electrical points
}): number {
  if (config.lengthM <= 0 || config.widthM <= 0) return 0;
  const perimeter = 2 * (config.lengthM + config.widthM);
  const verticalRuns = config.totalPoints * config.heightM * 0.7;
  const slack = config.totalPoints * 0.5;
  return Math.ceil(perimeter + verticalRuns + slack);
}

/**
 * Estimates pipe meters for plumbing runs based on room geometry.
 * Formula: half-perimeter + vertical runs (waterPoints × height × 0.5) + slack (waterPoints × 0.3m)
 */
export function estimatePipeMeters(config: {
  lengthM: number;
  widthM: number;
  heightM: number;
  waterPoints: number;
}): number {
  if (config.lengthM <= 0 || config.widthM <= 0) return 0;
  const halfPerimeter = config.lengthM + config.widthM; // plumbing usually runs along 2 walls
  const verticalRuns = config.waterPoints * config.heightM * 0.5;
  const slack = config.waterPoints * 0.3;
  return Math.ceil(halfPerimeter + verticalRuns + slack);
}

export interface LightingRecommendation {
  areaM2: number;
  recommendedMainPoints: number;
  recommendedDownlights: number;
  note: string;
}

/**
 * Recommends orientative lighting points / downlights by room surface area and room type.
 */
export function recommendLightingByArea(
  areaM2: number,
  roomName = ''
): LightingRecommendation {
  const area = new Decimal(Math.max(0, areaM2));
  if (area.lessThanOrEqualTo(0)) {
    return {
      areaM2: 0,
      recommendedMainPoints: 0,
      recommendedDownlights: 0,
      note: '',
    };
  }

  const isWorkOrPassage =
    /ba[ñn]o|aseo|cocina|pasillo|recibidor|vest[ií]bulo|oficina|despacho|local|nave|vestuario/i.test(
      roomName
    );

  if (isWorkOrPassage) {
    const downlights = Math.max(1, area.dividedBy(3.5).ceil().toNumber());
    const mainPoints = Math.min(2, Math.max(1, area.dividedBy(14).ceil().toNumber()));
    return {
      areaM2: area.toDecimalPlaces(1).toNumber(),
      recommendedMainPoints: mainPoints,
      recommendedDownlights: downlights,
      note: `Zona funcional (${area.toDecimalPlaces(1).toNumber()} m²): ~1 downlight cada 3,5 m² (${downlights} ud) o ${mainPoints} punto(s) de techo.`,
    };
  }

  const mainPoints = area.greaterThanOrEqualTo(22) ? 2 : 1;
  const downlights = Math.max(2, area.dividedBy(4).ceil().toNumber());
  return {
    areaM2: area.toDecimalPlaces(1).toNumber(),
    recommendedMainPoints: mainPoints,
    recommendedDownlights: downlights,
    note: `Estancia (${area.toDecimalPlaces(1).toNumber()} m²): ${mainPoints} punto(s) principal(es) o ~${downlights} downlights LED (1 cada 4 m²).`,
  };
}

/**
 * Calculates required clamp/tie fixings by run distance (minimum 2 fixings).
 */
export function calculateFixingsByDistance(
  meters: number,
  spacingMeters: number
): number {
  const m = new Decimal(Math.max(0, meters));
  const spacing = new Decimal(Math.max(0.1, spacingMeters));
  if (m.lessThanOrEqualTo(0)) return 0;
  return Decimal.max(2, m.dividedBy(spacing).ceil()).toNumber();
}

// ── GENERADOR DE PARTIDAS POR ESTANCIA ─────────────────────────────────────

export type WiringMode = 'tubo_unipolar' | 'manguera_multipolar';
export type PowerCableSection = '2.5' | '4' | '6';

export interface RoomLuminaireOptions {
  downlightsLed?: number;
  ceilingLamps?: number;
  linearLedFixtures?: number;
  indirectLedStripMeters?: number;
}

export interface RoomGenerationConfig {
  discipline: Discipline;
  zoneName: string;
  isWetZone: boolean;
  prefixCode?: string;

  // Electrical configuration
  electrical?: {
    simpleSockets: number;
    simpleSocketsIp44: boolean;
    doubleSockets: number;
    doubleSocketsIp44: boolean;
    tripleSockets?: number;
    tripleSocketsIp44?: boolean;
    quadSockets?: number;
    quadSocketsIp44?: boolean;
    lightPoints: number;
    switchesPerLightPoint: number;
    isStaircaseTimer?: boolean;
    doubleSwitches?: number;
    extraSwitches?: number;
    metersCableRun: number;
    lightingCableMeters?: number;
    powerCableMeters?: number;
    powerCableSection?: PowerCableSection;
    wiringMode?: WiringMode;
    junctionBoxes?: number;
    luminaires?: RoomLuminaireOptions;
    mechanismGama?: MechanismGama;
  };

  // Plumbing configuration
  plumbing?: {
    waterPointsColdHot: number;
    waterPointsColdOnly?: number;
    drainPoints: number;
    stopValves: number;
    metersPipeRun: number;
    waterHeaterType?: 'termo_electrico' | 'aerotermia_acs' | 'caldera_gas' | 'ninguno';
    pipeRunType?: 'solo_af' | 'af_acs' | 'ramales';
  };

  // Room dimensions for cable/pipe estimation
  roomDimensionsInput?: {
    lengthM: number;
    widthM: number;
    heightM: number;
  };

  // HVAC configuration
  hvac?: {
    splitUnits: number;
    metersRefrigerantLine: number;
    grillesCount: number;
    areaM2?: number;
    heightM?: number;
    hvacEquipmentType?: 'split' | 'multisplit' | 'conductos' | 'aerotermia' | 'caldera_gas';
  };
}

/**
 * Builds realistic disassembled components and line items for an analyzed room
 */
export function generateRoomLineItems(config: RoomGenerationConfig): LineItem[] {
  const items: LineItem[] = [];
  const baseCode = config.prefixCode || 'EST';
  let counter = 1;
  const now = Date.now();

  const nextCode = () => `${baseCode}.${counter < 10 ? '0' : ''}${counter++}`;

  // 1. GENERACIÓN ELÉCTRICA
  if (config.discipline === 'electricidad' && config.electrical) {
    const el = config.electrical;
    const isWet = config.isWetZone;
    const gama: MechanismGama = el.mechanismGama || 'media';
    const gamaLabel =
      gama === 'alta'
        ? 'Gama Alta / Diseño'
        : gama === 'baja'
        ? 'Gama Básica / Económica'
        : 'Gama Media / Estándar';

    // Enchufes Simples
    if (el.simpleSockets > 0) {
      const isIp44 = el.simpleSocketsIp44 || isWet;
      const matCost = isIp44
        ? gama === 'alta'
          ? 22.0
          : gama === 'baja'
          ? 9.8
          : 12.5
        : gama === 'alta'
        ? 16.5
        : gama === 'baja'
        ? 4.8
        : 7.2;

      const moHours = isIp44 ? 0.45 : 0.35;
      const moCost = 28.0;
      const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

      const components: BreakdownComponent[] = [
        {
          id: `comp-mat-sock-${now}-${counter}`,
          resourceId: isIp44 ? `res-enchufe-ip44-${gama}` : `res-enchufe-std-${gama}`,
          resourceName: isIp44
            ? `Base de enchufe 2P+TT 16A 250V estanca IP44 con tapa (${gamaLabel})`
            : `Base de enchufe 2P+TT 16A 250V con marco y garras (${gamaLabel})`,
          kind: 'material',
          unit: 'ud',
          yieldQuantity: 1,
          unitCost: matCost,
          totalCost: matCost,
        },
        {
          id: `comp-mo-sock-${now}-${counter}`,
          resourceId: 'res-mo-electricista',
          resourceName: 'Oficial 1ª Electricista',
          kind: 'labor',
          unit: 'h',
          yieldQuantity: moHours,
          unitCost: moCost,
          totalCost: roundMoney(new Decimal(moHours).times(moCost)),
        },
      ];

      items.push({
        id: `item-sock-s-${now}-${counter}`,
        code: nextCode(),
        name: `Toma de corriente simple ${isIp44 ? 'estanca IP44' : '16A 250V'} [${gamaLabel}]`,
        description: `Suministro e instalación de toma de corriente 2P+TT 16A ${
          isIp44 ? 'con protección estanca IP44 para zonas húmedas' : 'modelo'
        } [${gamaLabel}] en ${config.zoneName}. Incluye caja universal, mecanismo, embornamiento y conexionado según REBT ITC-BT-25.`,
        unit: 'ud',
        quantity: el.simpleSockets,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(el.simpleSockets)),
        totalPrice: 0,
        discipline: 'electricidad',
        zone: config.zoneName,
        normativeReference: isIp44 ? 'REBT ITC-BT-27 (Locales húmedos IP44)' : 'REBT ITC-BT-25',
        mechanismGama: gama,
        components,
      });
    }

    // Enchufes Dobles
    if (el.doubleSockets > 0) {
      const isIp44 = el.doubleSocketsIp44 || isWet;
      const matCost = isIp44
        ? gama === 'alta'
          ? 38.0
          : gama === 'baja'
          ? 17.5
          : 22.0
        : gama === 'alta'
        ? 29.5
        : gama === 'baja'
        ? 9.5
        : 13.8;

      const moHours = 0.5;
      const moCost = 28.0;
      const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

      const components: BreakdownComponent[] = [
        {
          id: `comp-mat-sock2-${now}-${counter}`,
          resourceId: isIp44 ? `res-enchufe2-ip44-${gama}` : `res-enchufe2-std-${gama}`,
          resourceName: isIp44
            ? `Base doble enchufe 2P+TT 16A IP44 monobloc (${gamaLabel})`
            : `Base doble enchufe 2P+TT 16A con marco doble (${gamaLabel})`,
          kind: 'material',
          unit: 'ud',
          yieldQuantity: 1,
          unitCost: matCost,
          totalCost: matCost,
        },
        {
          id: `comp-mo-sock2-${now}-${counter}`,
          resourceId: 'res-mo-electricista',
          resourceName: 'Oficial 1ª Electricista',
          kind: 'labor',
          unit: 'h',
          yieldQuantity: moHours,
          unitCost: moCost,
          totalCost: roundMoney(new Decimal(moHours).times(moCost)),
        },
      ];

      items.push({
        id: `item-sock-d-${now}-${counter}`,
        code: nextCode(),
        name: `Toma de corriente doble ${isIp44 ? 'estanca IP44' : '16A 250V'} [${gamaLabel}]`,
        description: `Instalación de conjunto doble de tomas de corriente 2P+TT 16A [${gamaLabel}] para puestos de trabajo o encimeras en ${config.zoneName}.`,
        unit: 'ud',
        quantity: el.doubleSockets,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(el.doubleSockets)),
        totalPrice: 0,
        discipline: 'electricidad',
        zone: config.zoneName,
        normativeReference: 'REBT ITC-BT-25',
        mechanismGama: gama,
        components,
      });
    }

    // Enchufes Triples (3 tomas) y Cuádruples (4 tomas)
    const multiSocketSpecs = [
      {
        ways: 3 as const,
        count: el.tripleSockets ?? 0,
        ip44Flag: Boolean(el.tripleSocketsIp44),
        label: 'triple (3 tomas)',
        moHours: 0.6,
        stdCost: gama === 'alta' ? 44.0 : gama === 'baja' ? 14.5 : 21.0,
        ip44Cost: gama === 'alta' ? 62.0 : gama === 'baja' ? 25.0 : 33.5,
      },
      {
        ways: 4 as const,
        count: el.quadSockets ?? 0,
        ip44Flag: Boolean(el.quadSocketsIp44),
        label: 'cuádruple (4 tomas)',
        moHours: 0.7,
        stdCost: gama === 'alta' ? 59.0 : gama === 'baja' ? 19.5 : 28.5,
        ip44Cost: gama === 'alta' ? 82.0 : gama === 'baja' ? 34.0 : 45.0,
      },
    ];

    for (const spec of multiSocketSpecs) {
      if (spec.count <= 0) continue;
      const isIp44 = spec.ip44Flag || isWet;
      const matCost = isIp44 ? spec.ip44Cost : spec.stdCost;
      const moHours = isIp44 ? roundMoney(spec.moHours + 0.1) : spec.moHours;
      const moCost = 28.0;
      const totalUnit = roundMoney(
        new Decimal(matCost).plus(new Decimal(moHours).times(moCost))
      );

      items.push({
        id: `item-sock-${spec.ways}-${now}-${counter}`,
        code: nextCode(),
        name: `Toma de corriente ${spec.label} ${
          isIp44 ? 'estanca IP44' : '16A 250V'
        } [${gamaLabel}]`,
        description: `Suministro e instalación de bloque ${spec.label} con ${spec.ways} bases de enchufe 2P+TT 16A, cajas enlazables, marco de ${spec.ways} elementos y puenteado interno [${gamaLabel}] en ${config.zoneName}.`,
        unit: 'ud',
        quantity: spec.count,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(spec.count)),
        totalPrice: 0,
        discipline: 'electricidad',
        zone: config.zoneName,
        normativeReference: isIp44
          ? 'REBT ITC-BT-27 (Locales húmedos IP44)'
          : 'REBT ITC-BT-25',
        mechanismGama: gama,
        components: [
          {
            id: `comp-mat-sock${spec.ways}-${now}-${counter}`,
            resourceId: isIp44
              ? `res-enchufe${spec.ways}-ip44-${gama}`
              : `res-enchufe${spec.ways}-std-${gama}`,
            resourceName: isIp44
              ? `Base ${spec.label} 2P+TT 16A IP44 estanca (${gamaLabel})`
              : `Base ${spec.label} 2P+TT 16A con marco múltiple (${gamaLabel})`,
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
          {
            id: `comp-mo-sock${spec.ways}-${now}-${counter}`,
            resourceId: 'res-mo-electricista',
            resourceName: 'Oficial 1ª Electricista',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: moHours,
            unitCost: moCost,
            totalCost: roundMoney(new Decimal(moHours).times(moCost)),
          },
        ],
      });
    }

    // Puntos de Luz y Mecanismos de Mando (conmutación / cruzamiento)
    if (el.lightPoints > 0) {
      const sw = calculateSwitchingMechanisms(el.switchesPerLightPoint, el.isStaircaseTimer);

      const simpleCost = gama === 'alta' ? 11.0 : gama === 'baja' ? 3.6 : 5.2;
      const twoWayCost = gama === 'alta' ? 15.0 : gama === 'baja' ? 4.5 : 6.5;
      const crossCost = gama === 'alta' ? 24.0 : gama === 'baja' ? 8.5 : 11.5;

      let matCostMec = 0;
      let moHoursMec = 0;

      if (sw.isStaircaseTimer) {
        matCostMec = 38.0; // Minutero + pulsadores
        moHoursMec = 1.2;
      } else if (sw.intermediateSwitches > 0) {
        // 2 conmutadores + N cruzamientos
        matCostMec = 2 * twoWayCost + sw.intermediateSwitches * crossCost;
        moHoursMec = 0.5 + 0.3 * el.switchesPerLightPoint;
      } else if (sw.twoWaySwitches === 2) {
        // Conmutada simple
        matCostMec = 2 * twoWayCost;
        moHoursMec = 0.7;
      } else {
        // 1 simple
        matCostMec = simpleCost;
        moHoursMec = 0.4;
      }

      const pointBaseMat = isWet ? 8.5 : 4.5; // Portalámparas / caja estanca
      const totalMatCost = roundMoney(new Decimal(matCostMec).plus(pointBaseMat));
      const moCost = 28.0;
      const totalUnit = roundMoney(new Decimal(totalMatCost).plus(new Decimal(moHoursMec).times(moCost)));

      const components: BreakdownComponent[] = [
        {
          id: `comp-mat-light-${now}-${counter}`,
          resourceId: `res-mec-light-pack-${gama}`,
          resourceName: `Mecanismos de mando (${sw.formulaDescription}) [${gamaLabel}]`,
          kind: 'material',
          unit: 'ud',
          yieldQuantity: 1,
          unitCost: totalMatCost,
          totalCost: totalMatCost,
        },
        {
          id: `comp-mo-light-${now}-${counter}`,
          resourceId: 'res-mo-electricista',
          resourceName: 'Oficial 1ª Electricista',
          kind: 'labor',
          unit: 'h',
          yieldQuantity: moHoursMec,
          unitCost: moCost,
          totalCost: roundMoney(new Decimal(moHoursMec).times(moCost)),
        },
      ];

      items.push({
        id: `item-light-${now}-${counter}`,
        code: nextCode(),
        name: `Punto de luz con gobierno: ${sw.typeDescription} [${gamaLabel}]`,
        description: `Punto de iluminación para ${config.zoneName} gobernado mediante ${sw.formulaDescription} con mecanismos de [${gamaLabel}]. Incluye cajas de mecanismo, embornamiento y conexionado libre de halógenos según REBT ITC-BT-25.`,
        unit: 'ud',
        quantity: el.lightPoints,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(el.lightPoints)),
        totalPrice: 0,
        discipline: 'electricidad',
        zone: config.zoneName,
        normativeReference: 'REBT ITC-BT-25',
        mechanismGama: gama,
        components,
      });
    }

    // Mecanismos adicionales: Interruptor Doble (2 teclas)
    if (el.doubleSwitches && el.doubleSwitches > 0) {
      const matCost = isWet
        ? gama === 'alta'
          ? 26.0
          : gama === 'baja'
          ? 11.5
          : 15.5
        : gama === 'alta'
        ? 19.5
        : gama === 'baja'
        ? 5.9
        : 8.8;
      const moHours = 0.45;
      const moCost = 28.0;
      const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

      items.push({
        id: `item-double-sw-${now}-${counter}`,
        code: nextCode(),
        name: `Interruptor doble (2 teclas) 10AX [${gamaLabel}]`,
        description: `Suministro e instalación de mecanismo interruptor doble de 2 teclas 10AX 250V ${
          isWet ? 'estanco IP44 ' : ''
        }[${gamaLabel}] en ${config.zoneName} para gobierno independiente de dos circuitos o funciones en un mismo punto.`,
        unit: 'ud',
        quantity: el.doubleSwitches,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(el.doubleSwitches)),
        totalPrice: 0,
        discipline: 'electricidad',
        zone: config.zoneName,
        normativeReference: isWet ? 'REBT ITC-BT-27 (IP44)' : 'REBT ITC-BT-25',
        mechanismGama: gama,
        components: [
          {
            id: `comp-mat-dsw-${now}-${counter}`,
            resourceId: `res-mec-doble-${gama}`,
            resourceName: `Mecanismo interruptor doble 2 teclas 10AX ${isWet ? 'IP44 ' : ''}(${gamaLabel})`,
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
          {
            id: `comp-mo-dsw-${now}-${counter}`,
            resourceId: 'res-mo-electricista',
            resourceName: 'Oficial 1ª Electricista',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: moHours,
            unitCost: moCost,
            totalCost: roundMoney(new Decimal(moHours).times(moCost)),
          },
        ],
      });
    }

    // Mecanismos adicionales: Mando / Interruptor extra (escalera, timbre, aplique...)
    if (el.extraSwitches && el.extraSwitches > 0) {
      const matCost = isWet
        ? gama === 'alta'
          ? 21.0
          : gama === 'baja'
          ? 9.2
          : 12.8
        : gama === 'alta'
        ? 14.5
        : gama === 'baja'
        ? 4.4
        : 6.5;
      const moHours = 0.35;
      const moCost = 28.0;
      const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

      items.push({
        id: `item-extra-sw-${now}-${counter}`,
        code: nextCode(),
        name: `Mando / interruptor o pulsador adicional [${gamaLabel}]`,
        description: `Instalación de mecanismo de mando adicional (pulsador de timbre/escalera o interruptor para aplique/auxiliar) [${gamaLabel}] en ${config.zoneName}. Incluye caja universal, marco y conexionado.`,
        unit: 'ud',
        quantity: el.extraSwitches,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(el.extraSwitches)),
        totalPrice: 0,
        discipline: 'electricidad',
        zone: config.zoneName,
        normativeReference: 'REBT ITC-BT-25',
        mechanismGama: gama,
        components: [
          {
            id: `comp-mat-xsw-${now}-${counter}`,
            resourceId: `res-mec-extra-${gama}`,
            resourceName: `Mecanismo interruptor / pulsador adicional (${gamaLabel})`,
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
          {
            id: `comp-mo-xsw-${now}-${counter}`,
            resourceId: 'res-mo-electricista',
            resourceName: 'Oficial 1ª Electricista',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: moHours,
            unitCost: moCost,
            totalCost: roundMoney(new Decimal(moHours).times(moCost)),
          },
        ],
      });
    }

    // Luminarias reales opcionales (Directas e Indirecta LED)
    if (el.luminaires) {
      const lum = el.luminaires;
      const directLuminaires = [
        {
          count: lum.downlightsLed ?? 0,
          idPrefix: 'downlight',
          resourceId: 'res-lum-downlight',
          name: 'Suministro y montaje de Downlight LED empotrable 12-18W',
          resourceName: 'Downlight LED empotrable 12-18W 4000K con driver',
          desc: `Taladro de falso techo, conexionado y montaje de downlight LED empotrable con driver incluido en ${config.zoneName}.`,
          matCost: 14.5,
          moHours: 0.35,
        },
        {
          count: lum.ceilingLamps ?? 0,
          idPrefix: 'plafon',
          resourceId: 'res-lum-plafon',
          name: 'Suministro y montaje de Plafón / Lámpara de techo LED 24W',
          resourceName: 'Plafón / Lámpara de techo LED 24W',
          desc: `Fijación a techo y conexionado de plafón o luminaria LED de superficie en ${config.zoneName}.`,
          matCost: 26.0,
          moHours: 0.45,
        },
        {
          count: lum.linearLedFixtures ?? 0,
          idPrefix: 'pantalla',
          resourceId: 'res-lum-pantalla',
          name: 'Suministro y montaje de Pantalla / Tubo LED lineal estanca IP65',
          resourceName: 'Pantalla / Tubo LED lineal estanca IP65 120cm',
          desc: `Montaje en techo o suspendido y conexionado de pantalla lineal LED IP65 en ${config.zoneName}.`,
          matCost: 29.0,
          moHours: 0.5,
        },
      ];

      for (const spec of directLuminaires) {
        if (spec.count <= 0) continue;
        const moCost = 28.0;
        const totalUnit = roundMoney(
          new Decimal(spec.matCost).plus(new Decimal(spec.moHours).times(moCost))
        );
        items.push({
          id: `item-lum-${spec.idPrefix}-${now}-${counter}`,
          code: nextCode(),
          name: spec.name,
          description: spec.desc,
          unit: 'ud',
          quantity: spec.count,
          unitCost: totalUnit,
          unitPrice: 0,
          totalCost: roundMoney(new Decimal(totalUnit).times(spec.count)),
          totalPrice: 0,
          discipline: 'electricidad',
          zone: config.zoneName,
          normativeReference: 'REBT ITC-BT-25 / CTE DB-HE 3',
          components: [
            {
              id: `comp-lum-mat-${spec.idPrefix}-${now}-${counter}`,
              resourceId: spec.resourceId,
              resourceName: spec.resourceName,
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: spec.matCost,
              totalCost: spec.matCost,
            },
            {
              id: `comp-lum-mo-${spec.idPrefix}-${now}-${counter}`,
              resourceId: 'res-mo-electricista',
              resourceName: 'Oficial 1ª Electricista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: spec.moHours,
              unitCost: moCost,
              totalCost: roundMoney(new Decimal(spec.moHours).times(moCost)),
            },
          ],
        });
      }

      // Iluminación Indirecta: Tira LED (metros) + Perfil aluminio con difusor + Driver
      if ((lum.indirectLedStripMeters ?? 0) > 0) {
        const stripMeters = lum.indirectLedStripMeters ?? 0;
        const stripUnitCost = 7.5;
        const profileUnitCost = 6.2;
        const driversNeeded = Math.max(1, Math.ceil(stripMeters / 10));
        const driverYieldPerM = new Decimal(driversNeeded)
          .dividedBy(stripMeters)
          .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
          .toNumber();
        const driverUnitCost = 24.0;
        const driverCostPerM = roundMoney(
          new Decimal(driverYieldPerM).times(driverUnitCost)
        );
        const moHoursPerM = 0.25;
        const moCost = 28.0;
        const moCostPerM = roundMoney(new Decimal(moHoursPerM).times(moCost));
        const totalUnit = roundMoney(
          new Decimal(stripUnitCost)
            .plus(profileUnitCost)
            .plus(driverCostPerM)
            .plus(moCostPerM)
        );

        items.push({
          id: `item-lum-tira-${now}-${counter}`,
          code: nextCode(),
          name: `Iluminación indirecta con tira LED, perfil aluminio y driver`,
          description: `Instalación de ${stripMeters} m de iluminación indirecta en foseado/mueble de ${config.zoneName}: tira LED 24V, perfil de aluminio con difusor opal y ${driversNeeded} fuente(s) de alimentación/driver LED.`,
          unit: 'm',
          quantity: stripMeters,
          unitCost: totalUnit,
          unitPrice: 0,
          totalCost: roundMoney(new Decimal(totalUnit).times(stripMeters)),
          totalPrice: 0,
          discipline: 'electricidad',
          zone: config.zoneName,
          normativeReference: 'REBT ITC-BT-25 / ITC-BT-36',
          components: [
            {
              id: `comp-tira-led-${now}-${counter}`,
              resourceId: 'res-tira-led',
              resourceName: 'Tira LED COB/SMD 24V alta eficiencia',
              kind: 'material',
              unit: 'm',
              yieldQuantity: 1,
              unitCost: stripUnitCost,
              totalCost: stripUnitCost,
            },
            {
              id: `comp-perfil-led-${now}-${counter}`,
              resourceId: 'res-perfil-led-alu',
              resourceName:
                'Perfil de aluminio anodizado con difusor opal para tira LED',
              kind: 'material',
              unit: 'm',
              yieldQuantity: 1,
              unitCost: profileUnitCost,
              totalCost: profileUnitCost,
            },
            {
              id: `comp-driver-led-${now}-${counter}`,
              resourceId: 'res-driver-led',
              resourceName: 'Fuente de alimentación / Driver LED 24V 100W',
              kind: 'material',
              unit: 'ud',
              yieldQuantity: driverYieldPerM,
              unitCost: driverUnitCost,
              totalCost: driverCostPerM,
            },
            {
              id: `comp-tira-mo-${now}-${counter}`,
              resourceId: 'res-mo-electricista',
              resourceName: 'Oficial 1ª Electricista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: moHoursPerM,
              unitCost: moCost,
              totalCost: moCostPerM,
            },
          ],
        });
      }
    }

    // Metros de Tirada de Línea y Canalización (Desglose explícito secciones + 3 hilos vs manguera)
    const wiringMode: WiringMode = el.wiringMode ?? 'tubo_unipolar';
    const hasSplitWiring =
      (el.lightingCableMeters ?? 0) > 0 || (el.powerCableMeters ?? 0) > 0;

    const pushWiringItem = (params: {
      circuitKind: 'lighting_c1' | 'power_c2' | 'combined';
      meters: number;
      section: '1.5' | '2.5' | '4' | '6';
    }) => {
      if (params.meters <= 0) return;

      const moCost = 28.0;
      const isHeavySection = params.section === '4' || params.section === '6';

      if (wiringMode === 'manguera_multipolar') {
        const hoseMap: Record<
          '1.5' | '2.5' | '4' | '6',
          { resourceId: string; name: string; cost: number; moH: number }
        > = {
          '1.5': {
            resourceId: 'res-manguera-3g15',
            name: 'Manguera multipolar RZ1-K / H07Z1-K 3G1,5 mm²',
            cost: 1.48,
            moH: 0.07,
          },
          '2.5': {
            resourceId: 'res-manguera-3g25',
            name: 'Manguera multipolar RZ1-K / H07Z1-K 3G2,5 mm²',
            cost: 2.15,
            moH: 0.07,
          },
          '4': {
            resourceId: 'res-manguera-3g4',
            name: 'Manguera multipolar RZ1-K / H07Z1-K 3G4 mm²',
            cost: 3.45,
            moH: 0.09,
          },
          '6': {
            resourceId: 'res-manguera-3g6',
            name: 'Manguera multipolar RZ1-K / H07Z1-K 3G6 mm²',
            cost: 5.1,
            moH: 0.1,
          },
        };
        const spec = hoseMap[params.section];
        const totalUnit = roundMoney(
          new Decimal(spec.cost).plus(new Decimal(spec.moH).times(moCost))
        );

        const circuitTitle =
          params.circuitKind === 'lighting_c1'
            ? `Línea de alumbrado C1 en manguera 3G${params.section.replace('.', ',')} mm² (${config.zoneName})`
            : params.circuitKind === 'power_c2'
            ? `Línea de fuerza/tomas C2 en manguera 3G${params.section.replace('.', ',')} mm² (${config.zoneName})`
            : `Línea de distribución en manguera 3G${params.section.replace('.', ',')} mm² (${config.zoneName})`;

        items.push({
          id: `item-cable-hose-${params.circuitKind}-${now}-${counter}`,
          code: nextCode(),
          name: circuitTitle,
          description: `Tendido de ${params.meters} m de manguera multipolar libre de halógenos 3G${params.section.replace('.', ',')} mm² (1 m de manguera por metro de tirada) para ${config.zoneName}.`,
          unit: 'm',
          quantity: params.meters,
          unitCost: totalUnit,
          unitPrice: 0,
          totalCost: roundMoney(new Decimal(totalUnit).times(params.meters)),
          totalPrice: 0,
          discipline: 'electricidad',
          zone: config.zoneName,
          normativeReference: 'REBT ITC-BT-19 / ITC-BT-25',
          components: [
            {
              id: `comp-hose-${now}-${counter}`,
              resourceId: spec.resourceId,
              resourceName: spec.name,
              kind: 'material',
              unit: 'm',
              yieldQuantity: 1,
              unitCost: spec.cost,
              totalCost: spec.cost,
            },
            {
              id: `comp-hose-mo-${now}-${counter}`,
              resourceId: 'res-mo-electricista',
              resourceName: 'Oficial 1ª Electricista',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: spec.moH,
              unitCost: moCost,
              totalCost: roundMoney(new Decimal(spec.moH).times(moCost)),
            },
          ],
        });
        return;
      }

      // Modo estándar España: tubo corrugado + 3 hilos unipolares H07Z1-K (F+N+TT)
      const wireSpecMap: Record<
        '1.5' | '2.5' | '4' | '6',
        {
          wireResourceId: string;
          wireName: string;
          wireUnitCost: number;
          tubeResourceId: string;
          tubeName: string;
          tubeUnitCost: number;
          moHours: number;
        }
      > = {
        '1.5': {
          wireResourceId: 'res-cable-15',
          wireName: 'Cable H07Z1-K 1,5 mm² (1 hilo unipolar; 3 hilos = F+N+TT)',
          wireUnitCost: 0.45,
          tubeResourceId: 'res-tubo-m16',
          tubeName: 'Tubo corrugado M16 libre de halógenos',
          tubeUnitCost: 0.48,
          moHours: 0.08,
        },
        '2.5': {
          wireResourceId: 'res-cable-25',
          wireName: 'Cable H07Z1-K 2,5 mm² (1 hilo unipolar; 3 hilos = F+N+TT)',
          wireUnitCost: 0.65,
          tubeResourceId: 'res-tubo-m20',
          tubeName: 'Tubo corrugado M20 no propagador de la llama',
          tubeUnitCost: 0.65,
          moHours: 0.08,
        },
        '4': {
          wireResourceId: 'res-cable-40',
          wireName: 'Cable H07Z1-K 4 mm² (1 hilo unipolar; 3 hilos = F+N+TT)',
          wireUnitCost: 1.05,
          tubeResourceId: 'res-tubo-m25',
          tubeName: 'Tubo corrugado M25 libre de halógenos',
          tubeUnitCost: 0.92,
          moHours: 0.1,
        },
        '6': {
          wireResourceId: 'res-cable-60',
          wireName: 'Cable H07Z1-K 6 mm² (1 hilo unipolar; 3 hilos = F+N+TT)',
          wireUnitCost: 1.55,
          tubeResourceId: 'res-tubo-m25',
          tubeName: 'Tubo corrugado M25 libre de halógenos',
          tubeUnitCost: 0.92,
          moHours: 0.11,
        },
      };

      const spec = wireSpecMap[params.section];
      const threeWiresCost = roundMoney(new Decimal(spec.wireUnitCost).times(3));
      const totalUnit = roundMoney(
        new Decimal(threeWiresCost)
          .plus(spec.tubeUnitCost)
          .plus(new Decimal(spec.moHours).times(moCost))
      );

      const sectionLabel = `${params.section.replace('.', ',')} mm²`;
      const conduitDiam =
        params.section === '1.5' ? 'M16' : isHeavySection ? 'M25' : 'M20';

      // Important: for lighting C1 (1.5mm²) avoid force-circuit keywords so REBT audit never false-alarms
      const lineTitle =
        params.circuitKind === 'lighting_c1'
          ? `Línea de alumbrado C1 (3 × ${sectionLabel} bajo tubo ${conduitDiam}) en ${config.zoneName}`
          : params.circuitKind === 'power_c2'
          ? `Línea de fuerza y tomas C2 (3 × ${sectionLabel} bajo tubo ${conduitDiam}) en ${config.zoneName}`
          : `Línea de alimentación y distribución (3 × ${sectionLabel} bajo tubo ${conduitDiam}) en ${config.zoneName}`;

      const lineDesc =
        params.circuitKind === 'lighting_c1'
          ? `Tirada de circuito de iluminación C1 bajo tubo corrugado ${conduitDiam} con 3 conductores unipolares H07Z1-K ${sectionLabel} (Fase, Neutro y Tierra: 3 m de hilo por metro de tubo) en ${config.zoneName}.`
          : `Tirada bajo tubo corrugado ${conduitDiam} con 3 conductores unipolares H07Z1-K ${sectionLabel} (Fase, Neutro y Protección Tierra: 3 m de hilo a ${spec.wireUnitCost.toFixed(2)} €/m = ${threeWiresCost.toFixed(2)} €/m por tirada) en ${config.zoneName}.`;

      items.push({
        id: `item-cable-run-${params.circuitKind}-${now}-${counter}`,
        code: nextCode(),
        name: lineTitle,
        description: lineDesc,
        unit: 'm',
        quantity: params.meters,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(params.meters)),
        totalPrice: 0,
        discipline: 'electricidad',
        zone: config.zoneName,
        normativeReference: 'REBT ITC-BT-19 / ITC-BT-25',
        components: [
          {
            id: `comp-mat-cable-${params.circuitKind}-${now}-${counter}`,
            resourceId: spec.wireResourceId,
            resourceName: spec.wireName,
            kind: 'material',
            unit: 'm',
            yieldQuantity: 3,
            unitCost: spec.wireUnitCost,
            totalCost: threeWiresCost,
          },
          {
            id: `comp-mat-tubo-${params.circuitKind}-${now}-${counter}`,
            resourceId: spec.tubeResourceId,
            resourceName: spec.tubeName,
            kind: 'material',
            unit: 'm',
            yieldQuantity: 1,
            unitCost: spec.tubeUnitCost,
            totalCost: spec.tubeUnitCost,
          },
          {
            id: `comp-mo-linea-${params.circuitKind}-${now}-${counter}`,
            resourceId: 'res-mo-electricista',
            resourceName: 'Oficial 1ª Electricista',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: spec.moHours,
            unitCost: moCost,
            totalCost: roundMoney(new Decimal(spec.moHours).times(moCost)),
          },
        ],
      });
    };

    if (hasSplitWiring) {
      if ((el.lightingCableMeters ?? 0) > 0) {
        pushWiringItem({
          circuitKind: 'lighting_c1',
          meters: el.lightingCableMeters ?? 0,
          section: '1.5',
        });
      }
      if ((el.powerCableMeters ?? 0) > 0) {
        pushWiringItem({
          circuitKind: 'power_c2',
          meters: el.powerCableMeters ?? 0,
          section: el.powerCableSection ?? '2.5',
        });
      }
    } else if (el.metersCableRun > 0) {
      pushWiringItem({
        circuitKind: 'combined',
        meters: el.metersCableRun,
        section: el.powerCableSection ?? '2.5',
      });
    }

    // Cajas de registro y regletas de conexión por estancia
    if ((el.junctionBoxes ?? 0) > 0) {
      const boxes = el.junctionBoxes ?? 0;
      const totalRoomPoints =
        el.simpleSockets +
        el.doubleSockets +
        (el.tripleSockets ?? 0) +
        (el.quadSockets ?? 0) +
        el.lightPoints +
        (el.doubleSwitches ?? 0) +
        (el.extraSwitches ?? 0);
      const isLargeBox = totalRoomPoints >= 6;
      const boxResourceId = isLargeBox ? 'res-caja-reg-160' : 'res-caja-reg-100';
      const boxName = isLargeBox
        ? 'Caja de registro/derivación empotrable 160×100×50 mm'
        : 'Caja de registro/derivación empotrable 100×100×45 mm';
      const boxCost = isLargeBox ? 4.6 : 2.9;
      const regletasPerBox = Math.max(3, Math.ceil(totalRoomPoints / boxes) + 2);
      const regletaUnitCost = 0.75;
      const regletasTotalCost = roundMoney(
        new Decimal(regletasPerBox).times(regletaUnitCost)
      );
      const moHours = 0.45;
      const moCost = 28.0;
      const moTotal = roundMoney(new Decimal(moHours).times(moCost));
      const totalUnit = roundMoney(
        new Decimal(boxCost).plus(regletasTotalCost).plus(moTotal)
      );

      items.push({
        id: `item-jbox-${now}-${counter}`,
        code: nextCode(),
        name: `Caja de registro y regletas de conexión en ${config.zoneName}`,
        description: `Suministro, recibido y peinado de caja de derivación empotrable ${
          isLargeBox ? '160×100 mm' : '100×100 mm'
        } con ${regletasPerBox} regletas/bornas de empalme (2,5–6 mm²) para circuitos de ${config.zoneName}.`,
        unit: 'ud',
        quantity: boxes,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(boxes)),
        totalPrice: 0,
        discipline: 'electricidad',
        zone: config.zoneName,
        normativeReference: 'REBT ITC-BT-19 / ITC-BT-25',
        components: [
          {
            id: `comp-jbox-mat-${now}-${counter}`,
            resourceId: boxResourceId,
            resourceName: boxName,
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: boxCost,
            totalCost: boxCost,
          },
          {
            id: `comp-regleta-mat-${now}-${counter}`,
            resourceId: 'res-regleta-conex',
            resourceName: 'Regleta / borna de conexión rápida 2,5-6 mm²',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: regletasPerBox,
            unitCost: regletaUnitCost,
            totalCost: regletasTotalCost,
          },
          {
            id: `comp-jbox-mo-${now}-${counter}`,
            resourceId: 'res-mo-electricista',
            resourceName: 'Oficial 1ª Electricista',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: moHours,
            unitCost: moCost,
            totalCost: moTotal,
          },
        ],
      });
    }
  }

  // 2. GENERACIÓN FONTANERÍA
  if (config.discipline === 'fontaneria' && config.plumbing) {
    const pl = config.plumbing;

    if (pl.waterPointsColdHot > 0) {
      // AF+ACS (default) → 2 codos terminales con placa por toma (1 frío + 1 caliente)
      // Solo AF → 1 codo terminal con placa por toma
      const pipeType = pl.pipeRunType || 'af_acs';
      const isDualAfAcs = pipeType === 'af_acs' || pipeType === 'ramales';
      const elbowsPerPoint = isDualAfAcs ? 2 : 1;
      const elbowUnitCost = 12.25; // Coste unitario por codo terminal con placa
      const matCost = roundMoney(new Decimal(elbowUnitCost).times(elbowsPerPoint));
      const moHours = 0.9;
      const moCost = 27.5;
      const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

      const elbowLabel = isDualAfAcs
        ? `2 codos terminales con placa (AF + ACS)`
        : `1 codo terminal con placa (solo AF)`;

      items.push({
        id: `item-water-${now}-${counter}`,
        code: nextCode(),
        name: `Punto de toma de agua ${isDualAfAcs ? 'fría y caliente sanitaria' : 'fría'}`,
        description: `Instalación de punto de suministro de agua ${isDualAfAcs ? 'fría y caliente' : 'fría'} en ${config.zoneName} mediante tubería multicapa aislada Ø16-20mm según CTE DB-HS 4. Incluye ${elbowLabel}.`,
        unit: 'ud',
        quantity: pl.waterPointsColdHot,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(pl.waterPointsColdHot)),
        totalPrice: 0,
        discipline: 'fontaneria',
        zone: config.zoneName,
        normativeReference: 'CTE DB-HS 4',
        components: [
          {
            id: `comp-plumb-pt-${now}-${counter}`,
            resourceId: 'res-font-pt',
            resourceName: `Accesorios multicapa y ${elbowLabel}`,
            kind: 'material',
            unit: 'ud',
            yieldQuantity: elbowsPerPoint,
            unitCost: elbowUnitCost,
            totalCost: matCost,
          },
          {
            id: `comp-plumb-mo-${now}-${counter}`,
            resourceId: 'res-mo-fontanero',
            resourceName: 'Oficial 1ª Fontanero',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: moHours,
            unitCost: moCost,
            totalCost: roundMoney(new Decimal(moHours).times(moCost)),
          },
        ],
      });
    }

    // Tomas Solo Agua Fría (lavadora, lavavajillas, inodoro, toma fría)
    if (pl.waterPointsColdOnly && pl.waterPointsColdOnly > 0) {
      const elbowUnitCost = 12.25; // 1 codo terminal con placa por punto AF
      const matCost = roundMoney(new Decimal(elbowUnitCost));
      const moHours = 0.55;
      const moCost = 27.5;
      const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

      items.push({
        id: `item-water-cold-${now}-${counter}`,
        code: nextCode(),
        name: `Punto de toma solo agua fría`,
        description: `Instalación de punto de suministro de agua fría sanitaria (electrodomésticos, cisterna o toma auxiliar) en ${config.zoneName} mediante tubería multicapa aislada Ø16-20mm según CTE DB-HS 4. Incluye 1 codo terminal con placa por toma.`,
        unit: 'ud',
        quantity: pl.waterPointsColdOnly,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(pl.waterPointsColdOnly)),
        totalPrice: 0,
        discipline: 'fontaneria',
        zone: config.zoneName,
        normativeReference: 'CTE DB-HS 4',
        components: [
          {
            id: `comp-plumb-cold-pt-${now}-${counter}`,
            resourceId: 'res-font-pt-af',
            resourceName: 'Accesorios multicapa y 1 codo terminal con placa (solo AF)',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: elbowUnitCost,
            totalCost: matCost,
          },
          {
            id: `comp-plumb-cold-mo-${now}-${counter}`,
            resourceId: 'res-mo-fontanero',
            resourceName: 'Oficial 1ª Fontanero',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: moHours,
            unitCost: moCost,
            totalCost: roundMoney(new Decimal(moHours).times(moCost)),
          },
        ],
      });
    }

    if (pl.drainPoints > 0) {
      const matCost = 14.0;
      const clampYieldPerUnit = 2; // 1 fijación cada 0,8 m en derivación estándar (~1,5 m)
      const clampUnitCost = 1.35;
      const clampTotalCost = roundMoney(
        new Decimal(clampYieldPerUnit).times(clampUnitCost)
      );
      const moHours = 0.7;
      const moCost = 27.5;
      const totalUnit = roundMoney(
        new Decimal(matCost)
          .plus(clampTotalCost)
          .plus(new Decimal(moHours).times(moCost))
      );

      items.push({
        id: `item-drain-${now}-${counter}`,
        code: nextCode(),
        name: `Punto de desagüe en PVC para aparato sanitario`,
        description: `Derivación individual de evacuación de aguas residuales en PVC serie evacuación Ø40-50mm para sanitarios en ${config.zoneName} según CTE DB-HS 5. Incluye abrazaderas PVC con taco y tornillo (1 fijación cada 0,8 m).`,
        unit: 'ud',
        quantity: pl.drainPoints,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(pl.drainPoints)),
        totalPrice: 0,
        discipline: 'fontaneria',
        zone: config.zoneName,
        normativeReference: 'CTE DB-HS 5',
        components: [
          {
            id: `comp-drain-mat-${now}-${counter}`,
            resourceId: 'res-drain-pvc',
            resourceName: 'Tubo y piezas PVC evacuación Ø40-50mm',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
          {
            id: `comp-drain-fix-${now}-${counter}`,
            resourceId: 'res-fijacion-pvc',
            resourceName:
              'Abrazadera PVC Ø40-50mm con taco y tornillo (1 cada 0,8 m)',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: clampYieldPerUnit,
            unitCost: clampUnitCost,
            totalCost: clampTotalCost,
          },
        ],
      });
    }

    if (pl.stopValves > 0) {
      const matCost = 18.5;
      const moHours = 0.45;
      const moCost = 27.5;
      const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

      items.push({
        id: `item-valve-${now}-${counter}`,
        code: nextCode(),
        name: `Llave de corte general de estancia (fría y caliente)`,
        description: `Válvula de corte de cuarto húmedo de esfera con mando visto o empotrado para independizar ${config.zoneName} según CTE DB-HS 4.`,
        unit: 'ud',
        quantity: pl.stopValves,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(pl.stopValves)),
        totalPrice: 0,
        discipline: 'fontaneria',
        zone: config.zoneName,
        normativeReference: 'CTE DB-HS 4',
        components: [
          {
            id: `comp-valve-mat-${now}-${counter}`,
            resourceId: 'res-valve-esfera',
            resourceName: 'Válvula de corte de esfera 1/2" con placa',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
        ],
      });
    }

    if (pl.metersPipeRun > 0) {
      const pipeType = pl.pipeRunType || 'af_acs';
      // AF+ACS → 2 líneas paralelas (fría + caliente), solo_af/ramales → 1 línea
      const lineMultiplier = pipeType === 'af_acs' ? 2 : 1;
      const effectiveMeters = roundMoney(new Decimal(pl.metersPipeRun).times(lineMultiplier));

      const matCost = 4.8; // Multicapa Ø20 aislado por metro
      const totalFixings = calculateFixingsByDistance(effectiveMeters, 0.8);
      const fixYieldPerM = new Decimal(totalFixings)
        .dividedBy(effectiveMeters)
        .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
        .toNumber();
      const fixUnitCost = 0.85;
      const fixCostPerM = roundMoney(new Decimal(fixYieldPerM).times(fixUnitCost));
      const moHours = 0.12;
      const moCost = 27.5;
      const totalUnit = roundMoney(
        new Decimal(matCost)
          .plus(fixCostPerM)
          .plus(new Decimal(moHours).times(moCost))
      );

      const pipeLabel = pipeType === 'af_acs'
        ? `(2 líneas paralelas AF + ACS: ${pl.metersPipeRun}m × 2)`
        : pipeType === 'ramales'
        ? `(ramales desde caldera/colector)`
        : `(línea única agua fría)`;

      items.push({
        id: `item-pipe-run-${now}-${counter}`,
        code: nextCode(),
        name: `Tirada de tubería de distribución multicapa aislada ${pipeLabel}`,
        description: `Tubería multicapa Ø20x2mm con coquilla calorífuga de 10mm de espesor para distribución de fontanería en ${config.zoneName}. ${pipeLabel}. Incluye ${totalFixings} fijaciones (1 fijación cada 0,8 m con grapa/abrazadera, taco, tornillo y bridas).`,
        unit: 'm',
        quantity: effectiveMeters,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(effectiveMeters)),
        totalPrice: 0,
        discipline: 'fontaneria',
        zone: config.zoneName,
        normativeReference: 'CTE DB-HS 4',
        components: [
          {
            id: `comp-pipe-mat-${now}-${counter}`,
            resourceId: 'res-pipe-multi',
            resourceName: 'Tubo multicapa aislado Ø20',
            kind: 'material',
            unit: 'm',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
          {
            id: `comp-pipe-fix-${now}-${counter}`,
            resourceId: 'res-fijacion-font',
            resourceName:
              'Fijación tubería (grapa/abrazadera con taco, tornillo y brida)',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: fixYieldPerM,
            unitCost: fixUnitCost,
            totalCost: fixCostPerM,
          },
        ],
      });
    }

    // Equipo de producción de ACS / Calentador / Termo / Caldera
    if (pl.waterHeaterType && pl.waterHeaterType !== 'ninguno') {
      let heaterName = '';
      let heaterDesc = '';
      let matCost = 0;
      let moHours = 0;

      if (pl.waterHeaterType === 'termo_electrico') {
        heaterName = 'Instalación de termo eléctrico 80-100L vitrificado';
        heaterDesc = `Instalación y conexionado de termo eléctrico mural de 80-100 litros en ${config.zoneName}. Incluye válvula de seguridad de sobrepresión a 8 bar, manguitos electrolíticos antielectrólisis, latiguillos flexibles y fijación a paramento según CTE DB-HS 4.`;
        matCost = 210.0;
        moHours = 2.5;
      } else if (pl.waterHeaterType === 'aerotermia_acs') {
        heaterName = 'Instalación de bomba de calor Aerotermia para ACS 150-200L';
        heaterDesc = `Suministro e instalación de bomba de calor termodinámica compacta para producción de ACS de alta eficiencia en ${config.zoneName}. Conexión hidráulica, conductos de aspiración/expulsión de aire y purga según CTE DB-HE 4.`;
        matCost = 1450.0;
        moHours = 4.5;
      } else if (pl.waterHeaterType === 'caldera_gas') {
        heaterName = 'Instalación de caldera mural mixta de condensación a gas';
        heaterDesc = `Montaje y conexionado de caldera mural mixta de condensación para calefacción y ACS en ${config.zoneName}. Incluye kit de evacuación concéntrica de humos Ø60/100, conexión a red de gas, toma de condensados y puesta en marcha según RITE.`;
        matCost = 980.0;
        moHours = 4.0;
      }

      if (matCost > 0) {
        const moCost = 27.5;
        const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

        items.push({
          id: `item-heater-${now}-${counter}`,
          code: nextCode(),
          name: heaterName,
          description: heaterDesc,
          unit: 'ud',
          quantity: 1,
          unitCost: totalUnit,
          unitPrice: 0,
          totalCost: totalUnit,
          totalPrice: 0,
          discipline: 'fontaneria',
          zone: config.zoneName,
          normativeReference: pl.waterHeaterType === 'aerotermia_acs' ? 'CTE DB-HE 4' : 'CTE DB-HS 4 / RITE',
          components: [
            {
              id: `comp-heater-mat-${now}-${counter}`,
              resourceId: `res-${pl.waterHeaterType}`,
              resourceName: heaterName,
              kind: 'material',
              unit: 'ud',
              yieldQuantity: 1,
              unitCost: matCost,
              totalCost: matCost,
            },
            {
              id: `comp-heater-mo-${now}-${counter}`,
              resourceId: 'res-mo-fontanero',
              resourceName: 'Oficial 1ª Fontanero / Instalador Térmico',
              kind: 'labor',
              unit: 'h',
              yieldQuantity: moHours,
              unitCost: moCost,
              totalCost: roundMoney(new Decimal(moHours).times(moCost)),
            },
          ],
        });
      }
    }
  }

  // 3. GENERACIÓN CLIMATIZACIÓN
  if (config.discipline === 'climatizacion' && config.hvac) {
    const cl = config.hvac;

    // Dimensiones y estimación térmica si se indicó superficie
    let hvacDims: RoomDimensions | undefined = undefined;
    if (cl.areaM2 && cl.areaM2 > 0) {
      const estimation = calculateHvacCapacity(cl.areaM2, cl.heightM || 2.5);
      hvacDims = {
        areaM2: estimation.areaM2,
        heightM: estimation.heightM,
        volumeM3: estimation.volumeM3,
        estimatedFrigorias: estimation.estimatedFrigorias,
        estimatedKw: estimation.estimatedKw,
      };
    }

    const eqType = cl.hvacEquipmentType || 'split';

    if (cl.splitUnits > 0 || eqType === 'split' || eqType === 'multisplit') {
      const count = cl.splitUnits > 0 ? cl.splitUnits : 1;
      const matCost = 145.0; // Soportes, silentblocks, canaleta y accesorios montaje
      const moHours = 3.5;
      const moCost = 32.0;
      const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

      const dimNote = hvacDims
        ? ` (${hvacDims.areaM2} m² • ${hvacDims.estimatedFrigorias} fg/h / ~${hvacDims.estimatedKw} kW)`
        : '';

      items.push({
        id: `item-split-${now}-${counter}`,
        code: nextCode(),
        name: `Instalación y conexionado de Split 1x1${dimNote}`,
        description: `Montaje mecánico y conexionado frigorífico/eléctrico de unidad interior y exterior en ${config.zoneName}${
          hvacDims ? ` (superficie: ${hvacDims.areaM2} m², volumen: ${hvacDims.volumeM3} m³)` : ''
        }. Incluye vacío con bomba de doble efecto, comprobación de estanqueidad y puesta en marcha según RITE.`,
        unit: 'ud',
        quantity: count,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(count)),
        totalPrice: 0,
        discipline: 'climatizacion',
        zone: config.zoneName,
        normativeReference: 'RITE IT 1.3',
        roomDimensions: hvacDims,
        components: [
          {
            id: `comp-split-pack-${now}-${counter}`,
            resourceId: 'res-split-pack',
            resourceName: 'Soportes de escuadra, silentblocks y pequeño material',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
          {
            id: `comp-split-mo-${now}-${counter}`,
            resourceId: 'res-mo-frigorista',
            resourceName: 'Oficial 1ª Frigorista / Climatizador',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: moHours,
            unitCost: moCost,
            totalCost: roundMoney(new Decimal(moHours).times(moCost)),
          },
        ],
      });
    }

    if (eqType === 'conductos') {
      const matCost = 420.0;
      const estimatedRunM = Math.max(4, Math.round(Math.sqrt(cl.areaM2 || 20) * 1.5));
      const totalFixings = calculateFixingsByDistance(estimatedRunM, 1.0);
      const fixUnitCost = 1.45;
      const fixTotalCost = roundMoney(new Decimal(totalFixings).times(fixUnitCost));
      const moHours = 7.0;
      const moCost = 32.0;
      const totalUnit = roundMoney(
        new Decimal(matCost)
          .plus(fixTotalCost)
          .plus(new Decimal(moHours).times(moCost))
      );

      items.push({
        id: `item-conductos-${now}-${counter}`,
        code: nextCode(),
        name: `Instalación de climatización por conductos en ${config.zoneName}`,
        description: `Instalación de red de conductos de aire Climaver con aislamiento acústico/térmico, embocaduras, plenum, ${totalFixings} fijaciones/varillas (1 cada 1,0 m) y máquina interior de baja silueta para falso techo según RITE.${
          hvacDims?.estimatedFrigorias ? ` Potencia estimada: ${hvacDims.estimatedFrigorias} fg/h.` : ''
        }`,
        unit: 'ud',
        quantity: 1,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: totalUnit,
        totalPrice: 0,
        discipline: 'climatizacion',
        zone: config.zoneName,
        normativeReference: 'RITE IT 1.2',
        roomDimensions: hvacDims,
        components: [
          {
            id: `comp-cond-mat-${now}-${counter}`,
            resourceId: 'res-conductos-climaver',
            resourceName: 'Paneles de fibra mineral Climaver y accesorios de fijación',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
          {
            id: `comp-cond-fix-${now}-${counter}`,
            resourceId: 'res-fijacion-clima',
            resourceName:
              'Abrazadera isofónica / bridas + taco y tornillo (1 cada 1,0 m)',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: totalFixings,
            unitCost: fixUnitCost,
            totalCost: fixTotalCost,
          },
          {
            id: `comp-cond-mo-${now}-${counter}`,
            resourceId: 'res-mo-frigorista',
            resourceName: 'Oficial 1ª Frigorista',
            kind: 'labor',
            unit: 'h',
            yieldQuantity: moHours,
            unitCost: moCost,
            totalCost: roundMoney(new Decimal(moHours).times(moCost)),
          },
        ],
      });
    }

    if (cl.metersRefrigerantLine > 0) {
      const matCost = 9.8; // Línea bitubo aislada 1/4"-3/8"
      const totalFixings = calculateFixingsByDistance(cl.metersRefrigerantLine, 1.0);
      const fixYieldPerM = new Decimal(totalFixings)
        .dividedBy(cl.metersRefrigerantLine)
        .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
        .toNumber();
      const fixUnitCost = 1.45;
      const fixCostPerM = roundMoney(new Decimal(fixYieldPerM).times(fixUnitCost));
      const moHours = 0.18;
      const moCost = 32.0;
      const totalUnit = roundMoney(
        new Decimal(matCost)
          .plus(fixCostPerM)
          .plus(new Decimal(moHours).times(moCost))
      );

      items.push({
        id: `item-clima-run-${now}-${counter}`,
        code: nextCode(),
        name: `Línea frigorífica de cobre deshidratado bitubo`,
        description: `Tirada de línea frigorífica bitubo 1/4"-3/8" con aislamiento térmico elastomérico clase 1 para ${config.zoneName}. Incluye ${totalFixings} fijaciones (1 fijación cada 1,0 m con abrazadera isofónica/bridas, taco y tornillería).`,
        unit: 'm',
        quantity: cl.metersRefrigerantLine,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(cl.metersRefrigerantLine)),
        totalPrice: 0,
        discipline: 'climatizacion',
        zone: config.zoneName,
        normativeReference: 'RITE IT 1.2',
        components: [
          {
            id: `comp-clima-pipe-${now}-${counter}`,
            resourceId: 'res-copper-refrig',
            resourceName: 'Bitubo cobre frigorífico aislado 1/4-3/8',
            kind: 'material',
            unit: 'm',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
          {
            id: `comp-clima-fix-${now}-${counter}`,
            resourceId: 'res-fijacion-clima',
            resourceName:
              'Abrazadera isofónica / bridas + taco y tornillo (clima)',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: fixYieldPerM,
            unitCost: fixUnitCost,
            totalCost: fixCostPerM,
          },
        ],
      });
    }

    if (cl.grillesCount > 0) {
      const matCost = 32.0;
      const moHours = 0.5;
      const moCost = 32.0;
      const totalUnit = roundMoney(new Decimal(matCost).plus(new Decimal(moHours).times(moCost)));

      items.push({
        id: `item-grille-${now}-${counter}`,
        code: nextCode(),
        name: `Rejilla de ventilación o difusión de aire`,
        description: `Suministro y colocación de rejilla de aluminio para ventilación forzada o impulsión de climatización en ${config.zoneName}.`,
        unit: 'ud',
        quantity: cl.grillesCount,
        unitCost: totalUnit,
        unitPrice: 0,
        totalCost: roundMoney(new Decimal(totalUnit).times(cl.grillesCount)),
        totalPrice: 0,
        discipline: 'climatizacion',
        zone: config.zoneName,
        normativeReference: 'CTE DB-HS 3 / RITE',
        components: [
          {
            id: `comp-grille-mat-${now}-${counter}`,
            resourceId: 'res-grille-alu',
            resourceName: 'Rejilla de aluminio con regulación de caudal',
            kind: 'material',
            unit: 'ud',
            yieldQuantity: 1,
            unitCost: matCost,
            totalCost: matCost,
          },
        ],
      });
    }
  }

  return items;
}
