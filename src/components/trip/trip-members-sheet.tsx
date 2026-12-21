import PrimaryButton from '@/components/Button/primary-button';
import MemberBreakdownSheet from '@/components/trip/member-breakdown-sheet';
import { PayToCard } from '@/components/trip/settle/pay-to-card';
import Avatar from '@/components/ui/avatar';
import BottomSheet from '@/components/ui/bottom-sheet';
import PhotoViewerSheet from '@/components/ui/photo-viewer-sheet';
import { BrandColors, Spacing, isDarkTheme } from '@/constants/theme';
import {
  acceptFriendRequest,
  addFriendById,
  fetchIncomingRequests,
  fetchOutgoingRequests,
  fetchUserFriends,
  removeFriendRequest,
} from '@/services/Firebase/friendService';
import { Expense, Settlement } from '@/types/expenses';
import { TripMember } from '@/types/trips';
import { memberOrigin } from '@/utils/joinInvite';
import { formatMoney } from '@/utils/money';
import {
  Check,
  ChevronRight,
  Clock,
  Crown,
  Receipt,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

interface TripMembersSheetProps {
  visible: boolean;
  onClose: () => void;
  tripId?: string;
  members: TripMember[];
  /** Who these balances belong to, so the list can say "you". */
  currentUserId: string;
  /** Each member's net in money: positive means they are owed it. */
  balances: Record<string, number>;
  currency: string;
  isOwner: boolean;
  /** Asks to remove someone. The screen owns the "are you sure?" question. */
  onRemove: (member: TripMember) => void;
  /** Opens the invite screen. */
  onInvite: () => void;
  /** Trip expenses and payments so "View expense breakdown" stacks cleanly on top. */
  expenses?: Expense[];
  settlements?: Settlement[];
  /** Optional handlers forwarded through the stacked breakdown → expense sheets. */
  onEditExpense?: (expense: Expense) => void;
  onDeleteExpense?: (id: string, title: string) => void;
}

/**
 * Everyone in the trip, with what each of them is owed or owes.
 *
 * Tapping any member opens their profile view inside the sheet (avatar, email,
 * how they joined, trip balance, payment details, and Add friend / Accept /
 * Cancel request actions). The owner also gets a remove button on everyone
 * except themselves.
 */
export default function TripMembersSheet({
  visible,
  onClose,
  tripId,
  members,
  currentUserId,
  balances,
  currency,
  isOwner,
  onRemove,
  onInvite,
  expenses,
  settlements = [],
  onEditExpense,
  onDeleteExpense,
}: TripMembersSheetProps) {
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [breakdownMemberId, setBreakdownMemberId] = useState<string | null>(null);
  const [qrView, setQrView] = useState<{ uri: string; title: string } | null>(null);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [outgoingIds, setOutgoingIds] = useState<Set<string>>(new Set());
  const [incomingIds, setIncomingIds] = useState<Set<string>>(new Set());
  const [friendsLoaded, setFriendsLoaded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [friendError, setFriendError] = useState('');

  useEffect(() => {
    if (!visible) {
      setViewingId(null);
      setBreakdownMemberId(null);
      setQrView(null);
      setFriendError('');
      setFriendsLoaded(false);
      return;
    }
    if (!currentUserId) {
      setFriendsLoaded(true);
      return;
    }
    let active = true;

    Promise.all([
      fetchUserFriends(currentUserId).catch(() => []),
      fetchOutgoingRequests(currentUserId).catch(() => []),
      fetchIncomingRequests(currentUserId).catch(() => []),
    ]).then(([friends, outgoing, incoming]) => {
      if (!active) return;
      setFriendIds(new Set(friends.map((f) => f.id)));
      setOutgoingIds(new Set(outgoing.map((r) => r.toId)));
      setIncomingIds(new Set(incoming.map((r) => r.fromId)));
      setFriendsLoaded(true);
    });

    return () => {
      active = false;
    };
  }, [visible, currentUserId]);

  const firstNameOf = (id: string) =>
    members.find((member) => member.id === id)?.fullname?.split(' ')[0] || 'someone who left';

  const viewing =
    visible && viewingId ? (members.find((m) => m.id === viewingId) ?? null) : null;
  const breakdownMember =
    visible && breakdownMemberId
      ? (members.find((m) => m.id === breakdownMemberId) ?? null)
      : null;
  const activeQr = visible ? qrView : null;

  const handleCloseAll = () => {
    setQrView(null);
    setBreakdownMemberId(null);
    setViewingId(null);
    onClose();
  };

  const closeProfile = () => {
    setQrView(null);
    setBreakdownMemberId(null);
    setFriendError('');
    setViewingId(null);
  };

  const handleAddFriend = async (member: TripMember) => {
    if (!currentUserId || busyId) return;
    setBusyId(member.id);
    setFriendError('');
    try {
      await addFriendById(currentUserId, member.id);
      setOutgoingIds((prev) => new Set(prev).add(member.id));
    } catch (err: any) {
      setFriendError(err?.message || 'Could not send friend request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptRequest = async (member: TripMember) => {
    if (!currentUserId || busyId) return;
    setBusyId(member.id);
    setFriendError('');
    try {
      await acceptFriendRequest(currentUserId, member.id);
      setFriendIds((prev) => new Set(prev).add(member.id));
      setIncomingIds((prev) => {
        const next = new Set(prev);
        next.delete(member.id);
        return next;
      });
    } catch (err: any) {
      setFriendError(err?.message || 'Could not accept friend request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelRequest = async (member: TripMember) => {
    if (!currentUserId || busyId) return;
    setBusyId(member.id);
    setFriendError('');
    try {
      await removeFriendRequest(currentUserId, member.id);
      setOutgoingIds((prev) => {
        const next = new Set(prev);
        next.delete(member.id);
        return next;
      });
    } catch (err: any) {
      setFriendError(err?.message || 'Could not cancel friend request.');
    } finally {
      setBusyId(null);
    }
  };

  const renderProfile = (member: TripMember) => {
    const net = balances[member.id] ?? 0;
    const isMe = member.id === currentUserId;
    const isOwnerRow = member.role === 'owner';
    const isFriend = friendIds.has(member.id);
    const isOutgoing = outgoingIds.has(member.id);
    const isIncoming = incomingIds.has(member.id);
    const busy = busyId === member.id;
    const origin = memberOrigin(member, firstNameOf);
    const firstName = member.fullname?.split(' ')[0] || 'Member';

    return (
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.profileHero}>
          <View style={styles.avatarRing}>
            <Avatar name={member.fullname} size={72} photoURL={member.photoURL} />
          </View>
          <View style={styles.profileNameRow}>
            <Text style={styles.profileName} numberOfLines={1}>
              {member.fullname || 'Member'}
              {isMe ? ' (you)' : ''}
            </Text>
            {isOwnerRow && (
              <View style={styles.ownerBadge}>
                <Crown
                  size={10}
                  color={isDarkTheme() ? BrandColors.onBrand : BrandColors.base700}
                />
                <Text style={styles.ownerText}>Host</Text>
              </View>
            )}
          </View>
          {!!origin && <Text style={styles.profileMeta}>{origin}</Text>}
        </View>

        <View style={styles.balanceBox}>
          <Text style={styles.balanceBoxLabel}>Trip balance</Text>
          <Text
            style={[
              styles.balanceBoxValue,
              net > 0 && styles.balancePositive,
              net < 0 && styles.balanceNegative,
            ]}
          >
            {Math.abs(net) < 0.01
              ? 'Settled up'
              : net > 0
                ? `Is owed ${formatMoney(net, currency)}`
                : `Owes ${formatMoney(-net, currency)}`}
          </Text>
        </View>

        {!!expenses && (
          <Pressable
            style={({ pressed }) => [styles.breakdownBtn, pressed && styles.pressed]}
            onPress={() => setBreakdownMemberId(member.id)}
            accessibilityRole="button"
            accessibilityLabel={`View ${member.fullname || 'member'} expense breakdown`}
          >
            <Receipt size={16} color={BrandColors.info} />
            <Text style={styles.breakdownBtnText}>View expense breakdown</Text>
            <ChevronRight size={16} color={BrandColors.secondary} />
          </Pressable>
        )}

        {!!friendError && <Text style={styles.errorText}>{friendError}</Text>}

        {!isMe && (
          <View style={styles.profileActions}>
            {!friendsLoaded ? (
              <View style={styles.loadingFriendRow}>
                <ActivityIndicator size="small" color={BrandColors.secondary} />
              </View>
            ) : isFriend ? (
              <View style={styles.friendPill}>
                <UserCheck size={16} color={BrandColors.success} />
                <Text style={styles.friendStatusText}>Already friends</Text>
              </View>
            ) : isIncoming ? (
              <Pressable
                style={({ pressed }) => [styles.addFriendBtn, pressed && styles.pressed]}
                onPress={() => handleAcceptRequest(member)}
                disabled={busy}
                accessibilityRole="button"
              >
                {busy ? (
                  <ActivityIndicator size="small" color={BrandColors.onBrand} />
                ) : (
                  <>
                    <Check size={16} color={BrandColors.onBrand} />
                    <Text style={styles.addFriendText}>Accept friend request</Text>
                  </>
                )}
              </Pressable>
            ) : isOutgoing ? (
              <View style={styles.pendingBox}>
                <View style={styles.friendStatus}>
                  <Clock size={15} color={BrandColors.secondary} />
                  <Text style={styles.pendingText}>Friend request sent</Text>
                </View>
                <Pressable
                  style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
                  onPress={() => handleCancelRequest(member)}
                  disabled={busy}
                  accessibilityRole="button"
                >
                  <Text style={styles.cancelText}>{busy ? 'Cancelling…' : 'Cancel'}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                style={({ pressed }) => [styles.addFriendBtn, pressed && styles.pressed]}
                onPress={() => handleAddFriend(member)}
                disabled={busy}
                accessibilityRole="button"
              >
                {busy ? (
                  <ActivityIndicator size="small" color={BrandColors.onBrand} />
                ) : (
                  <>
                    <UserPlus size={16} color={BrandColors.onBrand} />
                    <Text style={styles.addFriendText}>Add friend</Text>
                  </>
                )}
              </Pressable>
            )}
          </View>
        )}

        {!!tripId && (
          <PayToCard
            tripId={tripId}
            payeeId={member.id}
            payeeLabel={firstName}
            isYou={isMe}
            compact
            onOpenQr={(uri, title) => setQrView({ uri, title })}
          />
        )}

        {isOwner && !isOwnerRow && !isMe && (
          <PrimaryButton
            title={`Remove ${firstName} from trip`}
            onPress={() => {
              handleCloseAll();
              onRemove(member);
            }}
            buttonColor={BrandColors.errorBg}
            textColor={BrandColors.error}
            borderColor={BrandColors.errorBg}
            borderWidth={0}
          />
        )}
      </ScrollView>
    );
  };

  return (
    <BottomSheet
      visible={visible}
      title="Members"
      onClose={handleCloseAll}
      overlay={
        <BottomSheet
          nested
          visible={!!viewing}
          title="Member profile"
          onClose={closeProfile}
          overlay={
            <>
              {!!expenses && (
                <MemberBreakdownSheet
                  nested
                  member={breakdownMember}
                  onClose={() => setBreakdownMemberId(null)}
                  members={members}
                  expenses={expenses}
                  settlements={settlements}
                  currency={currency}
                  currentUserId={currentUserId}
                  onEditExpense={
                    onEditExpense
                      ? (expense) => {
                          handleCloseAll();
                          onEditExpense(expense);
                        }
                      : undefined
                  }
                  onDeleteExpense={
                    onDeleteExpense
                      ? (id, title) => {
                          handleCloseAll();
                          onDeleteExpense(id, title);
                        }
                      : undefined
                  }
                />
              )}
              <PhotoViewerSheet
                uri={activeQr?.uri ?? null}
                title={activeQr?.title}
                tripId={tripId}
                onClose={() => setQrView(null)}
              />
            </>
          }
        >
          {viewing ? renderProfile(viewing) : null}
        </BottomSheet>
      }
    >
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.hint}>
          {isOwner
            ? 'Tap any member to view their profile or add them as a friend. You can remove anyone whose money is settled.'
            : 'Tap any member to view their profile or add them as a friend. Only the trip host can remove someone.'}
        </Text>

        {/* "Let in by Kim", "Joined with the invite code": how each person got in. */}
        <View style={styles.list}>
          {members.map((member) => {
            const net = balances[member.id] ?? 0;
            const isMe = member.id === currentUserId;
            const isOwnerRow = member.role === 'owner';

            return (
              <View key={member.id} style={styles.rowCard}>
                <View style={styles.row}>
                  <Pressable
                    style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
                    onPress={() => {
                      setFriendError('');
                      setViewingId(member.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${member.fullname || 'member'} profile`}
                  >
                    <Avatar name={member.fullname} size={40} photoURL={member.photoURL} />

                    <View style={styles.info}>
                      <View style={styles.nameRow}>
                        <Text style={styles.name} numberOfLines={1}>
                          {member.fullname || 'Member'}
                          {isMe ? ' (you)' : ''}
                        </Text>
                        {isOwnerRow && (
                          <View style={styles.ownerBadge}>
                            <Crown
                              size={10}
                              color={isDarkTheme() ? BrandColors.onBrand : BrandColors.base700}
                            />
                            <Text style={styles.ownerText}>Host</Text>
                          </View>
                        )}
                      </View>

                      {!!memberOrigin(member, firstNameOf) && (
                        <Text style={styles.email} numberOfLines={1}>
                          {memberOrigin(member, firstNameOf)}
                        </Text>
                      )}

                      <Text
                        style={[
                          styles.balance,
                          net > 0 && styles.balancePositive,
                          net < 0 && styles.balanceNegative,
                        ]}
                      >
                        {Math.abs(net) < 0.01
                          ? 'Settled up'
                          : net > 0
                            ? `is owed ${formatMoney(net, currency)}`
                            : `owes ${formatMoney(-net, currency)}`}
                      </Text>
                    </View>

                    <ChevronRight size={16} color={BrandColors.secondary} />
                  </Pressable>

                  {/* The owner cannot remove themselves here; leaving is its own
                      flow because it hands the trip over and clears the index. */}
                  {isOwner && !isOwnerRow && !isMe && (
                    <Pressable
                      style={styles.removeButton}
                      onPress={() => onRemove(member)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${member.fullname || 'this member'}`}
                    >
                      <UserMinus size={16} color={BrandColors.error} />
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        <PrimaryButton
          title="Invite someone"
          onPress={() => {
            handleCloseAll();
            onInvite();
          }}
          buttonColor={BrandColors.surfaceAlt}
          textColor={BrandColors.primary}
          borderColor={BrandColors.border}
          borderWidth={1}
        />

        {isOwner && (
          <View style={styles.noteRow}>
            <UserPlus size={13} color={BrandColors.secondary} />
            <Text style={styles.note}>
              Someone you remove can rejoin with the invite code, so settle up before removing them
              if that is not what you want.
            </Text>
          </View>
        )}
      </ScrollView>
    </BottomSheet>
  );
}

const styles = themedStyles(() => ({
  content: {
    gap: Spacing.three,
    paddingBottom: Spacing.four,
  },
  hint: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 13,
    lineHeight: 20,
    color: BrandColors.secondary,
  },
  errorText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.error,
    textAlign: 'center',
  },
  list: {
    gap: Spacing.two,
  },
  rowCard: {
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  pressed: {
    opacity: 0.7,
  },
  info: {
    flex: 1,
    gap: Spacing.half,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  name: {
    flexShrink: 1,
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  ownerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: BrandColors.base200,
    borderRadius: 8,
    paddingHorizontal: Spacing.one,
    paddingVertical: 1,
  },
  ownerText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 10,
    color: isDarkTheme() ? BrandColors.onBrand : BrandColors.base700,
  },
  email: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  balance: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 11,
    color: BrandColors.secondary,
  },
  balancePositive: {
    color: BrandColors.success,
  },
  balanceNegative: {
    color: BrandColors.error,
  },
  removeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BrandColors.errorBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Spacing.one,
    paddingVertical: Spacing.half,
  },
  backLinkText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  profileHero: {
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.two,
  },
  avatarRing: {
    padding: 4,
    borderRadius: 42,
    borderWidth: 2,
    borderColor: BrandColors.base50,
    marginBottom: Spacing.one,
  },
  profileNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  profileName: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 18,
    color: BrandColors.heading,
  },
  profileEmail: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 13,
    color: BrandColors.secondary,
  },
  profileMeta: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  balanceBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  balanceBoxLabel: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 13,
    color: BrandColors.secondary,
  },
  balanceBoxValue: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  breakdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  breakdownBtnText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  profileActions: {
    width: '100%',
  },
  loadingFriendRow: {
    paddingVertical: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addFriendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.base50,
    borderRadius: 14,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.four,
  },
  addFriendText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.onBrand,
  },
  friendPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.successBg,
    borderRadius: 14,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.four,
  },
  friendStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  friendStatusText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 14,
    color: BrandColors.success,
  },
  pendingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  pendingText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 13,
    color: BrandColors.secondary,
  },
  cancelBtn: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 8,
    backgroundColor: BrandColors.errorBg,
  },
  cancelText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    color: BrandColors.error,
  },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  note: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    lineHeight: 16,
    color: BrandColors.secondary,
  },
}));
