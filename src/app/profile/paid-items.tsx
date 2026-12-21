import ExpenseDetailSheet from '@/components/trip/expense-detail-sheet';
import DayDivider from '@/components/ui/day-divider';
import EmptyState from '@/components/ui/empty-state';
import FilterChips, { FilterOption } from '@/components/ui/filter-chips';
import ListSkeleton from '@/components/ui/list-skeleton';
import RatesCredit from '@/components/ui/rates-credit';
import ScreenHeader from '@/components/ui/screen-header';
import { HelperText } from '@/components/ui/card';
import { TextfieldLeftIcon } from '@/components/ui/text-input-field';
import { categoryLook } from '@/constants/expense-categories';
import { themedStyles } from '@/constants/themed-styles';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useSafeBack } from '@/hooks/use-safe-back';
import { useCombinedTotal } from '@/services/currency/useCombinedTotal';
import { fetchExpenses } from '@/services/Firebase/expenseService';
import { fetchSettlements } from '@/services/Firebase/settlementService';
import { fetchUserTrips } from '@/services/Firebase/tripService';
import { useAuth } from '@/services/Firebase/useAuth';
import { Expense } from '@/types/expenses';
import { TripMember } from '@/types/trips';
import { categoryLabel, EXPENSE_CATEGORIES } from '@/utils/balance';
import { coverageFor } from '@/utils/coverage';
import { shortName } from '@/utils/format';
import { groupByDay } from '@/utils/listGrouping';
import { dayHeading, formatMoney } from '@/utils/money';
import {
  buildPaidItems,
  filterPaidItems,
  paidTotalsByCurrency,
  type PaidItemFilterKind,
  type PaidItemRow,
} from '@/utils/paidItems';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Search, ShoppingBag } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

interface LoadedData {
  rows: PaidItemRow<Expense>[];
  membersByTrip: Record<string, TripMember[]>;
  tripNames: Record<string, string>;
}

const MAX_ITEM_PREVIEW = 3;

/**
 * Every expense and receipt item you paid for — either directly at checkout
 * or by paying back your share of someone else's bill.
 */
