/**
 * Pure per-member expense & payment drilldown builder.
 *
 * Kept free of React/Expo imports so every cent, itemized share, category
 * rollup, and net-balance identity is directly unit-testable with `node --test`.
 */

import type { Expense, Settlement } from '@/types/expenses';

export interface MemberExpenseLineItem {
  id: string;
  name: string;
  /** Full price of the receipt line. */
  fullAmount: number;
  /** This member's portion of the receipt line. */
  memberShare: number;
  /** How many people split this line item. */
  sharedByCount: number;
}

export interface MemberExpenseRow {
  expense: Expense;
  /** Amount this member paid upfront at checkout on this expense. */
  paid: number;
  /** This member's own share of this expense. */
  share: number;
  /** `paid - share` for this expense (positive = covered more than their own share). */
  netEffect: number;
  /** Specific receipt items this member shared on an itemized expense. */
  lineItems: MemberExpenseLineItem[];
}

export interface MemberCategorySlice {
  key: string;
  amount: number;
  pct: number;
  count: number;
}

export interface MemberBreakdown {
  memberId: string;
  paidUpfront: number;
  paidCount: number;
  totalShare: number;
  shareCount: number;
  sent: number;
  received: number;
  /** `paidUpfront - totalShare + sent - received`, matching `computeBalances`. */
  net: number;
  categories: MemberCategorySlice[];
  expenses: MemberExpenseRow[];
  payments: Settlement[];
}

export type MemberBreakdownFilter = 'all' | 'share' | 'paid';

const toCents = (value: unknown): number => {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
};

const countsSettlement = (settlement: Settlement): boolean =>
  !['pending', 'declined', 'rejected'].includes(String(settlement.status ?? ''));

const expenseOrderDesc = (a: Expense, b: Expense): number => {
  const dayCmp = (b.spentOn || '').localeCompare(a.spentOn || '');
  if (dayCmp !== 0) return dayCmp;
  const timeCmp = (b.spentTime || '').localeCompare(a.spentTime || '');
  if (timeCmp !== 0) return timeCmp;
  return (b.createdAt || '').localeCompare(a.createdAt || '');
};

const settlementOrderDesc = (a: Settlement, b: Settlement): number => {
  const dayCmp = (b.settledOn || '').localeCompare(a.settledOn || '');
  if (dayCmp !== 0) return dayCmp;
  return (b.createdAt || '').localeCompare(a.createdAt || '');
};

/**
 * Computes a complete drilldown of one member's activity in a trip:
 * what they paid upfront, what their own share covers (down to itemized receipt
 * lines), how their share breaks down by category, and any recorded payments.
 */
export function buildMemberBreakdown(
  memberId: string,
  expenses: Expense[],
  settlements: Settlement[],
): MemberBreakdown {
  if (!memberId) {
    return {
      memberId: '',
      paidUpfront: 0,
      paidCount: 0,
      totalShare: 0,
      shareCount: 0,
      sent: 0,
      received: 0,
      net: 0,
      categories: [],
      expenses: [],
      payments: [],
    };
  }

  let paidUpfrontCents = 0;
  let paidCount = 0;
  let totalShareCents = 0;
  let shareCount = 0;

  const byCategory = new Map<string, { cents: number; count: number }>();
  const rows: MemberExpenseRow[] = [];

  for (const expense of expenses) {
    const paidCents = toCents(expense.paidBy?.[memberId] ?? 0);
    const shareCents = toCents(expense.shares?.[memberId] ?? 0);
    if (paidCents <= 0 && shareCents <= 0) continue;

    if (paidCents > 0) {
      paidUpfrontCents += paidCents;
      paidCount += 1;
    }
    if (shareCents > 0) {
      totalShareCents += shareCents;
      shareCount += 1;
      const key = expense.category || 'other';
      const prev = byCategory.get(key) ?? { cents: 0, count: 0 };
      byCategory.set(key, { cents: prev.cents + shareCents, count: prev.count + 1 });
    }

    const lineItems: MemberExpenseLineItem[] = (expense.items ?? [])
      .filter((item) => Array.isArray(item.sharedBy) && item.sharedBy.includes(memberId))
      .map((item) => {
        const sharedByCount = Math.max(1, item.sharedBy.length);
        const fullCents = toCents(item.amount);
        return {
          id: item.id,
          name: item.name,
          fullAmount: fullCents / 100,
          memberShare: Math.round(fullCents / sharedByCount) / 100,
          sharedByCount,
        };
      });

    rows.push({
      expense,
      paid: paidCents / 100,
      share: shareCents / 100,
      netEffect: (paidCents - shareCents) / 100,
      lineItems,
    });
  }

  rows.sort((a, b) => expenseOrderDesc(a.expense, b.expense));

  let sentCents = 0;
  let receivedCents = 0;
  const payments: Settlement[] = [];

  for (const settlement of settlements) {
    const involves = settlement.from === memberId || settlement.to === memberId;
    if (!involves) continue;
    payments.push(settlement);
    if (!countsSettlement(settlement)) continue;
    const amtCents = toCents(settlement.amount);
    if (settlement.from === memberId) sentCents += amtCents;
    if (settlement.to === memberId) receivedCents += amtCents;
  }

  payments.sort(settlementOrderDesc);

  const sortedCats = Array.from(byCategory.entries())
    .filter(([, entry]) => entry.cents > 0)
    .sort((a, b) => b[1].cents - a[1].cents);

  const rawPcts = sortedCats.map(([, entry]) =>
    totalShareCents > 0 ? Math.max(1, Math.round((entry.cents / totalShareCents) * 100)) : 0,
  );
  if (rawPcts.length > 0 && totalShareCents > 0) {
    const diff = 100 - rawPcts.reduce((sum, p) => sum + p, 0);
    rawPcts[0] = Math.max(1, rawPcts[0] + diff);
  }

  const categories: MemberCategorySlice[] = sortedCats.map(([key, entry], idx) => ({
    key,
    amount: entry.cents / 100,
    pct: rawPcts[idx] ?? 0,
    count: entry.count,
  }));

  const netCents = paidUpfrontCents - totalShareCents + sentCents - receivedCents;

  return {
    memberId,
    paidUpfront: paidUpfrontCents / 100,
    paidCount,
    totalShare: totalShareCents / 100,
    shareCount,
    sent: sentCents / 100,
    received: receivedCents / 100,
    net: netCents / 100,
    categories,
    expenses: rows,
    payments,
  };
}

/** Filters a member's breakdown rows by All / Share / Paid upfront. */
export function filterMemberExpenses(
  rows: MemberExpenseRow[],
  filter: MemberBreakdownFilter,
): MemberExpenseRow[] {
  if (filter === 'share') return rows.filter((row) => row.share > 0);
  if (filter === 'paid') return rows.filter((row) => row.paid > 0);
  return rows;
}
