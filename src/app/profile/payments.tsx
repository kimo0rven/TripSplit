import ListSkeleton from '@/components/ui/list-skeleton';
import { useCombinedTotal } from '@/services/currency/useCombinedTotal';
import RatesCredit from '@/components/ui/rates-credit';
import BackButton from '@/components/Button/back-button';
import ExpenseDetailSheet from '@/components/trip/expense-detail-sheet';
import { CoversList } from '@/components/trip/settle/covers-list';
import { useSafeBack } from '@/hooks/use-safe-back';
import Avatar from '@/components/ui/avatar';
import BottomSheet from '@/components/ui/bottom-sheet';
import PhotoViewerSheet from '@/components/ui/photo-viewer-sheet';
import { Card, HelperText } from '@/components/ui/card';
import DayDivider from '@/components/ui/day-divider';
import EmptyState from '@/components/ui/empty-state';
import FilterChips, { FilterOption } from '@/components/ui/filter-chips';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { countsTowardBalance, isDeclined } from '@/utils/balance';
import { coverageFor, type CoveredShare } from '@/utils/coverage';
import { fetchExpenses } from '@/services/Firebase/expenseService';
import { fetchSettlements } from '@/services/Firebase/settlementService';
import { fetchUserTrips } from '@/services/Firebase/tripService';
import { useAuth } from '@/services/Firebase/useAuth';
import { Expense, Settlement } from '@/types/expenses';
import { TripMember } from '@/types/trips';
import { groupByDay } from '@/utils/listGrouping';
import { dayHeading, formatDay, formatMoney } from '@/utils/money';
import { shortName } from '@/utils/format';
import SmartImage from '@/components/ui/smart-image';
import { useRouter } from 'expo-router';
import { ArrowRight, ChevronRight, Receipt, ShoppingBag } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { themedStyles } from '@/constants/themed-styles';

type Filter = 'all' | 'made' | 'received';

interface Row {
  settlement: Settlement;
  tripId: string;
  tripName: string;
  currency: string;
  otherName: string;
  otherPhoto?: string;
  fromName: string;
  fromPhoto?: string;
  toName: string;
  toPhoto?: string;
  members: TripMember[];
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'made', label: 'Made' },
  { key: 'received', label: 'Received' },
];

