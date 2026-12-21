import ExpenseDetailSheet from '@/components/trip/expense-detail-sheet';
import Avatar from '@/components/ui/avatar';
import BottomSheet from '@/components/ui/bottom-sheet';
import { HelperText } from '@/components/ui/card';
import { categoryLook } from '@/constants/expense-categories';
import { themedStyles } from '@/constants/themed-styles';
import { BrandColors, isDarkTheme, Spacing } from '@/constants/theme';
import { Expense, Settlement } from '@/types/expenses';
import { TripMember } from '@/types/trips';
import { categoryLabel } from '@/utils/balance';
import {
  buildMemberBreakdown,
  filterMemberExpenses,
  MemberBreakdownFilter,
} from '@/utils/memberBreakdown';
import { formatDay, formatMoney } from '@/utils/money';
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Crown, Receipt } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

interface MemberBreakdownSheetProps {
  /** Member to inspect, or null when closed. */
  member: TripMember | null;
  onClose: () => void;
  members: TripMember[];
  expenses: Expense[];
  settlements: Settlement[];
  currency: string;
  currentUserId: string;
  /** Optional range hint when opened from Reports filtered to Today / Last 7 days. */
  rangeLabel?: string;
  /** Renders stacked inside a parent BottomSheet's `overlay` slot instead of a sibling Modal. */
  nested?: boolean;
  /** Optional handlers forwarded to the stacked ExpenseDetailSheet (closes this sheet first). */
  onEditExpense?: (expense: Expense) => void;
  onDeleteExpense?: (id: string, title: string) => void;
}

/**
 * Full per-member drilldown: what they paid upfront, what their actual share
 * covers (down to itemized lines), category split, and recorded payments.
 */
