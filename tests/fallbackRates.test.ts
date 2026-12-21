import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  FALLBACK_RATES_USD,
  fallbackRateBetween,
  fallbackRatesFor,
} from '../src/utils/fallbackRates.ts';

const SUPPORTED_CURRENCIES = [
  'PHP',
  'USD',
  'EUR',
  'JPY',
  'GBP',
  'AUD',
  'CAD',
  'CHF',
  'IDR',
  'SGD',
  'THB',
  'VND',
  'MYR',
  'KRW',
  'HKD',
  'TWD',
  'AED',
  'MXN',
];

test('fallback table covers every supported app currency with positive finite rates', () => {
  for (const code of SUPPORTED_CURRENCIES) {
    const rate = FALLBACK_RATES_USD[code];
    assert.ok(typeof rate === 'number' && Number.isFinite(rate) && rate > 0, `Missing ${code}`);
  }
});

test('fallbackRatesFor builds normalized tables for any supported base currency', () => {
  const phpTable = fallbackRatesFor('php');
  assert.ok(phpTable);
  assert.equal(phpTable.PHP, 1);
  assert.ok(phpTable.USD > 0 && phpTable.USD < 1);
  assert.ok(phpTable.JPY > 1);
  assert.equal(fallbackRatesFor('ZZZ'), null);
});

test('fallbackRateBetween computes symmetric cross-rates and identity = 1', () => {
  assert.equal(fallbackRateBetween('PHP', 'PHP'), 1);
  assert.equal(fallbackRateBetween('jpy', 'JPY'), 1);

  const jpyToPhp = fallbackRateBetween('JPY', 'PHP');
  const phpToJpy = fallbackRateBetween('PHP', 'JPY');
  assert.ok(jpyToPhp !== null && phpToJpy !== null);
  assert.ok(Math.abs(jpyToPhp * phpToJpy - 1) < 1e-12);

  assert.equal(fallbackRateBetween('USD', 'ZZZ'), null);
  assert.equal(fallbackRateBetween('', 'PHP'), null);
});