/** Every payment you made or received, across all trips. */
export default function PaymentsScreen() {
  const router = useRouter();
  const { currentUser } = useAuth();
  const uid = currentUser?.uid;
  const goBack = useSafeBack('/profile');

  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [tripFilter, setTripFilter] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [detailCovers, setDetailCovers] = useState<{
    key: string;
    items: CoveredShare[];
    expenses: Expense[];
  } | null>(null);
  const [detailExpenseId, setDetailExpenseId] = useState<string | null>(null);
  const [viewerUri, setViewerUri] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  /**
   * Every payment this person is on, newest first.
   *
   * Pulled out of the effect so the same read answers both the first load and
   * a pull to refresh: one code path, so the two can never drift apart.
   */
  const load = useCallback(async (): Promise<Row[]> => {
    if (!uid) return [];
    const trips = await fetchUserTrips(uid);
    const lists = await Promise.all(
      trips.map(async (trip) => {
        const settlements = await fetchSettlements(trip.id);
        return settlements
          .filter((item) => item.from === uid || item.to === uid)
          .map((settlement): Row => {
            const otherId = settlement.from === uid ? settlement.to : settlement.from;
            const other = trip.members?.[otherId];
            return {
              settlement,
              tripId: trip.id,
              tripName: trip.name,
              currency: trip.currency,
              otherName: other?.fullname ?? 'Someone who left',
              otherPhoto: other?.photoURL,
              fromName: trip.members?.[settlement.from]?.fullname ?? 'Someone who left',
              fromPhoto: trip.members?.[settlement.from]?.photoURL,
              toName: trip.members?.[settlement.to]?.fullname ?? 'Someone who left',
              toPhoto: trip.members?.[settlement.to]?.photoURL,
              members: Object.values(trip.members ?? {}),
            };
          });
      }),
    );
    const all = lists.flat().sort((a, b) => {
      const dayA = a.settlement.settledOn ?? '';
      const dayB = b.settlement.settledOn ?? '';
      // Undated last, so they cannot sit above this week's payments.
      if (dayA !== dayB) {
        if (!dayA) return 1;
        if (!dayB) return -1;
        return dayA < dayB ? 1 : -1;
      }
      const left = a.settlement.createdAt ?? '';
      const right = b.settlement.createdAt ?? '';
      return left < right ? 1 : -1;
    });
    return all;
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    load()
      .then((all) => {
        if (active) setRows(all);
      })
      .catch((err) => {
        console.error('Failed to load payments:', err);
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
      setRows(next);
    } catch (err) {
      console.error('Failed to load payments:', err);
      setFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const shown = useMemo(
    () =>
      (rows ?? []).filter(({ settlement, tripId }) => {
        if (tripFilter && tripId !== tripFilter) return false;
        return filter === 'made'
          ? settlement.from === uid
          : filter === 'received'
            ? settlement.to === uid
            : true;
      }),
    [rows, filter, tripFilter, uid],
  );

  /** Each trip you have a payment on, so one can be picked out of the pile. */
  const tripOptions: FilterOption[] = useMemo(() => {
    const seen = new Map<string, string>();
    (rows ?? []).forEach((row) => seen.set(row.tripId, row.tripName));
    return Array.from(seen, ([value, label]) => ({ value, label }));
  }, [rows]);

  // One section per day, because a long run of payments reads as a wall of
  // cards otherwise. No day total here: this list mixes currencies from
  // different trips, so a single figure would not mean anything.
  const dayGroups = useMemo(() => groupByDay(shown, (row) => row.settlement.settledOn), [shown]);

  // Every payment counts towards the totals except a declined one, matching the balances.
  const detail = (rows ?? []).find((row) => `${row.tripId}-${row.settlement.id}` === openKey);

  useEffect(() => {
    if (!detail || !openKey || isDeclined(detail.settlement)) return;
    let active = true;
    const key = openKey;
    const target = detail;
    Promise.all([fetchExpenses(target.tripId), fetchSettlements(target.tripId)])
      .then(([tripExpenses, tripSettlements]) => {
        if (!active) return;
        const items =
          coverageFor(target.settlement.from, tripExpenses, tripSettlements).byPayment[
            target.settlement.id
          ] ?? [];
        setDetailCovers({ key, items, expenses: tripExpenses });
      })
      .catch(() => {
        if (active) setDetailCovers(null);
      });
    return () => {
      active = false;
    };
  }, [detail, openKey]);

  const activeCovers =
    detail && openKey && !isDeclined(detail.settlement) && detailCovers?.key === openKey
      ? detailCovers.items
      : null;
  const activeExpenses =
    detail && openKey && detailCovers?.key === openKey ? detailCovers.expenses : [];
  const detailExpense =
    detail && detailExpenseId
      ? (activeExpenses.find((entry) => entry.id === detailExpenseId) ?? null)
      : null;
  const closeDetail = () => {
    setViewerUri(null);
    setDetailExpenseId(null);
    setOpenKey(null);
  };
  const timeOf = (iso?: string) => {
    const date = iso ? new Date(iso) : null;
    return date && !isNaN(date.getTime())
      ? date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
      : '';
  };

  const totals = useMemo(() => {
    const byCurrency: Record<string, { made: number; received: number }> = {};
    (rows ?? []).forEach(({ settlement, currency }) => {
      if (!countsTowardBalance(settlement)) return;
      const line = (byCurrency[currency] ??= { made: 0, received: 0 });
      if (settlement.from === uid) line.made += settlement.amount;
      else line.received += settlement.amount;
    });
    return Object.entries(byCurrency);
  }, [rows, uid]);

  const madeTotal = useCombinedTotal(
    uid ?? '',
    totals.map(([currency, line]) => ({ currency, amount: line.made })),
  );
  const receivedTotal = useCombinedTotal(
    uid ?? '',
    totals.map(([currency, line]) => ({ currency, amount: line.received })),
  );

  return (
    <SafeAreaView style={styles.flex} edges={['top']}>
      <View style={styles.header}>
        <BackButton onPress={goBack} />
        <Text style={styles.headerTitle}>Payments</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.container}>
          {rows === null && !failed && <ListSkeleton rows={5} rowHeight={72} />}
          {failed && <HelperText tone="error">Could not load your payments.</HelperText>}

          {rows !== null && totals.length > 0 && (
            <View style={styles.totals}>
              {totals.map(([currency, line]) => (
                <View key={currency} style={styles.totalRow}>
                  <View style={styles.totalCell}>
                    <Text style={styles.label}>You paid</Text>
                    <Text style={styles.total}>{formatMoney(line.made, currency)}</Text>
                  </View>
                  <View style={styles.totalCell}>
                    <Text style={styles.label}>You received</Text>
                    <Text style={styles.total}>{formatMoney(line.received, currency)}</Text>
                  </View>
                </View>
              ))}
              {madeTotal && receivedTotal && (
                <View style={[styles.totalRow, styles.combined]}>
                  <View style={styles.totalCell}>
                    <Text style={styles.label}>Paid in total (approx.)</Text>
                    <Text style={styles.total}>
                      {formatMoney(madeTotal.total, madeTotal.currency)}
                    </Text>
                  </View>
                  <View style={styles.totalCell}>
                    <Text style={styles.label}>Received in total (approx.)</Text>
                    <Text style={styles.total}>
                      {formatMoney(receivedTotal.total, receivedTotal.currency)}
                    </Text>
                  </View>
                </View>
              )}
              {madeTotal && receivedTotal && <RatesCredit align="right" />}
            </View>
          )}

          {rows !== null && (
            <Pressable
              style={({ pressed }) => [styles.paidBanner, pressed && styles.pressed]}
              onPress={() => router.push('/profile/paid-items' as any)}
              accessibilityRole="link"
            >
              <View style={styles.paidBannerIcon}>
                <ShoppingBag size={16} color={BrandColors.info} />
              </View>
              <View style={styles.paidBannerText}>
                <Text style={styles.paidBannerTitle}>View all paid items</Text>
                <Text style={styles.paidBannerHint}>
                  Every expense & receipt item you paid upfront or settled back
                </Text>
              </View>
              <ChevronRight size={16} color={BrandColors.secondary} />
            </Pressable>
          )}

          {rows !== null && (
            <View style={styles.filters}>
              {FILTERS.map((item) => (
                <Pressable
                  key={item.key}
                  onPress={() => setFilter(item.key)}
                  style={[styles.chip, filter === item.key && styles.chipActive]}
                >
                  <Text style={[styles.chipText, filter === item.key && styles.chipTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          {/* This page mixes every trip together, so a trip filter is the
              quickest way to pull one trip's payments out of the pile. */}
          {rows !== null && tripOptions.length > 1 && (
            <FilterChips
              options={tripOptions}
              value={tripFilter}
              onChange={setTripFilter}
              allLabel="All trips"
              label="Filter by trip"
            />
          )}

          {rows !== null && shown.length === 0 && (
            <View style={styles.emptyWrap}>
              <EmptyState
                icon={Receipt}
                title={(rows ?? []).length === 0 ? 'No payments yet' : 'Nothing matches'}
                message={
                  (rows ?? []).length === 0
                    ? 'Payments you make or receive on any trip show up here.'
                    : 'No payment fits these filters. Try a different trip or filter.'
                }
                actionLabel={(rows ?? []).length === 0 ? undefined : 'Clear filters'}
                onAction={
                  (rows ?? []).length === 0
                    ? undefined
                    : () => {
                        setFilter('all');
                        setTripFilter(null);
                      }
                }
              />
            </View>
          )}

          {dayGroups.map((group) => (
            <View key={group.day || 'unknown'} style={styles.dayGroup}>
              <DayDivider label={dayHeading(group.day)} count={group.items.length} />
              {group.items.map(
                ({ settlement, tripId, tripName, currency, otherName, otherPhoto }) => {
                  const made = settlement.from === uid;
                  const declined = isDeclined(settlement);
                  return (
                    <Pressable
                      key={`${tripId}-${settlement.id}`}
                      style={[styles.card, declined && styles.declined]}
                      onPress={() => setOpenKey(`${tripId}-${settlement.id}`)}
                    >
                      <Avatar name={otherName} size={40} photoURL={otherPhoto} />
                      <View style={styles.info}>
                        <Text style={styles.title} numberOfLines={1}>
                          {made ? 'You paid ' : ''}
                          {otherName.split(' ')[0]}
                          {made ? '' : ' paid you'}
                        </Text>
                        <Text style={styles.meta} numberOfLines={1}>
                          {shortName(tripName)}
                          {settlement.isCash === true
                            ? ' · cash'
                            : settlement.method
                              ? ' · ' + settlement.method
                              : ''}
                          {settlement.status === 'pending' ? ' · pending' : ''}
                          {declined ? ' · declined' : ''}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.amount,
                          { color: made ? BrandColors.error : BrandColors.success },
                        ]}
                      >
                        {made ? '-' : '+'}
                        {formatMoney(settlement.amount, currency)}
                      </Text>
                    </Pressable>
                  );
                },
              )}
            </View>
          ))}
        </View>
      </ScrollView>

      <BottomSheet
        visible={!!detail}
        title="Payment details"
        onClose={closeDetail}
        overlay={
          <>
            <ExpenseDetailSheet
              nested
              expense={detailExpense}
              onClose={() => setDetailExpenseId(null)}
              members={detail?.members ?? []}
              currency={detail?.currency ?? 'PHP'}
              currentUserId={uid ?? ''}
            />
            <PhotoViewerSheet
              uri={viewerUri}
              uris={detail?.settlement.proofUrls}
              onSelect={setViewerUri}
              title="Proof of payment"
              onClose={() => setViewerUri(null)}
            />
          </>
        }
        onOverlayRequestClose={
          viewerUri
            ? () => setViewerUri(null)
            : detailExpense
              ? () => setDetailExpenseId(null)
              : undefined
        }
      >
        {detail && (
          <ScrollView
            contentContainerStyle={styles.detailBody}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.hero}>
              <Text style={styles.heroAmount}>
                {formatMoney(detail.settlement.amount, detail.currency)}
              </Text>
              <View
                style={[
                  styles.pill,
                  detail.settlement.status === 'pending' && {
                    backgroundColor: BrandColors.warningBg,
                  },
                  isDeclined(detail.settlement) && {
                    backgroundColor: BrandColors.errorBg,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.pillText,
                    detail.settlement.status === 'pending' && { color: BrandColors.warning },
                    isDeclined(detail.settlement) && { color: BrandColors.error },
                  ]}
                >
                  {detail.settlement.status === 'pending'
                    ? 'Waiting for confirmation'
                    : isDeclined(detail.settlement)
                      ? 'Declined'
                      : 'Confirmed'}
                </Text>
              </View>
            </View>

            <View style={styles.people}>
              <View style={styles.person}>
                <Avatar name={detail.fromName} size={44} photoURL={detail.fromPhoto} />
                <Text style={styles.personName} numberOfLines={1}>
                  {detail.fromName.split(' ')[0]}
                </Text>
                <Text style={styles.label}>Paid</Text>
              </View>
              <ArrowRight size={20} color={BrandColors.secondary} />
              <View style={styles.person}>
                <Avatar name={detail.toName} size={44} photoURL={detail.toPhoto} />
                <Text style={styles.personName} numberOfLines={1}>
                  {detail.toName.split(' ')[0]}
                </Text>
                <Text style={styles.label}>Received</Text>
              </View>
            </View>

            <Card style={styles.detailCard}>
              <Line label="Trip" value={shortName(detail.tripName)} />
              <Line label="Date" value={formatDay(detail.settlement.settledOn)} />
              {!!timeOf(detail.settlement.createdAt) && (
                <Line label="Time" value={timeOf(detail.settlement.createdAt)} />
              )}
              <Line
                label="Type"
                value={detail.settlement.kind === 'full' ? 'Full settlement' : 'Part payment'}
              />
              <Line
                label="Paid with"
                value={detail.settlement.isCash === true ? 'Cash' : detail.settlement.method || '—'}
              />
              {!!detail.settlement.note && <Line label="Note" value={detail.settlement.note} />}
            </Card>

            {activeCovers && (
              <CoversList
                title="Expenses this paid for"
                owner={
                  detail.settlement.from === uid ? 'your' : `${detail.fromName.split(' ')[0]}’s`
                }
                items={activeCovers}
                currency={detail.currency}
                empty="No expense shares: this was paid on top of what was owed."
                onSelectExpenseId={activeExpenses.length > 0 ? setDetailExpenseId : undefined}
              />
            )}

            {!!detail.settlement.proofUrls?.length && (
              <>
                <Text style={styles.label}>Proof of payment</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.proofScroll}
                  contentContainerStyle={styles.proofRow}
                >
                  {detail.settlement.proofUrls.map((uri) => (
                    <Pressable key={uri} onPress={() => setViewerUri(uri)}>
                      <SmartImage uri={uri} style={styles.proofImage} contentFit="cover" />
                    </Pressable>
                  ))}
                </ScrollView>
              </>
            )}

            <Pressable
              style={styles.openTrip}
              onPress={() => {
                const id = detail.tripId;
                closeDetail();
                router.push(`/trips/${id}` as any);
              }}
            >
              <Text style={styles.openTripText}>Open {shortName(detail.tripName)}</Text>
            </Pressable>
          </ScrollView>
        )}
      </BottomSheet>
    </SafeAreaView>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

const styles = themedStyles(() => ({
  flex: { flex: 1, backgroundColor: BrandColors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  headerTitle: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 22, color: BrandColors.primary },
  scrollContent: { flexGrow: 1, paddingBottom: 60, alignItems: 'center' },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingTop: Spacing.three,
    paddingHorizontal: 25,
    gap: Spacing.three,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  totals: {
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  combined: { borderTopWidth: 1, borderTopColor: BrandColors.border, paddingTop: Spacing.three },
  totalRow: { flexDirection: 'row', gap: Spacing.three },
  totalCell: { flex: 1, gap: Spacing.half },
  label: { fontFamily: 'PlusJakartaSans-Regular', fontSize: 12, color: BrandColors.secondary },
  total: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 18, color: BrandColors.primary },
  filters: { flexDirection: 'row', gap: Spacing.two },
  paidBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    padding: Spacing.three,
  },
  paidBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: BrandColors.infoBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paidBannerText: { flex: 1, gap: 2 },
  paidBannerTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  paidBannerHint: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  pressed: { opacity: 0.78 },
  dayGroup: { gap: Spacing.two },
  chip: {
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 20,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  chipActive: { backgroundColor: BrandColors.primary, borderColor: BrandColors.primary },
  chipText: { fontFamily: 'PlusJakartaSans-Medium', fontSize: 13, color: BrandColors.primary },
  chipTextActive: { color: BrandColors.background },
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
  declined: { borderColor: BrandColors.error },
  info: { flex: 1, gap: Spacing.half },
  title: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 14, color: BrandColors.primary },
  meta: { fontFamily: 'PlusJakartaSans-Regular', fontSize: 11, color: BrandColors.secondary },
  detailBody: { gap: Spacing.three, paddingBottom: Spacing.four },
  hero: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two },
  heroAmount: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 28, color: BrandColors.primary },
  pill: {
    backgroundColor: BrandColors.successBg,
    borderRadius: 20,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  pillText: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 12, color: BrandColors.success },
  people: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.five,
  },
  person: { alignItems: 'center', gap: Spacing.half, maxWidth: 110 },
  personName: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 14, color: BrandColors.primary },
  detailCard: { gap: Spacing.two },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three },
  lineValue: {
    flexShrink: 1,
    textAlign: 'right',
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  proofScroll: { flexGrow: 0, flexShrink: 0 },
  proofRow: { gap: Spacing.two },
  proofImage: { width: 120, height: 120, borderRadius: 12 },
  openTrip: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    paddingVertical: Spacing.three,
  },
  openTripText: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 14, color: BrandColors.primary },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center' },
  viewerImage: { width: '100%', height: '85%' },
  amount: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 14 },
}));
