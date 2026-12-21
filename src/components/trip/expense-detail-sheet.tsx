import { rateText, readOriginal } from '@/utils/foreignAmount';
import Avatar from '@/components/ui/avatar';
import BottomSheet, { useBottomSheetHost } from '@/components/ui/bottom-sheet';
import PhotoViewerSheet from '@/components/ui/photo-viewer-sheet';
import { categoryLook } from '@/constants/expense-categories';
import { BrandColors, isDarkTheme, Spacing } from '@/constants/theme';
import { Expense } from '@/types/expenses';
import { categoryLabel } from '@/utils/balance';
import { formatDay, formatLongDay, formatMoney, formatTime, receiptsOf } from '@/utils/money';
import SmartImage from '@/components/ui/smart-image';
import { usePendingPhotosForItem } from '@/services/offline/photoQueue';
import { useRouter } from 'expo-router';
import { Clock, History, Pencil, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

/** Just the fields needed to show someone in this sheet. */
interface MemberLike {
  id: string;
  fullname: string;
  photoURL?: string;
}

interface ExpenseDetailSheetProps {
  /** The expense to show, or null when the sheet is closed. */
  expense: Expense | null;
  onClose: () => void;
  members: MemberLike[];
  currency: string;
  currentUserId: string;
  /**
   * Set for anyone who may change this expense. The detail sheet is the only
   * place with an Edit button, so a person reading an expense can act on it
   * without hunting for the card's small link.
   */
  onEdit?: (expense: Expense) => void;
  /**
   * Set for anyone who may delete this expense. Deleting lives here, next to
   * Edit, so the cards stay short and a wrong tap on a card cannot remove
   * anything: you have to open the expense first.
   */
  onDelete?: (id: string, title: string) => void;
  /** Optional link to jump into the trip this expense belongs to (used outside a trip page). */
  tripLink?: { label: string; onPress: () => void };
  /** Renders stacked inside a parent BottomSheet's `overlay` slot instead of a sibling Modal. */
  nested?: boolean;
}

const SPLIT_LABEL: Record<string, string> = {
  equal: 'Split equally',
  percentage: 'Split by percentage',
  custom: 'Split by exact amounts',
};

/**
 * Everything one expense holds, shown when its card is tapped.
 *
 * The cards themselves stay short - title, date, amount, who paid - and the
 * detail lives here: the receipt photo, each payer's contribution, everyone's
 * share, and the note.
 */
export default function ExpenseDetailSheet({
  expense,
  onClose,
  members,
  currency,
  currentUserId,
  onEdit,
  onDelete,
  tripLink,
  nested = false,
}: ExpenseDetailSheetProps) {
  const router = useRouter();
  const sheetHost = useBottomSheetHost();
  const [viewing, setViewing] = useState<string | null>(null);
  const handoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (handoffTimer.current) clearTimeout(handoffTimer.current);
    },
    [],
  );

  const afterClose = (fn: () => void) => {
    setViewing(null);
    onClose();
    if (nested) {
      fn();
      return;
    }
    if (handoffTimer.current) clearTimeout(handoffTimer.current);
    handoffTimer.current = setTimeout(() => {
      handoffTimer.current = null;
      fn();
    }, 220);
  };

  const nameOf = (id: string) => {
    if (id === currentUserId) return 'You';
    return members.find((member) => member.id === id)?.fullname || 'Someone';
  };

  const look = categoryLook(expense?.category);
  const CategoryIcon = look.icon;

  // Only people who actually put money in, biggest first.
  const payers = Object.entries(expense?.paidBy ?? {})
    .filter(([, amount]) => Math.round(amount * 100) > 0)
    .sort((a, b) => b[1] - a[1]);

  // Only people who owe a part of it, biggest first.
  const shares = Object.entries(expense?.shares ?? {})
    .filter(([, amount]) => Math.round(amount * 100) > 0)
    .sort((a, b) => b[1] - a[1]);

  const percents = expense?.splitDetail?.input ?? {};
  const showPercent = expense?.splitMode === 'percentage';
  const pendingReceipts = usePendingPhotosForItem('expenses', expense?.id);
  const allReceipts = expense
    ? [
        ...receiptsOf(expense).map((uri) => ({ uri, queued: false })),
        ...pendingReceipts.map((uri) => ({ uri, queued: true })),
      ]
    : [];

  return (
    <BottomSheet
      nested={nested}
      visible={!!expense}
      title={expense?.title ?? ''}
      onClose={() => {
        setViewing(null);
        onClose();
      }}
      overlay={
        <PhotoViewerSheet
          uri={viewing}
          uris={allReceipts.map((entry) => entry.uri)}
          onSelect={setViewing}
          title="Receipt photo"
          onClose={() => setViewing(null)}
        />
      }
      onOverlayRequestClose={viewing ? () => setViewing(null) : undefined}
    >
      {!!expense && (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.hero}>
            <View style={[styles.heroIcon, { backgroundColor: look.bg }]}>
              <CategoryIcon size={24} color={look.tint} />
            </View>
            <View style={styles.heroInfo}>
              <Text style={styles.heroAmount}>{formatMoney(expense.amount, currency)}</Text>
              {!!readOriginal(expense.original) && (
                <Text style={styles.heroOriginal}>
                  Paid as {formatMoney(expense.original!.amount, expense.original!.currency)} · 1{' '}
                  {expense.original!.currency} = {rateText(expense.original!.rate)} {currency}
                </Text>
              )}
              <Text style={styles.heroMeta} numberOfLines={1}>
                {categoryLabel(expense.category)}
              </Text>
              <View style={styles.whenRow}>
                <Clock size={12} color={BrandColors.secondary} />
                <Text style={styles.heroMeta}>
                  {formatLongDay(expense.spentOn)}
                  {expense.spentTime ? ` · ${formatTime(expense.spentTime)}` : ' · no time set'}
                </Text>
              </View>
            </View>
          </View>

          {allReceipts.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.receiptScroll}
            >
              <View style={styles.receiptStrip}>
                {allReceipts.map((entry) => (
                  <Pressable
                    key={entry.uri}
                    onPress={() => setViewing(entry.uri)}
                    style={styles.receiptWrap}
                    accessibilityRole="imagebutton"
                    accessibilityLabel="Open receipt photo"
                  >
                    <SmartImage
                      uri={entry.uri}
                      style={[
                        styles.receipt,
                        allReceipts.length === 1 ? styles.receiptSingle : null,
                      ]}
                      contentFit="cover"
                    />
                    {entry.queued && (
                      <View style={styles.queuedPill}>
                        <Text style={styles.queuedPillText}>Waiting to upload</Text>
                      </View>
                    )}
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          )}

          {!!expense.items?.length && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Items</Text>
              {expense.items.map((item) => {
                const isMine = Boolean(currentUserId && (item.sharedBy ?? []).includes(currentUserId));
                return (
                  <View key={item.id} style={[styles.row, isMine && styles.myRow]}>
                    {isMine && <View style={styles.myAccent} pointerEvents="none" />}
                    <View style={styles.rowInfo}>
                      <Text style={styles.rowName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {(item.sharedBy ?? []).map((id) => nameOf(id).split(' ')[0]).join(', ')}
                      </Text>
                    </View>
                    <Text style={styles.rowAmount}>{formatMoney(item.amount, currency)}</Text>
                  </View>
                );
              })}
            </View>
          )}

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>
              {payers.length === 1 ? 'Paid by' : `Paid by ${payers.length} people`}
            </Text>
            {payers.length === 0 ? (
              <Text style={styles.emptyLine}>Nobody recorded as paying this.</Text>
            ) : (
              payers.map(([id, amount]) => {
                const isMine = id === currentUserId;
                return (
                  <View key={id} style={[styles.row, isMine && styles.myRow]}>
                    {isMine && <View style={styles.myAccent} pointerEvents="none" />}
                    <Avatar
                      name={members.find((m) => m.id === id)?.fullname ?? '?'}
                      size={32}
                      photoURL={members.find((m) => m.id === id)?.photoURL}
                    />
                    <Text style={styles.rowName} numberOfLines={1}>
                      {nameOf(id)}
                    </Text>
                    <Text style={styles.rowAmount}>{formatMoney(amount, currency)}</Text>
                  </View>
                );
              })
            )}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>
              {expense.items?.length
                ? 'Split by item'
                : (SPLIT_LABEL[expense.splitMode] ?? 'Split')}
            </Text>
            {shares.length === 0 ? (
              <Text style={styles.emptyLine}>No one was assigned a share.</Text>
            ) : (
              shares.map(([id, amount]) => {
                const percent = percents[id];
                const isMine = id === currentUserId;
                return (
                  <View key={id} style={[styles.row, isMine && styles.myRow]}>
                    {isMine && <View style={styles.myAccent} pointerEvents="none" />}
                    <Avatar
                      name={members.find((m) => m.id === id)?.fullname ?? '?'}
                      size={32}
                      photoURL={members.find((m) => m.id === id)?.photoURL}
                    />
                    <View style={styles.rowInfo}>
                      <Text style={styles.rowName} numberOfLines={1}>
                        {nameOf(id)}
                      </Text>
                      {showPercent && typeof percent === 'number' && (
                        <Text style={styles.rowSub}>{percent}%</Text>
                      )}
                    </View>
                    <Text style={styles.rowAmount}>{formatMoney(amount, currency)}</Text>
                  </View>
                );
              })
            )}
          </View>

          {!!expense.notes && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Notes</Text>
              <Text style={styles.notes}>{expense.notes}</Text>
            </View>
          )}

          {/* The log itself lives on its own page: printing every entry here
              pushed the rest of the expense off the screen. */}
          {!!expense.history?.length && (
            <Pressable
              style={styles.logLink}
              onPress={() => {
                const target = expense;
                setViewing(null);
                onClose();
                if (nested) sheetHost?.closeRoot();
                router.push({
                  pathname: '/edit-log',
                  params: {
                    title: target.title,
                    subtitle: formatMoney(target.amount, currency),
                    history: JSON.stringify(target.history),
                  },
                } as any);
              }}
              accessibilityRole="link"
              accessibilityLabel="Open the edit log"
            >
              <History size={15} color={BrandColors.info} />
              <Text style={styles.logLinkText}>
                Edit log ({expense.history.length}{' '}
                {expense.history.length === 1 ? 'change' : 'changes'})
              </Text>
            </Pressable>
          )}

          {(!!onEdit || !!onDelete) && (
            <View style={styles.actionRow}>
              {!!onEdit && (
                <Pressable
                  style={[styles.editButton, styles.actionButton]}
                  onPress={() => {
                    const target = expense;
                    afterClose(() => onEdit(target));
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Edit this expense"
                >
                  <Pencil size={15} color={BrandColors.onBrand} />
                  <Text style={styles.editText}>Edit</Text>
                </Pressable>
              )}

              {!!onDelete && (
                <Pressable
                  style={[styles.deleteButton, styles.actionButton]}
                  onPress={() => {
                    const target = expense;
                    afterClose(() => onDelete(target.id, target.title));
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Delete this expense"
                >
                  <Trash2 size={15} color={BrandColors.error} />
                  <Text style={styles.deleteText}>Delete</Text>
                </Pressable>
              )}
            </View>
          )}

          {!!tripLink && (
            <Pressable
              style={styles.tripLinkButton}
              onPress={() => {
                const go = tripLink.onPress;
                setViewing(null);
                onClose();
                if (nested) sheetHost?.closeRoot();
                go();
              }}
              accessibilityRole="link"
            >
              <Text style={styles.tripLinkText}>{tripLink.label}</Text>
            </Pressable>
          )}

          <Text style={styles.footNote}>
            Added by {nameOf(expense.createdBy)} · {formatDay(expense.createdAt.slice(0, 10))}
          </Text>
        </ScrollView>
      )}
    </BottomSheet>
  );
}

const styles = themedStyles(() => ({
  content: {
    gap: Spacing.three,
    paddingBottom: Spacing.four,
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  heroIcon: {
    width: 52,
    height: 52,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroInfo: {
    flex: 1,
    gap: 2,
  },
  heroOriginal: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  heroAmount: {
    fontFamily: 'PlusJakartaSans-ExtraBold',
    fontSize: 26,
    color: BrandColors.primary,
  },
  heroMeta: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  whenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    marginTop: 1,
  },
  receiptScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  receiptStrip: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  receiptSingle: {
    width: 320,
  },
  receiptWrap: {
    position: 'relative',
  },
  receipt: {
    width: 220,
    height: 180,
    borderRadius: 15,
    backgroundColor: BrandColors.inputField,
  },
  queuedPill: {
    position: 'absolute',
    left: Spacing.two,
    bottom: Spacing.two,
    backgroundColor: 'rgba(0,0,0,0.74)',
    borderRadius: 8,
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
  },
  queuedPillText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 11,
    color: '#FFFFFF',
  },
  section: {
    gap: Spacing.two,
  },
  sectionLabel: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: BrandColors.secondary,
  },
  row: {
    position: 'relative',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  myRow: {
    backgroundColor: isDarkTheme() ? 'rgba(254, 187, 27, 0.07)' : 'rgba(254, 187, 27, 0.10)',
    paddingLeft: Spacing.two + 4,
  },
  myAccent: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3.5,
    backgroundColor: BrandColors.base50,
  },
  rowInfo: {
    flex: 1,
    gap: 1,
  },
  rowName: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 13,
    color: BrandColors.primary,
  },
  rowSub: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    color: BrandColors.secondary,
  },
  rowAmount: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  emptyLine: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  notes: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 13,
    lineHeight: 20,
    color: BrandColors.primary,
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
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.three,
    borderRadius: 12,
    backgroundColor: BrandColors.base50,
  },
  editText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.onBrand,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  actionButton: {
    flex: 1,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.three,
    borderRadius: 12,
    backgroundColor: BrandColors.errorBg,
  },
  deleteText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.error,
  },
  tripLinkButton: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    paddingVertical: Spacing.three,
  },
  tripLinkText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  footNote: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    color: BrandColors.secondary,
    textAlign: 'center',
  },
}));
