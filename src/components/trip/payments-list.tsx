import ExpenseDetailSheet from '@/components/trip/expense-detail-sheet';
import Avatar from '@/components/ui/avatar';
import BottomSheet from '@/components/ui/bottom-sheet';
import PhotoViewerSheet from '@/components/ui/photo-viewer-sheet';
import DayDivider from '@/components/ui/day-divider';
import { CoversList } from '@/components/trip/settle/covers-list';
import { Card } from '@/components/ui/card';
import { BrandColors, Spacing } from '@/constants/theme';
import { Expense, Settlement } from '@/types/expenses';
import { TripMember } from '@/types/trips';
import { countsTowardBalance, isDeclined } from '@/utils/balance';
import { coverageFor } from '@/utils/coverage';
import { groupByDay } from '@/utils/listGrouping';
import { dayHeading, formatDay, formatMoney } from '@/utils/money';
import SmartImage from '@/components/ui/smart-image';
import { usePendingPhotosForItem } from '@/services/offline/photoQueue';
import { ArrowRight, History, Pencil } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

interface PaymentsListProps {
  settlements: Settlement[];
  members: TripMember[];
  currency: string;
  currentUserId: string;
  onEditSettlement?: (settlement: Settlement) => void;
  onRespond?: (settlement: Settlement, accept: boolean) => void | boolean | Promise<void | boolean>;
  /** Splits the list into day sections; used on the page holding every payment. */
  grouped?: boolean;
  /**
   * The trip's expenses and every payment, even when only some are listed.
   * With them, a payment's details show which expenses it paid for.
   */
  expenses?: Expense[];
  allSettlements?: Settlement[];
  /** Optional handlers forwarded to the stacked ExpenseDetailSheet when inspecting covered expenses. */
  onEditExpense?: (expense: Expense) => void;
  onDeleteExpense?: (id: string, title: string) => void;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const timeOf = (iso?: string): string => {
  const date = iso ? new Date(iso) : null;
  return date && !isNaN(date.getTime())
    ? date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : '';
};

function PendingResponseBox({
  settlement,
  currentUserId,
  first,
  onRespond,
}: {
  settlement: Settlement;
  currentUserId: string;
  first: (id: string) => string;
  onRespond?: (settlement: Settlement, accept: boolean) => void | boolean | Promise<void | boolean>;
}) {
  const [opacity] = useState(() => new Animated.Value(1));
  const [height] = useState(() => new Animated.Value(1));
  const [collapsing, setCollapsing] = useState(false);
  const measuredHeight = useRef<number | null>(null);
  const answering = useRef(false);
  const mounted = useRef(true);

  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const rollback = () => {
    if (!mounted.current) return;
    answering.current = false;
    setCollapsing(false);
    opacity.setValue(1);
    if (measuredHeight.current !== null) height.setValue(measuredHeight.current);
  };

  const answer = (accept: boolean) => {
    if (answering.current || !onRespond) return;
    answering.current = true;
    const h = measuredHeight.current;
    if (h !== null) {
      height.setValue(h);
      setCollapsing(true);
    }
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 170,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
      ...(h !== null
        ? [
            Animated.timing(height, {
              toValue: 0,
              duration: 200,
              delay: 40,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: false,
            }),
          ]
        : []),
    ]).start(async () => {
      try {
        const result = await onRespond(settlement, accept);
        if (result === false) rollback();
      } catch {
        rollback();
      }
    });
  };

  return (
    <Animated.View
      onLayout={(e) => {
        if (!collapsing) measuredHeight.current = e.nativeEvent.layout.height;
      }}
      style={[
        styles.pendingBox,
        { opacity },
        collapsing && { height, overflow: 'hidden' as const, paddingVertical: 0 },
      ]}
    >
      <Text style={styles.pendingText}>
        {settlement.to === currentUserId
          ? first(settlement.from) +
            ' says they paid you. Did you receive it? Confirming takes it off the balance.'
          : 'Waiting for ' +
            first(settlement.to) +
            ' to confirm. It comes off the balance once they do.'}
      </Text>
      {settlement.to === currentUserId && !!onRespond && (
        <View style={styles.pendingButtons}>
          <Pressable style={styles.confirmBtn} onPress={() => answer(true)}>
            <Text style={styles.confirmText}>Confirm</Text>
          </Pressable>
          <Pressable style={styles.declineBtn} onPress={() => answer(false)}>
            <Text style={styles.declineText}>Decline</Text>
          </Pressable>
        </View>
      )}
    </Animated.View>
  );
}

