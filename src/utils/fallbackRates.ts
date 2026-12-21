/**
 * Built-in approximate exchange rates (units per 1 USD) covering every
 * currency offered in `src/constants/currencies.ts`.
 *
 * Used strictly as a last-resort offline fallback when a device has never
 * cached live rates yet. The expense form clearly labels these rates as
 * approximate and lets the user edit the rate to match what they were charged.
 */
export const FALLBACK_RATES_USD: Record<string, number> = {
  USD: 1,
  PHP: 58.5,
  EUR: 0.92,
  JPY: 154,
  GBP: 0.79,
  AUD: 1.54,
  CAD: 1.4,
  CHF: 0.88,
  IDR: 16000,
  SGD: 1.34,
  THB: 34.5,
  VND: 25400,
  MYR: 4.45,
  KRW: 1400,
  HKD: 7.78,
  TWD: 32.5,
  AED: 3.6725,
  MXN: 20,
};

/**
 * Builds an approximate rate table (units of each currency per 1 unit of `base`)
 * from the bundled USD reference table, or null when `base` is not in the table.
 */
export function fallbackRatesFor(base: string): Record<string, number> | null {
  const code = (base || '').trim().toUpperCase();
  const basePerUsd = FALLBACK_RATES_USD[code];
  if (!basePerUsd) return null;

  const rates: Record<string, number> = {};
  for (const [quote, quotePerUsd] of Object.entries(FALLBACK_RATES_USD)) {
    rates[quote] = quote === code ? 1 : quotePerUsd / basePerUsd;
  }
  return rates;
}

/**
 * Approximate conversion rate (units of `to` per 1 unit of `from`), or null if
 * either currency is outside the bundled table.
 */
export function fallbackRateBetween(from: string, to: string): number | null {
  const base = (from || '').trim().toUpperCase();
  const quote = (to || '').trim().toUpperCase();
  if (!base || !quote) return null;
  if (base === quote) return 1;

  const basePerUsd = FALLBACK_RATES_USD[base];
  const quotePerUsd = FALLBACK_RATES_USD[quote];
  if (!basePerUsd || !quotePerUsd) return null;

  return quotePerUsd / basePerUsd;
}
