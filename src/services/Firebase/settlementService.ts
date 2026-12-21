import { auth } from '@/config/firebase';
import { myName, notify, tripLabel } from '@/services/notifications/inbox';
import { newId, readPath, writeAt, writeUpdates } from '@/services/offline/offlineStore';
import {
  EditContext,
  buildEntry,
  serializeEntry,
  diffSettlement,
  historyOf,
} from '@/utils/editLog';
import { EditLogEntry, Settlement, TripBudget } from '@/types/expenses';
import { formatMoney, parseAmount, todayKey, toAmount } from '@/utils/money';
import { assertTripStarted } from '@/services/Firebase/tripGuard';

export interface SettlementInput {
  from: string;
  to: string;
  amount: number | string;
  /** 'full' clears the whole debt between the two; 'partial' pays some of it. */
  kind: 'full' | 'partial';
  settledOn?: string;
  isCash: boolean;
  method?: string;
  proofUrls?: string[];
  note?: string;
  createdBy: string;
}

/**
 * Records money one member handed to another. The trip's balances fold these
 * in automatically, so the pair's remaining debt drops by `amount`.
 */
export const createSettlement = async (
  tripId: string,
  input: SettlementInput,
): Promise<Settlement> => {
  if (!tripId) throw new Error('No trip was selected.');
  await assertTripStarted(tripId);
  if (!input.from || !input.to) throw new Error('Pick who is paying who.');
  if (input.from === input.to) throw new Error('A person cannot settle up with themselves.');
  if (input.createdBy !== input.from && input.createdBy !== input.to) {
    throw new Error('Only the person paying or receiving can record this payment.');
  }

  const amount = toAmount(parseAmount(input.amount));
  if (amount <= 0) throw new Error('Enter an amount greater than zero.');

  const method = input.method?.trim();
  if (!input.isCash && !method) throw new Error('Tell us how it was paid, e.g. GCash.');

  const selfRecorded = input.createdBy === input.to;
  const now = new Date().toISOString();

  const settlement: Settlement = {
    id: newId(),
    from: input.from,
    to: input.to,
    amount,
    kind: input.kind,
    settledOn: input.settledOn || todayKey(),
    isCash: input.isCash,
    // A payment the receiver recorded needs no confirming. Anything else waits
    // for the receiver, but counts meanwhile.
    status: selfRecorded ? 'confirmed' : 'pending',
    ...(selfRecorded ? { confirmedBy: input.createdBy, confirmedAt: now } : {}),
    ...(input.proofUrls?.length ? { proofUrls: input.proofUrls } : {}),
    ...(!input.isCash && method ? { method } : {}),
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    createdBy: input.createdBy,
    createdAt: now,
  };

  await writeAt(`trips/${tripId}/settlements/${settlement.id}`, settlement);

  if (settlement.status === 'pending') {
    void (async () => {
      try {
        const trip = (await readPath(`trips/${tripId}`)) as {
          name?: string;
          currency?: string;
          members?: Record<string, { fullname?: string }>;
        } | null;
        const tripName = trip?.name ?? 'a trip';
        const currency = trip?.currency;
        const fromName = trip?.members?.[settlement.from]?.fullname ?? null;
        const actor = auth.currentUser?.displayName || 'Someone';
        const formatted = formatMoney(settlement.amount, currency);
        const body =
          input.createdBy === settlement.from
            ? `${actor} says they paid you ${formatted} in ${tripName}. Please confirm.`
            : `${actor} recorded a ${formatted} payment from ${fromName || 'a member'} to you in ${tripName}. Please confirm.`;
        await notify(settlement.to, 'paymentRequests', 'Payment to confirm', body, { tripId });
      } catch (error) {
        console.warn('Could not announce the settlement:', error);
      }
    })();
  }
  return settlement;
};

