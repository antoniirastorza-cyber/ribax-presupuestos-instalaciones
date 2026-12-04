import type { BreakdownComponent, Discipline, LineItem } from '../../types/domain';
import { roundMoney, toDecimal } from '../math/money';

// ── PRESETS DE MAQUINARIA Y MEDIOS AUXILIARES (EQUIPOS / OTROS) ─────────────

export interface MachineryPreset {
  id: string;
  resourceId: string;
  code: string;
  name: string;
  description: string;
  unit: string;
  defaultRate: number;
  disciplineHint: Discipline;
}

export const MACHINERY_PRESETS: MachineryPreset[] = [
  {
    id: 'maq-corona',
    resourceId: 'res-maq-corona',
    code: 'MAQ-01',
    name: 'Alquiler perforadora con corona de diamante',
    description:
      'Alquiler y uso de perforadora eléctrica con corona de diamante para pasamuros en hormigón armado, forjados y evacuación.',
    unit: 'jornada',
    defaultRate: 95.0,
    disciplineHint: 'general',
  },
  {
    id: 'maq-rozadora',
    resourceId: 'res-maq-rozadora',
    code: 'MAQ-02',
    name: 'Rozadora industrial con aspirador de polvo',
    description:
      'Alquiler de rozadora de doble disco con sistema de aspiración HEPA para apertura limpia de rozas en tabiquería y ladrillo.',
    unit: 'jornada',
    defaultRate: 65.0,
    disciplineHint: 'electricidad',
  },
  {
    id: 'maq-andamio',
    resourceId: 'res-maq-andamio',
    code: 'MAQ-03',
    name: 'Andamio móvil / plataforma elevadora',
    description:
      'Alquiler de torre de andamio móvil certificado o plataforma elevadora de tijera para trabajos en altura según PRL.',
    unit: 'jornada',
    defaultRate: 85.0,
    disciplineHint: 'general',
  },
  {
    id: 'maq-contenedor',
    resourceId: 'res-maq-contenedor',
    code: 'MAQ-04',
    name: 'Contenedor de escombros y gestión de residuos (RCD)',
    description:
      'Suministro, retirada y canon de vertedero autorizado para contenedor de residuos de construcción y demolición (RCD).',
    unit: 'ud',
    defaultRate: 185.0,
    disciplineHint: 'general',
  },
  {
    id: 'maq-vacio',
    resourceId: 'res-maq-vacio',
    code: 'MAQ-05',
    name: 'Equipo de vacío, manómetros y recuperadora de gases fluorados',
    description:
      'Uso de bomba de vacío de doble etapa, puente de manómetros digitales, báscula y estación recuperadora según RITE / F-Gas.',
    unit: 'jornada',
    defaultRate: 55.0,
    disciplineHint: 'climatizacion',
  },
];

export interface CreateMachineryItemInput {
  code: string;
  name: string;
  description: string;
  unit: string;
  quantity: number;
  unitCost: number;
  discipline?: Discipline;
  resourceId?: string;
  zone?: string;
}

/**
 * Builds a LineItem whose component is explicitly typed as `kind: 'machinery'`
 * so `extractEstimateCostBreakdown` totals it under `machineryCostTotal` ("Equipos / Otros").
 */
export function createMachineryLineItem(input: CreateMachineryItemInput): LineItem {
  const qty = Math.max(0, Number.isFinite(input.quantity) ? input.quantity : 1);
  const unitCost = roundMoney(Math.max(0, input.unitCost));
  const totalCost = roundMoney(toDecimal(unitCost).times(toDecimal(qty)));
  const uid = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const component: BreakdownComponent = {
    id: `comp-maq-${uid}`,
    resourceId: input.resourceId || `res-maq-custom-${uid}`,
    resourceName: input.name.trim() || 'Maquinaria / Medio auxiliar',
    kind: 'machinery',
    unit: input.unit.trim() || 'ud',
    yieldQuantity: 1,
    unitCost,
    totalCost: unitCost,
  };

  return {
    id: `item-maq-${uid}`,
    code: input.code,
    name: input.name.trim() || 'Maquinaria / Medio auxiliar',
    description: input.description.trim(),
    unit: input.unit.trim() || 'ud',
    quantity: qty,
    unitCost,
    unitPrice: 0,
    totalCost,
    totalPrice: 0,
    discipline: input.discipline || 'general',
    zone: input.zone?.trim() || 'Medios Auxiliares',
    normativeReference: 'Medios Auxiliares / PRL',
    components: [component],
  };
}

// ── PRESETS DE CUADRO GENERAL DE MANDO Y PROTECCIÓN (CGMP - ITC-BT-17) ──────

export type CgmpPresetId = 'cgmp_basica' | 'cgmp_elevada' | 'cgmp_industrial';

export interface CgmpPreset {
  id: CgmpPresetId;
  resourceId: string;
  codeSuffix: string;
  name: string;
  summary: string;
  description: string;
  materialCost: number;
  laborHours: number;
  laborHourlyRate: number;
  normativeReference: string;
}

