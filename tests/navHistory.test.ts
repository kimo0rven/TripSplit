import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  peekPreviousRoute,
  popPreviousRoute,
  recordRoute,
  resetNavHistory,
} from '../src/utils/navHistory.ts';

test('Dashboard -> View All expenses remembers Dashboard as the previous page', () => {
  resetNavHistory();
  recordRoute('/dashboard');
  recordRoute('/trips/t1/expenses');

  assert.equal(peekPreviousRoute('/trips/t1/expenses'), '/dashboard');
  assert.equal(popPreviousRoute('/trips/t1/expenses'), '/dashboard');
  assert.equal(peekPreviousRoute('/dashboard'), null);
});

test('Trip -> View All expenses/payments remembers the Trip page and pops cleanly on back', () => {
  resetNavHistory();
  recordRoute('/dashboard');
  recordRoute('/trips/t1');
  recordRoute('/trips/t1/payments');

  assert.equal(peekPreviousRoute('/trips/t1/payments'), '/trips/t1');

  // Navigating back to /trips/t1 pops /trips/t1/payments instead of growing the stack.
  recordRoute('/trips/t1');
  assert.equal(peekPreviousRoute('/trips/t1'), '/dashboard');
});

test('Dashboard -> View All payments remembers Dashboard instead of Profile', () => {
  resetNavHistory();
  recordRoute('/dashboard');
  recordRoute('/profile/payments');

  assert.equal(peekPreviousRoute('/profile/payments'), '/dashboard');
});

test('ignores auth/onboarding routes, query strings, trailing slashes, and consecutive duplicates', () => {
  resetNavHistory();
  recordRoute('/');
  recordRoute('/auth/login');
  recordRoute('/onboarding');
  recordRoute('/dashboard/');
  recordRoute('/dashboard?tab=1');
  recordRoute('/trips/t2/expenses/?sort=newest');

  assert.equal(peekPreviousRoute('/trips/t2/expenses'), '/dashboard');
});