/** Changes a recorded payment and keeps a log of what moved. */
export const updateSettlement = async (
  tripId: string,
  before: Settlement,
  input: Omit<SettlementInput, 'createdBy'>,
  context: EditContext,
): Promise<{ settlement: Settlement; entry: EditLogEntry | null }> => {
  if (!tripId || !before?.id) throw new Error('No payment was selected.');
  if (!input.from || !input.to) throw new Error('Pick who is paying who.');
  if (input.from === input.to) throw new Error('A person cannot settle up with themselves.');
  if (
    context.by !== input.from &&
    context.by !== input.to &&
    context.by !== before.createdBy
  ) {
    throw new Error('Only the person paying or receiving can edit this payment.');
  }

  const amount = toAmount(parseAmount(input.amount));
  if (amount <= 0) throw new Error('Enter an amount greater than zero.');

  const method = input.method?.trim();
  if (!input.isCash && !method) throw new Error('Tell us how it was paid, e.g. GCash.');

  const note = input.note?.trim() || undefined;
  const proofUrls = input.proofUrls?.length ? input.proofUrls : undefined;
  const after = {
    from: input.from,
    to: input.to,
    amount,
    kind: input.kind,
    isCash: input.isCash,
    method: input.isCash ? undefined : method,
  };

  const changes = diffSettlement(before, after, context);
  const entry = changes.length ? buildEntry(newId(), context, changes) : null;
  const base = `trips/${tripId}/settlements/${before.id}`;
  const moneyChanged =
    Math.round(before.amount * 100) !== Math.round(amount * 100) ||
    before.from !== after.from ||
    before.to !== after.to;
  // Keeping an already-confirmed payment confirmed when only non-money fields
  // (like note or proof) changed avoids un-confirming it; any money/party edit
  // sends it back to the receiver unless the receiver made the edit.
  const keepConfirmed = !moneyChanged && before.status === 'confirmed';
  const status: 'pending' | 'confirmed' =
    keepConfirmed || input.to === context.by ? 'confirmed' : 'pending';

  await writeUpdates({
    ...(entry ? { [`${base}/history/${entry.id}`]: serializeEntry(entry) } : {}),
    [`${base}/from`]: after.from,
    [`${base}/to`]: after.to,
    [`${base}/amount`]: amount,
    ...(!keepConfirmed
      ? {
          [`${base}/status`]: status,
          [`${base}/confirmedBy`]: status === 'confirmed' ? context.by : null,
          [`${base}/confirmedAt`]: status === 'confirmed' ? new Date().toISOString() : null,
        }
      : {}),
    [`${base}/kind`]: after.kind,
    [`${base}/isCash`]: after.isCash,
    [`${base}/method`]: after.method ?? null,
    [`${base}/note`]: note ?? null,
    [`${base}/proofUrls`]: proofUrls ?? null,
    [`${base}/updatedAt`]: new Date().toISOString(),
  });

  if (status === 'pending' && context.by !== after.to) {
    const { name, currency } = await tripLabel(tripId);
    const formatted = formatMoney(amount, currency);
    const payerName = context.names[after.from] || 'Someone';
    const body =
      context.by === after.from
        ? `${context.byName} updated their ${formatted} payment to you in ${name}. Please confirm.`
        : `${context.byName} updated a ${formatted} payment from ${payerName} to you in ${name}. Please confirm.`;
    await notify(after.to, 'paymentRequests', 'Payment updated — please confirm', body, { tripId });
  }

  return {
    settlement: {
      ...before,
      ...after,
      note,
      proofUrls,
      status,
      confirmedBy: keepConfirmed
        ? before.confirmedBy
        : status === 'confirmed'
          ? context.by
          : undefined,
      history: entry ? [entry, ...(before.history ?? [])] : before.history,
    },
    entry,
  };
};

