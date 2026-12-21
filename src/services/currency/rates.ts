import { isConnected } from '@/services/offline/offlineStore';
import { convertAll } from '@/utils/convert';
import { fallbackRateBetween, fallbackRatesFor } from '@/utils/fallbackRates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

export { convertAll };

const KEY = 'tripsplit.rates.';
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;
const PREFETCH_COOLDOWN_MS = 60 * 60 * 1000;

const fetchWithTimeout = async (url: string): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

interface Cached {
  at: number;
  rates: Record<string, number>;
}

export type RateSource = 'history' | 'latest' | 'cached' | 'fallback';

interface RatesDetail {
  rates: Record<string, number>;
  source: 'latest' | 'cached' | 'fallback';
  day: string;
}

const isoDayFromMs = (ms: number): string => {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

async function readCachedTable(code: string): Promise<Cached | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY + code);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Cached;
    return parsed?.rates && typeof parsed.rates === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function fetchRatesDetailed(base: string): Promise<RatesDetail | null> {
  const code = base.toUpperCase();
  const online = isConnected();
  const stale = await readCachedTable(code);

  if (stale && Date.now() - stale.at < MAX_AGE_MS) {
    return {
      rates: stale.rates,
      source: online ? 'latest' : 'cached',
      day: isoDayFromMs(stale.at),
    };
  }

  // Skip slow network timeouts immediately when offline.
  if (online) {
    try {
      const response = await fetchWithTimeout('https://open.er-api.com/v6/latest/' + code);
      const json = await response.json();
      if (json?.result === 'success' && json.rates) {
        const now = Date.now();
        const cached: Cached = { at: now, rates: json.rates };
        AsyncStorage.setItem(KEY + code, JSON.stringify(cached)).catch(() => {});
        return { rates: cached.rates, source: 'latest', day: isoDayFromMs(now) };
      }
    } catch (error) {
      console.warn('Could not load exchange rates:', error);
    }
  }

  // Saved offline rates beat approximate defaults whenever available.
  if (stale) {
    return { rates: stale.rates, source: 'cached', day: isoDayFromMs(stale.at) };
  }

  const fallback = fallbackRatesFor(code);
  if (fallback) {
    return { rates: fallback, source: 'fallback', day: '' };
  }

  return null;
}

/** Units of every currency that one unit of `base` buys. Cached for half a day. */
export async function fetchRates(base: string): Promise<Record<string, number> | null> {
  const detail = await fetchRatesDetailed(base);
  return detail?.rates ?? null;
}

const prefetchedAt = new Map<string, number>();

/**
 * Quietly warms the local rate cache for the given currency codes while online
 * so offline foreign-currency expenses have fresh real rates ready.
 */
export function prefetchRates(codes: readonly (string | null | undefined)[]): void {
  if (!isConnected()) return;
  const now = Date.now();
  const unique = Array.from(
    new Set(
      codes
        .map((c) => (c || '').trim().toUpperCase())
        .filter((c) => /^[A-Z]{3}$/.test(c)),
    ),
  );
  for (const code of unique) {
    const last = prefetchedAt.get(code) ?? 0;
    if (now - last < PREFETCH_COOLDOWN_MS) continue;
    prefetchedAt.set(code, now);
    void fetchRates(code).catch(() => {});
  }
}

/** Rates relative to `base`, or null while loading or if they could not be fetched. */
export function useRates(base: string | undefined, needed: boolean): Record<string, number> | null {
  const normalizedBase = base?.toUpperCase() ?? '';
  const [state, setState] = useState<{
    base: string;
    rates: Record<string, number> | null;
  }>({ base: '', rates: null });

  useEffect(() => {
    if (!normalizedBase || !needed) return;
    let active = true;
    fetchRates(normalizedBase).then((value) => {
      if (active) setState({ base: normalizedBase, rates: value });
    });
    return () => {
      active = false;
    };
  }, [normalizedBase, needed]);

  if (!normalizedBase || !needed || state.base !== normalizedBase) return null;
  return state.rates;
}

export interface DatedRate {
  /** Units of `to` that one unit of `from` bought. */
  rate: number;
  /** The day the rate is for; can be a few days before the one asked for (weekends). */
  day: string;
  /** Where the rate came from: historical API, live API, saved offline cache, or built-in fallback. */
  source: RateSource;
}

const DAY_KEY = 'tripsplit.rate.';

/** Reads a rate out of either shape the history service answers with. */
const readHistoryRate = (json: any, to: string): { rate: number; day: string } | null => {
  const direct = Number(json?.rate);
  const fromTable = Number(json?.rates?.[to]);
  const rate = Number.isFinite(direct) && direct > 0 ? direct : fromTable;
  if (!(Number.isFinite(rate) && rate > 0)) return null;
  return { rate, day: typeof json?.date === 'string' ? json.date : '' };
};

/**
 * The rate on a given day: a past day's published rate when it can be found,
 * today's otherwise. Past rates never change, so each one is kept for good.
 * When offline, skips network calls immediately and uses cached historical
 * rates, pre-fetched trip/base currency tables (including inverted lookups),
 * or the built-in approximate fallback table so conversion never stalls.
 */
export async function fetchRateOn(
  from: string,
  to: string,
  day: string,
  today: string,
): Promise<DatedRate | null> {
  const base = from.toUpperCase();
  const quote = to.toUpperCase();
  if (base === quote) return { rate: 1, day, source: 'latest' };

  const online = isConnected();

  if (day && day < today) {
    const key = `${DAY_KEY}${base}.${quote}.${day}`;
    try {
      const saved = await AsyncStorage.getItem(key);
      if (saved) return JSON.parse(saved) as DatedRate;
    } catch {
      // Not saved yet.
    }
    if (online) {
      const urls = [
        `https://api.frankfurter.dev/v2/rate/${base}/${quote}?date=${day}`,
        `https://api.frankfurter.dev/v1/${day}?base=${base}&symbols=${quote}`,
      ];
      for (const url of urls) {
        try {
          const response = await fetchWithTimeout(url);
          if (!response.ok) continue;
          const found = readHistoryRate(await response.json(), quote);
          if (found) {
            const dated: DatedRate = {
              rate: found.rate,
              day: found.day || day,
              source: 'history',
            };
            AsyncStorage.setItem(key, JSON.stringify(dated)).catch(() => {});
            return dated;
          }
        } catch {
          // Try the next one, then today's rate.
        }
      }
    }
  }

  // Try direct rates (fresh cache -> live fetch if online -> stale cache).
  const directDetail = await fetchRatesDetailed(base);
  if (directDetail && directDetail.source !== 'fallback') {
    const rate = Number(directDetail.rates[quote]);
    if (Number.isFinite(rate) && rate > 0) {
      return { rate, day: directDetail.day || today, source: directDetail.source };
    }
  }

  // Pre-fetching the trip's currency (`quote`) stores rates for 160+ currencies,
  // so inverting `1 / quoteRates[base]` gives real offline rates for any pair!
  const cachedQuote = await readCachedTable(quote);
  if (cachedQuote) {
    const inverse = Number(cachedQuote.rates[base]);
    if (Number.isFinite(inverse) && inverse > 0) {
      return {
        rate: 1 / inverse,
        day: isoDayFromMs(cachedQuote.at) || today,
        source: online && Date.now() - cachedQuote.at < MAX_AGE_MS ? 'latest' : 'cached',
      };
    }
  }

  const fallback = fallbackRateBetween(base, quote);
  if (fallback !== null) {
    return { rate: fallback, day: '', source: 'fallback' };
  }

  return null;
}
