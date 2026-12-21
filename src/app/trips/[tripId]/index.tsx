import TripHeaderActions from '@/components/trip/trip-header-actions';
import TripHero from '@/components/trip/trip-hero';
import DroppedWritesNotice from '@/components/ui/dropped-writes-notice';
import TripOverview from '@/components/trip/trip-overview';
import ErrorState from '@/components/ui/error-state';
import ListSkeleton from '@/components/ui/list-skeleton';
import NavBar from '@/components/Navbar/Nav';
import ConfirmSheet from '@/components/ui/confirm-sheet';
import TabSlider from '@/components/ui/tab-slider';
import TripScreenHeader from '@/components/ui/trip-screen-header';
import BalancesTab from '@/components/trip/balances-tab';
import ExpenseForm from '@/components/trip/expense-form';
import ExpensesTab from '@/components/trip/expenses-tab';
import FunTab from '@/components/trip/fun-tab';
import ItineraryForm from '@/components/trip/itinerary-form';
import ItineraryTab from '@/components/trip/itinerary-tab';
import ReportsTab from '@/components/trip/reports-tab';
import ExpenseDetailSheet from '@/components/trip/expense-detail-sheet';
import SettleSheet from '@/components/trip/settle-sheet';
import TripMembersSheet from '@/components/trip/trip-members-sheet';
import JoinRequests from '@/components/trip/join-requests';
import { restoreFromTrash } from '@/services/Firebase/trashService';
import { publishPayDetailsTo } from '@/services/Firebase/payDetailsService';
import SettleAllSheet from '@/components/trip/settle-all-sheet';
import TripSettingsSheet from '@/components/trip/trip-settings-sheet';
import TripShareSheet from '@/components/trip/trip-share-sheet';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useActiveTrip } from '@/hooks/use-active-trip';
import { useLivePaths } from '@/hooks/use-live-paths';
import { useSafeBack } from '@/hooks/use-safe-back';
import { prefetchRates } from '@/services/currency/rates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deleteExpense, fetchExpenses } from '@/services/Firebase/expenseService';
import { saveReactions } from '@/services/Firebase/funService';
import { runDueRecurring } from '@/services/Firebase/recurringService';
import RecurringList from '@/components/trip/recurring-list';
import { deleteItineraryItem, fetchItinerary } from '@/services/Firebase/itineraryService';
import {
  fetchSettlements,
  fetchTripBudget,
  respondToSettlement,
} from '@/services/Firebase/settlementService';
import {
  closeTrip,
  deleteTrip,
  reopenTrip,
  fetchTrip,
  leaveTrip,
  removeMemberFromTrip,
} from '@/services/Firebase/tripService';
import { fetchDelivery, setTripMuted } from '@/services/notifications/inbox';
import { useAuth } from '@/services/Firebase/useAuth';
import { Expense, ItineraryItem } from '@/types/expenses';
import { Trip, TripMember } from '@/types/trips';
import { TabKey, TRIP_TABS } from '@/types/trip-view';
import { computeTripTotals, simplifyDebts } from '@/utils/balance';
import { coverageFor } from '@/utils/coverage';
import { buildPaidItems } from '@/utils/paidItems';
import { debtsWithMe } from '@/utils/settle';
import { formatDay, parseAmount, todayKey } from '@/utils/money';
import { canRecordMoney, tripIsOver } from '@/utils/tripList';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  LogOut,
  Lock,
  Plus,
  Scale,
  Trophy,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

type LocalTabKey = TabKey;

/** What the "are you sure?" dialog is currently asking about. */
type PendingConfirm =
  { kind: 'expense'; id: string; title: string } | { kind: 'plan'; id: string; title: string };