/** The receiver accepts or rejects a payment that is waiting for them. */
export const respondToSettlement = async (
  tripId: string,
  settlementId: string,
  responderId: string,
  accept: boolean,
): Promise<{ status: 'confirmed' | 'declined'; confirmedBy: string; confirmedAt: string }> => {
  if (!tripId || !settlementId || !responderId) throw new Error('No payment was selected.');

  const result = {
    status: accept ? ('confirmed' as const) : ('declined' as const),
    confirmedBy: responderId,
    confirmedAt: new Date().toISOString(),
  };
  const base = `trips/${tripId}/settlements/${settlementId}`;
  await writeUpdates({
    [`${base}/status`]: result.status,
    [`${base}/confirmedBy`]: result.confirmedBy,
    [`${base}/confirmedAt`]: result.confirmedAt,
  });

  const record = (await readPath(base)) as Settlement | null;
  if (record) {
    const { name, currency } = await tripLabel(tripId);
    const verb = accept ? ' confirmed ' : ' declined ';
    const title = accept ? 'Payment confirmed' : 'Payment declined';
    const formatted = formatMoney(record.amount, currency);
    const actor = myName();

    if (record.from && record.from !== responderId) {
      await notify(
        record.from,
        'paymentUpdates',
        title,
        `${actor}${verb}your ${formatted} payment in ${name}.`,
        { tripId },
      );
    }

    if (record.createdBy && record.createdBy !== record.from && record.createdBy !== responderId) {
      const payerName =
        ((await readPath(`trips/${tripId}/members/${record.from}/fullname`)) as string | null) ||
        'a member';
      await notify(
        record.createdBy,
        'paymentUpdates',
        title,
        `${actor}${verb}${payerName}’s ${formatted} payment in ${name}.`,
        { tripId },
      );
    }
  }
  return result;
};

export const fetchSettlements = async (
  tripId: string,
  options?: { preferCache?: boolean },
): Promise<Settlement[]> => {
  if (!tripId) return [];

  const data = (await readPath(`trips/${tripId}/settlements`, {
    preferCache: options?.preferCache,
  })) as Record<string, Omit<Settlement, 'id'>> | null;
  if (!data) return [];

  return (
    Object.entries(data)
      .map(([id, value]) => ({
        id,
        ...value,
        history: historyOf((value as { history?: unknown }).history),
      }))
      // Newest day first, matching how expenses are ordered. Keyed on the day the
      // money moved rather than on when the record was written: the list is split
      // into day sections using `settledOn`, and a payment entered late would
      // otherwise land outside its own section. Within a day, the newest entry
      // written comes first.
      .sort((a, b) => {
        const dayA = a.settledOn || '';
        const dayB = b.settledOn || '';
        if (dayA !== dayB) {
          // An undated payment belongs at the bottom, beside the oldest day,
          // rather than above today in a section of its own.
          if (!dayA) return 1;
          if (!dayB) return -1;
          return dayA < dayB ? 1 : -1;
        }
        return a.createdAt < b.createdAt ? 1 : -1;
      })
  );
};

export const fetchTripBudget = async (
  tripId: string,
  options?: { preferCache?: boolean },
): Promise<TripBudget | null> => {
  if (!tripId) return null;

  const data = (await readPath(`trips/${tripId}/budget`, {
    preferCache: options?.preferCache,
  })) as TripBudget | null;
  if (!data) return null;

  return {
    amount: toAmount(parseAmount(data.amount)),
    updatedAt: data.updatedAt,
    updatedBy: data.updatedBy,
  };
};

export const saveTripBudget = async (
  tripId: string,
  amount: number | string,
  updatedBy: string,
): Promise<void> => {
  if (!tripId) throw new Error('No trip was selected.');

  const value = toAmount(parseAmount(amount));

  await writeUpdates({
    [`trips/${tripId}/budget/amount`]: value,
    [`trips/${tripId}/budget/updatedBy`]: updatedBy,
    [`trips/${tripId}/budget/updatedAt`]: new Date().toISOString(),
  });
};
