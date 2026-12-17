import PrimaryButton from '@/components/Button/primary-button';
import { PayToCard } from '@/components/trip/settle/pay-to-card';
import Avatar from '@/components/ui/avatar';
import BottomSheet from '@/components/ui/bottom-sheet';
import { BrandColors, Spacing, isDarkTheme } from '@/constants/theme';
import {
  acceptFriendRequest,
  addFriendById,
  fetchIncomingRequests,
  fetchOutgoingRequests,
  fetchUserFriends,
  removeFriendRequest,
} from '@/services/Firebase/friendService';
import { TripMember } from '@/types/trips';
import { memberOrigin } from '@/utils/joinInvite';
import { formatMoney } from '@/utils/money';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clock,
  Crown,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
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
}: TripMembersSheetProps) {
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [outgoingIds, setOutgoingIds] = useState<Set<string>>(new Set());
  const [incomingIds, setIncomingIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [friendError, setFriendError] = useState('');
  const [viewFade] = useState(() => new Animated.Value(1));
  const [viewSlide] = useState(() => new Animated.Value(0));
  const prevViewingId = useRef<string | null>(null);

  useEffect(() => {
    if (prevViewingId.current === viewingId) return;
    const enteringProfile = !!viewingId;
    prevViewingId.current = viewingId;
    const native = Platform.OS !== 'web';
    viewFade.setValue(0);
    viewSlide.setValue(enteringProfile ? 24 : -24);
    Animated.parallel([
      Animated.timing(viewFade, {
        toValue: 1,
        duration: 200,
        easing: Easing.out(Easing.quad),
        useNativeDriver: native,
      }),
      Animated.timing(viewSlide, {
        toValue: 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: native,
      }),
    ]).start();
  }, [viewingId, viewFade, viewSlide]);

  useEffect(() => {
    if (!visible || !currentUserId) return;
    let active = true;

    Promise.all([
      fetchUserFriends(currentUserId).catch(() => []),
      fetchOutgoingRequests(currentUserId).catch(() => []),
      fetchIncomingRequests(currentUserId).catch(() => []),
    ]).then(([friends, outgoing, incoming]) => {
      if (!active) return;
      setViewingId(null);
      setFriendError('');
      setFriendIds(new Set(friends.map((f) => f.id)));
      setOutgoingIds(new Set(outgoing.map((r) => r.toId)));
      setIncomingIds(new Set(incoming.map((r) => r.fromId)));
    });

    return () => {
      active = false;
    };
  }, [visible, currentUserId]);

  const firstNameOf = (id: string) =>
    members.find((member) => member.id === id)?.fullname?.split(' ')[0] || 'someone who left';

  const viewing = viewingId ? (members.find((m) => m.id === viewingId) ?? null) : null;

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
        <Pressable
          style={({ pressed }) => [styles.backLink, pressed && styles.pressed]}
          onPress={() => {
            setFriendError('');
            setViewingId(null);
          }}
          accessibilityRole="button"
        >
          <ArrowLeft size={16} color={BrandColors.primary} />
          <Text style={styles.backLinkText}>All members</Text>
        </Pressable>

        <View style={styles.profileHero}>
          <View style={styles.avatarRing}>
            <Avatar name={member.fullname} size={72} photoURL={member.photoURL} />
          </View>
          <View style={styles.profileNameRow}>
            <Text style={styles.profileName} numberOfLines={1}>
              {member.fullname || member.email || 'Member'}
              {isMe ? ' (you)' : ''}
            </Text>
            {isOwnerRow && (
              <View style={styles.ownerBadge}>
                <Crown
                  size={10}
                  color={isDarkTheme() ? BrandColors.onBrand : BrandColors.base700}
                />
                <Text style={styles.ownerText}>Owner</Text>
              </View>
            )}
          </View>
          {!!member.email && <Text style={styles.profileEmail}>{member.email}</Text>}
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

        {!!friendError && <Text style={styles.errorText}>{friendError}</Text>}

        {!isMe && (
          <View style={styles.profileActions}>
            {isFriend ? (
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
          />
        )}

        {isOwner && !isOwnerRow && !isMe && (
          <PrimaryButton
            title={`Remove ${firstName} from trip`}
            onPress={() => onRemove(member)}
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
      title={viewing ? 'Member profile' : 'Members'}
      onClose={() => {
        setViewingId(null);
        onClose();
      }}
    >
      <Animated.View style={{ opacity: viewFade, transform: [{ translateX: viewSlide }] }}>
        {viewing ? (
          renderProfile(viewing)
        ) : (
          <ScrollView
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.hint}>
              {isOwner
                ? 'Tap any member to view their profile or add them as a friend. You can remove anyone whose money is settled.'
                : 'Tap any member to view their profile or add them as a friend. Only the trip owner can remove someone.'}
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
                              {member.fullname || member.email || 'Member'}
                              {isMe ? ' (you)' : ''}
                            </Text>
                            {isOwnerRow && (
                              <View style={styles.ownerBadge}>
                                <Crown
                                  size={10}
                                  color={isDarkTheme() ? BrandColors.onBrand : BrandColors.base700}
                                />
                                <Text style={styles.ownerText}>Owner</Text>
                              </View>
                            )}
                          </View>

                          {!!member.email && (
                            <Text style={styles.email} numberOfLines={1}>
                              {member.email}
                            </Text>
                          )}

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
                onClose();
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
                  Someone you remove can rejoin with the invite code, so settle up before removing
                  them if that is not what you want.
                </Text>
              </View>
            )}
          </ScrollView>
        )}
      </Animated.View>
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
  profileActions: {
    width: '100%',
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
