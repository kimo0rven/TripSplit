import { newId, readPath, writeAt, writeUpdates } from '@/services/offline/offlineStore';
import { EditContext, buildEntry, serializeEntry, diffExpense, historyOf } from '@/utils/editLog';
import { EditLogEntry, Expense, ExpenseItem, SplitDetail, SplitMode } from '@/types/expenses';
import { myName, notify, notifyMany, tripLabel } from '@/services/notifications/inbox';
import { formatMoney, parseAmount, todayKey, toAmount } from '@/utils/money';
import { assertTripOpen, assertTripStarted, trashEntry } from '@/services/Firebase/tripGuard';
import type { OriginalAmount } from '@/utils/foreignAmount';

const totalRefreshInFlight = new Map<string, Promise<void>>();
const totalRefreshDirty = new Set<string>();

/**
 * Keeps `trips/{tripId}/totalSpent` in step so the trips list can show a
 * total without loading every expense. Serialized per trip so rapid edits
 * never overwrite the total with an older calculation.
 */
export const refreshTripTotal = async (tripId: string): Promise<void> => {
  if (!tripId) return;
  if (totalRefreshInFlight.has(tripId)) {
    totalRefreshDirty.add(tripId);
    return totalRefreshInFlight.get(tripId);
  }

  const run = (async () => {
    try {
      do {
        totalRefreshDirty.delete(tripId);
        const data = (await readPath(`trips/${tripId}/expenses`, {
          backgroundRefresh: false,
        })) as Record<string, { amount?: number }> | null;
        const total =
          Object.values(data ?? {}).reduce((sum, expense) => sum + parseAmount(expense?.amount), 0) /
          100;
        await writeUpdates({ [`trips/${tripId}/totalSpent`]: Math.round(total * 100) / 100 });
      } while (totalRefreshDirty.has(tripId));
    } catch (error) {
      // A stale total on the trips list is harmless; never block a save for it.
      console.error('Failed to refresh the trip total:', error);
    } finally {
      totalRefreshInFlight.delete(tripId);
      totalRefreshDirty.delete(tripId);
    }
  })();

  totalRefreshInFlight.set(tripId, run);
  return run;
};

export interface ExpenseInput {
  title: string;
  amount: number | string;
  category: string;
  spentOn?: string;
  spentTime?: string;
  notes?: string;
  paidBy: Record<string, number>;
  shares: Record<string, number>;
  splitMode: SplitMode;
  splitDetail?: SplitDetail;
  items?: ExpenseItem[];
  receiptUrls?: string[];
  /** Set when it was paid in another currency. `amount` is then the converted total. */
  original?: OriginalAmount;
  createdBy: string;
}

const cleanRecord = (record: Record<string, number>): Record<string, number> => {
  const result: Record<string, number> = {};
  Object.entries(record ?? {}).forEach(([id, value]) => {
    const amount = toAmount(parseAmount(value));
    if (id && amount > 0) result[id] = amount;
  });
  return result;
};

/**
 * Whether two money totals agree.
 *
 * Compared in whole cents, not to within a cent. Allowing one cent of slack
 * let a split add up to a cent more than the bill, which leaves the trip's
 * balances permanently off by that cent: the people above zero no longer equal
 * the people below it, so someone is shown as owing money that nobody is owed.
 */
const sameMoney = (a: number, b: number): boolean => Math.round(a * 100) === Math.round(b * 100);

