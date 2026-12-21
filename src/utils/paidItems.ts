/**
 * Pure helpers for the "Items you paid" screen.
 *
 * Separates the two ways a user pays for trip items so totals never double-count
 * offset shares:
 * - `direct`: expenses (and their itemised lines) where you put money in upfront.
 * - `settled`: shares of expenses paid by someone else that you have already
 *   paid back (via confirmed settlements or offset by other group bills you paid).
 *
 * Kept free of imports so it can be tested directly with `node --test`.
 */

export type PaidItemKind = 'direct' | 'settled';
export type PaidItemFilterKind = 'all' | PaidItemKind;

export interface PaidLineItem {
  id: string;
  name: string;
  amount: number;
  sharedByYou: boolean;
}

export interface PaidExpenseLike {
  id: string;
  title: string;
  amount: number;
  category?: string;
  spentOn: string;
  spentTime?: string;
  createdAt?: string;
  notes?: string;
  paidBy?: Record<string, number>;
  shares?: Record<string, number>;
  items?: { id: string; name: string; amount: number; sharedBy?: string[] }[];
}

export interface PaidSettlementLike {
  id: string;
  from: string;
  to: string;
  amount: number;
  status?: string;
  createdAt?: string;
}

export interface PaidTripBundle<
  E extends PaidExpenseLike = PaidExpenseLike,
  S extends PaidSettlementLike = PaidSettlementLike,
> {
  tripId: string;
  tripName: string;
  currency: string;
  expenses: E[];
  settlements: S[];
}

export interface CoveredShareLike {
  expenseId: string;
  title: string;
  spentOn: string;
  share: number;
  covered: number;
}

export interface CoverageLike {
  byPayment: Record<string, CoveredShareLike[]>;
  open: CoveredShareLike[];
}

export interface PaidItemRow<E extends PaidExpenseLike = PaidExpenseLike> {
  key: string;
  kind: PaidItemKind;
  tripId: string;
  tripName: string;
  currency: string;
  expense: E;
  /** What you actually paid toward this entry (upfront amount or settled share). */
  amountPaid: number;
  /** Full expense total. */
  expenseTotal: number;
  /** Your share of the expense (net owed share for `settled` rows). */
  yourShare: number;
  /** True when you split the upfront bill with another payer. */
  coPaid: boolean;
  /** For `settled` rows: true if your share is completely paid off. */
  fullyCovered: boolean;
  /** For `settled` rows: true if part/all was offset by other bills you paid. */
  viaOffset: boolean;
  /** Settlement IDs that covered part or all of this share. */
  settlementIds: string[];
  /** Itemised receipt lines relevant to you (all lines for direct; your shared lines for settled). */
  items: PaidLineItem[];
}

export interface PaidItemsFilter {
  kind: PaidItemFilterKind;
  tripId?: string | null;
  category?: string | null;
  query?: string;
}

const cents = (value: unknown) => {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
};

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const newestFirst = (a: PaidItemRow, b: PaidItemRow) => {
  const dayA = a.expense.spentOn || '';
  const dayB = b.expense.spentOn || '';
  if (dayA !== dayB) {
    if (!dayA) return 1;
    if (!dayB) return -1;
    return dayA < dayB ? 1 : -1;
  }
  const timeCmp = (b.expense.spentTime ?? '').localeCompare(a.expense.spentTime ?? '');
  if (timeCmp !== 0) return timeCmp;
  return (b.expense.createdAt ?? '').localeCompare(a.expense.createdAt ?? '');
};

/**
 * Builds both `direct` (paid upfront) and `settled` (shares paid back) rows
 * for a user across one or more trips, newest first.
 */
export const buildPaidItems = <
  E extends PaidExpenseLike,
  S extends PaidSettlementLike,
