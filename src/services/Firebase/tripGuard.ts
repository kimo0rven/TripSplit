import { auth } from '@/config/firebase';
import { myName } from '@/services/notifications/inbox';
import { readPath } from '@/services/offline/offlineStore';
import { formatDay, todayKey } from '@/utils/money';
import { canRecordMoney } from '@/utils/tripList';

interface TripGuardFields {
  closedAt?: unknown;
  startDate?: unknown;
  allowEarlySpending?: unknown;
}

/**
 * Reads the trip object from cache first (instant when already viewing the
 * trip) instead of firing separate uncached sub-path reads on every save.
 */
const readTripGuard = async (tripId: string): Promise<TripGuardFields | null> => {
  try {
    const trip = (await readPath(`trips/${tripId}`, {
      backgroundRefresh: false,
    })) as TripGuardFields | null;
    if (trip && typeof trip === 'object') return trip;
    return null;
  } catch {
    return null;
  }
};

/**
 * Stops changes to a closed trip's expenses and plans. The database rules
 * refuse them too; this says why in words, before anything is queued.
 */
export const assertTripOpen = async (tripId: string): Promise<void> => {
  const trip = await readTripGuard(tripId);
  if (trip?.closedAt) {
    throw new Error(
      'This trip is closed, so its expenses and plans can’t change. The owner can reopen it in trip settings.',
    );
  }
};

/**
 * Stops new expenses and payments before a trip has started, unless its owner
 * allowed spending early. Read from the phone's copy, so it works offline.
 */
export const assertTripStarted = async (tripId: string): Promise<void> => {
  const raw = await readTripGuard(tripId);
  if (!raw) return;
  const trip = {
    startDate: typeof raw.startDate === 'string' ? raw.startDate : undefined,
    allowEarlySpending: raw.allowEarlySpending === true,
  };
  if (!canRecordMoney(trip, todayKey())) {
    throw new Error(
      `This trip starts on ${formatDay(trip.startDate ?? '')}. Expenses and payments open then; the owner can allow them earlier in trip settings.`,
    );
  }
};

/** What goes in the trip's trash for a deleted expense or plan. */
export const trashEntry = (kind: 'expense' | 'plan', item: { id?: string }) => ({
  kind,
  item,
  deletedAt: new Date().toISOString(),
  deletedBy: auth.currentUser?.uid ?? '',
  deletedByName: myName(),
});
