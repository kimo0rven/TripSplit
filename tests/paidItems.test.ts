import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { coverageFor } from '../src/utils/coverage.ts';
import {
  buildPaidItems,
  filterPaidItems,
  paidTotalsByCurrency,
  type PaidTripBundle,
} from '../src/utils/paidItems.ts';

const categoryName = (value: string) =>
  ({ food: 'Food', stay: 'Stay', transport: 'Transport', other: 'Other' })[value] ?? value;

const sampleBundles: PaidTripBundle[] = [
  {
    tripId: 'siargao',
    tripName: 'Siargao Surf',
    currency: 'PHP',
    expenses: [
      {
        id: 'e1',
        title: 'Resort Villa',
        amount: 4000,
        category: 'stay',
        spentOn: '2026-10-01',
        createdAt: '2026-10-01T08:00:00Z',
        paidBy: { kim: 4000 },
        shares: { kim: 2000, ana: 2000 },
      },
      {
        id: 'e2',
        title: 'Seafood Dinner',
        amount: 1200,
        category: 'food',
        spentOn: '2026-10-02',
        createdAt: '2026-10-02T19:00:00Z',
        paidBy: { ana: 1200 },
        shares: { kim: 700, ana: 500 },
        items: [
          { id: 'i1', name: 'Grilled Squid', amount: 600, sharedBy: ['kim'] },
          { id: 'i2', name: 'Garlic Rice', amount: 200, sharedBy: ['kim', 'ana'] },
          { id: 'i3', name: 'Mango Shake', amount: 400, sharedBy: ['ana'] },
        ],
      },
      {
        id: 'e3',
        title: 'Van Transfer',
        amount: 1000,
        category: 'transport',
        spentOn: '2026-10-03',
        createdAt: '2026-10-03T09:00:00Z',
        paidBy: { kim: 400, ana: 600 },
        shares: { kim: 500, ana: 500 },
      },
    ],
    settlements: [],
  },
  {
    tripId: 'tokyo',
    tripName: 'Tokyo Autumn',
    currency: 'JPY',
    expenses: [
      {
        id: 't1',
        title: 'Ramen Alley',
        amount: 3000,
        category: 'food',
        spentOn: '2026-11-05',
        createdAt: '2026-11-05T12:00:00Z',
        paidBy: { ben: 3000 },
        shares: { kim: 1500, ben: 1500 },
      },
      {
        id: 't2',
        title: 'Shinkansen Tickets',
        amount: 20000,
        category: 'transport',
        spentOn: '2026-11-06',
        createdAt: '2026-11-06T09:00:00Z',
        paidBy: { ben: 20000 },
        shares: { kim: 10000, ben: 10000 },
      },
    ],
    settlements: [
      {
        id: 's1',
        from: 'kim',
        to: 'ben',
        amount: 4500,
        status: 'confirmed',
        createdAt: '2026-11-07T10:00:00Z',
      },
      {
        id: 's2',
        from: 'kim',
        to: 'ben',
        amount: 7000,
        status: 'pending',
        createdAt: '2026-11-07T11:00:00Z',
      },
      {
        id: 's3',
        from: 'kim',
        to: 'ben',
        amount: 1000,
        status: 'declined',
        createdAt: '2026-11-07T12:00:00Z',
      },
    ],
  },
];

describe('buildPaidItems', () => {
  test('extracts expenses paid directly, including co-paid partial amounts, newest first', () => {
    const rows = buildPaidItems(sampleBundles, 'kim', coverageFor);
    const direct = rows.filter((row) => row.kind === 'direct');

    assert.deepEqual(
      direct.map((row) => row.expense.id),
      ['e3', 'e1'],
    );
    assert.equal(direct[0].amountPaid, 400);
    assert.equal(direct[0].expenseTotal, 1000);
    assert.equal(direct[0].coPaid, true);

    assert.equal(direct[1].amountPaid, 4000);
    assert.equal(direct[1].yourShare, 2000);
    assert.equal(direct[1].coPaid, false);
  });

  test('extracts shares paid back via confirmed settlements and via group-bill offsets, ignoring pending/declined', () => {
    const rows = buildPaidItems(sampleBundles, 'kim', coverageFor);
    const settled = rows.filter((row) => row.kind === 'settled');

    // Tokyo: 4500 confirmed pays Ramen (1500 full) + 3000 of Shinkansen (10000 partial).
    // Pending (7000) and declined (1000) are ignored.
    // Siargao: Kim's 2000 credit from Resort Villa offsets Seafood Dinner (700) and Van remainder (100).
    assert.deepEqual(
      settled.map((row) => row.expense.id),
      ['t2', 't1', 'e3', 'e2'],
    );

    const shinkansen = settled.find((row) => row.expense.id === 't2')!;
    assert.equal(shinkansen.amountPaid, 3000);
    assert.equal(shinkansen.yourShare, 10000);
    assert.equal(shinkansen.fullyCovered, false);
    assert.equal(shinkansen.viaOffset, false);
    assert.deepEqual(shinkansen.settlementIds, ['s1']);

    const ramen = settled.find((row) => row.expense.id === 't1')!;
    assert.equal(ramen.amountPaid, 1500);
    assert.equal(ramen.fullyCovered, true);
    assert.deepEqual(ramen.settlementIds, ['s1']);

    const dinner = settled.find((row) => row.expense.id === 'e2')!;
    assert.equal(dinner.amountPaid, 700);
    assert.equal(dinner.fullyCovered, true);
    assert.equal(dinner.viaOffset, true);
    assert.deepEqual(dinner.settlementIds, []);
    // Only receipt items Kim shared should be listed on settled rows.
    assert.deepEqual(
      dinner.items.map((item) => item.name),
      ['Grilled Squid', 'Garlic Rice'],
    );
  });

  test('returns empty list when user has no paid expenses or settled shares', () => {
    const rows = buildPaidItems(sampleBundles, 'stranger', coverageFor);
    assert.deepEqual(rows, []);
  });
});

describe('filterPaidItems and paidTotalsByCurrency', () => {
  const rows = buildPaidItems(sampleBundles, 'kim', coverageFor);

  test('filters by kind (including all), trip, category, and free-text query including receipt item names and amounts', () => {
    const everything = filterPaidItems(rows, { kind: 'all' }, categoryName);
    assert.equal(everything.length, 6);

    const siargaoAll = filterPaidItems(rows, { kind: 'all', tripId: 'siargao' }, categoryName);
    assert.equal(siargaoAll.length, 4);

    const byItemName = filterPaidItems(
      rows,
      { kind: 'settled', query: 'squid' },
      categoryName,
    );
    assert.deepEqual(
      byItemName.map((row) => row.expense.id),
      ['e2'],
    );

    const byTripAndCat = filterPaidItems(
      rows,
      { kind: 'settled', tripId: 'tokyo', category: 'food' },
      categoryName,
    );
    assert.deepEqual(
      byTripAndCat.map((row) => row.expense.id),
      ['t1'],
    );

    const byAmount = filterPaidItems(rows, { kind: 'direct', query: '4000' }, categoryName);
    assert.deepEqual(
      byAmount.map((row) => row.expense.id),
      ['e1'],
    );
  });

  test('aggregates totals accurately per currency, largest first', () => {
    const settled = filterPaidItems(rows, { kind: 'settled' }, categoryName);
    assert.deepEqual(paidTotalsByCurrency(settled), [
      ['JPY', 4500],
      ['PHP', 800],
    ]);

    const direct = filterPaidItems(rows, { kind: 'direct' }, categoryName);
    assert.deepEqual(paidTotalsByCurrency(direct), [['PHP', 4400]]);
  });
});
