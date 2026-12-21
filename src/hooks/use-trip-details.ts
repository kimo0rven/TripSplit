import { fetchExpenses } from '@/services/Firebase/expenseService';
import { fetchSettlements } from '@/services/Firebase/settlementService';
import { fetchTrip } from '@/services/Firebase/tripService';
import { useLivePaths } from '@/hooks/use-live-paths';
import { Expense, Settlement } from '@/types/expenses';
import { Trip } from '@/types/trips';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

/**
 * The three things a trip screen needs: the trip itself (for its members and
 * currency), its expenses and its settlements.
 *
 * The dashboard and the trip screen ask for the same data, so it lives here
 * instead of being copied into both.
 */
export interface TripDetails {
  trip: Trip | null;
  expenses: Expense[];
  settlements: Settlement[];
  loading: boolean;
  error: string;
  reload: () => void;
  setExpenses: Dispatch<SetStateAction<Expense[]>>;
  setSettlements: Dispatch<SetStateAction<Settlement[]>>;
}

export function useTripDetails(tripId: string): TripDetails {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Tracks the last tripId we loaded so switching trips shows a fresh spinner
  // and stale async responses from an earlier trip never overwrite the current one.
  const loadedTripRef = useRef('');
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++requestIdRef.current;

    if (!tripId) {
      setTrip(null);
      setExpenses([]);
      setSettlements([]);
      setLoading(false);
      loadedTripRef.current = '';
      return;
    }

    if (loadedTripRef.current !== tripId) {
      setLoading(true);
    }

    try {
      setError('');
      const [tripData, expenseData, settlementData] = await Promise.all([
        fetchTrip(tripId),
        fetchExpenses(tripId),
        fetchSettlements(tripId),
      ]);

      if (reqId !== requestIdRef.current) return;

      setTrip(tripData ?? null);
      setExpenses(expenseData);
      setSettlements(settlementData);

      if (!tripData) {
        setError('This trip could not be found.');
      }
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      console.error('Failed to load trip details:', err);
      setError('Could not load this trip.');
    } finally {
      if (reqId === requestIdRef.current) {
        loadedTripRef.current = tripId;
        setLoading(false);
      }
    }
  }, [tripId]);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // A change made in the background or on another device lands here live while focused.
  useLivePaths(
    tripId ? [`trips/${tripId}`, `trips/${tripId}/expenses`, `trips/${tripId}/settlements`] : [],
    () => {
      void load();
    },
  );

  return { trip, expenses, settlements, loading, error, reload: load, setExpenses, setSettlements };
}
