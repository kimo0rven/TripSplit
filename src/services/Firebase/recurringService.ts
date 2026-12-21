import { createExpense } from '@/services/Firebase/expenseService';
import {
  isPermissionDenied,
  newId,
  readPath,
  writeAt,
  writeUpdates,
} from '@/services/offline/offlineStore';
import { RecurringExpense } from '@/types/expenses';
import { EVERY_LABEL, nextOccurrence, toDate } from '@/utils/recurrence';
import { todayKey } from '@/utils/money';

export { EVERY_LABEL, nextOccurrence };

const MAX_CATCH_UP = 31;

export const createRecurring = async (
  tripId: string,
  template: Omit<RecurringExpense, 'id' | 'nextDue' | 'createdAt' | 'active' | 'anchorDay'>,
  firstSpentOn: string,
): Promise<void> => {
  const anchorDay = toDate(firstSpentOn).getDate();
  const recurring: RecurringExpense = {
    id: newId(),
    title: template.title,
    amount: template.amount,
    category: template.category,
    every: template.every,
    nextDue: nextOccurrence(firstSpentOn, template.every, anchorDay),
    anchorDay,
    ...(template.spentTime ? { spentTime: template.spentTime } : {}),
    ...(template.notes ? { notes: template.notes } : {}),
    paidBy: template.paidBy,
    shares: template.shares,
    splitMode: template.splitMode,
    createdBy: template.createdBy,
    createdAt: new Date().toISOString(),
    active: true,
  };
  await writeAt(`trips/${tripId}/recurring/${recurring.id}`, recurring);
};

export const fetchRecurring = async (
  tripId: string,
  options?: { preferCache?: boolean },
): Promise<RecurringExpense[]> => {
  const data = (await readPath(`trips/${tripId}/recurring`, {
    preferCache: options?.preferCache,
  })) as Record<string, Omit<RecurringExpense, 'id'>> | null;
  return Object.entries(data ?? {})
    .map(([id, value]) => ({ id, ...value }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
};

export const stopRecurring = async (tripId: string, id: string): Promise<void> => {
  await writeUpdates({ [`trips/${tripId}/recurring/${id}/active`]: false });
};

/**
 * Adds every expense that has come due since the trip was last opened.
 * The expense id is built from the schedule and the day, so two phones doing
 * this at the same moment write the same record instead of two copies.
 * The person who opens the trip is recorded as the one who added them.
 * Returns how many were added.
 */
export const runDueRecurring = async (tripId: string, userId: string): Promise<number> => {
  // A closed trip takes no new expenses, repeating ones included.
  const trip = (await readPath(`trips/${tripId}`, {
    backgroundRefresh: false,
  }).catch(() => null)) as { closedAt?: unknown } | null;
  if (trip?.closedAt) return 0;

  const list = (await fetchRecurring(tripId, { preferCache: false })).filter((item) => item.active);
  const today = todayKey();
  let added = 0;

  for (const item of list) {
    let due = item.nextDue;
    let guard = 0;
    const anchor = item.anchorDay ?? toDate(item.nextDue).getDate();

    while (due <= today && guard < MAX_CATCH_UP) {
      const fixedId = 'rec-' + item.id + '-' + due;
      // Skip if another member already created this occurrence on the server.
      const existing = await readPath(`trips/${tripId}/expenses/${fixedId}`, {
        preferCache: false,
      }).catch(() => null);

      if (!existing) {
        try {
          await createExpense(
            tripId,
            {
              title: item.title,
              amount: item.amount,
              category: item.category,
              spentOn: due,
              ...(item.spentTime ? { spentTime: item.spentTime } : {}),
              ...(item.notes ? { notes: item.notes } : {}),
              paidBy: item.paidBy,
              shares: item.shares,
              splitMode: item.splitMode,
              createdBy: userId,
            },
            fixedId,
          );
          added += 1;
        } catch (error) {
          // Concurrent creation by another member can trigger PERMISSION_DENIED on createdBy;
          // continue advancing nextDue instead of aborting the rest of the schedules.
          if (!isPermissionDenied(error)) {
            console.warn('Could not add recurring occurrence:', error);
            break;
          }
        }
      }
      guard += 1;
      due = nextOccurrence(due, item.every, anchor);
    }

    if (due !== item.nextDue) {
      await writeUpdates({ [`trips/${tripId}/recurring/${item.id}/nextDue`]: due }).catch(
        () => undefined,
      );
    }
  }
  return added;
};
