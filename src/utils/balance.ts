import type { DebtEdge, Expense, MemberBalance, Settlement } from '@/types/expenses';

/**
 * Balance and debt maths.
 *
 * Each member's net is what they paid minus what they owe. Everyone's net
 * adds up to zero, so the people above zero are owed money and the people
 * below zero owe it. `simplifyDebts` turns that into the smallest sensible
 * list of payments.
 */

const cents = (value: number): number => Math.round((Number.isFinite(value) ? value : 0) * 100);

/**
 * Whether a payment changes the balances.
 *
 * Only once the receiver has it: confirmed, recorded by the receiver
 * themselves, or an older payment from before confirming existed. A payment
 * still waiting is shown on the debt as "waiting for confirmation" instead,
 * so a decline never flips the balances back after everyone has seen them.
 */
export const countsTowardBalance = (settlement: { status?: string }): boolean =>
  !isDeclined(settlement) && !isPending(settlement);

export const isPending = (settlement: { status?: string }): boolean =>
  settlement.status === 'pending';

/** Declined, including the older "rejected" spelling some records still carry. */
export const isDeclined = (settlement: { status?: string }): boolean =>
  settlement.status === 'declined' || settlement.status === ('rejected' as string);

export const computeBalances = (
  memberIds: string[],
  expenses: Expense[],
  settlements: Settlement[] = [],
): MemberBalance[] => {
  const paid: Record<string, number> = {};
  const owed: Record<string, number> = {};
  const settledOut: Record<string, number> = {};
  const settledIn: Record<string, number> = {};

  memberIds.forEach((id) => {
    paid[id] = 0;
    owed[id] = 0;
    settledOut[id] = 0;
    settledIn[id] = 0;
  });

  const ensure = (id: string) => {
    if (paid[id] === undefined) paid[id] = 0;
    if (owed[id] === undefined) owed[id] = 0;
    if (settledOut[id] === undefined) settledOut[id] = 0;
    if (settledIn[id] === undefined) settledIn[id] = 0;
  };

  expenses.forEach((expense) => {
    Object.entries(expense.paidBy ?? {}).forEach(([id, amount]) => {
      ensure(id);
      paid[id] += cents(amount);
    });
    Object.entries(expense.shares ?? {}).forEach(([id, amount]) => {
      ensure(id);
      owed[id] += cents(amount);
    });
  });

  // A settlement is cash changing hands: it clears part of the payer's debt
  // and part of the receiver's credit, without touching who spent what.
  settlements.filter(countsTowardBalance).forEach((settlement) => {
    const amount = cents(settlement.amount);
    ensure(settlement.from);
    ensure(settlement.to);
    settledOut[settlement.from] += amount;
    settledIn[settlement.to] += amount;
  });

  return Object.keys(paid).map((memberId) => ({
    memberId,
    paid: paid[memberId] / 100,
    owed: owed[memberId] / 100,
    net: (paid[memberId] - owed[memberId] + settledOut[memberId] - settledIn[memberId]) / 100,
  }));
};

export interface TripTotals {
  total: number;
  balances: MemberBalance[];
  spent: number;
  settled: number;
}

export const computeTripTotals = (
  memberIds: string[],
  expenses: Expense[],
  settlements: Settlement[] = [],
): TripTotals => {
  const spent = expenses.reduce((sum, expense) => sum + cents(expense.amount), 0) / 100;
  const settled =
    settlements
      .filter(countsTowardBalance)
      .reduce((sum, settlement) => sum + cents(settlement.amount), 0) / 100;

  return {
    total: spent,
    spent,
    settled,
    balances: computeBalances(memberIds, expenses, settlements),
  };
};

/**
 * Greedy debt simplification: pair the biggest debtor with the biggest
 * creditor over and over. With N members it never needs more than N - 1
 * payments, which is the practical minimum.
 *
 * `settlements` are already folded into the balances by computeBalances, so
 * pass them there and use the result here - do not subtract them twice.
 */
