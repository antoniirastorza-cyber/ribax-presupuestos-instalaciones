import { roundMoney } from '../../lib/math/money';

// Caudales mínimos instantáneos según CTE DB-HS 4 Tabla 2.1 (en l/s)
export const CTE_APPARATUS_FLOW_RATES: Record<string, number> = {
  lavabo: 0.05,
  bide: 0.06,
  inodoro: 0.10,
  ducha: 0.20,
  banera: 0.30,
  fregadero: 0.20,
  lavavajillas: 0.15,
  lavadora: 0.20,
  urinario: 0.10,
  grifo_jardin: 0.25,
};

// Diámetros comerciales habituales (designación comercial y diámetro interior real en mm)
export interface CommercialPipeSize {
  name: string; // ej. "DN 16 (Ø20 ext)"
  nominalInnerMm: number; // interior mm
}

const COMMERCIAL_PIPES: CommercialPipeSize[] = [
  { name: 'DN 12 (Ø16 ext / Cu 14)', nominalInnerMm: 12.0 },
  { name: 'DN 16 (Ø20 ext / Cu 18)', nominalInnerMm: 16.0 },
  { name: 'DN 20 (Ø25 ext / Cu 22)', nominalInnerMm: 20.0 },
  { name: 'DN 25 (Ø32 ext / Cu 28)', nominalInnerMm: 25.0 },
  { name: 'DN 32 (Ø40 ext / Cu 35)', nominalInnerMm: 32.0 },
  { name: 'DN 40 (Ø50 ext / Cu 42)', nominalInnerMm: 40.0 },
];

export interface ApparatusCount {
  type: string;
  count: number;
}

export interface CtePlumbingInput {
  apparatus: ApparatusCount[];
  pipeMaterial?: 'multicapa' | 'cobre' | 'polietileno';
  designVelocityMPerSec?: number; // máx 2.0 m/s para cobre, 2.5 m/s para multicapa
}

export interface CtePlumbingResult {
  apparatusCount: number;
  installedFlowLitersPerSec: number;
  simultaneityFactor: number;
  designFlowLitersPerSec: number;
  recommendedInnerDiameterMm: number;
  recommendedCommercialSize: string;
  estimatedVelocityMPerSec: number;
  notes: string;
}

/**
 * Deterministic plumbing flow and diameter calculation according to CTE DB-HS 4
 */
export function calculateCtePlumbingFlow(input: CtePlumbingInput): CtePlumbingResult {
  let totalApparatus = 0;
  let installedFlow = 0;

  for (const item of input.apparatus) {
    const rate = CTE_APPARATUS_FLOW_RATES[item.type] ?? 0.10;
    const count = Math.max(0, item.count);
    totalApparatus += count;
    installedFlow += rate * count;
  }

  // Coeficiente de simultaneidad Ksim = 1 / sqrt(n - 1) para n > 1
  let kSim = 1.0;
  if (totalApparatus > 1) {
    kSim = Math.max(0.15, 1.0 / Math.sqrt(totalApparatus - 1));
  }

  // Caudal de cálculo Q = Ksim * installedFlow
  const designFlow = installedFlow * kSim;

  // Velocidad de diseño según material
  const material = input.pipeMaterial ?? 'multicapa';
  const maxVelocity = input.designVelocityMPerSec ?? (material === 'cobre' ? 2.0 : 2.5);

  // D = sqrt(4 * Q / (pi * v))
  // Q en m³/s = designFlow * 1e-3
  // D en metros -> * 1000 para mm
  const flowM3PerSec = designFlow * 0.001;
  const theoreticalDiameterMm = flowM3PerSec > 0
    ? Math.sqrt((4 * flowM3PerSec) / (Math.PI * maxVelocity)) * 1000.0
    : 12.0;

  // Seleccionar diámetro comercial igual o inmediatamente superior
  const selectedPipe = COMMERCIAL_PIPES.find((p) => p.nominalInnerMm >= theoreticalDiameterMm)
    ?? COMMERCIAL_PIPES[COMMERCIAL_PIPES.length - 1];

  // Velocidad real resultante en la tubería seleccionada
  const selectedAreaM2 = Math.PI * Math.pow((selectedPipe.nominalInnerMm / 1000.0) / 2.0, 2);
  const actualVelocity = selectedAreaM2 > 0 ? flowM3PerSec / selectedAreaM2 : 0;

  return {
    apparatusCount: totalApparatus,
    installedFlowLitersPerSec: roundMoney(installedFlow),
    simultaneityFactor: Math.round(kSim * 10000) / 10000,
    designFlowLitersPerSec: roundMoney(designFlow),
    recommendedInnerDiameterMm: selectedPipe.nominalInnerMm,
    recommendedCommercialSize: selectedPipe.name,
    estimatedVelocityMPerSec: roundMoney(actualVelocity),
    notes: `Instalación con ${totalApparatus} aparatos. Caudal instalado: ${roundMoney(installedFlow)} l/s. Ksim: ${roundMoney(kSim)}. Caudal simultáneo de cálculo: ${roundMoney(designFlow)} l/s. Diámetro recomendado: ${selectedPipe.name} (Velocidad: ${roundMoney(actualVelocity)} m/s <= ${maxVelocity} m/s).`,
  };
}
