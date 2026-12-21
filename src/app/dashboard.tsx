import BalanceCard from '@/components/dashboard/balance-card';
import QuickActions from '@/components/dashboard/quick-actions';
import RecentSection from '@/components/dashboard/recent-section';
import NavBar from '@/components/Navbar/Nav';
import { ActiveTripCard } from '@/components/dashboard/active-trip-card';
import ReceiptSourceSheet from '@/components/dashboard/receipt-source-sheet';
import AllTripsSummary from '@/components/dashboard/all-trips-summary';
import DebtsList from '@/components/dashboard/debts-list';
import GettingStarted from '@/components/dashboard/getting-started';
import PendingPayments from '@/components/dashboard/pending-payments';
import QuickLinks from '@/components/dashboard/quick-links';
import RecentActivity from '@/components/dashboard/recent-activity';
import DashboardSkeleton from '@/components/dashboard/skeleton';
import SpendingGlance from '@/components/dashboard/spending-glance';
import SyncChip from '@/components/dashboard/sync-chip';
import TripChips from '@/components/dashboard/trip-chips';
import { fetchTripBudget, respondToSettlement } from '@/services/Firebase/settlementService';
import { deleteExpense } from '@/services/Firebase/expenseService';
import ExpenseDetailSheet from '@/components/trip/expense-detail-sheet';
import PendingJoinBanner from '@/components/dashboard/pending-join-banner';
import SettleSheet from '@/components/trip/settle-sheet';
import ExpenseForm from '@/components/trip/expense-form';
import TripShareSheet from '@/components/trip/trip-share-sheet';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useActiveTrip } from '@/hooks/use-active-trip';
import { useTripDetails } from '@/hooks/use-trip-details';
import { useAuth } from '@/services/Firebase/useAuth';
import { prefetchRates } from '@/services/currency/rates';
import { pickImage, takePhoto } from '@/utils/imagePicker';
import { Expense } from '@/types/expenses';
import { computeTripTotals, simplifyDebts } from '@/utils/balance';
import { dateToday, timeOfTheDay } from '@/utils/dates';
import { formatDay, todayKey } from '@/utils/money';
import { canRecordMoney } from '@/utils/tripList';
import { useRouter } from 'expo-router';
import { Bell, Settings } from 'lucide-react-native';
import { useUnreadCount } from '@/services/notifications/useUnreadCount';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { themedStyles } from '@/constants/themed-styles';

/** What the receipt button is asking, when it is asking anything. */
type ReceiptStep = 'source' | null;