/** Payment rows, plus the details sheet and photo viewer they open. */
export default function PaymentsList({
  settlements,
  members,
  currency,
  currentUserId,
  onEditSettlement,
  onRespond,
  grouped = false,
  expenses,
  allSettlements,
  onEditExpense,
  onDeleteExpense,
}: PaymentsListProps) {
  const router = useRouter();
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailExpenseId, setDetailExpenseId] = useState<string | null>(null);
  const [viewerUri, setViewerUri] = useState<string | null>(null);
  const handoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (handoffTimer.current) clearTimeout(handoffTimer.current);
    },
    [],
  );

  const detail = settlements.find((item) => item.id === detailId);
  const detailExpense =
    detail && detailExpenseId && expenses
      ? (expenses.find((entry) => entry.id === detailExpenseId) ?? null)
      : null;
  const closeDetail = () => {
    setViewerUri(null);
    setDetailExpenseId(null);
    setDetailId(null);
  };
  const pendingProofs = usePendingPhotosForItem('settlements', detail?.id);
  const allProofs = detail
    ? [
        ...(detail.proofUrls ?? []).map((uri) => ({ uri, queued: false })),
        ...pendingProofs.map((uri) => ({ uri, queued: true })),
      ]
    : [];

  const nameOf = (id: string) =>
    members.find((member) => member.id === id)?.fullname ?? 'Someone who left';
  const photoOf = (id: string) => members.find((member) => member.id === id)?.photoURL;
  const first = (id: string) => nameOf(id).split(' ')[0];

  // A declined payment paid for nothing, so it gets no list.
  const covers =
    detail && expenses && !isDeclined(detail)
      ? (coverageFor(detail.from, expenses, allSettlements ?? settlements).byPayment[detail.id] ??
        [])
      : null;

  const renderPayment = (settlement: Settlement) => (
    <View key={settlement.id} style={styles.settlementBlock}>
      <Pressable onPress={() => setDetailId(settlement.id)} accessibilityRole="button">
        <Card style={[styles.settlementRow, isDeclined(settlement) && styles.declinedCard]}>
          <Avatar name={nameOf(settlement.from)} size={34} photoURL={photoOf(settlement.from)} />
          <View style={styles.settlementInfo}>
            <Text style={styles.settlementText} numberOfLines={1}>
              {first(settlement.from)} paid {first(settlement.to)}
            </Text>
            <Text style={styles.settlementMeta}>
              {formatDay(settlement.settledOn)} ·{' '}
              {settlement.kind === 'full' ? 'full settlement' : 'part payment'}
              {settlement.isCash === true
                ? ' · cash'
                : settlement.method
                  ? ' · ' + settlement.method
                  : ''}
            </Text>
          </View>
          <Text style={styles.settlementAmount}>{formatMoney(settlement.amount, currency)}</Text>
        </Card>
      </Pressable>
      {settlement.status === 'pending' && (
        <PendingResponseBox
          settlement={settlement}
          currentUserId={currentUserId}
          first={first}
          onRespond={onRespond}
        />
      )}
    </View>
  );

  return (
    <>
      {grouped ? (
        <View style={styles.groupedList}>
          {groupByDay(settlements, (settlement) => settlement.settledOn).map((group) => {
            // Only confirmed money counts towards a day's total: a payment still
            // waiting for the other side to agree is not really a payment yet.
            const dayTotal = group.items
              .filter(countsTowardBalance)
              .reduce((sum, item) => sum + (item.amount || 0), 0);

            return (
              <View key={group.day} style={styles.day}>
                <DayDivider
                  label={dayHeading(group.day)}
                  count={group.items.length}
                  total={formatMoney(dayTotal, currency)}
                />
                <View style={styles.list}>{group.items.map(renderPayment)}</View>
              </View>
            );
          })}
        </View>
      ) : (
        <View style={styles.list}>{settlements.map(renderPayment)}</View>
      )}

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
              members={members}
              currency={currency}
              currentUserId={currentUserId}
              onEdit={
                onEditExpense
                  ? (target) => {
                      closeDetail();
                      onEditExpense(target);
                    }
                  : undefined
              }
              onDelete={
                onDeleteExpense
                  ? (id, title) => {
                      closeDetail();
                      onDeleteExpense(id, title);
                    }
                  : undefined
              }
            />
            <PhotoViewerSheet
              uri={viewerUri}
              uris={allProofs.map((entry) => entry.uri)}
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
            <View style={styles.detailHero}>
              <Text style={styles.detailAmount}>{formatMoney(detail.amount, currency)}</Text>
              <View
                style={[
                  styles.statusPill,
                  detail.status === 'pending' && { backgroundColor: BrandColors.warningBg },
                  isDeclined(detail) && { backgroundColor: BrandColors.errorBg },
                ]}
              >
                <Text
                  style={[
                    styles.statusText,
                    detail.status === 'pending' && { color: BrandColors.warning },
                    isDeclined(detail) && { color: BrandColors.error },
                  ]}
                >
                  {detail.status === 'pending'
                    ? 'Waiting for confirmation'
                    : isDeclined(detail)
                      ? 'Declined'
                      : 'Confirmed'}
                </Text>
              </View>
            </View>

            <View style={styles.detailPeople}>
              <View style={styles.person}>
                <Avatar name={nameOf(detail.from)} size={44} photoURL={photoOf(detail.from)} />
                <Text style={styles.personName} numberOfLines={1}>
                  {first(detail.from)}
                </Text>
                <Text style={styles.personRole}>Paid</Text>
              </View>
              <ArrowRight size={20} color={BrandColors.secondary} />
              <View style={styles.person}>
                <Avatar name={nameOf(detail.to)} size={44} photoURL={photoOf(detail.to)} />
                <Text style={styles.personName} numberOfLines={1}>
                  {first(detail.to)}
                </Text>
                <Text style={styles.personRole}>Received</Text>
              </View>
            </View>

            <Card style={styles.detailCard}>
              <DetailRow label="Date" value={formatDay(detail.settledOn)} />
              {!!timeOf(detail.createdAt) && (
                <DetailRow label="Time" value={timeOf(detail.createdAt)} />
              )}
              <DetailRow
                label="Type"
                value={detail.kind === 'full' ? 'Full settlement' : 'Part payment'}
              />
              <DetailRow
                label="Paid with"
                value={detail.isCash === true ? 'Cash' : detail.method || '—'}
              />
              {!!detail.note && <DetailRow label="Note" value={detail.note} />}
            </Card>

            {covers && (
              <CoversList
                title="Expenses this paid for"
                owner={detail.from === currentUserId ? 'your' : `${first(detail.from)}’s`}
                items={covers}
                currency={currency}
                empty="No expense shares: this was paid on top of what was owed."
                onSelectExpenseId={expenses ? setDetailExpenseId : undefined}
              />
            )}

            {allProofs.length > 0 && <Text style={styles.detailLabel}>Proof of payment</Text>}
            {allProofs.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.proofScroll}
                contentContainerStyle={styles.proofRow}
              >
                {allProofs.map((entry) => (
                  <Pressable
                    key={entry.uri}
                    style={styles.proofWrap}
                    onPress={() => setViewerUri(entry.uri)}
                  >
                    <SmartImage uri={entry.uri} style={styles.detailImage} contentFit="cover" />
                    {entry.queued && (
                      <View style={styles.queuedPill}>
                        <Text style={styles.queuedPillText}>Queued</Text>
                      </View>
                    )}
                  </Pressable>
                ))}
              </ScrollView>
            )}
            {/* Either side of a payment can fix it: the person who handed the
                money over and the person who received it are both party to it,
                so neither has to wait for the other. */}
            {!!onEditSettlement &&
              (detail.createdBy === currentUserId ||
                detail.from === currentUserId ||
                detail.to === currentUserId) && (
                <Pressable
                  style={styles.editButton}
                  onPress={() => {
                    const target = detail;
                    setDetailId(null);
                    if (handoffTimer.current) clearTimeout(handoffTimer.current);
                    handoffTimer.current = setTimeout(() => {
                      handoffTimer.current = null;
                      onEditSettlement(target);
                    }, 220);
                  }}
                >
                  <Pencil size={14} color={BrandColors.primary} />
                  <Text style={styles.editText}>Edit payment</Text>
                </Pressable>
              )}
            {/* The whole log has its own page, so this stays a way in. */}
            {!!detail.history?.length && (
              <Pressable
                style={styles.logLink}
                onPress={() => {
                  const target = detail;
                  setDetailId(null);
                  router.push({
                    pathname: '/edit-log',
                    params: {
                      title: 'Payment',
                      subtitle: `${first(target.from)} → ${first(target.to)} · ${formatMoney(
                        target.amount,
                        currency,
                      )}`,
                      history: JSON.stringify(target.history),
                    },
                  } as any);
                }}
                accessibilityRole="link"
                accessibilityLabel="Open the edit log"
              >
                <History size={15} color={BrandColors.info} />
                <Text style={styles.logLinkText}>
                  Edit log ({detail.history.length}{' '}
                  {detail.history.length === 1 ? 'change' : 'changes'})
                </Text>
              </Pressable>
            )}
          </ScrollView>
        )}
      </BottomSheet>
    </>
  );
}

