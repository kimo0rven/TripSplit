import PrimaryButton from '@/components/Button/primary-button';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { themedStyles } from '@/constants/themed-styles';
import { useAuth } from '@/services/Firebase/useAuth';
import { markOnboardingSeen } from '@/utils/onboarding';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowRight,
  CalendarRange,
  Check,
  CloudOff,
  Flame,
  Paperclip,
  Plane,
  QrCode,
} from 'lucide-react-native';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

interface Slide {
  key: string;
  title: string;
  description: string;
  renderVisual: () => ReactNode;
}

const SLIDES: Slide[] = [
  {
    key: 'trips',
    title: 'Start a trip in seconds',
    description:
      'Create a shared trip and invite friends with a 6-letter code or QR scan — no messy spreadsheets.',
    renderVisual: () => (
      <View style={styles.visualStack}>
        <View style={styles.mockCard}>
          <View style={styles.mockIconBox}>
            <Plane size={18} color={BrandColors.onBrand} />
          </View>
          <View style={styles.mockBody}>
            <Text style={styles.mockTitle} numberOfLines={1}>
              Palawan Getaway
            </Text>
            <Text style={styles.mockSub}>Dec 19 – 22 · 4 members</Text>
          </View>
          <View style={styles.mockBadge}>
            <Text style={styles.mockBadgeText}>PHP</Text>
          </View>
        </View>

        <View style={styles.mockCodeRow}>
          <View>
            <Text style={styles.mockSub}>Invite code</Text>
            <Text style={styles.mockCode}>AB12CD</Text>
          </View>
          <View style={styles.mockPillBtn}>
            <QrCode size={14} color={BrandColors.onBrand} />
            <Text style={styles.mockPillBtnText}>Scan QR</Text>
          </View>
        </View>
      </View>
    ),
  },
  {
    key: 'expenses',
    title: 'Split bills your way',
    description:
      'Log who paid and split equally, by percentage, custom amounts, or item by item — even with multiple payers.',
    renderVisual: () => (
      <View style={styles.visualStack}>
        <View style={styles.mockCard}>
          <View style={styles.mockBody}>
            <Text style={styles.mockTitle}>Seafood Dinner</Text>
            <Text style={styles.mockSub}>Paid by Kim · 4 people</Text>
          </View>
          <Text style={styles.mockAmount}>₱2,400</Text>
        </View>

        <View style={styles.chipRow}>
          <View style={[styles.chip, styles.chipActive]}>
            <Text style={[styles.chipText, styles.chipTextActive]}>Equal · ₱600</Text>
          </View>
          <View style={styles.chip}>
            <Text style={styles.chipText}>Exact</Text>
          </View>
          <View style={styles.chip}>
            <Text style={styles.chipText}>% Percent</Text>
          </View>
          <View style={styles.chip}>
            <Text style={styles.chipText}>By item</Text>
          </View>
        </View>

        <View style={styles.mockFootRow}>
          <View style={styles.inlineRow}>
            <Paperclip size={13} color={BrandColors.secondary} />
            <Text style={styles.mockSub}>Receipt photo attached</Text>
          </View>
          <View style={styles.inlineRow}>
            <Flame size={13} color={BrandColors.base700} />
            <Text style={styles.mockSub}>3</Text>
          </View>
        </View>
      </View>
    ),
  },
  {
    key: 'settle',
    title: 'Settle up in fewer payments',
    description:
      'TripSplit simplifies who owes whom into the fewest transfers, with saved GCash & bank details and confirmations.',
    renderVisual: () => (
      <View style={styles.visualStack}>
        <View style={styles.mockCard}>
          <View style={styles.mockAvatar}>
            <Text style={styles.mockAvatarText}>A</Text>
          </View>
          <View style={[styles.inlineRow, styles.mockBody]}>
            <Text style={styles.mockTitle}>Ana</Text>
            <ArrowRight size={14} color={BrandColors.secondary} />
            <Text style={styles.mockTitle}>Kim</Text>
          </View>
          <Text style={styles.mockAmount}>₱600.00</Text>
        </View>

        <View style={styles.twoCol}>
          <View style={[styles.methodBox, styles.methodBoxActive]}>
            <Text style={[styles.methodText, styles.methodTextActive]}>Cash</Text>
          </View>
          <View style={styles.methodBox}>
            <Text style={styles.methodText}>GCash / Bank</Text>
          </View>
        </View>

        <View style={styles.successBanner}>
          <Check size={14} color={BrandColors.success} strokeWidth={3} />
          <Text style={styles.successText}>Receiver confirms payment</Text>
        </View>
      </View>
    ),
  },
  {
    key: 'offline',
    title: 'Plan trips & use offline',
    description:
      'Keep your group itinerary, trip notes, and spending reports in one place — edits queue offline and sync automatically.',
    renderVisual: () => (
      <View style={styles.visualStack}>
        <View style={styles.mockCard}>
          <View style={styles.timeBadge}>
            <CalendarRange size={13} color={BrandColors.onBrand} />
            <Text style={styles.timeBadgeText}>8:00 AM</Text>
          </View>
          <View style={styles.mockBody}>
            <Text style={styles.mockTitle} numberOfLines={1}>
              Island Hopping Tour
            </Text>
            <Text style={styles.mockSub}>El Nido Pier · 4 going</Text>
          </View>
        </View>

        <View style={styles.budgetRow}>
          <Text style={styles.mockTitle}>Budget used</Text>
          <Text style={styles.budgetPercent}>62%</Text>
        </View>

        <View style={styles.successBanner}>
          <CloudOff size={14} color={BrandColors.success} />
          <Text style={styles.successText}>Works offline · Auto-syncs on signal</Text>
        </View>
      </View>
    ),
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { currentUser } = useAuth();
  const { replay } = useLocalSearchParams<{ replay?: string }>();
  const [index, setIndex] = useState(0);

  const [fade] = useState(() => new Animated.Value(1));
  const [slide] = useState(() => new Animated.Value(0));
  const prevIndex = useRef(0);
  const finishingRef = useRef(false);

  useEffect(() => {
    if (prevIndex.current === index) return;
    const forward = index > prevIndex.current;
    prevIndex.current = index;
    const native = Platform.OS !== 'web';

    fade.setValue(0);
    slide.setValue(forward ? 24 : -24);
    Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.quad),
        useNativeDriver: native,
      }),
      Animated.timing(slide, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: native,
      }),
    ]).start();
  }, [index, fade, slide]);

  const finish = async () => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    try {
      await markOnboardingSeen();
      if (replay === '1' && router.canGoBack()) {
        router.back();
        return;
      }
      router.replace((currentUser ? '/dashboard' : '/') as any);
    } catch {
      finishingRef.current = false;
    }
  };

  const current = SLIDES[index];
  const isLast = index === SLIDES.length - 1;

  return (
    <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <View style={styles.container}>
          <View style={styles.topRow}>
            <View style={styles.stepPill}>
              <Text style={styles.stepText}>
                {index + 1} of {SLIDES.length}
              </Text>
            </View>
            {!isLast ? (
              <Pressable
                onPress={finish}
                hitSlop={10}
                style={({ pressed }) => [styles.skipBtn, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <Text style={styles.skipText}>Skip</Text>
              </Pressable>
            ) : (
              <View style={styles.skipPlaceholder} />
            )}
          </View>

          <Animated.View
            style={[styles.stage, { opacity: fade, transform: [{ translateX: slide }] }]}
          >
            <View style={styles.visualFrame}>{current.renderVisual()}</View>

            <View style={styles.copy}>
              <Text style={styles.title}>{current.title}</Text>
              <Text style={styles.description}>{current.description}</Text>
            </View>
          </Animated.View>

          <View style={styles.footer}>
            <View style={styles.dots}>
              {SLIDES.map((s, i) => {
                const active = i === index;
                return (
                  <Pressable
                    key={s.key}
                    onPress={() => setIndex(i)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Slide ${i + 1}`}
                    style={[styles.dot, active && styles.dotActive]}
                  />
                );
              })}
            </View>

            <View style={styles.actions}>
              {index > 0 && (
                <Pressable
                  onPress={() => setIndex((i) => Math.max(0, i - 1))}
                  style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  <Text style={styles.backBtnText}>Back</Text>
                </Pressable>
              )}
              <View style={styles.nextWrap}>
                <PrimaryButton
                  title={isLast ? (replay === '1' ? 'Done' : 'Get Started') : 'Next'}
                  onPress={() => (isLast ? void finish() : setIndex((i) => i + 1))}
                  buttonColor={BrandColors.base50}
                  textColor={BrandColors.onBrand}
                  borderColor={BrandColors.base50}
                  borderWidth={0}
                />
              </View>
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  flex: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  scroll: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
  },
  container: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flex: 1,
    justifyContent: 'space-between',
    gap: Spacing.five,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepPill: {
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 99,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  stepText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  skipBtn: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  skipText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 14,
    color: BrandColors.secondary,
  },
  skipPlaceholder: {
    width: 44,
    height: 24,
  },
  stage: {
    gap: Spacing.five,
    alignItems: 'center',
  },
  visualFrame: {
    width: '100%',
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 22,
    padding: Spacing.four,
  },
  visualStack: {
    gap: Spacing.three,
  },
  mockCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    padding: Spacing.three,
  },
  mockIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: BrandColors.base50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mockBody: {
    flex: 1,
    gap: 2,
  },
  mockTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.heading,
  },
  mockSub: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  mockAmount: {
    fontFamily: 'PlusJakartaSans-ExtraBold',
    fontSize: 15,
    color: BrandColors.heading,
  },
  mockBadge: {
    backgroundColor: BrandColors.tint200,
    borderRadius: 8,
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
  },
  mockBadgeText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 11,
    color: BrandColors.base700,
  },
  mockCodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BrandColors.inputField,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  mockCode: {
    fontFamily: 'PlusJakartaSans-ExtraBold',
    fontSize: 18,
    letterSpacing: 4,
    color: BrandColors.heading,
  },
  mockPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: BrandColors.base50,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  mockPillBtnText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    color: BrandColors.onBrand,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    backgroundColor: BrandColors.inputField,
    borderRadius: 99,
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
  },
  chipActive: {
    backgroundColor: BrandColors.base50,
  },
  chipText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  chipTextActive: {
    color: BrandColors.onBrand,
  },
  mockFootRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.one,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  mockAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: BrandColors.tint200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mockAvatarText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.base700,
  },
  twoCol: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  methodBox: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: BrandColors.inputField,
    borderRadius: 12,
    paddingVertical: Spacing.two,
  },
  methodBoxActive: {
    backgroundColor: BrandColors.base50,
  },
  methodText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  methodTextActive: {
    color: BrandColors.onBrand,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.successBg,
    borderRadius: 12,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  successText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 12,
    color: BrandColors.success,
  },
  timeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: BrandColors.base50,
    borderRadius: 10,
    paddingHorizontal: Spacing.two,
    paddingVertical: 6,
  },
  timeBadgeText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 11,
    color: BrandColors.onBrand,
  },
  budgetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BrandColors.inputField,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  budgetPercent: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.base700,
  },
  copy: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  title: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 24,
    textAlign: 'center',
    color: BrandColors.heading,
  },
  description: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'center',
    color: BrandColors.secondary,
  },
  footer: {
    gap: Spacing.four,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: BrandColors.border,
  },
  dotActive: {
    width: 24,
    backgroundColor: BrandColors.base50,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  backBtn: {
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  nextWrap: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
}));
