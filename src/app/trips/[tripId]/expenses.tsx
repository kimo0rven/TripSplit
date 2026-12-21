import ErrorState from '@/components/ui/error-state';
import FilterChips, { FilterOption } from '@/components/ui/filter-chips';
import ListSkeleton from '@/components/ui/list-skeleton';
import ScreenHeader from '@/components/ui/screen-header';
import { useSafeBack } from '@/hooks/use-safe-back';
import ExpenseCards from '@/components/trip/expense-cards';
import ExpenseDetailSheet from '@/components/trip/expense-detail-sheet';
import ExpenseForm from '@/components/trip/expense-form';
import ConfirmSheet from '@/components/ui/confirm-sheet';
import EmptyState from '@/components/ui/empty-state';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { categoryLook } from '@/constants/expense-categories';
import { categoryLabel, EXPENSE_CATEGORIES } from '@/utils/balance';
import { deleteExpense, fetchExpenses } from '@/services/Firebase/expenseService';
import { saveReactions } from '@/services/Firebase/funService';
import { fetchTrip } from '@/services/Firebase/tripService';
import { useAuth } from '@/services/Firebase/useAuth';
import { useLivePaths } from '@/hooks/use-live-paths';
import { Expense } from '@/types/expenses';
import { Trip, TripMember } from '@/types/trips';
import { formatDay, formatMoney, todayKey } from '@/utils/money';
import { canRecordMoney } from '@/utils/tripList';
import { ExpenseSort, findExpenses } from '@/utils/expenseSearch';
import { TextfieldLeftIcon } from '@/components/ui/text-input-field';
import { shortName } from '@/utils/format';
import { useLocalSearchParams } from 'expo-router';
import { Plus, Receipt, Search, SlidersHorizontal } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

/**
 * Every expense of one trip, broken up by day.
 *
 * The trip's own Expenses tab shows only the newest few; this is where the
 * whole history lives. The dashboard's "View all" opens this same page.
 */
