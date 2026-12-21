import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  buildMemberBreakdown,
  filterMemberExpenses,
} from '../src/utils/memberBreakdown.ts';

const expenses = [
  {
    id: 'e1',
    title: 'Groceries run',
    amount: 500,
    category: 'grocery',
    spentOn: '2026-12-19',
    spentTime: '14:00',
    paidBy: { kim: 500 },
    shares: { kim: 250, panda: 250 },
    splitMode: 'custom' as const,
    items: [
      { id: 'i1', name: 'Water 10L', amount: 120, sharedBy: ['kim', 'panda'] },
      { id: 'i2', name: 'Chips', amount: 190, sharedBy: ['panda'] },
      { id: 'i3', name: 'Coffee', amount: 190, sharedBy: ['kim'] },
    ],
    createdBy: 'kim',
    createdAt: '2026-12-19T14:00:00Z',
  },
  {
    id: 'e2',
    title: 'Dinner feast',
    amount: 1200,
    category: 'food',
    spentOn: '2026-12-20',
    spentTime: '19:30',
    paidBy: { panda: 1200 },
    shares: { kim: 600, panda: 600 },
    splitMode: 'equal' as const,
    createdBy: 'panda',
    createdAt: '2026-12-20T19:30:00Z',
  },
  {
    id: 'e3',
    title: 'Solo souvenir',
    amount: 300,
    category: 'shopping',
    spentOn: '2026-12-20',
    spentTime: '21:00',
    paidBy: { elmer: 300 },
    shares: { elmer: 300 },
    splitMode: 'equal' as const,
    createdBy: 'elmer',
    createdAt: '2026-12-20T21:00:00Z',
  },
];

const settlements = [
  {
    id: 's1',
    from: 'kim',
    to: 'panda',
    amount: 200,
    settledOn: '2026-12-20',
    status: 'confirmed' as const,
    createdBy: 'kim',
    createdAt: '2026-12-20T22:00:00Z',
  },
  {
    id: 's2',
    from: 'kim',
    to: 'panda',
    amount: 150,
    settledOn: '2026-12-20',
    status: 'pending' as const,
    createdBy: 'kim',
    createdAt: '2026-12-20T22:30:00Z',
  },
];

describe('buildMemberBreakdown', () => {
  test('computes upfront paid, shares, itemized lines, categories, and net balance cleanly', () => {
    const result = buildMemberBreakdown('kim', expenses, settlements);

    assert.equal(result.paidUpfront, 500);
    assert.equal(result.paidCount, 1);
    assert.equal(result.totalShare, 850);
    assert.equal(result.shareCount, 2);
    // Only confirmed settlement counts toward net (pending s2 excluded from sent).
    assert.equal(result.sent, 200);
    assert.equal(result.received, 0);
    // 500 paid - 850 share + 200 sent = -150 (owes 150)
    assert.equal(result.net, -150);

    // Excludes expenses where kim had 0 paid and 0 share (e3).
    assert.equal(result.expenses.length, 2);
    // Sorted newest first.
    assert.equal(result.expenses[0].expense.id, 'e2');
    assert.equal(result.expenses[1].expense.id, 'e1');

    // Itemized lines include only items kim shared, with per-person share.
    const groceryRow = result.expenses[1];
    assert.equal(groceryRow.lineItems.length, 2);
    assert.equal(groceryRow.lineItems[0].name, 'Water 10L');
    assert.equal(groceryRow.lineItems[0].memberShare, 60);
    assert.equal(groceryRow.lineItems[0].sharedByCount, 2);
    assert.equal(groceryRow.lineItems[1].name, 'Coffee');
    assert.equal(groceryRow.lineItems[1].memberShare, 190);

    // Categories sum to 100% and match share breakdown.
    assert.equal(result.categories.length, 2);
    assert.equal(result.categories[0].key, 'food');
    assert.equal(result.categories[0].amount, 600);
    assert.equal(
      result.categories.reduce((sum, slice) => sum + slice.pct, 0),
      100,
    );

    // Payments include both confirmed and pending for visibility.
    assert.equal(result.payments.length, 2);
  });

  test('filters rows accurately across all, share, and paid views', () => {
    const paidOnlyExpense = {
      ...expenses[0],
      id: 'e4',
      paidBy: { kim: 400 },
      shares: { panda: 400 },
    };
    const result = buildMemberBreakdown('kim', [...expenses, paidOnlyExpense], []);
    assert.equal(filterMemberExpenses(result.expenses, 'all').length, 3);
    assert.equal(filterMemberExpenses(result.expenses, 'share').length, 2);
    assert.equal(filterMemberExpenses(result.expenses, 'paid').length, 2);
  });
});
