import { toDecimal, roundMoney } from './money';

export interface AeatVatCheckInput {
  netTaxBase: number; // Base imponible total antes de impuestos
  materialCost: number; // Coste total de materiales
  clientSuppliedMaterials?: boolean; // Si el cliente aporta los materiales
  isNaturalPersonOrCommunity?: boolean; // Requisito 1: particular o comunidad de propietarios (por defecto true para compatibilidad)
  isDwellingOverTwoYears?: boolean; // Requisito 2: vivienda > 2 años (por defecto true para compatibilidad)
}

export type AeatVatStatus =
  | 'valid'
  | 'client_supplied_materials'
  | 'exceeded_40_percent'
  | 'missing_legal_requirements';

export interface AeatVatCheckResult {
  isValid: boolean;
  status: AeatVatStatus;
  effectiveMaterialCost: number;
  maxAllowedMaterialCost: number;
  excessAmount: number;
  materialRatioPercentage: number; // de 0 a 100 con 2 decimales
  warningMessage: string | null;
  suggestedAction: 'none' | 'switch_to_21' | 'mark_client_materials';
  isMaterialLimitValid: boolean;
  isNaturalPersonOrCommunity: boolean;
  isDwellingOverTwoYears: boolean;
  recommendedVatType: 'general_21' | 'reducido_10';
  missingRequirements: string[];
}

/**
 * Checks AEAT rule for 10% reduced VAT on home renovations (Art. 91.Uno.2.10º Ley 37/1992):
 * 1) Destinatario persona física o Comunidad de Propietarios (no empresario/profesional).
 * 2) Vivienda construida o rehabilitada hace más de 2 años.
 * 3) El coste de los materiales aportados por el ejecutor de la obra no puede exceder del 40% de la base imponible.
 */
export function checkAeatReducedVatEligibility(input: AeatVatCheckInput): AeatVatCheckResult {
  const base = toDecimal(roundMoney(input.netTaxBase));
  const rawMatCost = toDecimal(roundMoney(input.materialCost));
  const clientSupplied = Boolean(input.clientSuppliedMaterials);
  const isNaturalPersonOrCommunity = input.isNaturalPersonOrCommunity ?? true;
  const isDwellingOverTwoYears = input.isDwellingOverTwoYears ?? true;

  const effectiveMatCost = clientSupplied ? toDecimal(0) : rawMatCost;
  const exactMaxAllowed = base.isNegative() ? toDecimal(0) : base.times(0.40);
  const maxAllowed = roundMoney(exactMaxAllowed);

  let ratio = 0;
  let isMaterialExceeded = false;
  let excess = 0;

  if (base.isZero() || base.isNegative()) {
    ratio = 0;
    isMaterialExceeded = !clientSupplied && effectiveMatCost.greaterThan(0);
    excess = isMaterialExceeded ? roundMoney(effectiveMatCost) : 0;
  } else if (!clientSupplied) {
    ratio = roundMoney(effectiveMatCost.dividedBy(base).times(100));
    isMaterialExceeded = effectiveMatCost.greaterThan(exactMaxAllowed);
    if (isMaterialExceeded) {
      excess = Math.max(0.01, roundMoney(effectiveMatCost.minus(exactMaxAllowed)));
    }
  }

  const isMaterialLimitValid = !isMaterialExceeded;
  const missingRequirements: string[] = [];

  if (!isNaturalPersonOrCommunity) {
    missingRequirements.push('El destinatario no es persona física ni Comunidad de Propietarios.');
  }
  if (!isDwellingOverTwoYears) {
    missingRequirements.push('La vivienda no tiene más de 2 años desde su construcción o rehabilitación.');
  }
  if (!isMaterialLimitValid) {
    missingRequirements.push('El coste de los materiales aportados supera el 40% de la Base Imponible.');
  }

  const isValid = isNaturalPersonOrCommunity && isDwellingOverTwoYears && isMaterialLimitValid;
  const recommendedVatType: 'general_21' | 'reducido_10' = isValid ? 'reducido_10' : 'general_21';

  if (!isMaterialLimitValid) {
    return {
      isValid: false,
      status: 'exceeded_40_percent',
      effectiveMaterialCost: roundMoney(effectiveMatCost),
      maxAllowedMaterialCost: maxAllowed,
      excessAmount: excess,
      materialRatioPercentage: ratio,
      warningMessage: `El coste de los materiales (${roundMoney(effectiveMatCost)} €) supera el 40% de la Base Imponible (${maxAllowed} €) por ${excess} €. La AEAT exige tributar al 21% salvo que el cliente aporte los materiales.`,
      suggestedAction: 'switch_to_21',
      isMaterialLimitValid,
      isNaturalPersonOrCommunity,
      isDwellingOverTwoYears,
      recommendedVatType,
      missingRequirements,
    };
  }

  if (!isNaturalPersonOrCommunity || !isDwellingOverTwoYears) {
    return {
      isValid: false,
      status: 'missing_legal_requirements',
      effectiveMaterialCost: roundMoney(effectiveMatCost),
      maxAllowedMaterialCost: maxAllowed,
      excessAmount: 0,
      materialRatioPercentage: ratio,
      warningMessage: `Aunque los materiales cumplen el límite del 40%, no se cumplen los requisitos legales de destinatario/antigüedad (${missingRequirements.join(' ')}). Corresponde tributar al 21% (o 0% si aplica Inversión del Sujeto Pasivo).`,
      suggestedAction: 'switch_to_21',
      isMaterialLimitValid,
      isNaturalPersonOrCommunity,
      isDwellingOverTwoYears,
      recommendedVatType,
      missingRequirements,
    };
  }

  if (clientSupplied) {
    return {
      isValid: true,
      status: 'client_supplied_materials',
      effectiveMaterialCost: 0,
      maxAllowedMaterialCost: maxAllowed,
      excessAmount: 0,
      materialRatioPercentage: 0,
      warningMessage: null,
      suggestedAction: 'none',
      isMaterialLimitValid: true,
      isNaturalPersonOrCommunity,
      isDwellingOverTwoYears,
      recommendedVatType: 'reducido_10',
      missingRequirements: [],
    };
  }

  return {
    isValid: true,
    status: 'valid',
    effectiveMaterialCost: roundMoney(effectiveMatCost),
    maxAllowedMaterialCost: maxAllowed,
    excessAmount: 0,
    materialRatioPercentage: ratio,
    warningMessage: null,
    suggestedAction: 'none',
    isMaterialLimitValid: true,
    isNaturalPersonOrCommunity,
    isDwellingOverTwoYears,
    recommendedVatType: 'reducido_10',
    missingRequirements: [],
  };
}