export default function AllExpensesScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { currentUser } = useAuth();
  const goBack = useSafeBack(tripId ? `/trips/${tripId}` : '/dashboard');

  const [trip, setTrip] = useState<Trip | null>(null);
  const [expenses, setExpenses] = useState<Awaited<ReturnType<typeof fetchExpenses>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [payerId, setPayerId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sharedWith, setSharedWith] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [sort, setSort] = useState<ExpenseSort>('newest');
  const [moreOpen, setMoreOpen] = useState(false);

  // The spinner belongs to the first load only; afterwards the saved copy is
  // already on screen and blanking it would just flicker.
  const loadedOnce = useRef(false);

  // Pull to refresh: its own spinner, so the list never drops back to a skeleton.
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!tripId) {
      setError('This trip could not be found.');
      setLoading(false);
      loadedOnce.current = true;
      return;
    }

    try {
      setError('');
      const [tripData, expenseData] = await Promise.all([fetchTrip(tripId), fetchExpenses(tripId)]);
      if (tripData) setTrip(tripData);
      setExpenses(expenseData);
    } catch (err) {
      console.error('Failed to load expenses:', err);
      setError('Could not load these expenses.');
    } finally {
      loadedOnce.current = true;
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => {
    if (!loadedOnce.current) setLoading(true);
    load();
  }, [load]);

  useLivePaths(tripId ? [`trips/${tripId}`, `trips/${tripId}/expenses`] : [], () => {
    void load();
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const members: TripMember[] = useMemo(() => {
    const list = Object.values(trip?.members ?? {});
    return [...list].sort((a, b) => {
      if (a.role === b.role) return (a.fullname || '').localeCompare(b.fullname || '');
      return a.role === 'owner' ? -1 : 1;
    });
  }, [trip]);

  const currentUserId = currentUser?.uid ?? '';
  const currency = trip?.currency || 'PHP';
  const isClosed = !!trip?.closedAt;
  const notStarted = !!trip && !canRecordMoney(trip, todayKey());
  const canAddExpense = !!trip && !isClosed && !notStarted;
  const canEditExpense = !!trip && !isClosed;

  /** Only the categories this trip actually used, so the row stays short. */
  const categoryFilters: FilterOption[] = useMemo(
    () =>
      EXPENSE_CATEGORIES.filter((entry) =>
        expenses.some((row) => row.category === entry.value),
      ).map((entry) => {
        const look = categoryLook(entry.value);
        return { value: entry.value, label: entry.label, icon: look.icon, iconColor: look.tint };
      }),
    [expenses],
  );

  /** Only the people who actually paid for something in this trip. */
  const payerFilters: FilterOption[] = useMemo(
    () =>
      members
        .filter((member) =>
          expenses.some((row) => Object.keys(row.paidBy ?? {}).includes(member.id)),
        )
        .map((member) => ({
          value: member.id,
          label: member.id === currentUser?.uid ? 'Me' : member.fullname.split(' ')[0],
        })),
    [members, expenses, currentUser?.uid],
  );

  /** Everyone who shares at least one expense. */
  const sharerFilters: FilterOption[] = useMemo(
    () =>
      members
        .filter((member) =>
          expenses.some((row) => Object.keys(row.shares ?? {}).includes(member.id)),
        )
        .map((member) => ({
          value: member.id,
          label: member.id === currentUser?.uid ? 'Me' : member.fullname.split(' ')[0],
        })),
    [members, expenses, currentUser?.uid],
  );

  /** Only the days something was spent, newest first. */
  const dayFilters: FilterOption[] = useMemo(
    () =>
      [...new Set(expenses.map((row) => row.spentOn))]
        .sort()
        .reverse()
        .map((value) => ({ value, label: formatDay(value).replace(/, \d{4}$/, '') })),
    [expenses],
  );

  const nameOf = useCallback(
    (id: string) => members.find((member) => member.id === id)?.fullname ?? '',
    [members],
  );

  const visible = useMemo(
    () =>
      findExpenses(
        expenses,
        { text: search, category, payerId, sharedWith, day, sort },
        nameOf,
        categoryLabel,
      ),
    [expenses, search, category, payerId, sharedWith, day, sort, nameOf],
  );

  const total = visible.reduce((sum, expense) => sum + (expense.amount || 0), 0);
  const extraFilters = (sharedWith ? 1 : 0) + (day ? 1 : 0) + (sort !== 'newest' ? 1 : 0);
  const filtering = !!search.trim() || !!category || !!payerId || !!sharedWith || !!day;
  const clearAll = () => {
    setSearch('');
    setCategory(null);
    setPayerId(null);
    setSharedWith(null);
    setDay(null);
    setSort('newest');
  };

  const runDelete = async () => {
    if (!pendingDelete || !tripId || deleting) return;

    setDeleting(true);
    setDeleteError('');
    try {
      await deleteExpense(tripId, pendingDelete.id);
      setExpenses((previous) => previous.filter((entry) => entry.id !== pendingDelete.id));
      setPendingDelete(null);
    } catch (err: any) {
      console.error('Failed to delete expense:', err);
      setDeleteError(err?.message || 'Could not delete that expense. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <View style={styles.flex}>
      <ScreenHeader
        title="All expenses"
        subtitle={
          trip
            ? `${shortName(trip.name)} · ${visible.length} ${visible.length === 1 ? 'entry' : 'entries'} · ${formatMoney(total, currency)}`
            : undefined
        }
        onBack={goBack}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.container}>
          {loading ? (
            <ListSkeleton rows={5} rowHeight={72} />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : expenses.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="No expenses yet"
              message={
                isClosed
                  ? 'This trip is closed, so no new expenses can be added.'
                  : notStarted
                    ? `Expenses open when this trip starts on ${formatDay(trip?.startDate ?? '')}.`
                    : 'Once someone adds an expense, it shows up here in full.'
              }
              actionLabel={canAddExpense ? 'Add expense' : undefined}
              onAction={canAddExpense ? () => setFormOpen(true) : undefined}
            />
          ) : (
            <>
              <TextfieldLeftIcon
                title=""
                placeholder="Search names, notes, people or amounts"
                value={search}
                onChangeText={setSearch}
                leftIcon={Search}
              />

              {/* Filters sit above the list, not inside the scroll area, so they
                  stay reachable however far down the history you are. */}
              {categoryFilters.length > 1 && (
                <FilterChips
                  options={categoryFilters}
                  value={category}
                  onChange={setCategory}
                  label="Filter by category"
                />
              )}
              {payerFilters.length > 1 && (
                <FilterChips
                  options={payerFilters}
                  value={payerId}
                  onChange={setPayerId}
                  allLabel="Anyone"
                  label="Filter by who paid"
                />
              )}

              <View style={styles.moreRow}>
                <Pressable
                  style={styles.moreToggle}
                  onPress={() => setMoreOpen((open) => !open)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: moreOpen }}
                >
                  <SlidersHorizontal size={14} color={BrandColors.info} />
                  <Text style={styles.moreText}>
                    {moreOpen ? 'Fewer filters' : 'More filters'}
                    {extraFilters ? ` (${extraFilters})` : ''}
                  </Text>
                </Pressable>
                {(filtering || sort !== 'newest') && (
                  <Pressable onPress={clearAll} hitSlop={8} accessibilityRole="button">
                    <Text style={styles.clearText}>Clear all</Text>
                  </Pressable>
                )}
              </View>

              {moreOpen && (
                <View style={styles.more}>
                  {sharerFilters.length > 1 && (
                    <FilterChips
                      options={sharerFilters}
                      value={sharedWith}
                      onChange={setSharedWith}
                      allLabel="Anyone"
                      label="Filter by who shares it"
                    />
                  )}
                  {dayFilters.length > 1 && (
                    <FilterChips
                      options={dayFilters}
                      value={day}
                      onChange={setDay}
                      allLabel="Any day"
                      label="Filter by day"
                    />
                  )}
                  <FilterChips
                    options={SORTS.slice(1)}
                    value={sort}
                    onChange={(value) => setSort((value as ExpenseSort) || 'newest')}
                    allValue="newest"
                    allLabel="Newest"
                    label="Sort"
                  />
                </View>
              )}

              {visible.length === 0 ? (
                <EmptyState
                  icon={Receipt}
                  title="Nothing matches"
                  message={
                    search.trim()
                      ? `No expense matches “${search.trim()}” with these filters.`
                      : 'No expense fits these filters. Try a different category or person.'
                  }
                  actionLabel="Clear all"
                  onAction={clearAll}
                />
              ) : (
                <>
                  <ExpenseCards
                    expenses={visible}
                    members={members}
                    currency={currency}
                    currentUserId={currentUserId}
                    canChange={() => canEditExpense}
                    // Grouping by day only reads right when the list is in date order.
                    grouped={sort === 'newest' || sort === 'oldest'}
                    onPress={(expense) => setDetailId(expense.id)}
                    onReact={async (expenseId, next) => {
                      const before = expenses.find((entry) => entry.id === expenseId)?.reactions;
                      setExpenses((previous) =>
                        previous.map((entry) =>
                          entry.id === expenseId ? { ...entry, reactions: next } : entry,
                        ),
                      );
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
                    }}
                  />
                  <Text style={styles.footNote}>
                    {filtering
                      ? `${visible.length} of ${expenses.length} entries shown · ${formatMoney(total, currency)}.`
                      : "Anyone in this trip can edit or delete an expense. Every change is kept in the expense's edit log."}
                  </Text>
                </>
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* Adding here saves straight into this trip, so the page can be used on
          its own without hopping back to the trip screen. */}
      {!loading && !error && canAddExpense && (
        <Pressable
          style={styles.fab}
          onPress={() => setFormOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Add an expense"
        >
          <Plus size={24} color={BrandColors.onBrand} />
        </Pressable>
      )}

      {!!trip && (
        <ExpenseForm
          visible={formOpen}
          onClose={() => {
            setFormOpen(false);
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
            setFormOpen(false);
          }}
        />
      )}

      <ExpenseDetailSheet
        expense={expenses.find((entry) => entry.id === detailId) ?? null}
        onClose={() => setDetailId(null)}
        members={members}
        currency={currency}
        currentUserId={currentUserId}
        onEdit={
          canEditExpense
            ? (expense) => {
                setEditingExpense(expense);
                setFormOpen(true);
              }
            : undefined
        }
        onDelete={
          canEditExpense
            ? (id, title) => {
                setDeleteError('');
                setPendingDelete({ id, title });
              }
            : undefined
        }
      />

      <ConfirmSheet
        visible={!!pendingDelete}
        icon="delete"
        title={pendingDelete ? `Delete "${pendingDelete.title}"?` : 'Delete?'}
        message="This expense will be removed for everyone in the trip."
        confirmLabel="Delete"
        cancelLabel="Keep it"
        busy={deleting}
        onConfirm={runDelete}
        onCancel={() => {
          if (!deleting) {
            setDeleteError('');
            setPendingDelete(null);
          }
        }}
      >
        {!!deleteError && <Text style={styles.errorText}>{deleteError}</Text>}
      </ConfirmSheet>
    </View>
  );
}

const SORTS: FilterOption[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'highest', label: 'Highest' },
  { value: 'lowest', label: 'Lowest' },
];

const styles = themedStyles(() => ({
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  moreToggle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  moreText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 13,
    color: BrandColors.info,
  },
  clearText: { fontFamily: 'PlusJakartaSans-Medium', fontSize: 13, color: BrandColors.secondary },
  more: { gap: Spacing.two },
  flex: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  header: {
    paddingTop: 40,
    paddingHorizontal: 25,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  backWrapper: {
    position: 'absolute',
    left: 15,
    top: 34,
    zIndex: 1,
  },
  headerTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 20,
    color: BrandColors.primary,
  },
  headerSub: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  scrollContent: {
    paddingBottom: 140,
  },
  container: {
    paddingTop: Spacing.four,
    paddingHorizontal: 25,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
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
  footNote: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    lineHeight: 16,
    color: BrandColors.secondary,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: 22,
    bottom: 30,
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
}));