/** Adds an expense. Two payers, three payers or everyone is all fine. */
export const createExpense = async (
  tripId: string,
  input: ExpenseInput,
  fixedId?: string,
): Promise<Expense> => {
  if (!tripId) throw new Error('No trip was selected.');
  await assertTripOpen(tripId);
  await assertTripStarted(tripId);

  const title = (input.title || '').trim();
  if (!title) throw new Error('Give this expense a name.');

  const amount = toAmount(parseAmount(input.amount));
  if (amount <= 0) throw new Error('Enter an amount greater than zero.');

  const paidBy = cleanRecord(input.paidBy);
  if (Object.keys(paidBy).length === 0) {
    throw new Error('Pick at least one person who paid.');
  }

  const paidTotal = Object.values(paidBy).reduce((sum, value) => sum + value, 0);
  if (!sameMoney(paidTotal, amount)) {
    throw new Error('The amounts paid do not add up to the expense total.');
  }

  const shares = cleanRecord(input.shares);
  if (Object.keys(shares).length === 0) {
    throw new Error('Pick at least one person to split with.');
  }

  const shareTotal = Object.values(shares).reduce((sum, value) => sum + value, 0);
  if (!sameMoney(shareTotal, amount)) {
    throw new Error('The split does not add up to the expense total.');
  }

  // The key is made on the device so an expense can be saved with no
  // connection; the write itself waits in the queue if needed.
  const expense: Expense = {
    id: fixedId || newId(),
    title,
    amount,
    category: input.category || 'other',
    spentOn: input.spentOn || todayKey(),
    ...(input.spentTime ? { spentTime: input.spentTime } : {}),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    paidBy,
    shares,
    splitMode: input.splitMode,
    ...(input.splitDetail ? { splitDetail: input.splitDetail } : {}),
    ...(input.items?.length ? { items: input.items } : {}),
    ...(input.receiptUrls?.length
      ? { receiptUrls: input.receiptUrls, receiptUrl: input.receiptUrls[0] }
      : {}),
    ...(input.original ? { original: input.original } : {}),
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };

  await writeAt(`trips/${tripId}/expenses/${expense.id}`, expense);
  // Refresh the cached trip total and notify participants in the background so
  // slow network/push calls never stall the Save button after the expense is saved.
  void refreshTripTotal(tripId);
  void announceExpense(tripId, expense, !!fixedId?.startsWith('rec-'));
  return expense;
};

/** Tells everyone who shares in an expense that it was added. */
const announceExpense = async (tripId: string, expense: Expense, repeating: boolean) => {
  try {
    const { name, currency } = await tripLabel(tripId);
    const who = repeating ? 'A repeating expense' : myName();
    await Promise.all(
      Object.entries(expense.shares).map(([id, share]) =>
        notify(
          id,
          repeating ? 'recurring' : 'newExpenses',
          repeating ? 'Recurring expense added' : 'New expense',
          repeating
            ? expense.title +
                ' was added to ' +
                name +
                '. Your share is ' +
                formatMoney(share, currency) +
                '.'
            : who +
                ' added ' +
                expense.title +
                ' in ' +
                name +
                ' · your share is ' +
                formatMoney(share, currency) +
                '.',
          { tripId },
        ),
      ),
    );
  } catch (error) {
    console.warn('Could not announce the expense:', error);
  }
};

export const updateExpense = async (
  tripId: string,
  expenseId: string,
  input: ExpenseInput,
  audit?: { before: Expense; context: EditContext },
): Promise<EditLogEntry | null> => {
  if (!tripId || !expenseId) throw new Error('No expense was selected.');
  await assertTripOpen(tripId);

  const title = (input.title || '').trim();
  if (!title) throw new Error('Give this expense a name.');

  const amount = toAmount(parseAmount(input.amount));
  // The same floor `createExpense` enforces. Without it an edit can save an
  // expense worth nothing, with nobody paying and nobody sharing it.
  if (amount <= 0) throw new Error('Enter an amount greater than zero.');

  const paidBy = cleanRecord(input.paidBy);
  if (Object.keys(paidBy).length === 0) {
    throw new Error('Pick at least one person who paid.');
  }

  const shares = cleanRecord(input.shares);
  if (Object.keys(shares).length === 0) {
    throw new Error('Pick at least one person to split with.');
  }

  const paidTotal = Object.values(paidBy).reduce((sum, value) => sum + value, 0);
  const shareTotal = Object.values(shares).reduce((sum, value) => sum + value, 0);

  if (!sameMoney(paidTotal, amount)) {
    throw new Error('The amounts paid do not add up to the expense total.');
  }
  if (!sameMoney(shareTotal, amount)) {
    throw new Error('The split does not add up to the expense total.');
  }

  let entry: EditLogEntry | null = null;
  if (audit) {
    const changes = diffExpense(
      audit.before,
      {
        title,
        amount,
        category: input.category || 'other',
        spentOn: input.spentOn || todayKey(),
        spentTime: input.spentTime,
        paidBy,
        shares,
        splitMode: input.splitMode,
        items: input.items,
      },
      audit.context,
    );
    if (changes.length) entry = buildEntry(newId(), audit.context, changes);
  }

  const edit = writeUpdates({
    ...(entry
      ? { [`trips/${tripId}/expenses/${expenseId}/history/${entry.id}`]: serializeEntry(entry) }
      : {}),
    [`trips/${tripId}/expenses/${expenseId}/title`]: title,
    [`trips/${tripId}/expenses/${expenseId}/amount`]: amount,
    [`trips/${tripId}/expenses/${expenseId}/category`]: input.category || 'other',
    [`trips/${tripId}/expenses/${expenseId}/spentOn`]: input.spentOn || todayKey(),
    [`trips/${tripId}/expenses/${expenseId}/spentTime`]: input.spentTime || null,
    [`trips/${tripId}/expenses/${expenseId}/notes`]: input.notes?.trim() || null,
    [`trips/${tripId}/expenses/${expenseId}/paidBy`]: paidBy,
    [`trips/${tripId}/expenses/${expenseId}/shares`]: shares,
    [`trips/${tripId}/expenses/${expenseId}/splitMode`]: input.splitMode,
    [`trips/${tripId}/expenses/${expenseId}/splitDetail`]: input.splitDetail ?? null,
    [`trips/${tripId}/expenses/${expenseId}/items`]: input.items?.length ? input.items : null,
    [`trips/${tripId}/expenses/${expenseId}/receiptUrls`]: input.receiptUrls?.length
      ? input.receiptUrls
      : null,
    [`trips/${tripId}/expenses/${expenseId}/receiptUrl`]: input.receiptUrls?.[0] || null,
    [`trips/${tripId}/expenses/${expenseId}/original`]: input.original ?? null,
    // Built on the copy the editor started from; the rules refuse a stale one.
    [`trips/${tripId}/expenses/${expenseId}/revision`]: (audit?.before.revision ?? 0) + 1,
    [`trips/${tripId}/expenses/${expenseId}/updatedAt`]: new Date().toISOString(),
  });
  await edit.catch((err) => {
    if (/permission|denied/i.test(String(err?.message ?? ''))) {
      throw new Error(
        'Someone else changed this expense while you were editing it. Close it, open it again to see their change, then make yours.',
      );
    }
    throw err;
  });

  void refreshTripTotal(tripId);
  if (entry) {
    void (async () => {
      try {
        const { name } = await tripLabel(tripId);
        await notifyMany(
          Object.keys(shares).concat(Object.keys(audit?.before.shares ?? {})),
          'expenseChanges',
          'Expense edited',
          myName() + ' changed ' + title + ' in ' + name + '.',
          { tripId },
        );
      } catch (error) {
        console.warn('Could not announce the expense edit:', error);
      }
    })();
  }
  return entry;
};