export const simplifyDebts = (
  balances: MemberBalance[],
  /**
   * The trip's payments. People who already paid each other are paired first,
   * so "who pays whom" doesn't keep switching to a new person every time an
   * expense is added. Leaving this out gives the plain greedy pairing.
   */
  payments: { from: string; to: string; status?: string; createdAt?: string }[] = [],
): DebtEdge[] => {
  const creditors = balances
    .map((balance) => ({ id: balance.memberId, amount: cents(balance.net) }))
    .filter((entry) => entry.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const debtors = balances
    .map((balance) => ({ id: balance.memberId, amount: -cents(balance.net) }))
    .filter((entry) => entry.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const edges: DebtEdge[] = [];

  // Pairs who already paid each other come first, most recent first. Each
  // pairing clears at least one person, so the count of payments still never
  // goes past one fewer than the people involved.
  const preferred = [...payments]
    .filter((payment) => !isDeclined(payment))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const seen = new Set<string>();
  preferred.forEach((payment) => {
    const key = payment.from + '>' + payment.to;
    if (seen.has(key)) return;
    seen.add(key);
    const debtor = debtors.find((entry) => entry.id === payment.from);
    const creditor = creditors.find((entry) => entry.id === payment.to);
    if (!debtor || !creditor) return;
    const amount = Math.min(debtor.amount, creditor.amount);
    if (amount <= 0) return;
    edges.push({ from: debtor.id, to: creditor.id, amount: amount / 100 });
    debtor.amount -= amount;
    creditor.amount -= amount;
  });
  // What is left is paired biggest to biggest, as before.
  creditors.sort((a, b) => b.amount - a.amount);
  debtors.sort((a, b) => b.amount - a.amount);

  let c = 0;
  let d = 0;

  while (c < creditors.length && d < debtors.length) {
    const creditor = creditors[c];
    const debtor = debtors[d];
    if (creditor.amount <= 0) {
      c += 1;
      continue;
    }
    if (debtor.amount <= 0) {
      d += 1;
      continue;
    }
    const amount = Math.min(creditor.amount, debtor.amount);

    if (amount > 0) {
      edges.push({
        from: debtor.id,
        to: creditor.id,
        amount: amount / 100,
      });
    }

    creditor.amount -= amount;
    debtor.amount -= amount;

    if (creditor.amount <= 0) c += 1;
    if (debtor.amount <= 0) d += 1;
  }

  return edges;
};

/**
 * Same result as `simplifyDebts`, under an older name kept for compatibility.
 * It does not pair members up: the edges come back already simplified, so
 * `a -> b` may skip a member who was in the middle. Use `debtBetween` when you
 * need the direct figure between two specific people.
 */
export const pairwiseDebts = (balances: MemberBalance[]): DebtEdge[] => simplifyDebts(balances);

export interface SettlementSuggestion {
  forMemberId: string;
  pay: DebtEdge[];
  receive: DebtEdge[];
}

export const suggestionsFor = (memberId: string, edges: DebtEdge[]): SettlementSuggestion => ({
  forMemberId: memberId,
  pay: edges.filter((edge) => edge.from === memberId),
  receive: edges.filter((edge) => edge.to === memberId),
});

/** Looks up the simple debt that sits between two members, if there is one. */
export const debtBetween = (edges: DebtEdge[], from: string, to: string): number => {
  const direct = edges.find((edge) => edge.from === from && edge.to === to);
  if (direct) return direct.amount;

  const reverse = edges.find((edge) => edge.from === to && edge.to === from);
  if (reverse) return -reverse.amount;

  return 0;
};

/**
 * Categories offered on the expense form.
 *
 * The first five are the everyday ones and stay on the form all the time. The
 * rest live behind "More" in the category picker, so the form never grows a
 * wall of chips. Keep the pictures in `constants/expense-categories.ts` in step
 * with this list.
 */
export const EXPENSE_CATEGORIES = [
  { value: 'food', label: 'Food' },
  { value: 'transport', label: 'Transport' },
  { value: 'stay', label: 'Stay' },
  { value: 'activity', label: 'Activity' },
  { value: 'shopping', label: 'Shopping' },
  { value: 'other', label: 'Other' },

  { value: 'grocery', label: 'Groceries' },
  { value: 'snacks', label: 'Snacks' },
  { value: 'drinks', label: 'Drinks' },

  { value: 'fuel', label: 'Fuel' },
  { value: 'parking', label: 'Parking' },
  { value: 'tolls', label: 'Tolls' },
  { value: 'flight', label: 'Flight' },
  { value: 'boat', label: 'Boat' },
  { value: 'rental', label: 'Rental' },

  { value: 'rent', label: 'Rent' },
  { value: 'laundry', label: 'Laundry' },
  { value: 'wifi', label: 'Wifi' },

  { value: 'supplies', label: 'Supplies' },
  { value: 'medicine', label: 'Medicine' },

  { value: 'tickets', label: 'Tickets' },
  { value: 'games', label: 'Games' },
  { value: 'photos', label: 'Photos' },

  { value: 'souvenir', label: 'Souvenir' },
  { value: 'fees', label: 'Fees' },
  { value: 'tips', label: 'Tips' },
  { value: 'pet', label: 'Pets' },
  { value: 'insurance', label: 'Insurance' },
] as const;

/**
 * The five everyday categories kept next to the amount on the form.
 *
 * Everything else is one tap away behind "More", which is what keeps the form
 * short while still offering the full list.
 */
export const QUICK_CATEGORIES: string[] = EXPENSE_CATEGORIES.slice(0, 5).map(
  (entry) => entry.value,
);

export const categoryLabel = (value?: string): string =>
  EXPENSE_CATEGORIES.find((category) => category.value === value)?.label ?? 'Other';