export const CGMP_PRESETS: CgmpPreset[] = [
  {
    id: 'cgmp_basica',
    resourceId: 'res-cgmp-basica',
    codeSuffix: 'CGMP-B',
    name: 'Cuadro General CGMP Electrificación Básica (5 circuitos)',
    summary: 'IGA 25A + Sobretensiones + ID 40A/30mA + 5 PIAs (C1-C5)',
    description:
      'Suministro, montaje y conexionado de Cuadro General de Mando y Protección (CGMP) para electrificación básica de vivienda según REBT ITC-BT-17 e ITC-BT-25: caja empotrable 18 módulos, IGA 2P 25A, protector de sobretensiones permanentes y transitorias (COMBI), interruptor diferencial 2P 40A/30mA tipo AC/A y 5 PIAs (C1 10A, C2 16A, C3 25A, C4 20A, C5 16A). Incluye peinado, etiquetado y pruebas.',
    materialCost: 165.0,
    laborHours: 3.5,
    laborHourlyRate: 28.0,
    normativeReference: 'REBT ITC-BT-17 / ITC-BT-25',
  },
  {
    id: 'cgmp_elevada',
    resourceId: 'res-cgmp-elevada',
    codeSuffix: 'CGMP-E',
    name: 'Cuadro General CGMP Electrificación Elevada (8–12 circuitos)',
    summary: 'IGA 40A + Sobretensiones + 2 IDs + 10 PIAs (Clima, Secadora, Domótica)',
    description:
      'Suministro, montaje y conexionado de Cuadro General de Mando y Protección (CGMP) para electrificación elevada según REBT ITC-BT-17 e ITC-BT-25: envolvente empotrable 28-36 módulos, IGA 2P 40A, protector combinado de sobretensiones permanentes/transitorias, 2 interruptores diferenciales 2P 40A/30mA clase A/superinmunizado y hasta 10-12 PIAs independientes (alumbrado, tomas, cocina/horno, lavadora/termo, climatización, calefacción, etc.).',
    materialCost: 285.0,
    laborHours: 5.5,
    laborHourlyRate: 28.0,
    normativeReference: 'REBT ITC-BT-17 / ITC-BT-25',
  },
  {
    id: 'cgmp_industrial',
    resourceId: 'res-cgmp-industrial',
    codeSuffix: 'CGMP-T',
    name: 'Cuadro General CGMP Local / Nave / Trifásico',
    summary: 'IGA 4P + Sobretensiones 4P + Diferenciales + PIAs industriales',
    description:
      'Suministro, montaje y cableado de Cuadro General de Mando y Protección (CGMP) trifásico 400V para local comercial, garaje o nave industrial según REBT ITC-BT-17: envolvente estanca IP65, IGA tetrapolar 4P, protección sobretensiones 4P, interruptores diferenciales 4P/2P clase A 30mA, PIAs de fuerza trifásica y alumbrado de emergencia.',
    materialCost: 460.0,
    laborHours: 8.0,
    laborHourlyRate: 28.0,
    normativeReference: 'REBT ITC-BT-17 / ITC-BT-28',
  },
];

export function createCgmpLineItem(
  presetId: CgmpPresetId,
  options: {
    code: string;
    quantity?: number;
    location?: {
      levelId?: string;
      levelName?: string;
      unitId?: string;
      unitName?: string;
      path?: string;
    };
  }
): LineItem {
  const preset =
    CGMP_PRESETS.find((p) => p.id === presetId) ?? CGMP_PRESETS[0];
  const qty = Math.max(1, options.quantity ?? 1);
  const moCost = roundMoney(
    toDecimal(preset.laborHours).times(toDecimal(preset.laborHourlyRate))
  );
  const unitCost = roundMoney(toDecimal(preset.materialCost).plus(moCost));
  const totalCost = roundMoney(toDecimal(unitCost).times(qty));
  const uid = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  return {
    id: `item-cgmp-${uid}`,
    code: options.code,
    name: preset.name,
    description: preset.description,
    unit: 'ud',
    quantity: qty,
    unitCost,
    unitPrice: 0,
    totalCost,
    totalPrice: 0,
    discipline: 'electricidad',
    zone: 'Cuadro General',
    levelId: options.location?.levelId,
    levelName: options.location?.levelName,
    unitId: options.location?.unitId,
    unitName: options.location?.unitName,
    locationPath: options.location?.path
      ? `${options.location.path} › Cuadro General`
      : 'Cuadro General',
    normativeReference: preset.normativeReference,
    components: [
      {
        id: `comp-cgmp-mat-${uid}`,
        resourceId: preset.resourceId,
        resourceName: preset.name,
        kind: 'material',
        unit: 'ud',
        yieldQuantity: 1,
        unitCost: preset.materialCost,
        totalCost: preset.materialCost,
      },
      {
        id: `comp-cgmp-mo-${uid}`,
        resourceId: 'res-mo-electricista',
        resourceName: 'Oficial 1ª Electricista',
        kind: 'labor',
        unit: 'h',
        yieldQuantity: preset.laborHours,
        unitCost: preset.laborHourlyRate,
        totalCost: moCost,
      },
    ],
  };
}