export const fetchExpenses = async (
  tripId: string,
  options?: { preferCache?: boolean },
): Promise<Expense[]> => {
  if (!tripId) return [];

  const data = (await readPath(`trips/${tripId}/expenses`, {
    preferCache: options?.preferCache,
  })) as Record<string, Omit<Expense, 'id'>> | null;
  if (!data) return [];

  return Object.entries(data)
    .map(([id, value]) => ({
      id,
      ...value,
      history: historyOf((value as { history?: unknown }).history),
    }))
    .sort((a, b) => {
      // An expense with no date sorts to the bottom, not the top: an empty string
      // compares "less than" every real day, which would put an undated entry
      // above today and hand it a day section of its own at the head of the list.
      const dayA = a.spentOn ?? '';
      const dayB = b.spentOn ?? '';
      if (dayA !== dayB) {
        if (!dayA) return 1;
        if (!dayB) return -1;
        return dayA < dayB ? 1 : -1;
      }
      const timeA = a.spentTime ?? '';
      const timeB = b.spentTime ?? '';
      if (timeA !== timeB) return timeA < timeB ? 1 : -1;
      return a.createdAt < b.createdAt ? 1 : -1;
    });
};

/**
 * Deletes an expense into the trip's trash, where anyone in the trip can
 * restore it for 30 days.
 */
export const deleteExpense = async (tripId: string, expenseId: string): Promise<void> => {
  if (!tripId || !expenseId) throw new Error('No expense was selected.');
  await assertTripOpen(tripId);
  const all = (await readPath(`trips/${tripId}/expenses`)) as Record<string, Expense> | null;
  const raw = all?.[expenseId];
  const doomed = raw ? ({ ...raw, id: raw.id || expenseId } as Expense) : null;
  await writeUpdates({
    [`trips/${tripId}/expenses/${expenseId}`]: null,
    ...(doomed ? { [`trips/${tripId}/trash/${expenseId}`]: trashEntry('expense', doomed) } : {}),
  });
  void refreshTripTotal(tripId);
  if (doomed) {
    void (async () => {
      try {
        const { name } = await tripLabel(tripId);
        await notifyMany(
          Object.keys(doomed.shares ?? {}),
          'expenseChanges',
          'Expense deleted',
          myName() + ' deleted ' + doomed.title + ' from ' + name + '.',
          { tripId },
        );
      } catch (error) {
        console.warn('Could not announce the expense deletion:', error);
      }
    })();
  }
};