export default function PaidItemsScreen() {
  const router = useRouter();
  const { tripId: paramTripId } = useLocalSearchParams<{ tripId?: string }>();
  const initialTripId = typeof paramTripId === 'string' && paramTripId ? paramTripId : null;
  const { currentUser } = useAuth();
  const uid = currentUser?.uid ?? '';
  const goBack = useSafeBack(initialTripId ? `/trips/${initialTripId}` : '/profile');

  const [data, setData] = useState<LoadedData | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [kind, setKind] = useState<PaidItemFilterKind>('all');
  const [tripFilter, setTripFilter] = useState<string | null>(initialTripId);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);

  const load = useCallback(async (): Promise<LoadedData> => {
    if (!uid) return { rows: [], membersByTrip: {}, tripNames: {} };
    const trips = await fetchUserTrips(uid);
    const membersByTrip: Record<string, TripMember[]> = {};
    const tripNames: Record<string, string> = {};

    const bundles = await Promise.all(
      trips.map(async (trip) => {
        membersByTrip[trip.id] = Object.values(trip.members ?? {});
        tripNames[trip.id] = trip.name;
        const [expenses, settlements] = await Promise.all([
          fetchExpenses(trip.id),
          fetchSettlements(trip.id),
        ]);
        return {
          tripId: trip.id,
          tripName: trip.name,
          currency: trip.currency || 'PHP',
          expenses,
          settlements,
        };
      }),
    );

    const rows = buildPaidItems(bundles, uid, coverageFor);
    return { rows, membersByTrip, tripNames };
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    load()
      .then((loaded) => {
        if (active) setData(loaded);
      })
      .catch((err) => {
        console.error('Failed to load paid items:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [uid, load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const next = await load();
      setFailed(false);
      setData(next);
    } catch (err) {
      console.error('Failed to refresh paid items:', err);
      setFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const allRows = useMemo(() => data?.rows ?? [], [data]);

  const tripScoped = useMemo(
    () => (tripFilter ? allRows.filter((row) => row.tripId === tripFilter) : allRows),
    [allRows, tripFilter],
  );

  const totalCount = tripScoped.length;
  const directCount = useMemo(
    () => tripScoped.filter((row) => row.kind === 'direct').length,
    [tripScoped],
  );
  const settledCount = useMemo(
    () => tripScoped.filter((row) => row.kind === 'settled').length,
    [tripScoped],
  );

  const tripOptions: FilterOption[] = useMemo(() => {
    const seen = new Map<string, string>();
    allRows.forEach((row) => seen.set(row.tripId, shortName(row.tripName)));
    if (tripFilter && !seen.has(tripFilter) && data?.tripNames[tripFilter]) {
      seen.set(tripFilter, shortName(data.tripNames[tripFilter]));
    }
    return Array.from(seen, ([value, label]) => ({ value, label }));
  }, [allRows, tripFilter, data]);

  const tabBaseRows = useMemo(
    () => (kind === 'all' ? tripScoped : tripScoped.filter((row) => row.kind === kind)),
    [tripScoped, kind],
  );

  const categoryOptions: FilterOption[] = useMemo(
    () =>
      EXPENSE_CATEGORIES.filter((entry) =>
        tabBaseRows.some((row) => (row.expense.category || 'other') === entry.value),
      ).map((entry) => {
        const look = categoryLook(entry.value);
        return { value: entry.value, label: entry.label, icon: look.icon, iconColor: look.tint };
      }),
    [tabBaseRows],
  );

  const visible = useMemo(
    () =>
      filterPaidItems(
        allRows,
        { kind, tripId: tripFilter, category: categoryFilter, query: search },
        categoryLabel,
      ),
    [allRows, kind, tripFilter, categoryFilter, search],
  );

  // Split totals by direct vs. settled so offset shares are never double-counted.
  const directTotals = useMemo(
    () => paidTotalsByCurrency(visible.filter((row) => row.kind === 'direct')),
    [visible],
  );
  const settledTotals = useMemo(
    () => paidTotalsByCurrency(visible.filter((row) => row.kind === 'settled')),
    [visible],
  );

  const allCurrencyPairs = useMemo(() => {
    const map = new Map<string, { direct: number; settled: number }>();
    for (const [currency, amount] of directTotals) {
      map.set(currency, { direct: amount, settled: map.get(currency)?.settled ?? 0 });
    }
    for (const [currency, amount] of settledTotals) {
      map.set(currency, { direct: map.get(currency)?.direct ?? 0, settled: amount });
    }
    return Array.from(map.entries());
  }, [directTotals, settledTotals]);

  const combinedDirect = useCombinedTotal(
    uid,
    directTotals.map(([currency, amount]) => ({ currency, amount })),
  );
  const combinedSettled = useCombinedTotal(
    uid,
    settledTotals.map(([currency, amount]) => ({ currency, amount })),
  );

  const activeSingleTotals = kind === 'direct' ? directTotals : settledTotals;
  const activeSingleCombined = kind === 'direct' ? combinedDirect : combinedSettled;

  const dayGroups = useMemo(() => groupByDay(visible, (row) => row.expense.spentOn), [visible]);
  const openRow = useMemo(
    () => allRows.find((row) => row.key === openKey) ?? null,
    [allRows, openKey],
  );

  const activeTripName = tripFilter ? data?.tripNames[tripFilter] : undefined;
  const hasFilters = !!categoryFilter || !!search.trim() || (!!tripFilter && !initialTripId);
  const showSearch = tabBaseRows.length > 0 || !!search.trim();

  const subtitle = activeTripName
    ? shortName(activeTripName)
    : data !== null
      ? `${visible.length} ${visible.length === 1 ? 'item' : 'items'}`
      : undefined;

  const chooseKind = (next: PaidItemFilterKind) => {
    setKind(next);
    setCategoryFilter(null);
  };

  const clearFilters = () => {
    setSearch('');
    setCategoryFilter(null);
    setTripFilter(null);
  };

  const segments: { key: PaidItemFilterKind; label: string }[] = [
    { key: 'all', label: `All (${totalCount})` },
    { key: 'direct', label: `Upfront (${directCount})` },
    { key: 'settled', label: `Paid back (${settledCount})` },
  ];

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Items you paid" subtitle={subtitle} onBack={goBack} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.container}>
          {data === null && !failed && <ListSkeleton rows={5} rowHeight={76} />}
          {failed && <HelperText tone="error">Could not load the items you paid for.</HelperText>}

          {data !== null && (
            <>
              <View style={styles.segments}>
                {segments.map((option) => (
                  <Pressable
                    key={option.key}
                    onPress={() => chooseKind(option.key)}
                    style={[styles.segment, kind === option.key && styles.segmentActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: kind === option.key }}
                  >
                    <Text
                      style={[styles.segmentText, kind === option.key && styles.segmentTextActive]}
                      numberOfLines={1}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <HelperText tone="muted">
                {kind === 'all'
                  ? 'Every expense and receipt item you paid upfront or settled back.'
                  : kind === 'direct'
                    ? 'Expenses and receipt items where you paid upfront.'
                    : 'Shares of other people’s bills that you have already settled or offset.'}
              </HelperText>

              {kind === 'all' && allCurrencyPairs.length > 0 && (
                <View style={styles.totalsCard}>
                  {allCurrencyPairs.map(([currency, pair]) => (
                    <View key={currency} style={styles.totalRow}>
                      <View style={styles.totalCell}>
                        <Text style={styles.totalsLabel}>Paid upfront</Text>
                        <Text style={styles.totalAmountPair}>
                          {formatMoney(pair.direct, currency)}
                        </Text>
                      </View>
                      <View style={styles.totalCell}>
                        <Text style={styles.totalsLabel}>Paid back</Text>
                        <Text style={[styles.totalAmountPair, styles.amountSettled]}>
                          {formatMoney(pair.settled, currency)}
                        </Text>
                      </View>
                    </View>
                  ))}
                  {(combinedDirect || combinedSettled) && (
                    <View style={[styles.totalRow, styles.combinedTop]}>
                      <View style={styles.totalCell}>
                        <Text style={styles.totalsLabel}>Upfront total (approx.)</Text>
                        <Text style={styles.combinedAmount}>
                          {combinedDirect
                            ? formatMoney(combinedDirect.total, combinedDirect.currency)
                            : '—'}
                        </Text>
                      </View>
                      <View style={styles.totalCell}>
                        <Text style={styles.totalsLabel}>Paid back total (approx.)</Text>
                        <Text style={styles.combinedAmount}>
                          {combinedSettled
                            ? formatMoney(combinedSettled.total, combinedSettled.currency)
                            : '—'}
                        </Text>
                      </View>
                    </View>
                  )}
                  {(combinedDirect || combinedSettled) && <RatesCredit align="right" />}
                </View>
              )}

              {kind !== 'all' && activeSingleTotals.length > 0 && (
                <View style={styles.totalsCard}>
                  <View style={styles.totalsHead}>
                    <Text style={styles.totalsLabel}>
                      {kind === 'direct' ? 'Total paid upfront' : 'Total shares paid back'}
                    </Text>
                    <Text style={styles.totalsCount}>
                      {visible.length} {visible.length === 1 ? 'item' : 'items'}
                    </Text>
                  </View>
                  <View style={styles.totalsGrid}>
                    {activeSingleTotals.map(([currency, amount]) => (
                      <Text key={currency} style={styles.totalAmount}>
                        {formatMoney(amount, currency)}
                      </Text>
                    ))}
                  </View>
                  {activeSingleCombined && (
                    <View style={styles.combinedRow}>
                      <Text style={styles.totalsLabel}>Combined (approx.)</Text>
                      <Text style={styles.combinedAmount}>
                        {formatMoney(activeSingleCombined.total, activeSingleCombined.currency)}
                      </Text>
                    </View>
                  )}
                  {activeSingleCombined && <RatesCredit align="right" />}
                </View>
              )}

              {showSearch && (
                <TextfieldLeftIcon
                  title=""
                  placeholder="Search expenses, items or trips"
                  value={search}
                  onChangeText={setSearch}
                  leftIcon={Search}
                />
              )}

              {tripOptions.length > 1 && (
                <FilterChips
                  options={tripOptions}
                  value={tripFilter}
                  onChange={(next) => {
                    setTripFilter(next);
                    setCategoryFilter(null);
                  }}
                  allLabel="All trips"
                  label="Filter by trip"
                />
              )}

              {categoryOptions.length > 1 && (
                <FilterChips
                  options={categoryOptions}
                  value={categoryFilter}
                  onChange={setCategoryFilter}
                  label="Filter by category"
                />
              )}

              {visible.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <EmptyState
                    icon={ShoppingBag}
                    title={
                      tabBaseRows.length === 0
                        ? kind === 'all'
                          ? 'No paid items yet'
                          : kind === 'direct'
                            ? 'No expenses paid upfront yet'
                            : 'No paid-back shares yet'
                        : 'Nothing matches'
                    }
                    message={
                      tabBaseRows.length === 0
                        ? kind === 'all'
                          ? 'Expenses you pay for directly and shares you pay back will all appear here.'
                          : kind === 'direct'
                            ? settledCount > 0
                              ? 'You haven’t paid any trip bills upfront yet. Check Paid back to see shares you settled.'
                              : 'Expenses and items you pay for on any trip will show up here.'
                            : directCount > 0
                              ? 'Once you pay back a balance (or offset someone else’s bill), those shares appear here.'
                              : 'Shares of other people’s expenses that you pay off will show up here.'
                        : 'No item fits your search or filters.'
                    }
                    actionLabel={
                      hasFilters
                        ? 'Clear filters'
                        : tabBaseRows.length === 0 && kind !== 'all' && totalCount > 0
                          ? `Show all (${totalCount})`
                          : undefined
                    }
                    onAction={
                      hasFilters
                        ? clearFilters
                        : tabBaseRows.length === 0 && kind !== 'all' && totalCount > 0
                          ? () => chooseKind('all')
                          : undefined
                    }
                  />
                </View>
              ) : (
                dayGroups.map((group) => (
                  <View key={group.day || 'unknown'} style={styles.dayGroup}>
                    <DayDivider label={dayHeading(group.day)} count={group.items.length} />
                    {group.items.map((row) => {
                      const look = categoryLook(row.expense.category);
                      const CategoryIcon = look.icon;
                      const previewItems = row.items.slice(0, MAX_ITEM_PREVIEW);
                      const extraItems = row.items.length - previewItems.length;

                      const metaParts: string[] = [];
                      if (!tripFilter) metaParts.push(shortName(row.tripName));
                      if (row.kind === 'direct') {
                        if (row.coPaid) {
                          metaParts.push(
                            `of ${formatMoney(row.expenseTotal, row.currency)} total`,
                          );
                        } else if (row.yourShare > 0 && row.yourShare < row.amountPaid - 0.004) {
                          metaParts.push(
                            `your share ${formatMoney(row.yourShare, row.currency)}`,
                          );
                        } else {
                          metaParts.push(categoryLabel(row.expense.category));
                        }
                      } else {
                        metaParts.push(
                          row.fullyCovered
                            ? 'paid in full'
                            : `of ${formatMoney(row.yourShare, row.currency)} share`,
                        );
                        if (row.viaOffset && row.settlementIds.length === 0) {
                          metaParts.push('offset by your bills');
                        }
                      }

                      return (
                        <Pressable
                          key={row.key}
                          style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                          onPress={() => setOpenKey(row.key)}
                          accessibilityRole="button"
                          accessibilityLabel={`${row.expense.title}, ${formatMoney(row.amountPaid, row.currency)}`}
                        >
                          <View style={[styles.iconBox, { backgroundColor: look.bg }]}>
                            <CategoryIcon size={18} color={look.tint} />
                          </View>

                          <View style={styles.cardBody}>
                            <Text style={styles.cardTitle} numberOfLines={1}>
                              {row.expense.title}
                            </Text>
                            <Text style={styles.cardMeta} numberOfLines={2}>
                              {metaParts.join(' · ')}
                            </Text>
                            {previewItems.length > 0 && (
                              <Text style={styles.itemsPreview} numberOfLines={2}>
                                {previewItems.map((item) => item.name).join(', ')}
                                {extraItems > 0 ? ` +${extraItems} more` : ''}
                              </Text>
                            )}
                          </View>

                          <View style={styles.amountCol}>
                            <Text
                              style={[
                                styles.amount,
                                row.kind === 'settled' && styles.amountSettled,
                              ]}
                            >
                              {formatMoney(row.amountPaid, row.currency)}
                            </Text>
                            {row.kind === 'settled' ? (
                              <View
                                style={[
                                  styles.badge,
                                  row.fullyCovered ? styles.badgeFull : styles.badgePart,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.badgeText,
                                    row.fullyCovered ? styles.badgeTextFull : styles.badgeTextPart,
                                  ]}
                                >
                                  {row.fullyCovered ? 'Paid back' : 'Partial'}
                                </Text>
                              </View>
                            ) : (
                              kind === 'all' && (
                                <View style={[styles.badge, styles.badgeDirect]}>
                                  <Text style={[styles.badgeText, styles.badgeTextDirect]}>
                                    Upfront
                                  </Text>
                                </View>
                              )
                            )}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                ))
              )}
            </>
          )}
        </View>
      </ScrollView>

      <ExpenseDetailSheet
        expense={openRow?.expense ?? null}
        onClose={() => setOpenKey(null)}
        members={openRow ? (data?.membersByTrip[openRow.tripId] ?? []) : []}
        currency={openRow?.currency ?? 'PHP'}
        currentUserId={uid}
        tripLink={
          openRow
            ? {
                label: `Open ${shortName(openRow.tripName)}`,
                onPress: () => router.push(`/trips/${openRow.tripId}` as any),
              }
            : undefined
        }
      />
    </View>
  );
}

const styles = themedStyles(() => ({
  flex: { flex: 1, backgroundColor: BrandColors.background },
  scrollContent: { flexGrow: 1, paddingBottom: 60, alignItems: 'center' },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingTop: Spacing.three,
    paddingHorizontal: 25,
    gap: Spacing.three,
  },
  segments: {
    flexDirection: 'row',
    gap: Spacing.one,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 20,
    padding: 3,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: Spacing.one,
    borderRadius: 17,
  },
  segmentActive: {
    backgroundColor: BrandColors.base50,
  },
  segmentText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  segmentTextActive: {
    fontFamily: 'PlusJakartaSans-Bold',
    color: BrandColors.onBrand,
  },
  totalsCard: {
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  totalRow: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  totalCell: {
    flex: 1,
    gap: Spacing.half,
  },
  totalAmountPair: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 18,
    color: BrandColors.primary,
  },
  combinedTop: {
    borderTopWidth: 1,
    borderTopColor: BrandColors.border,
    paddingTop: Spacing.three,
  },
  totalsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  totalsLabel: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  totalsCount: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  totalsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
  },
  totalAmount: {
    fontFamily: 'PlusJakartaSans-ExtraBold',
    fontSize: 22,
    color: BrandColors.primary,
  },
  combinedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: BrandColors.border,
    paddingTop: Spacing.two,
  },
  combinedAmount: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 15,
    color: BrandColors.primary,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: Spacing.four,
  },
  dayGroup: { gap: Spacing.two },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    padding: Spacing.three,
  },
  pressed: { opacity: 0.78 },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  cardMeta: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  itemsPreview: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 11,
    color: BrandColors.info,
    marginTop: 2,
  },
  amountCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  amount: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  amountSettled: {
    color: BrandColors.success,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeDirect: {
    backgroundColor: BrandColors.infoBg,
  },
  badgeFull: {
    backgroundColor: BrandColors.successBg,
  },
  badgePart: {
    backgroundColor: BrandColors.warningBg,
  },
  badgeText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 10,
  },
  badgeTextDirect: {
    color: BrandColors.info,
  },
  badgeTextFull: {
    color: BrandColors.success,
  },
  badgeTextPart: {
    color: BrandColors.warning,
  },
}));