>(
  bundles: PaidTripBundle<E, S>[],
  userId: string,
  computeCoverage: (memberId: string, expenses: E[], settlements: S[]) => CoverageLike,
): PaidItemRow<E>[] => {
  if (!userId) return [];
  const rows: PaidItemRow<E>[] = [];

  for (const bundle of bundles) {
    const { tripId, tripName, currency, expenses, settlements } = bundle;

    // 1. Expenses paid directly (upfront) by this user.
    for (const expense of expenses) {
      const paidCents = cents(expense.paidBy?.[userId] ?? 0);
      if (paidCents <= 0) continue;

      const totalCents = cents(expense.amount);
      const shareCents = cents(expense.shares?.[userId] ?? 0);
      const items: PaidLineItem[] = (expense.items ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        amount: item.amount,
        sharedByYou: (item.sharedBy ?? []).includes(userId),
      }));

      rows.push({
        key: `${tripId}:${expense.id}:direct`,
        kind: 'direct',
        tripId,
        tripName,
        currency,
        expense,
        amountPaid: paidCents / 100,
        expenseTotal: totalCents / 100,
        yourShare: shareCents / 100,
        coPaid: paidCents < totalCents,
        fullyCovered: true,
        viaOffset: false,
        settlementIds: [],
        items,
      });
    }

    // 2. Expense shares owed to others that this user has already paid back.
    const coverage = computeCoverage(userId, expenses, settlements);
    const openByExpense = new Map<string, number>();
    for (const item of coverage.open) {
      openByExpense.set(item.expenseId, cents(item.covered));
    }

    const paymentCentsByExpense = new Map<string, number>();
    const settlementIdsByExpense = new Map<string, string[]>();
    for (const [settlementId, coveredList] of Object.entries(coverage.byPayment)) {
      for (const covered of coveredList) {
        const prev = paymentCentsByExpense.get(covered.expenseId) ?? 0;
        paymentCentsByExpense.set(covered.expenseId, prev + cents(covered.covered));
        const ids = settlementIdsByExpense.get(covered.expenseId) ?? [];
        if (!ids.includes(settlementId)) ids.push(settlementId);
        settlementIdsByExpense.set(covered.expenseId, ids);
      }
    }

    for (const expense of expenses) {
      const owedCents =
        cents(expense.shares?.[userId] ?? 0) - cents(expense.paidBy?.[userId] ?? 0);
      if (owedCents <= 0) continue;

      const openCents = openByExpense.get(expense.id) ?? 0;
      const paidOffCents = Math.max(0, owedCents - openCents);
      if (paidOffCents <= 0) continue;

      const bySettlementCents = paymentCentsByExpense.get(expense.id) ?? 0;
      const allItems = expense.items ?? [];
      const myItems = allItems.filter((item) => (item.sharedBy ?? []).includes(userId));
      const pickedItems = myItems.length > 0 ? myItems : allItems;

      rows.push({
        key: `${tripId}:${expense.id}:settled`,
        kind: 'settled',
        tripId,
        tripName,
        currency,
        expense,
        amountPaid: paidOffCents / 100,
        expenseTotal: cents(expense.amount) / 100,
        yourShare: owedCents / 100,
        coPaid: false,
        fullyCovered: openCents === 0,
        viaOffset: paidOffCents > bySettlementCents,
        settlementIds: settlementIdsByExpense.get(expense.id) ?? [],
        items: pickedItems.map((item) => ({
          id: item.id,
          name: item.name,
          amount: item.amount,
          sharedByYou: (item.sharedBy ?? []).includes(userId),
        })),
      });
    }
  }

  return rows.sort(newestFirst);
};

/** Filters rows by tab (`all` / `direct` / `settled`), trip, category, and free-text query. */
export const filterPaidItems = <E extends PaidExpenseLike>(
  rows: PaidItemRow<E>[],
  filter: PaidItemsFilter,
  categoryName: (category: string) => string,
): PaidItemRow<E>[] => {
  const words = fold(filter.query ?? '')
    .split(/\s+/)
    .filter(Boolean);

  return rows.filter((row) => {
    if (filter.kind !== 'all' && row.kind !== filter.kind) return false;
    if (filter.tripId && row.tripId !== filter.tripId) return false;
    if (filter.category && (row.expense.category || 'other') !== filter.category) return false;
    if (!words.length) return true;

    const haystack = fold(
      [
        row.expense.title,
        row.tripName,
        row.expense.notes ?? '',
        categoryName(row.expense.category || 'other'),
        ...row.items.map((item) => item.name),
        String(row.amountPaid),
        row.amountPaid.toFixed(2),
        String(row.expenseTotal),
        row.expenseTotal.toFixed(2),
      ].join(' \u0001 '),
    );

    return words.every((word) => {
      const numeric = word.replace(/[,₱$€£¥]/g, '');
      if (/^\d+(\.\d+)?$/.test(numeric)) {
        if (
          !numeric.includes('.') &&
          (Math.floor(row.amountPaid) === Math.floor(Number(numeric)) ||
            Math.floor(row.expenseTotal) === Math.floor(Number(numeric)))
        ) {
          return true;
        }
        return haystack.includes(numeric);
      }
      return haystack.includes(word);
    });
  });
};

/** Sums `amountPaid` per currency in cents, biggest total first. */
export const paidTotalsByCurrency = (rows: PaidItemRow[]): [string, number][] => {
  const totals = new Map<string, number>();
  for (const row of rows) {
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + cents(row.amountPaid));
  }
  return Array.from(totals.entries())
    .filter(([, totalCents]) => totalCents > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([currency, totalCents]) => [currency, totalCents / 100]);
};
