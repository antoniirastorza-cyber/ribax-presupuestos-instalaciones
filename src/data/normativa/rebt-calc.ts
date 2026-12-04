import { roundMoney } from '../../lib/math/money';

export type ElectricalSystemType = 'monofasica' | 'trifasica';
export type CableInsulationType = 'PVC_70C' | 'XLPE_90C';

export const REBT_COMMERCIAL_SECTIONS = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50];

// Intensidad máxima admisible (A) bajo tubo empotrado / superficie (ITC-BT-19 / UNE-HD 60364-5-52)
// Separado por aislamiento y número de conductores cargados: 2x (monofásica) y 3x (trifásica)
const ADMISSIBLE_CURRENTS: Record<
  CableInsulationType,
  { '2x': Record<number, number>; '3x': Record<number, number> }
> = {
  PVC_70C: {
    '2x': { 1.5: 14.5, 2.5: 19.5, 4: 26.0, 6: 34.0, 10: 46.0, 16: 61.0, 25: 80.0, 35: 99.0, 50: 119.0 },
    '3x': { 1.5: 13.5, 2.5: 18.0, 4: 24.0, 6: 31.0, 10: 42.0, 16: 56.0, 25: 73.0, 35: 89.0, 50: 108.0 },
  },
  XLPE_90C: {
    '2x': { 1.5: 17.5, 2.5: 24.0, 4: 32.0, 6: 41.0, 10: 57.0, 16: 76.0, 25: 101.0, 35: 125.0, 50: 151.0 },
    '3x': { 1.5: 15.5, 2.5: 21.0, 4: 28.0, 6: 36.0, 10: 50.0, 16: 66.0, 25: 88.0, 35: 109.0, 50: 131.0 },
  },
};

export interface RebtCalculationInput {
  systemType: ElectricalSystemType; // monofasica (230V) | trifasica (400V)
  voltage?: number; // 230 o 400 por defecto
  powerWatts: number; // Potencia en W
  lengthMeters: number; // Longitud del circuito en m
  powerFactor?: number; // Factor de potencia cos phi (default 1.0 para resistencia, 0.85 motores/clima)
  insulation?: CableInsulationType; // PVC (70 °C) o XLPE/H07Z1-K (90 °C)
  maxVoltageDropPercent?: number; // Límite % (default 3% alumbrado / 5% otros usos)
}

export interface RebtCalculationResult {
  currentAmperes: number;
  recommendedSection: number; // mm² comercial
  voltageDropVolts: number;
  voltageDropPercent: number;
  maxVoltageDropPercent: number;
  conductivityUsed: number; // 48 o 44 m/(Ω·mm²)
  admissibleCurrentForSection: number;
  complianceStatus: 'ok' | 'section_increased_for_voltage_drop' | 'exceeds_commercial_limit';
  notes: string;
}

/**
 * Deterministic REBT calculation per ITC-BT-19 for conductor sizing and voltage drop
 */
export function calculateRebtCableSection(input: RebtCalculationInput): RebtCalculationResult {
  const isMono = input.systemType === 'monofasica';
  const V = input.voltage ?? (isMono ? 230 : 400);
  const P = Math.max(0, input.powerWatts);
  const L = Math.max(0.1, input.lengthMeters);
  const cosPhi = Math.min(1.0, Math.max(0.1, input.powerFactor ?? 1.0));
  const insulation = input.insulation ?? 'XLPE_90C';
  const maxDropPct = input.maxVoltageDropPercent ?? (isMono ? 3.0 : 5.0);

  // Conductividad gamma: 48 para PVC a 70°C, 44 para XLPE/H07Z1-K a 90°C
  const gamma = insulation === 'PVC_70C' ? 48.0 : 44.0;

  // Cálculo de Intensidad I (A)
  // Monofásica: I = P / (V * cosPhi)
  // Trifásica:   I = P / (sqrt(3) * V * cosPhi)
  const current = isMono
    ? P / (V * cosPhi)
    : P / (Math.sqrt(3) * V * cosPhi);

  // Factor de longitud para caída de tensión: k = 2 (monofásica), k = 1 (trifásica)
  const k = isMono ? 2.0 : 1.0;

  // Buscamos la sección comercial mínima que cumpla ambos criterios:
  // 1. Criterio térmico: I_adm >= I
  // 2. Criterio caída de tensión: e% <= maxDropPct
  let selectedSection = REBT_COMMERCIAL_SECTIONS[0];
  let actualDropVolts = 0;
  let actualDropPct = 0;
  let complianceStatus: RebtCalculationResult['complianceStatus'] = 'ok';

  const circuitsTypeKey = isMono ? '2x' : '3x';
  const currentTable = ADMISSIBLE_CURRENTS[insulation][circuitsTypeKey];

  for (const s of REBT_COMMERCIAL_SECTIONS) {
    selectedSection = s;
    const iAdm = currentTable[s] ?? 0;

    // e (V) = (k * L * P) / (gamma * S * V)
    const dropV = (k * L * P) / (gamma * s * V);
    const dropPct = (dropV / V) * 100.0;

    actualDropVolts = dropV;
    actualDropPct = dropPct;

    if (iAdm >= current && dropPct <= maxDropPct) {
      break;
    }
  }

  // Verificar si la sección tuvo que aumentarse por caída de tensión respecto a la que solo necesitaba por intensidad
  const sectionForThermalOnly = REBT_COMMERCIAL_SECTIONS.find((s) => (currentTable[s] ?? 0) >= current) ?? REBT_COMMERCIAL_SECTIONS[REBT_COMMERCIAL_SECTIONS.length - 1];
  if (selectedSection > sectionForThermalOnly) {
    complianceStatus = 'section_increased_for_voltage_drop';
  }

  return {
    currentAmperes: roundMoney(current),
    recommendedSection: selectedSection,
    voltageDropVolts: roundMoney(actualDropVolts),
    voltageDropPercent: roundMoney(actualDropPct),
    maxVoltageDropPercent: maxDropPct,
    conductivityUsed: gamma,
    admissibleCurrentForSection: currentTable[selectedSection] ?? 0,
    complianceStatus,
    notes: `Circuito ${input.systemType} a ${V}V con ${P}W en ${L}m. Intensidad de cálculo: ${roundMoney(current)}A. Caída calculada: ${roundMoney(actualDropPct)}% (máx. permitido: ${maxDropPct}%). Sección recomendada: ${selectedSection} mm².`,
  };
}
