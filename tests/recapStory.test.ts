import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { buildStoryRecapModel, clipText } from '../src/utils/recapStory.ts';

const fmtMoney = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const fmtDay = (d: string) => {
  const [y, m, day] = d.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[Number(m) - 1]} ${Number(day)}, ${y}`;
};
const catLabel = (k: string) =>
  ({ food: 'Food', stay: 'Stay', activity: 'Activities', transport: 'Transport', shopping: 'Shopping', other: 'Other' })[
    k
  ] ?? k;

const baseMembers = [
  { id: 'u1', fullname: 'Kim Valencia' },
  { id: 'u2', fullname: 'Ana Reyes' },
  { id: 'u3', fullname: 'Ben Cruz' },
];

const baseExpenses = [
  {
    id: 'e1',
    title: 'Beachfront Villa',
    amount: 15000,
    category: 'stay',
    spentOn: '2026-12-12',
    paidBy: { u1: 15000 },
    shares: { u1: 5000, u2: 5000, u3: 5000 },
  },
  {
    id: 'e2',
    title: 'Seafood Feast',
    amount: 6000,
    category: 'food',
    spentOn: '2026-12-14',
    paidBy: { u2: 6000 },
    shares: { u1: 2000, u2: 2000, u3: 2000 },
  },
  {
    id: 'e3',
    title: 'Island Hopping Boat',
    amount: 4500,
    category: 'activity',
    spentOn: '2026-12-14',
    paidBy: { u1: 4500 },
    shares: { u1: 1500, u2: 1500, u3: 1500 },
  },
  {
    id: 'e4',
    title: 'Van Transfer',
    amount: 3000,
    category: 'transport',
    spentOn: '2026-12-15',
    paidBy: { u3: 3000 },
    shares: { u1: 1000, u2: 1000, u3: 1000 },
  },
  {
    id: 'e5',
    title: 'Souvenir Shirts',
    amount: 1500,
    category: 'shopping',
    spentOn: '2026-12-16',
    paidBy: { u2: 1500 },
    shares: { u1: 500, u2: 500, u3: 500 },
  },
];

describe('buildStoryRecapModel', () => {
  test('builds totals, top-4 normalized categories, and all 4 highlights with amounts shown', () => {
    const model = buildStoryRecapModel({
      trip: { name: 'Siargao Surf 2026', startDate: '2026-12-12', endDate: '2026-12-16' },
      members: baseMembers,
      expenses: baseExpenses,
      settlements: [
        { from: 'u2', to: 'u1', amount: 2500, status: 'confirmed' },
        { from: 'u3', to: 'u1', amount: 7000, status: 'confirmed' },
      ],
      planCount: 8,
      showAmounts: true,
      showCrew: true,
      formatMoney: fmtMoney,
      formatDay: fmtDay,
      categoryLabel: catLabel,
    });

    assert.equal(model.days, 5);
    assert.equal(model.totalSpentText, '₱30,000');
    assert.equal(model.perPersonText, '₱10,000');
    assert.equal(model.heroValue, '₱30,000');
    assert.equal(model.balanced, true);
    assert.equal(model.statusLabel, 'ALL SQUARED UP ✓');

    // 5 input categories collapse cleanly into 4 slices summing to 100%.
    assert.equal(model.categories.length, 4);
    assert.equal(
      model.categories.reduce((sum, c) => sum + c.pct, 0),
      100,
    );

    assert.equal(model.highlights[0].title, 'Kim');
    assert.equal(model.highlights[0].sub, '₱19,500 upfront');
    assert.equal(model.highlights[1].title, 'Beachfront Villa');
    assert.equal(model.highlights[1].sub, '₱15,000');
    assert.equal(model.highlights[2].title, 'Dec 12');
    assert.equal(model.highlights[3].title, 'All Squared Up');
  });

  test('hides peso amounts and crew names cleanly when privacy toggles are off', () => {
    const model = buildStoryRecapModel({
      trip: { name: 'Siargao Surf 2026', startDate: '2026-12-12', endDate: '2026-12-16' },
      members: baseMembers,
      expenses: baseExpenses,
      settlements: [],
      planCount: 8,
      showAmounts: false,
      showCrew: false,
      formatMoney: fmtMoney,
      formatDay: fmtDay,
      categoryLabel: catLabel,
    });

    assert.equal(model.balanced, false);
    assert.equal(model.heroValue, '5 DAYS');
    assert.equal(model.heroValue.includes('₱'), false);
    assert.equal(model.heroMeta.includes('₱'), false);
    assert.equal(model.highlights[0].title, 'Group MVP');
    assert.equal(model.highlights[0].sub, '65% of bills paid');
    assert.equal(model.highlights[1].sub.includes('₱'), false);
    assert.equal(model.highlights[3].sub, 'Almost squared up');
  });

  test('caps crew badges at 5 with extraCrew overflow count and clips long titles', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `m${i}`, fullname: `Member${i}` }));
    const model = buildStoryRecapModel({
      trip: { name: 'Super Long International Backpacking Adventure 2026' },
      members: many,
      expenses: [],
      settlements: [],
      planCount: 3,
      showAmounts: true,
      showCrew: true,
      formatMoney: fmtMoney,
      formatDay: fmtDay,
      categoryLabel: catLabel,
    });

    assert.equal(model.crew.length, 5);
    assert.equal(model.extraCrew, 2);
    assert.ok(model.tripTitle.length <= 20);
    assert.equal(clipText('Short', 10), 'Short');
  });

  test('preserves member photoURLs and assigns distinct colors to food and grocery slices', () => {
    const model = buildStoryRecapModel({
      trip: { name: 'Christmas 2026', startDate: '2026-12-19', endDate: '2026-12-20' },
      members: [
        { id: 'u1', fullname: 'Kim Valencia', photoURL: 'https://example.com/kim.jpg' },
        { id: 'u2', fullname: 'Panda Lee', photoURL: 'https://example.com/panda.jpg' },
      ],
      expenses: [
        {
          id: 'e1',
          title: 'Dinner',
          amount: 3867.5,
          category: 'food',
          spentOn: '2026-12-19',
          paidBy: { u1: 3867.5 },
          shares: { u1: 1933.75, u2: 1933.75 },
        },
        {
          id: 'e2',
          title: 'Supermarket',
          amount: 2093.44,
          category: 'grocery',
          spentOn: '2026-12-19',
          paidBy: { u2: 2093.44 },
          shares: { u1: 1046.72, u2: 1046.72 },
        },
        {
          id: 'e3',
          title: 'Grab',
          amount: 2000,
          category: 'transport',
          spentOn: '2026-12-20',
          paidBy: { u1: 2000 },
          shares: { u1: 1000, u2: 1000 },
        },
        {
          id: 'e4',
          title: 'Gifts',
          amount: 310,
          category: 'shopping',
          spentOn: '2026-12-20',
          paidBy: { u2: 310 },
          shares: { u1: 155, u2: 155 },
        },
      ],
      settlements: [],
      planCount: 1,
      showAmounts: true,
      showCrew: true,
      formatMoney: fmtMoney,
      formatDay: fmtDay,
      categoryLabel: (k) => (k === 'grocery' ? 'Groceries' : catLabel(k)),
    });

    assert.equal(model.crew[0].photoURL, 'https://example.com/kim.jpg');
    assert.equal(model.crew[1].photoURL, 'https://example.com/panda.jpg');

    const colors = model.categories.map((slice) => slice.color);
    assert.equal(new Set(colors).size, colors.length);
  });
});