const styles = themedStyles(() => ({
  list: { gap: Spacing.two },
  groupedList: { gap: Spacing.three },
  day: { gap: Spacing.two },
  pendingBox: {
    gap: Spacing.two,
    backgroundColor: BrandColors.infoBg,
    borderRadius: 12,
    padding: Spacing.three,
  },
  pendingText: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.primary,
  },
  pendingButtons: { flexDirection: 'row', gap: Spacing.two },
  confirmBtn: {
    backgroundColor: BrandColors.base50,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  confirmText: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 12, color: BrandColors.onBrand },
  declineBtn: {
    borderWidth: 1,
    borderColor: BrandColors.error,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  declineText: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 12, color: BrandColors.error },
  settlementBlock: { gap: Spacing.one },
  declinedCard: { borderColor: BrandColors.error, borderWidth: 1 },
  detailHero: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two },
  statusPill: {
    backgroundColor: BrandColors.successBg,
    borderRadius: 20,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  statusText: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 12, color: BrandColors.success },
  detailPeople: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.five,
  },
  person: { alignItems: 'center', gap: Spacing.half, maxWidth: 110 },
  personName: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 14, color: BrandColors.primary },
  personRole: { fontFamily: 'PlusJakartaSans-Regular', fontSize: 11, color: BrandColors.secondary },
  detailCard: { gap: Spacing.two },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three },
  detailLabel: { fontFamily: 'PlusJakartaSans-Medium', fontSize: 13, color: BrandColors.secondary },
  detailValue: {
    flexShrink: 1,
    textAlign: 'right',
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    paddingVertical: Spacing.three,
  },
  logLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  logLinkText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 13,
    color: BrandColors.info,
  },
  editText: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 14, color: BrandColors.primary },
  detailBody: { gap: Spacing.two, paddingBottom: Spacing.four },
  detailAmount: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 28, color: BrandColors.primary },
  proofScroll: { flexGrow: 0, flexShrink: 0 },
  proofRow: { gap: Spacing.two },
  proofWrap: { position: 'relative' },
  detailImage: { width: 120, height: 120, borderRadius: 12 },
  queuedPill: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 6,
    backgroundColor: 'rgba(0,0,0,0.74)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    alignItems: 'center',
  },
  queuedPillText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 10,
    color: '#FFFFFF',
  },
  settlementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  settlementInfo: {
    flex: 1,
    gap: 1,
  },
  settlementText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.primary,
  },
  settlementMeta: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 10,
    color: BrandColors.secondary,
  },
  settlementAmount: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    color: BrandColors.success,
  },
}));
