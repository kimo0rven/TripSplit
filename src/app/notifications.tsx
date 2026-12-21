import BackButton from '@/components/Button/back-button';
import { useSafeBack } from '@/hooks/use-safe-back';
import EmptyState from '@/components/ui/empty-state';
import ErrorState from '@/components/ui/error-state';
import ListSkeleton from '@/components/ui/list-skeleton';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/services/Firebase/useAuth';
import {
  Notice,
  NoticeType,
  clearNotices,
  dismissNotice,
  fetchNotices,
  markAllRead,
  markRead,
} from '@/services/notifications/inbox';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  BarChart3,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  LucideIcon,
  Pencil,
  Receipt,
  Repeat,
  Scale,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { themedStyles } from '@/constants/themed-styles';

const ICONS: Record<NoticeType, LucideIcon> = {
  tripInvites: Users,
  friendRequests: UserPlus,
  friendAccepted: UserCheck,
  paymentRequests: CreditCard,
  paymentUpdates: CheckCircle2,
  pendingPayments: Clock,
  newExpenses: Receipt,
  expenseChanges: Pencil,
  tripActivity: Users,
  recurring: Repeat,
  budget: Wallet,
  settleUp: Scale,
  summary: BarChart3,
  reminders: Bell,
};

const ago = (iso: string): string => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + 'm ago';
  if (minutes < 1440) return Math.round(minutes / 60) + 'h ago';
  return Math.round(minutes / 1440) + 'd ago';
};

interface NoticeRowProps {
  notice: Notice;
  index: number;
  clearingAll: boolean;
  onOpen: (notice: Notice) => void;
  onDismissed: (id: string) => void;
}

