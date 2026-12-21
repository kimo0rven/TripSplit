import Avatar from '@/components/ui/avatar';
import { Card, HelperText, SectionTitle } from '@/components/ui/card';
import GuessCard from '@/components/trip/guess-card';
import SoundtrackCard from '@/components/trip/soundtrack-card';
import SpinWheel from '@/components/trip/spin-wheel';
import SplitRoulette from '@/components/trip/split-roulette';
import { BrandColors, Spacing, isDarkTheme } from '@/constants/theme';
import { Expense, Settlement } from '@/types/expenses';
import { Trip, TripMember } from '@/types/trips';
import {
  EMPTY_ELIMINATION,
  eliminateFromWheel,
  lastPayerOf,
  pickRandomPayer,
  resetWheelEliminations,
  restoreToWheel,
  tripAwards,
  tripCountdown,
  undoWheelChange,
  WheelEliminationState,
} from '@/utils/fun';
import { formatMoney } from '@/utils/money';
import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Cake,
  Dices,
  Flame,
  Medal,
  PartyPopper,
  Plus,
  RotateCcw,
  Sparkles,
  Trophy,
  Undo2,
  Wallet,
} from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

interface FunTabProps {
  trip: Trip;
  members: TripMember[];
  expenses: Expense[];
  settlements: Settlement[];
  currency: string;
  currentUserId: string;
  /** Today, as YYYY-MM-DD, so the countdown is settled at render time. */
  today: string;
  /** Called when the wheel picks who pays next. */
  onPickPayer?: (member: TripMember) => void;
  /** True once the trip is over, which is when the guesses are revealed. */
  tripEnded?: boolean;
  /** Whether this person owns the trip, which lets them remove anyone's song. */
  isOwner?: boolean;
}

/** The colour each award wears, so the row reads as a badge (read when drawn, so it follows the theme). */
const awardLooks = (): Record<string, { icon: typeof Trophy; bg: string; fg: string }> => ({
  sponsor: { icon: Wallet, bg: BrandColors.infoBg, fg: BrandColors.info },
  priciest: { icon: Flame, bg: BrandColors.warningBg, fg: BrandColors.warning },
  streak: {
    icon: Medal,
    bg: BrandColors.base200,
    fg: isDarkTheme() ? BrandColors.onBrand : BrandColors.base700,
  },
  generous: { icon: ArrowLeftRight, bg: BrandColors.successBg, fg: BrandColors.success },
  owl: { icon: Sparkles, bg: BrandColors.inputField, fg: BrandColors.secondary },
});

/**
 * The playful side of a trip: a countdown, awards drawn from what really
 * happened, and a wheel to settle who pays next.
 *
 * Everything on this tab is computed from expenses and members the app already
 * has on the phone, so it works with no connection and costs no extra read.
 * Nothing here changes any money.
 */