export default function TripDetailScreen() {
  const router = useRouter();
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { currentUser } = useAuth();
  const insets = useSafeAreaInsets();
  const goBack = useSafeBack('/trips');

  // Which trip the dashboard shows. Reported to this screen so the star in the
  // header only appears when it would actually do something.
  const {
    activeTrip,
    selectTrip,
    clearTrip,
    loading: tripsLoading,
  } = useActiveTrip(currentUser?.uid);
  const isActiveTrip = !!tripId && activeTrip?.id === tripId;

  /**
   * Makes the dashboard work on this trip.
   *
   * There is only ever one dashboard trip, so picking another trip replaces
   * this one. Picking is also how a trip taken off the dashboard comes back.
   */
  const handleMarkActive = () => {
    if (!tripId || isActiveTrip) return;
    selectTrip(tripId);
  };

  /**
   * Takes this trip off the dashboard, leaving it empty.
   *
   * Nothing about the trip changes: it keeps its page, its expenses and its
   * balances. This is for a trip whose dates are still far off and that should
   * not be the thing the dashboard opens every time.
   */
  const handleClearActive = () => {
    if (!isActiveTrip) return;
    clearTrip();
  };

  const [trip, setTrip] = useState<Trip | null>(null);
  const [expenses, setExpenses] = useState<Awaited<ReturnType<typeof fetchExpenses>>>([]);
  const [settlements, setSettlements] = useState<Awaited<ReturnType<typeof fetchSettlements>>>([]);
  const [itinerary, setItinerary] = useState<ItineraryItem[]>([]);
  const [budget, setBudget] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<LocalTabKey>('expenses');
  const [tabFade] = useState(() => new Animated.Value(1));
  const [tabSlide] = useState(() => new Animated.Value(0));
  const [fabScale] = useState(() => new Animated.Value(1));
  const [undoAnim] = useState(() => new Animated.Value(0));
  const firstTabRender = useRef(true);

  useEffect(() => {
    if (firstTabRender.current) {
      firstTabRender.current = false;
      return;
    }
    const native = Platform.OS !== 'web';
    tabFade.setValue(0);
    tabSlide.setValue(8);
    fabScale.setValue(0.84);
    Animated.parallel([
      Animated.timing(tabFade, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: native,
      }),
      Animated.timing(tabSlide, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: native,
      }),
      Animated.spring(fabScale, {
        toValue: 1,
        damping: 15,
        stiffness: 280,
        useNativeDriver: native,
      }),
    ]).start();
  }, [tab, tabFade, tabSlide, fabScale]);

  // Pull to refresh. The spinner lives here, not in `loading`, so dragging the
  // page down never blanks the content and shows the first-load skeleton again.
  const [refreshing, setRefreshing] = useState(false);

  // See useActiveTrip: the spinner belongs to the first load only.
  const loadedOnce = useRef(false);

  // The trip last seen on this screen. Kept so a reload that comes back empty
  // (no connection and nothing saved) does not throw away a trip on screen.
  const tripRef = useRef<Trip | null>(null);
  useEffect(() => {
    tripRef.current = trip;
    if (trip?.currency) prefetchRates([trip.currency]);
  }, [trip]);

  const handoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (handoffTimer.current) clearTimeout(handoffTimer.current);
    },
    [],
  );
  const scheduleModal = (fn: () => void) => {
    if (handoffTimer.current) clearTimeout(handoffTimer.current);
    handoffTimer.current = setTimeout(() => {
      handoffTimer.current = null;
      fn();
    }, 220);
  };

  const [expenseFormOpen, setExpenseFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [itineraryFormOpen, setItineraryFormOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<ItineraryItem | null>(null);
  const [itineraryDay, setItineraryDay] = useState<string | undefined>(undefined);
  const [settleOpen, setSettleOpen] = useState(false);
  const [editingSettlement, setEditingSettlement] = useState<
    Awaited<ReturnType<typeof fetchSettlements>>[number] | null
  >(null);
  const [settlePreset, setSettlePreset] = useState<{
    from?: string;
    to?: string;
    amount?: number;
  }>();
  const [shareOpen, setShareOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settleAllOpen, setSettleAllOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState('');
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState('');
  /** The expense whose detail sheet is open, by id. */
  const [detailExpenseId, setDetailExpenseId] = useState<string | null>(null);
  /** The member the owner just tapped to remove, once they confirm. */
  const [pendingRemove, setPendingRemove] = useState<TripMember | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  const loadRequestRef = useRef(0);

  const loadTrip = useCallback(
    async (opts?: { live?: boolean }) => {
      const reqId = ++loadRequestRef.current;

      if (!tripId) {
        setError('This trip could not be found.');
        setLoading(false);
        loadedOnce.current = true;
        return;
      }

      try {
        setError('');
        // A trip already saved on the phone is shown at once; readPath asks the
        // server in the background and re-paints if anything really changed.
        const tripData = await fetchTrip(tripId);
        if (reqId !== loadRequestRef.current) return;

        if (!opts?.live) {
          // Your payment details, copied in if you joined after saving them.
          if (tripData && currentUser?.uid) void publishPayDetailsTo(tripId, currentUser.uid);

          // Repeating expenses that came due while nobody had the trip open.
          if (tripData && currentUser?.uid) {
            await runDueRecurring(tripId, currentUser.uid).catch((err) =>
              console.warn('Could not add repeating expenses:', err),
            );
          }
        }

        const [expenseData, settlementData, itineraryData, budgetData] = await Promise.all([
          fetchExpenses(tripId),
          fetchSettlements(tripId),
          fetchItinerary(tripId),
          fetchTripBudget(tripId),
        ]);
        if (reqId !== loadRequestRef.current) return;

        if (!tripData && !tripRef.current) {
          setError('This trip could not be found.');
          setTrip(null);
          return;
        }

        if (tripData) setTrip(tripData);
        setExpenses(expenseData);
        setSettlements(settlementData);
        setItinerary(itineraryData);
        setBudget(parseAmount(budgetData?.amount) / 100);
      } catch (err) {
        if (reqId !== loadRequestRef.current) return;
        console.error('Failed to load trip:', err);
        setError('Could not load this trip.');
      } finally {
        if (reqId === loadRequestRef.current) {
          loadedOnce.current = true;
          setLoading(false);
        }
      }
    },
    [tripId, currentUser?.uid],
  );

  useFocusEffect(
    useCallback(() => {
      // The spinner is for the first load only; the saved copy answers at once
      // afterwards, so blanking the screen again would just be a flicker.
      if (!loadedOnce.current) setLoading(true);
      void loadTrip();
    }, [loadTrip]),
  );

  // Live updates while this trip screen is open so changes from other devices pop in right away.
  useLivePaths(
    tripId
      ? [
          `trips/${tripId}`,
          `trips/${tripId}/expenses`,
          `trips/${tripId}/settlements`,
          `trips/${tripId}/itinerary`,
          `trips/${tripId}/budget`,
        ]
      : [],
    () => {
      void loadTrip({ live: true });
    },
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadTrip();
    } finally {
      setRefreshing(false);
    }
  }, [loadTrip]);

  const members: TripMember[] = useMemo(() => {
    const list = Object.values(trip?.members ?? {});
    return [...list].sort((a, b) => {
      if (a.role === b.role) return (a.fullname || '').localeCompare(b.fullname || '');
      return a.role === 'owner' ? -1 : 1;
    });
  }, [trip]);

  const memberIds = useMemo(() => members.map((member) => member.id), [members]);

  const totals = useMemo(
    () => computeTripTotals(memberIds, expenses, settlements),
    [memberIds, expenses, settlements],
  );

  /**
   * Balances for the people still in the trip.
   *
   * `computeBalances` also returns anyone else whose id appears on an expense,
   * which is how a removed member would come back as a row with no name. Since
   * removal is refused while their money is unsettled, dropping them here loses
   * nothing: a filtered-out member with a leftover paid/owed pair has a net of
   * zero (otherwise the removal would have been blocked), so every figure below
   * stays correct.
   */
  const visibleBalances = useMemo(() => {
    const ids = new Set(memberIds);
    return totals.balances.filter((balance) => ids.has(balance.memberId));
  }, [totals.balances, memberIds]);

  /** Net per member keyed by id, which is what the members sheet shows. */
  const netByMember = useMemo(() => {
    const map: Record<string, number> = {};
    visibleBalances.forEach((balance) => {
      map[balance.memberId] = balance.net;
    });
    return map;
  }, [visibleBalances]);

  const edges = useMemo(
    () => simplifyDebts(visibleBalances, settlements),
    [visibleBalances, settlements],
  );

  const currentUserId = currentUser?.uid ?? '';
  const hasMyDebts = useMemo(
    () => debtsWithMe(edges, currentUserId).length > 0,
    [edges, currentUserId],
  );
  const myPaidItemsCount = useMemo(() => {
    if (!trip || !currentUserId) return 0;
    return buildPaidItems(
      [
        {
          tripId: trip.id,
          tripName: trip.name,
          currency: trip.currency || 'PHP',
          expenses,
          settlements,
        },
      ],
      currentUserId,
      coverageFor,
    ).length;
  }, [trip, currentUserId, expenses, settlements]);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    if (!currentUserId || !tripId) return;
    fetchDelivery(currentUserId)
      .then((d) => setMuted(!!d.mutedTrips[tripId]))
      .catch(() => {});
  }, [currentUserId, tripId]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setTripMuted(currentUserId, tripId, next).catch((err) => {
      console.warn('Could not change the mute setting:', err);
      setMuted(!next);
    });
  };
  const isOwner = !!trip && trip.createdBy === currentUserId;
  const currency = trip?.currency || 'PHP';

  /**
   * Inviting is only useful while this trip is just you. Once a second person
   * is in, the invite prompt has done its job and only takes up the top of the
   * page, so both the row and the header icon hide from then on.
   */
  const showInvite = members.length <= 1;

  /**
   * A trip whose last date has passed is finished, so the page says so instead
   * of pretending it is still running. Nothing is locked: people still settle
   * up and fix old expenses after they get home.
   */
  const isOver = !!trip && tripIsOver(trip, todayKey());
  /** A closed trip's expenses and plans are read-only; payments still work. */
  const isClosed = !!trip?.closedAt;
  /** Before the first day, money waits unless the owner allowed it early. */
  const notStarted = !!trip && !canRecordMoney(trip, todayKey());
  const notStartedText = notStarted
    ? `The trip starts on ${formatDay(trip!.startDate ?? '')}. Expenses and payments open then${
        isOwner ? '; you can allow them earlier in trip settings' : ''
      }.`
    : '';

  const handleDeleteItinerary = (item: ItineraryItem) => {
    setConfirmError('');
    setPendingConfirm({ kind: 'plan', id: item.id, title: item.title });
  };

  const handleDeleteExpense = useCallback((expenseId: string, title: string) => {
    setConfirmError('');
    setPendingConfirm({ kind: 'expense', id: expenseId, title });
  }, []);

  /** Stable callbacks for the expense list, so a card only re-renders when its own expense changes. */
  const handleOpenExpense = useCallback((expense: Expense) => {
    setDetailExpenseId(expense.id);
  }, []);

  const handleViewAllExpenses = useCallback(() => {
    router.push(`/trips/${tripId}/expenses` as any);
  }, [router, tripId]);

  const handleViewPaidItems = useCallback(() => {
    if (!tripId) return;
    router.push({ pathname: '/profile/paid-items', params: { tripId } } as any);
  }, [router, tripId]);

  const handleAddExpense = useCallback(() => setExpenseFormOpen(true), []);

  /**
   * Saves a reaction on an expense.
   *
   * The card updates first and the write happens behind it, because a reaction
   * is a tap: waiting for the server before showing your own emoji makes the
   * button feel stuck. A failed write puts the old map back and says so.
   */
  const handleReact = useCallback(
    async (expenseId: string, next: Record<string, string[]>) => {
      // Read the old value from the updater, not from `expenses`: that keeps
      // this callback stable, so passing it down does not re-render every card.
      let before: Record<string, string[]> | undefined;
      setExpenses((previous) => {
        before = previous.find((entry) => entry.id === expenseId)?.reactions;
        return previous.map((entry) =>
          entry.id === expenseId ? { ...entry, reactions: next } : entry,
        );
      });

      try {
        await saveReactions(tripId, expenseId, next);
      } catch (err) {
        console.error('Could not save the reaction:', err);
        setExpenses((previous) =>
          previous.map((entry) =>
            entry.id === expenseId ? { ...entry, reactions: before } : entry,
          ),
        );
      }
    },
    [tripId],
  );

  /** The last thing deleted here, offered back for a few seconds. */
  const [undo, setUndo] = useState<
    { kind: 'expense'; item: Expense } | { kind: 'plan'; item: ItineraryItem } | null
  >(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offerUndo = (deleted: NonNullable<typeof undo>) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(deleted);
    undoAnim.setValue(0);
    Animated.spring(undoAnim, {
      toValue: 1,
      damping: 20,
      stiffness: 260,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
    undoTimer.current = setTimeout(() => setUndo(null), 8000);
  };
  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    [],
  );

  /** Puts the last deleted expense or plan back. */
  const handleUndo = async () => {
    if (!undo || !tripId) return;
    const deleted = undo;
    setUndo(null);
    try {
      await restoreFromTrash(tripId as string, {
        id: deleted.item.id,
        kind: deleted.kind,
        item: deleted.item,
        deletedAt: '',
        deletedBy: currentUserId,
      });
      if (deleted.kind === 'expense') setExpenses((previous) => [deleted.item, ...previous]);
      else setItinerary((previous) => [...previous, deleted.item]);
      loadTrip();
    } catch (err) {
      console.error('Failed to undo the delete:', err);
    }
  };

  /** Runs the delete the user just said yes to. */
  const runPendingConfirm = async () => {
    const request = pendingConfirm;
    if (!request || confirmBusy) return;

    setConfirmBusy(true);
    setConfirmError('');

    try {
      if (request.kind === 'expense') {
        const doomed = expenses.find((entry) => entry.id === request.id);
        await deleteExpense(tripId as string, request.id);
        setExpenses((previous) => previous.filter((entry) => entry.id !== request.id));
        if (doomed) offerUndo({ kind: 'expense', item: doomed });
      } else {
        const doomed = itinerary.find((entry) => entry.id === request.id);
        await deleteItineraryItem(tripId as string, request.id);
        setItinerary((previous) => previous.filter((entry) => entry.id !== request.id));
        if (doomed) offerUndo({ kind: 'plan', item: doomed });
      }
      setPendingConfirm(null);
    } catch (err: any) {
      console.error('Failed to delete:', err);
      setConfirmError(err?.message || 'Could not delete that item. Please try again.');
    } finally {
      setConfirmBusy(false);
    }
  };

  /** Takes the signed-in user out of the trip. */
  const handleLeave = async () => {
    if (!tripId || !currentUserId || leaving) return;

    setLeaving(true);
    setLeaveError('');

    try {
      const result = await leaveTrip(tripId, currentUserId);
      setLeaveOpen(false);

      // A trip with nobody left is gone, so there is nothing to go back to.
      router.replace('/trips' as any);

      if (!result.tripDeleted && result.newOwner) {
        console.log(`${result.newOwner.fullname} is the new trip owner.`);
      }
    } catch (err: any) {
      console.error('Failed to leave trip:', err);
      setLeaveError(err?.message || 'Could not leave this trip. Please try again.');
    } finally {
      setLeaving(false);
    }
  };

  /** Deletes the whole trip, once the owner has confirmed. */
  const handleDeleteTrip = async () => {
    if (!tripId || !currentUserId || deleting) return;

    setDeleting(true);
    setDeleteError('');

    try {
      await deleteTrip(tripId as string, currentUserId);
      setDeleteOpen(false);
      router.replace('/trips' as any);
    } catch (err: any) {
      console.error('Failed to delete trip:', err);
      setDeleteError(err?.message || 'Could not delete this trip. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  /** Closes the trip, or reopens a closed one, once the owner confirms. */
  const handleToggleClosed = async () => {
    if (!tripId || !currentUserId || closing || !trip) return;
    setClosing(true);
    setCloseError('');
    try {
      if (trip.closedAt) {
        const code = await reopenTrip(tripId as string, currentUserId);
        setTrip((previous) =>
          previous
            ? { ...previous, closedAt: undefined, closedBy: undefined, inviteCode: code }
            : previous,
        );
      } else {
        await closeTrip(tripId as string, currentUserId);
        setTrip((previous) =>
          previous
            ? { ...previous, closedAt: new Date().toISOString(), closedBy: currentUserId }
            : previous,
        );
      }
      setCloseOpen(false);
    } catch (err: any) {
      console.error('Failed to close or reopen the trip:', err);
      setCloseError(err?.message || 'Could not change this trip. Please try again.');
    } finally {
      setClosing(false);
    }
  };

  /** Removes the member the owner just confirmed. */
  const handleRemoveMember = async () => {
    const member = pendingRemove;
    if (!member || !tripId || !currentUserId || removing) return;

    setRemoving(true);
    setRemoveError('');

    try {
      await removeMemberFromTrip(tripId, member.id, currentUserId);

      // Drop them from the screen at once, so the list matches the removal
      // without waiting for the next trip reload.
      setTrip((previous) => {
        if (!previous) return previous;
        const nextMembers = { ...previous.members };
        delete nextMembers[member.id];
        return { ...previous, members: nextMembers };
      });

      setPendingRemove(null);
    } catch (err: any) {
      console.error('Failed to remove member:', err);
      setRemoveError(err?.message || 'Could not remove that member. Please try again.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={[styles.container, { paddingTop: Math.max(insets.top + Spacing.two, 40) }]}>
          {/* The trip card below already shows the name and icon, so the bar
              keeps only the back arrow and actions. While loading or after an
              error there is no card, so the bar names the screen then. */}
          <TripScreenHeader
            title={trip ? '' : 'Trip'}
            onBack={goBack}
            right={
              <TripHeaderActions
                showStar={tab === 'expenses' && !tripsLoading && !isOver}
                isActiveTrip={isActiveTrip}
                onMarkActive={handleMarkActive}
                onClearActive={handleClearActive}
                isOwner={isOwner}
                onSettings={() => setSettingsOpen(true)}
                muted={muted}
                onToggleMute={toggleMute}
                onActivity={() => router.push(`/trips/${tripId}/activity` as any)}
              />
            }
          />

          {loading ? (
            <ListSkeleton rows={4} rowHeight={80} />
          ) : error || !trip ? (
            <ErrorState message={error || 'This trip could not be found.'} onRetry={loadTrip} />
          ) : (
            <>
              <DroppedWritesNotice />
              <TripHero
                trip={trip}
                currency={currency}
                totalSpent={totals.spent}
                yourShare={
                  visibleBalances.find((balance) => balance.memberId === currentUserId)?.owed ?? 0
                }
                budget={budget}
                onOpenQr={() => setShareOpen(true)}
                onOpenNotes={() => router.push(`/trips/${tripId}/notes` as any)}
              />

              {isOwner && (
                <JoinRequests
                  tripId={tripId as string}
                  ownerId={currentUserId}
                  onApproved={(member) =>
                    setTrip((previous) =>
                      previous
                        ? { ...previous, members: { ...previous.members, [member.id]: member } }
                        : previous,
                    )
                  }
                />
              )}

              {isClosed && (
                <View style={styles.closedNotice}>
                  <Lock size={15} color={BrandColors.onBrand} />
                  <Text style={styles.overText}>
                    {members
                      .find((member) => member.id === trip.closedBy)
                      ?.fullname.split(' ')[0] || 'The host'}{' '}
                    closed this trip
                    {trip.closedAt ? ` on ${formatDay(trip.closedAt.slice(0, 10))}` : ''}. Expenses
                    and plans are final; payments can still be recorded.
                  </Text>
                </View>
              )}

              {isOver && !isClosed && (
                <Pressable
                  style={styles.overNotice}
                  onPress={() => router.push(`/trips/${tripId}/payments` as any)}
                  accessibilityRole="button"
                  accessibilityLabel="See the payments of this finished trip"
                >
                  <CheckCircle2 size={16} color={BrandColors.success} />
                  <Text style={styles.endedText}>
                    This trip has ended. You can still settle up and fix anything recorded wrong.
                  </Text>
                  <ChevronRight size={15} color={BrandColors.secondary} />
                </Pressable>
              )}

              {/* The recap sits above the tabs, so a finished trip offers it no
                  matter which tab you are on rather than only under Expenses. */}
              {isOver && (
                <Pressable
                  style={styles.recapLink}
                  onPress={() => router.push(`/trips/${tripId}/recap` as any)}
                  accessibilityRole="button"
                  accessibilityLabel="Open the trip recap"
                >
                  <Trophy size={16} color={BrandColors.primary} />
                  <Text style={styles.recapLinkText}>See the trip recap</Text>
                  <ChevronRight size={16} color={BrandColors.secondary} />
                </Pressable>
              )}

              <TabSlider items={TRIP_TABS} value={tab} onChange={setTab} />

              {notStarted && (tab === 'expenses' || tab === 'balances') && (
                <View style={styles.closedNotice}>
                  <CalendarRange size={15} color={BrandColors.onBrand} />
                  <Text style={styles.overText}>{notStartedText}</Text>
                </View>
              )}

              {/* Who is on the trip, at the top where it belongs, then what
                  everyone added. Tapping the faces opens the full list, where
                  the owner can also remove someone whose money is settled. */}
              {tab === 'expenses' && (
                <>
                  <TripOverview
                    members={members}
                    isOwner={isOwner}
                    showInvite={showInvite}
                    netByMember={netByMember}
                    currency={currency}
                    onOpenMembers={() => {
                      setRemoveError('');
                      setMembersOpen(true);
                    }}
                    onOpenInvite={() => setShareOpen(true)}
                  />
                </>
              )}

              <Animated.View
                style={{ opacity: tabFade, transform: [{ translateY: tabSlide }], gap: Spacing.four }}
              >
                {tab === 'expenses' && (
                  <ExpensesTab
                    expenses={expenses}
                    members={members}
                    currency={currency}
                    currentUserId={currentUserId}
                    onAdd={isClosed || notStarted ? undefined : handleAddExpense}
                    onViewAll={handleViewAllExpenses}
                    onViewPaidItems={handleViewPaidItems}
                    paidItemsCount={myPaidItemsCount}
                    onOpenExpense={handleOpenExpense}
                    onReact={handleReact}
                  />
                )}

                {tab === 'expenses' && (
                  <RecurringList
                    tripId={tripId}
                    currency={currency}
                    currentUserId={currentUserId}
                    isOwner={isOwner}
                    reloadKey={expenses.length}
                  />
                )}

                {tab === 'balances' && (
                  <BalancesTab
                    members={members}
                    expenses={expenses}
                    settlements={settlements}
                    balances={visibleBalances}
                    edges={edges}
                    currency={currency}
                    currentUserId={currentUserId}
                    tripId={tripId as string}
                    tripName={trip?.name}
                    onSettleAll={() => setSettleAllOpen(true)}
                    settleLocked={notStarted ? notStartedText : undefined}
                    onRespond={async (payment, accept) => {
                      try {
                        const result = await respondToSettlement(
                          tripId as string,
                          payment.id,
                          currentUserId,
                          accept,
                        );
                        setSettlements((previous) =>
                          previous.map((item) =>
                            item.id === payment.id ? { ...item, ...result } : item,
                          ),
                        );
                        return true;
                      } catch (err) {
                        console.error('Could not answer the payment:', err);
                        return false;
                      }
                    }}
                    onViewAll={() => router.push(`/trips/${tripId}/payments` as any)}
                    paidItemsCount={myPaidItemsCount}
                    onEditExpense={
                      isClosed
                        ? undefined
                        : (expense) =>
                            scheduleModal(() => {
                              setEditingExpense(expense);
                              setExpenseFormOpen(true);
                            })
                    }
                    onDeleteExpense={
                      isClosed
                        ? undefined
                        : (id, title) => scheduleModal(() => handleDeleteExpense(id, title))
                    }
                    onEditSettlement={(payment) => {
                      setEditingSettlement(payment);
                      setSettleOpen(true);
                    }}
                    onSettle={(preset) => {
                      setEditingSettlement(null);
                      setSettlePreset(preset);
                      setSettleOpen(true);
                    }}
                  />
                )}

                {tab === 'itinerary' && (
                  <ItineraryTab
                    items={itinerary}
                    currentUserId={currentUserId}
                    onDelete={isClosed ? undefined : handleDeleteItinerary}
                    isOwner={isOwner}
                    members={members}
                    onEdit={
                      isClosed
                        ? undefined
                        : (plan) => {
                            setEditingPlan(plan);
                            setItineraryFormOpen(true);
                          }
                    }
                  />
                )}

                {tab === 'reports' && (
                  <ReportsTab
                    expenses={expenses}
                    members={members}
                    currency={currency}
                    totalSpent={totals.spent}
                    settledTotal={totals.settled}
                    tripName={trip?.name ?? ''}
                    settlements={settlements}
                    startDate={trip?.startDate}
                    endDate={trip?.endDate}
                    budget={budget}
                    currentUserId={currentUserId}
                    onOpenRecap={() => router.push(`/trips/${tripId}/recap` as any)}
                    onEditExpense={
                      isClosed
                        ? undefined
                        : (expense) =>
                            scheduleModal(() => {
                              setEditingExpense(expense);
                              setExpenseFormOpen(true);
                            })
                    }
                    onDeleteExpense={
                      isClosed
                        ? undefined
                        : (id, title) => scheduleModal(() => handleDeleteExpense(id, title))
                    }
                  />
                )}

                {tab === 'fun' && (
                  <FunTab
                    trip={trip}
                    members={members}
                    expenses={expenses}
                    settlements={settlements}
                    currency={currency}
                    currentUserId={currentUserId}
                    today={todayKey()}
                    tripEnded={isOver}
                    isOwner={isOwner}
                  />
                )}
              </Animated.View>

              <Pressable
                style={styles.leaveButton}
                onPress={() => {
                  setLeaveError('');
                  setLeaveOpen(true);
                }}
                accessibilityRole="button"
              >
                <LogOut size={15} color={BrandColors.error} />
                <Text style={styles.leaveText}>Leave this trip</Text>
              </Pressable>
            </>
          )}
        </View>
      </ScrollView>

      {!!undo && (
        <Animated.View
          style={[
            styles.undoBar,
            {
              opacity: undoAnim,
              transform: [
                {
                  translateY: undoAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [24, 0],
                  }),
                },
              ],
            },
          ]}
          pointerEvents="box-none"
        >
          <View style={styles.undoInner}>
            <Text style={styles.undoText} numberOfLines={1}>
              Deleted {undo.item.title}
            </Text>
            <Pressable onPress={handleUndo} hitSlop={10} accessibilityRole="button">
              <Text style={styles.undoAction}>Undo</Text>
            </Pressable>
          </View>
        </Animated.View>
      )}

      {/* Floating action button: the main thing people do on a trip. The Fun
          tab is read-only, so it has none. */}
      {!loading &&
        !error &&
        trip &&
        tab !== 'reports' &&
        tab !== 'fun' &&
        (!isClosed || tab === 'balances') &&
        !(tab === 'balances' && !hasMyDebts) &&
        !(notStarted && (tab === 'expenses' || tab === 'balances')) && (
          <Animated.View style={[styles.fab, { transform: [{ scale: fabScale }] }]}>
            <Pressable
              style={styles.fabInner}
              onPressIn={() =>
                Animated.spring(fabScale, {
                  toValue: 0.92,
                  damping: 18,
                  stiffness: 350,
                  useNativeDriver: Platform.OS !== 'web',
                }).start()
              }
              onPressOut={() =>
                Animated.spring(fabScale, {
                  toValue: 1,
                  damping: 15,
                  stiffness: 280,
                  useNativeDriver: Platform.OS !== 'web',
                }).start()
              }
              onPress={() => {
                if (tab === 'itinerary') {
                  setItineraryDay(undefined);
                  setItineraryFormOpen(true);
                } else if (tab === 'balances') {
                  setSettlePreset(undefined);
                  setEditingSettlement(null);
                  setSettleOpen(true);
                } else {
                  setExpenseFormOpen(true);
                }
              }}
            >
              {tab === 'itinerary' ? (
                <CalendarRange size={22} color={BrandColors.onBrand} />
              ) : tab === 'balances' ? (
                <Scale size={22} color={BrandColors.onBrand} />
              ) : (
                <Plus size={24} color={BrandColors.onBrand} />
              )}
            </Pressable>
          </Animated.View>
        )}

      {!!trip && (
        <>
          <ExpenseForm
            visible={expenseFormOpen}
            onClose={() => {
              setExpenseFormOpen(false);
              setEditingExpense(null);
            }}
            expense={editingExpense}
            tripId={tripId as string}
            currency={currency}
            members={members}
            currentUserId={currentUserId}
            onSaved={(saved) => {
              setExpenses((previous) =>
                editingExpense
                  ? previous.map((entry) => (entry.id === saved.id ? saved : entry))
                  : [saved, ...previous],
              );
              setEditingExpense(null);
              setExpenseFormOpen(false);
            }}
          />

          <ItineraryForm
            visible={itineraryFormOpen}
            onClose={() => {
              setItineraryFormOpen(false);
              setEditingPlan(null);
            }}
            tripId={tripId as string}
            currentUserId={currentUserId}
            memberNames={Object.fromEntries(members.map((member) => [member.id, member.fullname]))}
            defaultDay={itineraryDay}
            item={editingPlan}
            onSaved={(saved) => {
              setItinerary((previous) =>
                [...previous.filter((entry) => entry.id !== saved.id), saved].sort((a, b) => {
                  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
                  return (a.time || '99:99') < (b.time || '99:99') ? -1 : 1;
                }),
              );
              setItineraryFormOpen(false);
              setEditingPlan(null);
            }}
          />

          <SettleAllSheet
            visible={settleAllOpen}
            onClose={() => setSettleAllOpen(false)}
            tripId={tripId as string}
            currency={currency}
            members={members}
            edges={edges}
            settlements={settlements}
            currentUserId={currentUserId}
            onSaved={(saved) =>
              setSettlements((previous) => [
                ...saved,
                ...previous.filter((item) => !saved.some((made) => made.id === item.id)),
              ])
            }
          />

          <SettleSheet
            visible={settleOpen}
            onClose={() => setSettleOpen(false)}
            tripId={tripId as string}
            currency={currency}
            members={members}
            edges={edges}
            currentUserId={currentUserId}
            preselect={settlePreset}
            settlement={editingSettlement}
            expenses={expenses}
            settlements={settlements}
            onSaved={(saved) => {
              setSettlements((previous) =>
                previous.some((item) => item.id === saved.id)
                  ? previous.map((item) => (item.id === saved.id ? saved : item))
                  : [saved, ...previous],
              );
            }}
          />

          <TripShareSheet
            visible={shareOpen}
            onClose={() => setShareOpen(false)}
            tripName={trip.name}
            inviteCode={trip.inviteCode || ''}
            onInviteFriends={() => router.push(`/trips/${tripId}/invite` as any)}
          />

          <ExpenseDetailSheet
            expense={expenses.find((entry) => entry.id === detailExpenseId) ?? null}
            onClose={() => setDetailExpenseId(null)}
            members={members}
            currency={currency}
            currentUserId={currentUserId}
            onEdit={
              isClosed
                ? undefined
                : (expense) => {
                    setEditingExpense(expense);
                    setExpenseFormOpen(true);
                  }
            }
            onDelete={isClosed ? undefined : handleDeleteExpense}
          />

          <TripMembersSheet
            visible={membersOpen}
            onClose={() => setMembersOpen(false)}
            tripId={tripId as string}
            members={members}
            currentUserId={currentUserId}
            balances={netByMember}
            currency={currency}
            isOwner={isOwner}
            expenses={expenses}
            settlements={settlements}
            onEditExpense={
              isClosed
                ? undefined
                : (expense) =>
                    scheduleModal(() => {
                      setEditingExpense(expense);
                      setExpenseFormOpen(true);
                    })
            }
            onDeleteExpense={
              isClosed
                ? undefined
                : (id, title) => scheduleModal(() => handleDeleteExpense(id, title))
            }
            onRemove={(member) => {
              setRemoveError('');
              // Close the members list first: two sheets open at once stack
              // badly on iOS, where the second one can appear behind the first.
              setMembersOpen(false);
              scheduleModal(() => setPendingRemove(member));
            }}
            onInvite={() => router.push(`/trips/${tripId}/invite` as any)}
          />

          {isOwner && (
            <TripSettingsSheet
              visible={settingsOpen}
              onClose={() => setSettingsOpen(false)}
              tripId={tripId as string}
              editorId={currentUserId}
              currentName={trip.name}
              currentCurrency={currency}
              currentIcon={trip.icon}
              currentIconColor={trip.iconColor}
              currentStartDate={trip.startDate}
              currentEndDate={trip.endDate}
              currentRequireApproval={trip.requireApproval === true}
              currentAllowEarlySpending={trip.allowEarlySpending === true}
              hasMoney={expenses.length > 0 || settlements.length > 0}
              currentBudget={budget}
              onBudgetSaved={(amount) => setBudget(amount)}
              onDelete={() => {
                // One sheet at a time: a second sheet can open behind the first on iOS.
                setSettingsOpen(false);
                setDeleteError('');
                scheduleModal(() => setDeleteOpen(true));
              }}
              closed={isClosed}
              onToggleClosed={() => {
                setSettingsOpen(false);
                setCloseError('');
                scheduleModal(() => setCloseOpen(true));
              }}
              onSaved={(settings) => {
                // A currency change may have converted every amount; read them again.
                if (settings.currency !== currency) void loadTrip();
                // Keep the screen in step with the save, so the header title, the
                // header icon and the money on every tab use the new settings at
                // once.
                setTrip((previous) =>
                  previous
                    ? {
                        ...previous,
                        name: settings.name,
                        currency: settings.currency,
                        icon: settings.icon,
                        iconColor: settings.iconColor,
                        startDate: settings.startDate || undefined,
                        endDate: settings.endDate || undefined,
                        requireApproval: settings.requireApproval,
                        allowEarlySpending: settings.allowEarlySpending,
                      }
                    : previous,
                );
              }}
            />
          )}
        </>
      )}

      {/* Leaving and removing cover everything, so their questions are asked
          outside the trip block. Both slide up from the bottom, next to the
          thumb, instead of covering the middle of the trip you were reading. */}
      <ConfirmSheet
        visible={!!pendingRemove}
        icon="remove"
        title={
          pendingRemove
            ? `Remove ${pendingRemove.fullname?.split(' ')[0] || 'this member'}?`
            : 'Remove?'
        }
        message={
          pendingRemove
            ? `${pendingRemove.fullname || 'This member'} loses access to this trip and its expenses. Their share of the spending stays as it is, so the trip only stays settled if they owe nothing and are owed nothing.`
            : ''
        }
        confirmLabel="Remove"
        cancelLabel="Keep them"
        busy={removing}
        onConfirm={handleRemoveMember}
        onCancel={() => {
          if (!removing) setPendingRemove(null);
        }}
      >
        {!!removeError && <Text style={styles.leaveError}>{removeError}</Text>}
      </ConfirmSheet>

      <ConfirmSheet
        visible={closeOpen}
        icon="lock"
        title={isClosed ? 'Reopen this trip?' : 'Close this trip?'}
        message={
          isClosed
            ? 'Expenses and plans can be changed again, and the trip gets a new invite code. The old code stays off.'
            : `Expenses and plans become final and the invite code stops working.${
                edges.length
                  ? ` ${edges.length} ${edges.length === 1 ? 'payment is' : 'payments are'} still open; they can still be settled after closing.`
                  : ' Everyone is settled up.'
              } You can reopen it later.`
        }
        confirmLabel={isClosed ? 'Reopen trip' : 'Close trip'}
        cancelLabel="Not now"
        busy={closing}
        onConfirm={handleToggleClosed}
        onCancel={() => {
          if (!closing) setCloseOpen(false);
        }}
      >
        {!!closeError && <Text style={styles.leaveError}>{closeError}</Text>}
      </ConfirmSheet>

      <ConfirmSheet
        visible={deleteOpen}
        icon="delete"
        title={`Delete ${trip?.name ? `"${trip.name}"` : 'this trip'}?`}
        message={
          members.length > 1
            ? `The trip and all its expenses, payments, plans, notes and photos will be removed for all ${members.length} members. This cannot be undone.`
            : 'The trip and all its expenses, payments, plans, notes and photos will be removed. This cannot be undone.'
        }
        confirmLabel="Delete trip"
        cancelLabel="Keep trip"
        busy={deleting}
        onConfirm={handleDeleteTrip}
        onCancel={() => {
          if (!deleting) setDeleteOpen(false);
        }}
      >
        {!!deleteError && <Text style={styles.leaveError}>{deleteError}</Text>}
      </ConfirmSheet>

      <ConfirmSheet
        visible={leaveOpen}
        icon="leave"
        title="Leave this trip?"
        message={
          isOwner && members.length > 1
            ? 'You are the host of this trip, so the person who joined first will become the new host. You will no longer see its expenses.\n\nAny money you still owe, or are owed, must be settled first.'
            : 'You will be removed from this trip and will no longer see its expenses.\n\nAny money you still owe, or are owed, must be settled first.'
        }
        confirmLabel="Leave trip"
        cancelLabel="Stay"
        busy={leaving}
        onConfirm={handleLeave}
        onCancel={() => {
          if (!leaving) setLeaveOpen(false);
        }}
      >
        {!!leaveError && <Text style={styles.leaveError}>{leaveError}</Text>}
      </ConfirmSheet>

      <ConfirmSheet
        visible={!!pendingConfirm}
        icon="delete"
        title={pendingConfirm ? `Delete "${pendingConfirm.title}"?` : 'Delete?'}
        message={
          pendingConfirm?.kind === 'plan'
            ? 'This plan will be removed for everyone in the trip.'
            : 'This expense will be removed for everyone in the trip.'
        }
        confirmLabel="Delete"
        cancelLabel="Keep it"
        busy={confirmBusy}
        onConfirm={runPendingConfirm}
        onCancel={() => {
          if (!confirmBusy) {
            setConfirmError('');
            setPendingConfirm(null);
          }
        }}
      >
        {!!confirmError && <Text style={styles.leaveError}>{confirmError}</Text>}
      </ConfirmSheet>

      <NavBar />
    </>
  );
}

const styles = themedStyles(() => ({
  scrollContent: {
    // Fills the screen when a tab is short, so no grey shows below the content.
    flexGrow: 1,
    backgroundColor: BrandColors.background,
    paddingBottom: 140,
  },
  container: {
    flex: 1,
    backgroundColor: BrandColors.background,
    paddingTop: 40,
    paddingHorizontal: 25,
    gap: Spacing.four,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  header: {
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backWrapper: {
    position: 'absolute',
    left: -Spacing.two,
    zIndex: 1,
  },
  headerTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 20,
    color: BrandColors.primary,
    maxWidth: '62%',
  },
  centerBox: {
    paddingVertical: Spacing.six,
    alignItems: 'center',
  },
  errorText: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 14,
    color: BrandColors.error,
    textAlign: 'center',
  },
  dangerZone: {
    backgroundColor: BrandColors.surfaceAlt,
    gap: Spacing.two,
  },
  dangerTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  deleteText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.primary,
  },
  deleteAction: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 11,
    color: BrandColors.error,
  },
  leaveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.three,
    marginTop: Spacing.one,
  },
  leaveText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 13,
    color: BrandColors.error,
  },
  leaveError: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 13,
    color: BrandColors.error,
  },
  undoBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 100,
    alignItems: 'center',
    paddingHorizontal: 25,
  },
  undoInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    maxWidth: 480,
    width: '100%',
    backgroundColor: '#1F2229',
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  undoText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 14,
    color: '#FFFFFF',
  },
  undoAction: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 14, color: BrandColors.base50 },
  closedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.base400,
    borderRadius: 12,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  overNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.successBg,
    borderRadius: 12,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  overText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    lineHeight: 16,
    color: BrandColors.onBrand,
  },
  endedText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    lineHeight: 16,
    color: BrandColors.primary,
  },
  fab: {
    position: 'absolute',
    right: 22,
    bottom: 100,
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: BrandColors.base50,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  fabInner: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recapLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
  },
  recapLinkText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
}));