export default function DashboardScreen() {
  const { currentUser } = useAuth();
  const router = useRouter();
  const unread = useUnreadCount();
  const insets = useSafeAreaInsets();

  const userId = currentUser?.uid ?? '';
  const {
    trips,
    activeTrip,
    loading: tripsLoading,
    error: tripsError,
    selectTrip,
    reload: reloadTrips,
  } = useActiveTrip(userId);

  const {
    trip,
    expenses,
    settlements,
    loading: tripLoading,
    setExpenses,
    setSettlements,
    reload: reloadTrip,
  } = useTripDetails(activeTrip?.id ?? '');

  const [expenseFormOpen, setExpenseFormOpen] = useState(false);
  const [pendingReceipt, setPendingReceipt] = useState<string | null>(null);
  const [receiptStep, setReceiptStep] = useState<ReceiptStep>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const [preselect, setPreselect] = useState<{ from?: string; to?: string; amount?: number }>();
  const [budget, setBudget] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [noTripNotice, setNoTripNotice] = useState('');
  /** The expense whose detail sheet is open, by id. */
  const [detailExpenseId, setDetailExpenseId] = useState<string | null>(null);
  /** The expense the form is changing, when it is changing one. */
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  /** The expense waiting on a yes/no before it is removed. */
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const handoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (handoffTimer.current) clearTimeout(handoffTimer.current);
    },
    [],
  );

  const userName = currentUser?.displayName || 'User';

  const members = useMemo(() => {
    const list = Object.values(trip?.members ?? {});
    return [...list].sort((a, b) => {
      if (a.role === b.role) return (a.fullname || '').localeCompare(b.fullname || '');
      return a.role === 'owner' ? -1 : 1;
    });
  }, [trip]);

  const currency = trip?.currency || activeTrip?.currency || 'PHP';

  // Warm the local exchange-rate cache for the active trip (and recent trips)
  // while online so foreign-currency expenses convert seamlessly offline.
  const prefetchKey = useMemo(
    () =>
      Array.from(
        new Set([currency, ...trips.slice(0, 3).map((item) => item.currency)].filter(Boolean)),
      ).join(','),
    [currency, trips],
  );
  useEffect(() => {
    if (!prefetchKey) return;
    prefetchRates(prefetchKey.split(','));
  }, [prefetchKey]);

  const totals = useMemo(() => {
    const ids = members.map((member) => member.id);
    return computeTripTotals(ids, expenses, settlements);
  }, [members, expenses, settlements]);

  const edges = useMemo(
    () => simplifyDebts(totals.balances, settlements),
    [totals.balances, settlements],
  );

  const myBalance = totals.balances.find((balance) => balance.memberId === userId);
  const myNet = myBalance?.net ?? 0;

  const loading = tripsLoading || tripLoading;

  const pendingForMe = settlements.filter(
    (item) => item.status === 'pending' && item.to === userId,
  );

  useEffect(() => {
    if (!activeTrip?.id) {
      setBudget(null);
      return;
    }
    let active = true;
    fetchTripBudget(activeTrip.id)
      .then((result) => {
        if (active) setBudget(result?.amount ?? null);
      })
      .catch(() => {
        if (active) setBudget(null);
      });
    return () => {
      active = false;
    };
  }, [activeTrip?.id]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([reloadTrips(), reloadTrip()]);
    } finally {
      setRefreshing(false);
    }
  };

  const respond = async (payment: (typeof settlements)[number], accept: boolean) => {
    if (!activeTrip) return false;
    try {
      const result = await respondToSettlement(activeTrip.id, payment.id, userId, accept);
      setSettlements((previous) =>
        previous.map((item) => (item.id === payment.id ? { ...item, ...result } : item)),
      );
      return true;
    } catch (err) {
      console.error('Failed to answer the payment:', err);
      setNoTripNotice('Could not update that payment. Please try again.');
      return false;
    }
  };

  /** Every button needs a trip to act on, so this is the shared guard. */
  const requireTrip = useCallback(
    (what: string): boolean => {
      if (trip) return true;
      setNoTripNotice(`Make or join a trip first, then you can ${what}.`);
      return false;
    },
    [trip],
  );

  /** Before the trip's first day, money waits unless the owner allowed it early. */
  const requireStarted = (): boolean => {
    if (!trip || canRecordMoney(trip, todayKey())) return true;
    setNoTripNotice(
      `${trip.name} starts on ${formatDay(trip.startDate ?? '')}. Expenses and payments open then; the trip host can allow them earlier in trip settings.`,
    );
    return false;
  };

  const handleAddExpense = () => {
    if (!requireTrip('add an expense') || !requireStarted()) return;
    setPendingReceipt(null);
    setEditingExpense(null);
    setExpenseFormOpen(true);
  };

  /**
   * Removes the expense the dialog is asking about.
   *
   * The list updates first so the row disappears at once, then the server write
   * happens behind it. A refused delete puts the expense back: showing an
   * expense as gone when the server kept it would be a lie.
   */
  const runDelete = async () => {
    if (!pendingDelete || !activeTrip) return;

    const { id } = pendingDelete;
    const before = expenses;

    setDeleting(true);
    setPendingDelete(null);
    setExpenses((previous) => previous.filter((entry) => entry.id !== id));

    try {
      await deleteExpense(activeTrip.id, id);
    } catch (err) {
      console.error('Could not delete the expense:', err);
      setExpenses(before);
      setNoTripNotice('That expense could not be deleted. Check your connection and try again.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSettleUp = () => {
    if (!requireTrip('settle up') || !requireStarted()) return;
    setPreselect(undefined);
    if (edges.length === 0 && myNet === 0) {
      setNoTripNotice('Everyone is settled up on this trip, so there is nothing to pay right now.');
      return;
    }
    setSettleOpen(true);
  };

  const handleReceipt = () => {
    if (!requireTrip('save a receipt') || !requireStarted()) return;
    setReceiptStep('source');
  };

  /** Takes the photo, then hands it to the expense form so it can be saved. */
  const handleReceiptPicked = async (source: 'camera' | 'library') => {
    try {
      const result =
        source === 'camera'
          ? await takePhoto({ quality: 0.7 })
          : await pickImage({ includeBase64: false, quality: 0.7 });

      if (result.denied) {
        setReceiptStep(null);
        setNoTripNotice(
          source === 'camera'
            ? 'Camera access is off. Turn it on in your phone settings to photograph a receipt.'
            : 'Photo access is off. Turn it on in your phone settings to pick a receipt.',
        );
        return;
      }

      if (result.asset?.uri) {
        const uri = result.asset.uri;
        setReceiptStep(null);
        setPendingReceipt(uri);
        if (handoffTimer.current) clearTimeout(handoffTimer.current);
        handoffTimer.current = setTimeout(() => {
          handoffTimer.current = null;
          setExpenseFormOpen(true);
        }, 220);
      }
    } catch (err) {
      console.error('Failed to get a receipt photo:', err);
      setReceiptStep(null);
      setNoTripNotice('Could not open your camera or photos.');
    }
  };

  const handleInvite = () => {
    if (!requireTrip('invite someone')) return;
    setShareOpen(true);
  };

  /** Opens the chat-like notes feed for the active trip. */
  const handleNotes = () => {
    if (!requireTrip('open the notes') || !activeTrip) return;
    router.push(`/trips/${activeTrip.id}/notes` as any);
  };

  const openTrip = () => {
    if (!activeTrip) {
      router.push('/trips' as any);
      return;
    }
    router.push(`/trips/${activeTrip.id}` as any);
  };

  /** Opens the page holding every expense of the active trip. */
  const openAllExpenses = () => {
    if (!activeTrip) {
      router.push('/trips' as any);
      return;
    }
    router.push(`/trips/${activeTrip.id}/expenses` as any);
  };

  const actionHandlers: Record<string, () => void> = {
    'add-expense': handleAddExpense,
    'settle-up': handleSettleUp,
    receipt: handleReceipt,
    note: handleNotes,
    invite: handleInvite,
  };

  return (
    <>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={[styles.container, { paddingTop: Math.max(insets.top + Spacing.three, 56) }]}>
          <View style={styles.header}>
            {/* The date and the two icon buttons share one line, so the top of
                the screen reads as a single row. */}
            <View style={styles.headerTopRow}>
              <Text style={styles.dateText}>{dateToday()}</Text>
              <View style={styles.settingsContainer}>
                <TouchableOpacity
                  onPress={() => router.push('/notifications' as any)}
                  accessibilityRole="button"
                  accessibilityLabel={
                    unread ? 'Notifications, ' + unread + ' unread' : 'Notifications'
                  }
                >
                  <Bell color={BrandColors.primary} size={24} />
                  {unread > 0 && (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
                    </View>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => router.push('/settings' as any)}
                  accessibilityRole="button"
                  accessibilityLabel="Settings"
                >
                  <Settings color={BrandColors.primary} size={24} />
                </TouchableOpacity>
              </View>
            </View>
            <Text style={styles.title}>
              {timeOfTheDay()}, <Text style={styles.titleBold}>{userName}</Text>!
            </Text>
          </View>

          {loading ? (
            <DashboardSkeleton />
          ) : (
            <>
              <SyncChip />

              {trips.length > 1 && (
                <TripChips
                  trips={trips}
                  activeId={activeTrip?.id}
                  onSelect={selectTrip}
                  onNew={() => router.push('/trips/create' as any)}
                />
              )}

              <PendingJoinBanner />

              <ActiveTripCard
                activeTrip={activeTrip}
                tripCount={trips.length}
                onOpen={openTrip}
                onManageTrips={() => router.push('/trips' as any)}
                onShowQr={handleInvite}
              />

              {!!tripsError && <Text style={styles.errorText}>{tripsError}</Text>}

              <PendingPayments
                payments={pendingForMe}
                members={members}
                currency={currency}
                onRespond={respond}
                onViewAll={() => router.push('/profile/payments' as any)}
              />

              {activeTrip && (
                <View style={styles.moneyCard}>
                  <BalanceCard
                    embedded
                    aside={
                      trips.length > 1 ? (
                        <AllTripsSummary
                          inline
                          userId={userId}
                          refreshKey={`${trips.length}-${expenses.length}-${settlements.length}`}
                        />
                      ) : undefined
                    }
                    net={myNet}
                    currency={currency}
                    spent={totals.spent}
                    onPress={openTrip}
                  />
                  <DebtsList
                    embedded
                    edges={edges}
                    members={members}
                    userId={userId}
                    currency={currency}
                    tripId={activeTrip.id}
                    tripName={activeTrip.name}
                    onPay={(edge) => {
                      if (!requireStarted()) return;
                      setPreselect({ from: edge.from, to: edge.to, amount: edge.amount });
                      setSettleOpen(true);
                    }}
                  />
                </View>
              )}

              <QuickActions handlers={actionHandlers} />

              <GettingStarted
                steps={[
                  {
                    label: 'Create a trip',
                    done: trips.length > 0,
                    onPress: () => router.push('/trips/create' as any),
                  },
                  { label: 'Invite a friend', done: members.length > 1, onPress: handleInvite },
                  {
                    label: 'Add your first expense',
                    done: expenses.length > 0,
                    onPress: handleAddExpense,
                  },
                ]}
              />

              {!!activeTrip && (
                <SpendingGlance
                  expenses={expenses}
                  userId={userId}
                  currency={currency}
                  budget={budget}
                  tripSpent={totals.spent}
                />
              )}

              <RecentSection
                tripName={activeTrip?.name}
                hasTrip={!!activeTrip}
                expenses={expenses}
                members={members}
                currency={currency}
                onOpenExpense={(expense) => setDetailExpenseId(expense.id)}
                onViewAll={openAllExpenses}
                onAddExpense={handleAddExpense}
                onGoToTrips={() => router.push('/trips' as any)}
              />
              {trips.length > 0 && (
                <RecentActivity
                  userId={userId}
                  refreshKey={`${trips.length}-${expenses.length}-${settlements.length}`}
                  onViewAll={() => router.push('/profile/payments' as any)}
                />
              )}

              <QuickLinks />
            </>
          )}
        </View>
      </ScrollView>

      <NavBar />

      {!!trip && (
        <>
          <ExpenseForm
            visible={expenseFormOpen}
            onClose={() => {
              setExpenseFormOpen(false);
              setPendingReceipt(null);
              setEditingExpense(null);
            }}
            expense={editingExpense}
            tripId={trip.id}
            currency={currency}
            members={members}
            currentUserId={userId}
            initialReceiptUri={pendingReceipt}
            onSaved={(saved) => {
              setExpenses((previous) =>
                editingExpense
                  ? previous.map((entry) => (entry.id === saved.id ? saved : entry))
                  : [saved, ...previous],
              );
              setExpenseFormOpen(false);
              setPendingReceipt(null);
              setEditingExpense(null);
            }}
          />

          <SettleSheet
            visible={settleOpen}
            onClose={() => setSettleOpen(false)}
            tripId={trip.id}
            currency={currency}
            members={members}
            edges={edges}
            currentUserId={userId}
            preselect={preselect}
            expenses={expenses}
            settlements={settlements}
            onSaved={(saved) => {
              // Settlements change the balances, so they are kept in step here.
              setSettlements((previous) => [
                saved,
                ...previous.filter((item) => item.id !== saved.id),
              ]);
            }}
          />

          <TripShareSheet
            visible={shareOpen}
            onClose={() => setShareOpen(false)}
            tripName={trip.name}
            inviteCode={trip.inviteCode || ''}
            onInviteFriends={() => router.push(`/trips/${trip.id}/invite` as any)}
          />

          <ReceiptSourceSheet
            visible={receiptStep === 'source'}
            onClose={() => setReceiptStep(null)}
            tripName={trip.name}
            onPick={handleReceiptPicked}
          />

          <ExpenseDetailSheet
            expense={expenses.find((entry) => entry.id === detailExpenseId) ?? null}
            onClose={() => setDetailExpenseId(null)}
            members={members}
            currency={currency}
            currentUserId={userId}
            onEdit={(expense) => {
              setDetailExpenseId(null);
              setEditingExpense(expense);
              setExpenseFormOpen(true);
            }}
            onDelete={(id, title) => setPendingDelete({ id, title })}
          />
        </>
      )}

      <ConfirmDialog
        visible={!!pendingDelete}
        title={pendingDelete ? `Delete "${pendingDelete.title}"?` : 'Delete?'}
        message="This expense will be removed for everyone in the trip."
        confirmLabel="Delete"
        cancelLabel="Keep it"
        destructive
        busy={deleting}
        onConfirm={runDelete}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
      />

      <ConfirmDialog
        visible={!!noTripNotice}
        title="Hold on"
        message={noTripNotice}
        confirmLabel="Got it"
        cancelLabel="Close"
        onConfirm={() => setNoTripNotice('')}
        onCancel={() => setNoTripNotice('')}
      />
    </>
  );
}

const styles = themedStyles(() => ({
  scrollContent: {
    flexGrow: 1,
    backgroundColor: BrandColors.background,
    paddingBottom: 120,
  },
  container: {
    flex: 1,
    justifyContent: 'flex-start',
    backgroundColor: BrandColors.background,
    paddingTop: 56,
    paddingHorizontal: 25,
    gap: Spacing.four,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  moneyCard: {
    gap: Spacing.three,
    paddingHorizontal: Spacing.one,
  },
  settingsContainer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: Spacing.three,
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -8,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: BrandColors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 10,
    color: '#fff',
  },
  header: {
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  /* Date on the left, the bell and settings on the right, on one line. */
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    alignSelf: 'stretch',
  },
  dateText: {
    fontFamily: 'PlusJakartaSans-Light',
    fontSize: 14,
    color: BrandColors.secondary,
    letterSpacing: Spacing.half,
  },
  title: {
    fontFamily: 'PlusJakartaSans-Medium',
    color: BrandColors.primary,
    fontSize: 20,
  },
  titleBold: {
    fontFamily: 'PlusJakartaSans-Bold',
  },
  errorText: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 13,
    color: BrandColors.error,
  },
}));
