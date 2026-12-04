import Decimal from 'decimal.js';

// Configure Decimal for financial precision
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export type Numeric = number | string | Decimal;

export function toDecimal(value: Numeric): Decimal {
  if (value instanceof Decimal) return value;
  if (typeof value === 'number' && !Number.isFinite(value)) return new Decimal(0);
  try {
    return new Decimal(value || 0);
  } catch {
    return new Decimal(0);
  }
}

/**
 * Rounds a number to exactly 2 decimals using standard financial ROUND_HALF_UP
 */
export function roundMoney(value: Numeric): number {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Sums multiple monetary values without floating point drift
 */
export function sumMoney(...values: Numeric[]): number {
  const sum = values.reduce<Decimal>((acc, val) => acc.plus(toDecimal(val)), new Decimal(0));
  return roundMoney(sum);
}

/**
 * Multiplies two values (e.g. quantity * unit price) and rounds to cents
 */
export function multiplyMoney(a: Numeric, b: Numeric): number {
  return roundMoney(toDecimal(a).times(toDecimal(b)));
}

/**
 * Calculates a percentage of a base amount
 */
export function percentageOf(base: Numeric, percentage: Numeric): number {
  const rate = toDecimal(percentage).dividedBy(100);
  return roundMoney(toDecimal(base).times(rate));
}

/**
 * Divides and returns ratio with 4 decimals
 */
export function ratioOf(part: Numeric, total: Numeric): number {
  const tot = toDecimal(total);
  if (tot.isZero()) return 0;
  return toDecimal(part).dividedBy(tot).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Formats a monetary value in Euros according to Spain locale (es-ES)
 * Example: 1234.5 -> "1.234,50 €"
 */
export function formatCurrency(amount: Numeric): string {
  const val = roundMoney(amount);
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
    useGrouping: true,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val).replace(/\u00a0/g, ' '); // Normalize non-breaking space
}
