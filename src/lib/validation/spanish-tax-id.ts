export interface TaxIdValidationResult {
  isValid: boolean;
  type: 'NIF' | 'NIE' | 'CIF' | 'UNKNOWN';
  formatted: string;
  errorMessage?: string;
}

const NIF_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const CIF_LETTERS = 'JABCDEFGHI';

/**
 * Validates and formats Spanish Tax Identifiers: NIF, NIE, CIF
 */
export function validateSpanishTaxId(raw: string): TaxIdValidationResult {
  if (!raw || typeof raw !== 'string') {
    return { isValid: false, type: 'UNKNOWN', formatted: '', errorMessage: 'El identificador fiscal no puede estar vacío' };
  }

  // Clean whitespace and dashes, convert to uppercase
  const cleaned = raw.trim().replace(/[-\s]/g, '').toUpperCase();

  if (cleaned.length !== 9) {
    return {
      isValid: false,
      type: 'UNKNOWN',
      formatted: cleaned,
      errorMessage: 'El NIF/NIE/CIF debe tener exactamente 9 caracteres',
    };
  }

  // 1. Check NIE (Starts with X, Y, or Z followed by 7 digits and 1 letter)
  if (/^[XYZ]\d{7}[A-Z]$/.test(cleaned)) {
    const prefix = cleaned[0];
    const prefixDigit = prefix === 'X' ? '0' : prefix === 'Y' ? '1' : '2';
    const numberPart = prefixDigit + cleaned.slice(1, 8);
    const expectedLetter = NIF_LETTERS[parseInt(numberPart, 10) % 23];
    const actualLetter = cleaned[8];

    if (actualLetter === expectedLetter) {
      return { isValid: true, type: 'NIE', formatted: cleaned };
    }
    return {
      isValid: false,
      type: 'NIE',
      formatted: cleaned,
      errorMessage: `Letra de control de NIE incorrecta (esperada: ${expectedLetter}, recibida: ${actualLetter})`,
    };
  }

  // 2. Check NIF (8 digits followed by 1 letter)
  if (/^\d{8}[A-Z]$/.test(cleaned)) {
    const numberPart = cleaned.slice(0, 8);
    const expectedLetter = NIF_LETTERS[parseInt(numberPart, 10) % 23];
    const actualLetter = cleaned[8];

    if (actualLetter === expectedLetter) {
      return { isValid: true, type: 'NIF', formatted: cleaned };
    }
    return {
      isValid: false,
      type: 'NIF',
      formatted: cleaned,
      errorMessage: `Letra de control de NIF incorrecta (esperada: ${expectedLetter}, recibida: ${actualLetter})`,
    };
  }

  // 3. Check CIF (1 letter: A-H, J, N, P-S, U-W; followed by 7 digits and 1 control char)
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(cleaned)) {
    const firstChar = cleaned[0];
    const digits = cleaned.slice(1, 8);
    const control = cleaned[8];

    // Sum even positions (2nd, 4th, 6th digits -> index 1, 3, 5)
    let evenSum = 0;
    for (let i = 1; i < 7; i += 2) {
      evenSum += parseInt(digits[i], 10);
    }

    // Sum odd positions multiplied by 2 (1st, 3rd, 5th, 7th digits -> index 0, 2, 4, 6)
    let oddSum = 0;
    for (let i = 0; i < 7; i += 2) {
      const doubled = parseInt(digits[i], 10) * 2;
      oddSum += Math.floor(doubled / 10) + (doubled % 10);
    }

    const totalSum = evenSum + oddSum;
    const unit = totalSum % 10;
    const controlDigit = (10 - unit) % 10;
    const controlLetter = CIF_LETTERS[controlDigit];

    // Some types require letter, some number, some accept either
    const letterOnly = 'PQRSW'.includes(firstChar);
    const numberOnly = 'ABEH'.includes(firstChar);

    let isMatch = false;
    if (letterOnly) {
      isMatch = control === controlLetter;
    } else if (numberOnly) {
      isMatch = control === controlDigit.toString();
    } else {
      isMatch = control === controlDigit.toString() || control === controlLetter;
    }

    if (isMatch) {
      return { isValid: true, type: 'CIF', formatted: cleaned };
    }

    return {
      isValid: false,
      type: 'CIF',
      formatted: cleaned,
      errorMessage: `Dígito de control de CIF incorrecto (esperado: ${numberOnly ? controlDigit : controlLetter})`,
    };
  }

  return {
    isValid: false,
    type: 'UNKNOWN',
    formatted: cleaned,
    errorMessage: 'Formato no reconocido como NIF, NIE o CIF español válido',
  };
}