export default function FunTab({
  trip,
  members,
  expenses,
  settlements,
  currency,
  currentUserId,
  today,
  onPickPayer,
  tripEnded = false,
  isOwner = false,
}: FunTabProps) {
  const tripId = trip?.id ?? '';
  const spentTotal = useMemo(
    () => expenses.reduce((sum, expense) => sum + expense.amount, 0),
    [expenses],
  );
  const countdown = useMemo(
    () => tripCountdown(trip.startDate, trip.endDate, today),
    [trip.startDate, trip.endDate, today],
  );

  const awards = useMemo(
    () => tripAwards(members, expenses, settlements, (amount) => formatMoney(amount, currency)),
    [members, expenses, settlements, currency],
  );

  const [picked, setPicked] = useState<TripMember | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [wheelMode, setWheelMode] = useState<'normal' | 'elimination'>('normal');
  const [elimination, setElimination] = useState<WheelEliminationState>(EMPTY_ELIMINATION);
  /** Participant who just landed in Elimination mode; stays shown on the wheel until the next spin. */
  const [pendingEliminateId, setPendingEliminateId] = useState<string | null>(null);
  const [queuedSpin, setQueuedSpin] = useState<{
    id: number;
    direction?: 1 | -1;
    speed?: number;
  } | null>(null);
  const [resetHighlightKey, setResetHighlightKey] = useState(0);
  const spinSeq = useRef(0);

  const eliminatedSet = useMemo(
    () => new Set(elimination.eliminatedIds),
    [elimination.eliminatedIds],
  );

  const activeWheelMembers = useMemo(
    () =>
      wheelMode === 'elimination'
        ? members.filter((member) => !eliminatedSet.has(member.id))
        : members,
    [members, wheelMode, eliminatedSet],
  );

  const eliminatedMembers = useMemo(
    () =>
      elimination.eliminatedIds
        .map((id) => members.find((member) => member.id === id))
        .filter((member): member is TripMember => Boolean(member)),
    [elimination.eliminatedIds, members],
  );

  const pendingEliminatedMember = pendingEliminateId
    ? (activeWheelMembers.find((member) => member.id === pendingEliminateId) ?? null)
    : null;

  const remainingAfterPending = useMemo(
    () =>
      pendingEliminateId
        ? activeWheelMembers.filter((member) => member.id !== pendingEliminateId)
        : activeWheelMembers,
    [activeWheelMembers, pendingEliminateId],
  );

  const survivor =
    wheelMode === 'elimination' && members.length > 1 && remainingAfterPending.length === 1
      ? remainingAfterPending[0]
      : null;

  /* The draw itself. The wheel calls this first, then animates to the answer, so
     the result never comes from wherever the ring happens to stop. */
  const drawPayer = () => {
    if (wheelMode === 'elimination') {
      return pickRandomPayer(activeWheelMembers, undefined);
    }
    return pickRandomPayer(members, lastPayerOf(expenses));
  };

  const switchWheelMode = (next: 'normal' | 'elimination') => {
    if (spinning || next === wheelMode) return;
    setPendingEliminateId(null);
    setPicked(null);
    setResetHighlightKey((k) => k + 1);
    setWheelMode(next);
  };

  const handleEliminationSettle = (member: TripMember) => {
    setPicked(member);
    onPickPayer?.(member);
    if (wheelMode !== 'elimination') return;
    setPendingEliminateId(member.id);
  };

  /**
   * Intercepts the next spin while an eliminated participant is still displayed
   * on the wheel: commits their removal first, then launches the spin cleanly
   * with the updated remaining slices on the next frame.
   */
  const handleBeforeSpin = (options: { direction?: 1 | -1; speed?: number }) => {
    if (wheelMode !== 'elimination' || !pendingEliminateId) return false;
    const toRemove = pendingEliminateId;
    setPendingEliminateId(null);
    setPicked(null);
    setElimination((previous) => eliminateFromWheel(previous, toRemove));
    spinSeq.current += 1;
    setQueuedSpin({ id: spinSeq.current, direction: options.direction, speed: options.speed });
    return true;
  };

  const handleUndoWheel = () => {
    if (spinning) return;
    if (pendingEliminateId) {
      setPendingEliminateId(null);
      setPicked(null);
      setResetHighlightKey((k) => k + 1);
      return;
    }
    setPicked(null);
    setResetHighlightKey((k) => k + 1);
    setElimination((previous) => undoWheelChange(previous));
  };

  const handleResetWheel = () => {
    if (spinning) return;
    setPendingEliminateId(null);
    setPicked(null);
    setResetHighlightKey((k) => k + 1);
    setElimination((previous) => resetWheelEliminations(previous));
  };

  const handleRestoreMember = (memberId: string) => {
    if (spinning) return;
    const toCommit = pendingEliminateId;
    setPendingEliminateId(null);
    setPicked(null);
    setResetHighlightKey((k) => k + 1);
    setElimination((previous) => {
      const base = toCommit ? eliminateFromWheel(previous, toCommit) : previous;
      return restoreToWheel(base, memberId);
    });
  };

  const canUndoWheel = !spinning && (elimination.history.length > 0 || !!pendingEliminateId);
  const canResetWheel = !spinning && (eliminatedMembers.length > 0 || !!pendingEliminateId);
  const wheelHeading = spinning
    ? 'Spinning...'
    : wheelMode === 'elimination'
      ? survivor
        ? pendingEliminatedMember
          ? `${pendingEliminatedMember.fullname.split(' ')[0]} is out — ${survivor.fullname.split(' ')[0]} wins!`
          : `${survivor.fullname.split(' ')[0]} is the last one standing!`
        : pendingEliminatedMember
          ? `${pendingEliminatedMember.fullname.split(' ')[0]} is eliminated`
          : 'Elimination wheel'
      : picked
        ? `${picked.fullname.split(' ')[0]} pays next`
        : 'Spin to choose';

  const wheelHint =
    wheelMode === 'elimination'
      ? survivor
        ? `${survivor.fullname.split(' ')[0]} is the last one standing! Reset to play again, Undo to re-spin, or bring someone back below.`
        : pendingEliminatedMember
          ? `${pendingEliminatedMember.fullname.split(' ')[0]} will be removed on the next spin · ${remainingAfterPending.length} of ${members.length} remaining.`
          : `${activeWheelMembers.length} of ${members.length} still in. Whoever the wheel lands on gets removed on the next spin until one person is left.`
      : picked && !spinning
        ? 'Whoever just paid the last expense is left out, so the wheel never lands on the same person twice.'
        : 'For the next round of drinks or the next round of tolls. Nothing is recorded - this is just to end the argument.';

  return (
    <View style={styles.wrap}>
      {/* The countdown answers the question a trip months out is really about. */}
      {countdown && countdown.phase !== 'past' && (
        <Card style={styles.countdownCard}>
          <View style={styles.countdownLeft}>
            <Text style={styles.countdownKicker}>
              {countdown.phase === 'live' ? 'Happening now' : 'Counting down'}
            </Text>
            <Text style={styles.countdownValue}>
              {countdown.phase === 'live' && countdown.days === 0
                ? 'Today'
                : countdown.phase === 'live'
                  ? countdown.label
                  : Math.abs(countdown.days)}
            </Text>
            <Text style={styles.countdownHint}>
              {countdown.phase === 'live'
                ? 'Make the most of it.'
                : countdown.label === 'Tomorrow'
                  ? 'Nearly there.'
                  : 'days until this trip starts.'}
            </Text>
          </View>
          <View style={styles.countdownIcon}>
            <Cake size={26} color={BrandColors.base700} />
          </View>
        </Card>
      )}

      <SectionTitle
        right={
          <View style={styles.titleTag}>
            <PartyPopper
              size={11}
              color={isDarkTheme() ? BrandColors.onBrand : BrandColors.base700}
            />
            <Text style={styles.titleTagText}>From your expenses</Text>
          </View>
        }
      >
        Trip awards
      </SectionTitle>

      {awards.length === 0 ? (
        <Card style={styles.emptyCard}>
          <Trophy size={22} color={BrandColors.secondary} />
          <Text style={styles.emptyTitle}>No awards yet</Text>
          <HelperText>
            Add a couple of expenses and the awards start handing themselves out.
          </HelperText>
        </Card>
      ) : (
        <View style={styles.list}>
          {awards.map((award) => {
            const looks = awardLooks();
            const look = looks[award.key] ?? looks.owl;
            const Icon = look.icon;
            return (
              <View key={award.key} style={styles.awardRow}>
                <View style={[styles.awardIcon, { backgroundColor: look.bg }]}>
                  <Icon size={17} color={look.fg} />
                </View>
                <View style={styles.awardBody}>
                  <Text style={styles.awardTitle}>{award.title}</Text>
                  <Text style={styles.awardHolder} numberOfLines={1}>
                    {award.holder}
                  </Text>
                </View>
                <Text style={styles.awardDetail} numberOfLines={1}>
                  {award.detail}
                </Text>
              </View>
            );
          })}
        </View>
      )}

      <SectionTitle>Who pays next</SectionTitle>

      <Card style={styles.wheelCard}>
        <View style={styles.wheelHeader}>
          <Dices size={18} color={BrandColors.primary} />
          <Text style={styles.wheelTitle}>{wheelHeading}</Text>
        </View>

        {members.length > 1 && (
          <View style={styles.modeSwitch}>
            <Pressable
              style={[styles.modePill, wheelMode === 'normal' && styles.modePillActive]}
              onPress={() => switchWheelMode('normal')}
              disabled={spinning}
              accessibilityRole="button"
              accessibilityState={{ selected: wheelMode === 'normal' }}
            >
              <Text
                style={[styles.modePillText, wheelMode === 'normal' && styles.modePillTextActive]}
              >
                Normal
              </Text>
            </Pressable>
            <Pressable
              style={[styles.modePill, wheelMode === 'elimination' && styles.modePillActive]}
              onPress={() => switchWheelMode('elimination')}
              disabled={spinning}
              accessibilityRole="button"
              accessibilityState={{ selected: wheelMode === 'elimination' }}
            >
              <Text
                style={[
                  styles.modePillText,
                  wheelMode === 'elimination' && styles.modePillTextActive,
                ]}
              >
                Elimination
              </Text>
            </Pressable>
          </View>
        )}

        <HelperText>{wheelHint}</HelperText>

        <SpinWheel
          members={activeWheelMembers}
          spinning={spinning}
          setSpinning={setSpinning}
          draw={drawPayer}
          disabled={Boolean(survivor)}
          hubMember={pendingEliminatedMember ?? survivor}
          onBeforeSpin={handleBeforeSpin}
          queuedSpin={queuedSpin}
          resetHighlightKey={resetHighlightKey}
          buttonLabel={
            wheelMode === 'elimination'
              ? survivor
                ? `${survivor.fullname.split(' ')[0]} wins`
                : pendingEliminatedMember
                  ? 'Remove & spin again'
                  : 'Spin to eliminate'
              : undefined
          }
          onSpinStart={() => {
            setPicked(null);
          }}
          onSettle={handleEliminationSettle}
        />

        {wheelMode === 'elimination' && members.length > 1 && (
          <View style={styles.elimControls}>
            <View style={styles.elimActionRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.elimBtn,
                  !canUndoWheel && styles.elimBtnDisabled,
                  pressed && canUndoWheel && styles.pressed,
                ]}
                onPress={handleUndoWheel}
                disabled={!canUndoWheel}
                accessibilityRole="button"
                accessibilityLabel="Undo last wheel change"
              >
                <Undo2
                  size={14}
                  color={canUndoWheel ? BrandColors.primary : BrandColors.disabled}
                />
                <Text style={[styles.elimBtnText, !canUndoWheel && styles.elimBtnTextDisabled]}>
                  Undo
                </Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [
                  styles.elimBtn,
                  !canResetWheel && styles.elimBtnDisabled,
                  pressed && canResetWheel && styles.pressed,
                ]}
                onPress={handleResetWheel}
                disabled={!canResetWheel}
                accessibilityRole="button"
                accessibilityLabel="Reset wheel participants"
              >
                <RotateCcw
                  size={14}
                  color={canResetWheel ? BrandColors.primary : BrandColors.disabled}
                />
                <Text style={[styles.elimBtnText, !canResetWheel && styles.elimBtnTextDisabled]}>
                  Reset
                </Text>
              </Pressable>
            </View>

            {eliminatedMembers.length > 0 && (
              <View style={styles.elimTray}>
                <Text style={styles.elimTrayLabel}>
                  Eliminated ({eliminatedMembers.length}) · tap to bring back
                </Text>
                <View style={styles.elimChips}>
                  {eliminatedMembers.map((member) => (
                    <Pressable
                      key={member.id}
                      style={({ pressed }) => [styles.elimChip, pressed && styles.pressed]}
                      onPress={() => handleRestoreMember(member.id)}
                      disabled={spinning}
                      accessibilityRole="button"
                      accessibilityLabel={`Bring ${member.fullname} back to the wheel`}
                    >
                      <Avatar name={member.fullname} size={20} photoURL={member.photoURL} />
                      <Text style={styles.elimChipName} numberOfLines={1}>
                        {member.fullname.split(' ')[0]}
                      </Text>
                      <Plus size={12} color={BrandColors.info} />
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>
        )}
      </Card>

      <SectionTitle>Sounds and games</SectionTitle>

      <SoundtrackCard
        tripId={tripId}
        members={members}
        currentUserId={currentUserId}
        isOwner={isOwner}
      />

      <SplitRoulette members={members} currency={currency} currentUserId={currentUserId} />

      <GuessCard
        tripId={tripId}
        members={members}
        currency={currency}
        currentUserId={currentUserId}
        actual={spentTotal}
        tripEnded={tripEnded}
      />
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: {
    gap: Spacing.three,
  },
  pressed: {
    opacity: 0.75,
  },

  countdownCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    backgroundColor: BrandColors.base400,
    borderColor: BrandColors.base400,
  },
  countdownLeft: {
    flex: 1,
    gap: 1,
  },
  countdownKicker: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 10,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: BrandColors.onBrand,
    opacity: 0.7,
  },
  countdownValue: {
    fontFamily: 'PlusJakartaSans-ExtraBold',
    fontSize: 30,
    color: BrandColors.onBrand,
    letterSpacing: -0.5,
  },
  countdownHint: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.onBrand,
    opacity: 0.75,
  },
  countdownIcon: {
    width: 52,
    height: 52,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BrandColors.background,
  },

  titleTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: BrandColors.base200,
    borderRadius: 99,
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
  },
  titleTagText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 10,
    color: BrandColors.onBrand,
  },

  list: {
    gap: Spacing.two,
  },
  awardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    padding: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  awardIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  awardBody: {
    flex: 1,
    gap: 1,
  },
  awardTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    color: BrandColors.secondary,
    letterSpacing: 0.3,
  },
  awardHolder: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  awardDetail: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 11,
    color: BrandColors.secondary,
    maxWidth: '42%',
    textAlign: 'right',
  },

  emptyCard: {
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.four,
  },
  emptyTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },

  wheelCard: {
    backgroundColor: BrandColors.surfaceAlt,
    gap: Spacing.two,
  },
  wheelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  wheelTitle: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 15,
    color: BrandColors.primary,
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    padding: 3,
    gap: 4,
  },
  modePill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 9,
  },
  modePillActive: {
    backgroundColor: BrandColors.base50,
  },
  modePillText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  modePillTextActive: {
    fontFamily: 'PlusJakartaSans-Bold',
    color: BrandColors.onBrand,
  },
  elimControls: {
    gap: Spacing.two,
    paddingTop: Spacing.one,
  },
  elimActionRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  elimBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.background,
  },
  elimBtnDisabled: {
    opacity: 0.45,
  },
  elimBtnText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  elimBtnTextDisabled: {
    color: BrandColors.disabled,
  },
  elimTray: {
    gap: Spacing.two,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    padding: Spacing.two,
  },
  elimTrayLabel: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 11,
    color: BrandColors.secondary,
  },
  elimChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.one,
  },
  elimChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 4,
    paddingRight: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.surfaceAlt,
  },
  elimChipName: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 12,
    color: BrandColors.primary,
    maxWidth: 96,
  },
}));