export default function MemberBreakdownSheet({
  member,
  onClose,
  members,
  expenses,
  settlements,
  currency,
  currentUserId,
  rangeLabel,
  nested = false,
  onEditExpense,
  onDeleteExpense,
}: MemberBreakdownSheetProps) {
  const [filter, setFilter] = useState<MemberBreakdownFilter>('all');
  const [detailExpenseId, setDetailExpenseId] = useState<string | null>(null);

  const memberId = member?.id ?? '';
  const isMe = Boolean(member && member.id === currentUserId);
  const isHost = member?.role === 'owner';
  const firstName = member?.fullname?.trim().split(/\s+/)[0] || 'Member';
  const possessive = isMe ? 'Your' : `${firstName}’s`;
  const money = (value: number) => formatMoney(value, currency);

  const breakdown = useMemo(
    () => buildMemberBreakdown(memberId, expenses, settlements),
    [memberId, expenses, settlements],
  );

  const visibleExpenses = useMemo(
    () => filterMemberExpenses(breakdown.expenses, filter),
    [breakdown.expenses, filter],
  );

  const nameOf = (id: string) => {
    if (id === currentUserId) return 'You';
    const found = members.find((entry) => entry.id === id)?.fullname?.trim();
    return found ? found.split(/\s+/)[0] : 'Someone';
  };

  const payersLabel = (expense: Expense) => {
    const ids = Object.entries(expense.paidBy ?? {})
      .filter(([, amt]) => Math.round(Number(amt) * 100) > 0)
      .map(([id]) => id);
    if (ids.length === 0) return '';
    if (ids.length === 1) return `Paid by ${nameOf(ids[0])}`;
    if (ids.length === 2) return `Paid by ${nameOf(ids[0])} & ${nameOf(ids[1])}`;
    return `Paid by ${ids.length} people`;
  };

  const segments: { key: MemberBreakdownFilter; label: string }[] = [
    { key: 'all', label: `All (${breakdown.expenses.length})` },
    { key: 'share', label: `Share (${breakdown.shareCount})` },
    { key: 'paid', label: `Paid (${breakdown.paidCount})` },
  ];

  const handleClose = () => {
    setDetailExpenseId(null);
    setFilter('all');
    onClose();
  };

  const detailExpense =
    member && detailExpenseId
      ? (expenses.find((entry) => entry.id === detailExpenseId) ?? null)
      : null;

  const netPositive = breakdown.net > 0.004;
  const netNegative = breakdown.net < -0.004;

  return (
    <BottomSheet
      nested={nested}
      visible={!!member}
      title={`${possessive} expenses`}
      onClose={handleClose}
      overlay={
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
                  handleClose();
                  onEditExpense(target);
                }
              : undefined
          }
          onDelete={
            onDeleteExpense
              ? (id, title) => {
                  handleClose();
                  onDeleteExpense(id, title);
                }
              : undefined
          }
        />
      }
      onOverlayRequestClose={detailExpense ? () => setDetailExpenseId(null) : undefined}
    >
      {!!member && (
        <ScrollView
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Member identity + net badge */}
          <View style={styles.heroRow}>
            <Avatar name={member.fullname} size={46} photoURL={member.photoURL} />
            <View style={styles.heroInfo}>
              <View style={styles.nameRow}>
                <Text style={styles.heroName} numberOfLines={1}>
                  {member.fullname || 'Member'}
                  {isMe ? ' (you)' : ''}
                </Text>
                {isHost && (
                  <View style={styles.hostBadge}>
                    <Crown
                      size={10}
                      color={isDarkTheme() ? BrandColors.onBrand : BrandColors.base700}
                    />
                    <Text style={styles.hostText}>Host</Text>
                  </View>
                )}
              </View>
              <Text style={styles.heroSub}>
                {rangeLabel ? `${rangeLabel} · ` : ''}
                {breakdown.expenses.length}{' '}
                {breakdown.expenses.length === 1 ? 'expense' : 'expenses'} involved
              </Text>
            </View>
            <View
              style={[
                styles.netPill,
                netPositive && styles.netPillPos,
                netNegative && styles.netPillNeg,
              ]}
            >
              <Text
                style={[
                  styles.netPillText,
                  netPositive && styles.netTextPos,
                  netNegative && styles.netTextNeg,
                ]}
              >
                {netPositive
                  ? `+${money(breakdown.net)}`
                  : netNegative
                    ? `−${money(Math.abs(breakdown.net))}`
                    : 'Even'}
              </Text>
            </View>
          </View>

          {/* Transparent math summary */}
          <View style={styles.summaryCard}>
            <View style={styles.summaryRow}>
              <View style={styles.summaryLabelWrap}>
                <Text style={styles.summaryLabel}>Paid upfront</Text>
                <Text style={styles.summaryHint}>
                  Money {isMe ? 'you' : firstName} paid at checkout ({breakdown.paidCount}{' '}
                  {breakdown.paidCount === 1 ? 'bill' : 'bills'})
                </Text>
              </View>
              <Text style={styles.summaryValue}>{money(breakdown.paidUpfront)}</Text>
            </View>

            <View style={styles.summaryRow}>
              <View style={styles.summaryLabelWrap}>
                <Text style={styles.summaryLabel}>{possessive} actual share</Text>
                <Text style={styles.summaryHint}>
                  {possessive} portion across {breakdown.shareCount}{' '}
                  {breakdown.shareCount === 1 ? 'expense' : 'expenses'}
                </Text>
              </View>
              <Text style={styles.summaryValue}>− {money(breakdown.totalShare)}</Text>
            </View>

            {breakdown.sent > 0 && (
              <View style={styles.summaryRow}>
                <View style={styles.summaryLabelWrap}>
                  <Text style={styles.summaryLabel}>Payments sent</Text>
                  <Text style={styles.summaryHint}>Confirmed settlements paid back</Text>
                </View>
                <Text style={[styles.summaryValue, styles.netTextPos]}>
                  + {money(breakdown.sent)}
                </Text>
              </View>
            )}

            {breakdown.received > 0 && (
              <View style={styles.summaryRow}>
                <View style={styles.summaryLabelWrap}>
                  <Text style={styles.summaryLabel}>Payments received</Text>
                  <Text style={styles.summaryHint}>Confirmed settlements paid to them</Text>
                </View>
                <Text style={styles.summaryValue}>− {money(breakdown.received)}</Text>
              </View>
            )}

            <View style={[styles.summaryRow, styles.summaryTotalRow]}>
              <Text style={styles.summaryTotalLabel}>
                {netPositive
                  ? isMe
                    ? 'You are owed'
                    : `${firstName} is owed`
                  : netNegative
                    ? isMe
                      ? 'You owe'
                      : `${firstName} owes`
                    : 'All settled up'}
              </Text>
              <Text
                style={[
                  styles.summaryTotalValue,
                  netPositive && styles.netTextPos,
                  netNegative && styles.netTextNeg,
                ]}
              >
                {Math.abs(breakdown.net) < 0.005
                  ? money(0)
                  : money(Math.abs(breakdown.net))}
              </Text>
            </View>
          </View>

          {/* Category breakdown for this member's share */}
          {breakdown.categories.length > 0 && (
            <View style={styles.catCard}>
              <Text style={styles.sectionTitle}>
                Where {isMe ? 'your' : `${firstName}’s`} share went
              </Text>
              <View style={styles.catBar}>
                {breakdown.categories.map((slice) => {
                  const look = categoryLook(slice.key);
                  return (
                    <View
                      key={slice.key}
                      style={[
                        styles.catSegment,
                        { flex: Math.max(slice.pct, 4), backgroundColor: look.tint },
                      ]}
                    />
                  );
                })}
              </View>
              <View style={styles.catList}>
                {breakdown.categories.map((slice) => {
                  const look = categoryLook(slice.key);
                  return (
                    <View key={slice.key} style={styles.catRow}>
                      <View style={[styles.catDot, { backgroundColor: look.tint }]} />
                      <Text style={styles.catName} numberOfLines={1}>
                        {categoryLabel(slice.key)}
                      </Text>
                      <Text style={styles.catPct}>{slice.pct}%</Text>
                      <Text style={styles.catAmt}>{money(slice.amount)}</Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {/* Filter pills */}
          {breakdown.expenses.length > 0 && (
            <View style={styles.segments}>
              {segments.map((option) => {
                const active = filter === option.key;
                return (
                  <Pressable
                    key={option.key}
                    onPress={() => setFilter(option.key)}
                    style={[styles.segment, active && styles.segmentActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text
                      style={[styles.segmentText, active && styles.segmentTextActive]}
                      numberOfLines={1}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* Expense breakdown list */}
          {visibleExpenses.length === 0 ? (
            <View style={styles.emptyBox}>
              <Receipt size={22} color={BrandColors.secondary} />
              <Text style={styles.emptyTitle}>No expenses here</Text>
              <HelperText>
                {filter === 'paid'
                  ? `${isMe ? 'You haven’t' : `${firstName} hasn’t`} paid any bills upfront${rangeLabel ? ` in ${rangeLabel.toLowerCase()}` : ''}.`
                  : filter === 'share'
                    ? `${isMe ? 'You have' : `${firstName} has`} no shared expenses${rangeLabel ? ` in ${rangeLabel.toLowerCase()}` : ''}.`
                    : `${isMe ? 'You aren’t' : `${firstName} isn’t`} part of any expenses yet.`}
              </HelperText>
            </View>
          ) : (
            <View style={styles.list}>
              {visibleExpenses.map((row) => {
                const { expense } = row;
                const look = categoryLook(expense.category);
                const CategoryIcon = look.icon;
                const meta = [formatDay(expense.spentOn), payersLabel(expense), `Bill ${money(expense.amount)}`]
                  .filter(Boolean)
                  .join(' · ');

                const content = (
                  <>
                    <View style={styles.expenseTop}>
                      <View style={[styles.iconBox, { backgroundColor: look.bg }]}>
                        <CategoryIcon size={16} color={look.tint} />
                      </View>
                      <View style={styles.expenseInfo}>
                        <Text style={styles.expenseTitle} numberOfLines={1}>
                          {expense.title}
                        </Text>
                        <Text style={styles.expenseMeta} numberOfLines={2}>
                          {meta}
                        </Text>
                      </View>
                      <View style={styles.expenseAmounts}>
                        {row.share > 0 && (
                          <View style={styles.amountBadgeRow}>
                            <Text style={styles.amountKind}>Share</Text>
                            <Text style={styles.amountShare}>{money(row.share)}</Text>
                          </View>
                        )}
                        {row.paid > 0 && (
                          <View style={[styles.paidChip]}>
                            <Text style={styles.paidChipText}>Paid {money(row.paid)}</Text>
                          </View>
                        )}
                      </View>
                      <ChevronRight size={15} color={BrandColors.secondary} />
                    </View>

                    {row.lineItems.length > 0 && (
                      <View style={styles.itemsBox}>
                        {row.lineItems.map((item) => (
                          <View key={item.id} style={styles.itemRow}>
                            <Text style={styles.itemName} numberOfLines={1}>
                              • {item.name}
                              {item.sharedByCount > 1 ? ` (÷${item.sharedByCount})` : ''}
                            </Text>
                            <Text style={styles.itemAmt}>{money(item.memberShare)}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </>
                );

                return (
                  <Pressable
                    key={expense.id}
                    style={({ pressed }) => [styles.expenseCard, pressed && styles.pressed]}
                    onPress={() => setDetailExpenseId(expense.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${expense.title}`}
                  >
                    {content}
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* Settlements involving this member */}
          {breakdown.payments.length > 0 && (
            <View style={styles.paymentsSection}>
              <Text style={styles.sectionTitle}>Payments recorded</Text>
              <View style={styles.list}>
                {breakdown.payments.map((payment) => {
                  const sentByMember = payment.from === memberId;
                  const otherId = sentByMember ? payment.to : payment.from;
                  const status =
                    payment.status === 'pending'
                      ? 'Pending'
                      : payment.status === 'declined'
                        ? 'Declined'
                        : 'Confirmed';
                  return (
                    <View key={payment.id} style={styles.paymentRow}>
                      <View
                        style={[
                          styles.paymentIcon,
                          sentByMember ? styles.paymentIconOut : styles.paymentIconIn,
                        ]}
                      >
                        {sentByMember ? (
                          <ArrowUpRight size={14} color={BrandColors.info} />
                        ) : (
                          <ArrowDownLeft size={14} color={BrandColors.success} />
                        )}
                      </View>
                      <View style={styles.expenseInfo}>
                        <Text style={styles.expenseTitle} numberOfLines={1}>
                          {sentByMember
                            ? `Paid ${nameOf(otherId)}`
                            : `Received from ${nameOf(otherId)}`}
                        </Text>
                        <Text style={styles.expenseMeta}>
                          {formatDay(payment.settledOn)} · {status}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.paymentAmt,
                          payment.status === 'declined' && styles.paymentDeclined,
                        ]}
                      >
                        {money(payment.amount)}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}
        </ScrollView>
      )}
    </BottomSheet>
  );
}

const styles = themedStyles(() => ({
  body: {
    gap: Spacing.three,
    paddingBottom: Spacing.four,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  heroInfo: {
    flex: 1,
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  heroName: {
    flexShrink: 1,
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 16,
    color: BrandColors.primary,
  },
  hostBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: BrandColors.base200,
    borderRadius: 8,
    paddingHorizontal: Spacing.one,
    paddingVertical: 1,
  },
  hostText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 10,
    color: isDarkTheme() ? BrandColors.onBrand : BrandColors.base700,
  },
  heroSub: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  netPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  netPillPos: {
    backgroundColor: BrandColors.successBg,
    borderColor: BrandColors.successBg,
  },
  netPillNeg: {
    backgroundColor: BrandColors.errorBg,
    borderColor: BrandColors.errorBg,
  },
  netPillText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  netTextPos: {
    color: BrandColors.success,
  },
  netTextNeg: {
    color: BrandColors.error,
  },
  summaryCard: {
    gap: Spacing.two,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    padding: Spacing.three,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  summaryLabelWrap: {
    flex: 1,
    gap: 1,
  },
  summaryLabel: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  summaryHint: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    color: BrandColors.secondary,
  },
  summaryValue: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  summaryTotalRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: BrandColors.border,
    paddingTop: Spacing.two,
    marginTop: 2,
  },
  summaryTotalLabel: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  summaryTotalValue: {
    fontFamily: 'PlusJakartaSans-ExtraBold',
    fontSize: 15,
    color: BrandColors.primary,
  },
  catCard: {
    gap: Spacing.two,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    padding: Spacing.three,
  },
  sectionTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: BrandColors.secondary,
  },
  catBar: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    gap: 2,
  },
  catSegment: {
    height: '100%',
  },
  catList: {
    gap: 6,
  },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  catDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  catName: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.primary,
  },
  catPct: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    color: BrandColors.secondary,
    minWidth: 32,
    textAlign: 'right',
  },
  catAmt: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    color: BrandColors.primary,
    minWidth: 70,
    textAlign: 'right',
  },
  segments: {
    flexDirection: 'row',
    gap: Spacing.one,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    padding: 3,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: Spacing.one,
    borderRadius: 11,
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
  emptyBox: {
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.four,
  },
  emptyTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  list: {
    gap: Spacing.two,
  },
  expenseCard: {
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    padding: Spacing.two + 2,
    gap: Spacing.two,
  },
  pressed: {
    opacity: 0.78,
  },
  expenseTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expenseInfo: {
    flex: 1,
    gap: 2,
  },
  expenseTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  expenseMeta: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    color: BrandColors.secondary,
  },
  expenseAmounts: {
    alignItems: 'flex-end',
    gap: 3,
  },
  amountBadgeRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  amountKind: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 10,
    color: BrandColors.secondary,
  },
  amountShare: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  paidChip: {
    backgroundColor: BrandColors.infoBg,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  paidChipText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 10,
    color: BrandColors.info,
  },
  itemsBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: BrandColors.border,
    paddingTop: Spacing.one + 2,
    gap: 4,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  itemName: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    color: BrandColors.secondary,
  },
  itemAmt: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 11,
    color: BrandColors.primary,
  },
  paymentsSection: {
    gap: Spacing.two,
  },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    padding: Spacing.two + 2,
  },
  paymentIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paymentIconOut: {
    backgroundColor: BrandColors.infoBg,
  },
  paymentIconIn: {
    backgroundColor: BrandColors.successBg,
  },
  paymentAmt: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  paymentDeclined: {
    textDecorationLine: 'line-through',
    color: BrandColors.secondary,
  },
}));
