/**
 * Money is integer paise everywhere (ADR-007). These helpers are the only place rupees are
 * turned into paise and back, so a float never reaches storage.
 */

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const inrPaise = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

/** 150050 → "₹1,500.50"; 150000 → "₹1,500" (Indian grouping: ₹1,00,000). */
export function formatPaise(paise: number): string {
  if (!Number.isSafeInteger(paise)) throw new RangeError('Paise must be a whole number');
  const sign = paise < 0 ? '−' : '';
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / 100);
  const rest = abs % 100;
  return `${sign}₹${rest ? inrPaise.format(rupees + rest / 100) : inr.format(rupees)}`;
}

/**
 * What a person typed in rupees → paise, or null if it isn't an amount. Accepts "1500",
 * "1,500", "₹ 1,500.5", "1500.50"; rejects negatives, more than 2 decimals and other text.
 * Parses digits as strings, so 0.1 + 0.2 issues can't happen.
 */
export function parseRupees(input: string): number | null {
  const s = input.replace(/[₹,\s]/g, '');
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(paise) ? paise : null;
}

/** Paise → the plain rupee text an input shows ("1500", "1500.5" → "1500.50"). */
export function paiseToInput(paise: number): string {
  const rupees = Math.trunc(paise / 100);
  const rest = paise % 100;
  return rest ? `${rupees}.${String(rest).padStart(2, '0')}` : String(rupees);
}