function NoticeRow({ notice, index, clearingAll, onOpen, onDismissed }: NoticeRowProps) {
  const Icon = ICONS[notice.type] ?? Bell;
  const [slide] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(1));
  const [height] = useState(() => new Animated.Value(1));
  const measuredHeight = useRef<number | null>(null);
  const dismissing = useRef(false);
  const [collapsing, setCollapsing] = useState(false);

  // Staggered slide-out when "Clear all" is tapped.
  useEffect(() => {
    if (!clearingAll || dismissing.current) return;
    dismissing.current = true;
    const delay = Math.min(index * 45, 270);
    Animated.sequence([
      Animated.delay(delay),
      Animated.parallel([
        Animated.timing(slide, {
          toValue: 1,
          duration: 210,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 180,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        }),
      ]),
    ]).start();
  }, [clearingAll, index, slide, opacity]);

  const handleDismiss = () => {
    if (dismissing.current) return;
    dismissing.current = true;

    const currentHeight = measuredHeight.current;
    if (currentHeight !== null) {
      height.setValue(currentHeight);
      setCollapsing(true);
    }

    Animated.parallel([
      Animated.timing(slide, {
        toValue: 1,
        duration: 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 170,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
      ...(currentHeight !== null
        ? [
            Animated.timing(height, {
              toValue: 0,
              duration: 220,
              delay: 60,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: false,
            }),
          ]
        : []),
    ]).start(({ finished }) => {
      if (finished) onDismissed(notice.id);
    });
  };

  const translateX = slide.interpolate({ inputRange: [0, 1], outputRange: [0, 72] });
  const scale = slide.interpolate({ inputRange: [0, 1], outputRange: [1, 0.96] });

  return (
    <Animated.View
      onLayout={(event) => {
        if (!collapsing) {
          measuredHeight.current = event.nativeEvent.layout.height;
        }
      }}
      style={[
        styles.rowWrap,
        {
          opacity,
          transform: [{ translateX }, { scale }],
        },
        collapsing && { height, overflow: 'hidden' as const, marginBottom: 0 },
      ]}
    >
      {/* The dismiss button sits beside the row, not inside it: a tap
          area inside another is a button inside a button on the web. */}
      <Pressable style={styles.row} onPress={() => onOpen(notice)}>
        <View style={styles.iconCircle}>
          <Icon size={18} color={BrandColors.onBrand} />
        </View>
        <View style={styles.text}>
          <Text style={styles.title}>{notice.title}</Text>
          <Text style={styles.body}>{notice.body}</Text>
          <Text style={styles.time}>{ago(notice.createdAt)}</Text>
        </View>
        <View style={styles.dismissSpace} />
      </Pressable>
      <Pressable
        style={styles.dismiss}
        onPress={handleDismiss}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
      >
        <X size={16} color={BrandColors.secondary} />
      </Pressable>
    </Animated.View>
  );
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { currentUser } = useAuth();
  const goBack = useSafeBack('/dashboard');
  const uid = currentUser?.uid ?? '';
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [emptyOpacity] = useState(() => new Animated.Value(1));
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevCount = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clearTimer.current) clearTimeout(clearTimer.current);
    };
  }, []);

  // Fade the empty state in smoothly when the list transitions from non-empty to empty.
  useEffect(() => {
    const count = notices === null ? null : notices.length;
    if (prevCount.current !== null && prevCount.current > 0 && count === 0) {
      emptyOpacity.setValue(0);
      Animated.timing(emptyOpacity, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }).start();
    }
    prevCount.current = count;
  }, [notices, emptyOpacity]);

  const load = useCallback(async () => {
    if (!uid) return;
    try {
      setFailed(false);
      setClearingAll(false);
      const list = await fetchNotices(uid);
      setNotices(list);
      // Opening the inbox counts as reading it; the dots stay on this visit only.
      markAllRead(uid, list).catch(() => {});
    } catch (error) {
      console.warn('Could not load notifications:', error);
      setFailed(true);
    }
  }, [uid]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const open = (notice: Notice) => {
    if (clearingAll) return;
    markRead(uid, notice.id).catch(() => {});
    if (notice.type === 'friendRequests' || notice.type === 'friendAccepted') {
      router.push('/friends' as any);
    } else if (notice.tripId) {
      router.push(('/trips/' + notice.tripId) as any);
    }
  };

  const finishRemove = (id: string) => {
    setNotices((list) => (list ?? []).filter((n) => n.id !== id));
    dismissNotice(uid, id).catch((error) => {
      console.warn('Could not dismiss:', error);
      void load();
    });
  };

  const clearAll = () => {
    if (clearingAll) return;
    const all = notices ?? [];
    if (!all.length) return;

    setClearingAll(true);
    const clearPromise = clearNotices(uid, all);

    const totalMs = Math.min((all.length - 1) * 45, 270) + 230;
    const animDelay = new Promise<void>((resolve) => {
      clearTimer.current = setTimeout(() => {
        clearTimer.current = null;
        resolve();
      }, totalMs);
    });

    Promise.all([clearPromise, animDelay])
      .then(() => {
        setNotices([]);
        setClearingAll(false);
      })
      .catch((error) => {
        console.warn('Could not clear:', error);
        setClearingAll(false);
        void load();
      });
  };

  return (
    <SafeAreaView style={styles.flex} edges={['top']}>
      <View style={styles.header}>
        <BackButton onPress={goBack} />
        <Text style={styles.headerTitle}>Notifications</Text>
        {!!notices?.length && (
          <Pressable onPress={clearAll} disabled={clearingAll} accessibilityRole="button">
            <Text style={[styles.clear, clearingAll && styles.clearDisabled]}>Clear all</Text>
          </Pressable>
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.container}>
          {failed ? (
            <ErrorState message="We couldn't load your notifications." onRetry={load} />
          ) : notices === null ? (
            <ListSkeleton rows={4} />
          ) : notices.length === 0 ? (
            <Animated.View style={[styles.emptyWrap, { opacity: emptyOpacity }]}>
              <EmptyState
                icon={Bell}
                title="You're all caught up"
                message="Trip invites, friend requests, payment requests and reminders will show up here."
                actionLabel="Notification settings"
                onAction={() => router.push('/settings/notifications' as any)}
              />
            </Animated.View>
          ) : (
            notices.map((notice, index) => (
              <NoticeRow
                key={notice.id}
                notice={notice}
                index={index}
                clearingAll={clearingAll}
                onOpen={open}
                onDismissed={finishRemove}
              />
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  flex: { flex: 1, backgroundColor: BrandColors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  headerTitle: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 20,
    color: BrandColors.primary,
  },
  clear: { fontFamily: 'PlusJakartaSans-Medium', fontSize: 14, color: BrandColors.secondary },
  clearDisabled: { opacity: 0.4 },
  scroll: { flexGrow: 1, paddingHorizontal: Spacing.four, paddingBottom: Spacing.five },
  container: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  rowWrap: { position: 'relative', marginBottom: Spacing.two },
  dismissSpace: { width: 16, height: 16 },
  dismiss: { position: 'absolute', top: Spacing.three, right: Spacing.three },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: 16,
    backgroundColor: BrandColors.surfaceAlt,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.base50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 2 },
  title: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 14, color: BrandColors.primary },
  body: { fontFamily: 'PlusJakartaSans-Regular', fontSize: 13, color: BrandColors.primary },
  time: { fontFamily: 'PlusJakartaSans-Regular', fontSize: 11, color: BrandColors.secondary },
}));
