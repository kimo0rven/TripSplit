import { navItems } from '@/constants/navigation';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { themedStyles } from '@/constants/themed-styles';
import { useFocusEffect, usePathname, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, LayoutChangeEvent, Platform, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

const PILL_WIDTH = 54;
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

// Shared across NavBar instances so a newly mounted screen knows the exact
// tab positions and the tab the user just came from (left OR right).
const cachedTabCenters: Record<string, number> = {};
let lastFocusedPillLeft: number | null = null;
let lastFocusedTabId: string | null = null;

function SolidHomeIcon({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 10.5L12 3l9 7.5V20a2 2 0 0 1-2 2h-4.5v-6.5a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1V22H5a2 2 0 0 1-2-2v-9.5Z"
        fill={BrandColors.onBrand}
      />
    </Svg>
  );
}

function SolidFriendsIcon({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {/* Top binder tabs */}
      <Path
        d="M8 2v3M16 2v3"
        stroke={BrandColors.onBrand}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      {/* Solid contact card */}
      <Rect x={3} y={4} width={18} height={18} rx={2.5} fill={BrandColors.onBrand} />
      {/* Cutout person silhouette */}
      <Circle cx={12} cy={10.5} r={2.6} fill={BrandColors.base200} />
      <Path
        d="M7.4 18.6c.7-2.2 2.4-3.4 4.6-3.4s3.9 1.2 4.6 3.4"
        fill={BrandColors.base200}
      />
    </Svg>
  );
}

export default function NavBar() {
  const router = useRouter();
  const pathname = usePathname();
  const [isFocused, setIsFocused] = useState(true);
  const insets = useSafeAreaInsets();

  // Remember the tab this NavBar instance was mounted on so an outgoing
  // background screen whose `usePathname()` updates before blur cannot clobber
  // `lastFocusedTabId` / `lastFocusedPillLeft` for the incoming screen.
  const ownTabIdRef = useRef<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, []),
  );

  // The bar grows with the home-indicator area, so the labels sit above it
  // instead of behind it. A small floor keeps it from looking cramped on
  // phones that have no indicator at all.
  const bottomInset = Math.max(insets.bottom, 10);

  const [tabCenters, setTabCenters] = useState<Record<string, number>>(() => ({
    ...cachedTabCenters,
  }));

  const activeItem = navItems.find(
    (item) => !item.isCentral && (pathname === item.path || pathname.startsWith(`${item.path}/`)),
  );
  const activeCenter = activeItem ? tabCenters[activeItem.id] : undefined;
  const targetLeft = activeCenter !== undefined ? activeCenter - PILL_WIDTH / 2 : null;

  // Start at the previous tab's position (whether left or right) so there is
  // never a flash at x = 0 before the spring begins.
  const [pillX] = useState(
    () => new Animated.Value(lastFocusedPillLeft ?? targetLeft ?? 0),
  );

  useEffect(() => {
    if (!isFocused || targetLeft === null || !activeItem) return;

    if (ownTabIdRef.current === null) {
      ownTabIdRef.current = activeItem.id;
    } else if (ownTabIdRef.current !== activeItem.id) {
      // `usePathname()` changed globally because we are navigating away from this screen;
      // let the destination screen's NavBar own the transition instead of clobbering it.
      return;
    }

    const fromLeft = lastFocusedPillLeft;
    const switchedTab = lastFocusedTabId !== null && lastFocusedTabId !== activeItem.id;

    if (switchedTab && fromLeft !== null && Math.abs(fromLeft - targetLeft) > 0.5) {
      pillX.setValue(fromLeft);
      Animated.spring(pillX, {
        toValue: targetLeft,
        damping: 22,
        stiffness: 240,
        mass: 0.8,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    } else {
      pillX.setValue(targetLeft);
    }

    lastFocusedPillLeft = targetLeft;
    lastFocusedTabId = activeItem.id;
  }, [isFocused, targetLeft, activeItem, pillX]);

  const handleTabLayout = (id: string) => (event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout;
    // Hidden stack screens on web report width 0; ignore so cached positions stay accurate.
    if (width <= 0) return;
    const center = x + width / 2;
    cachedTabCenters[id] = center;
    setTabCenters((prev) => {
      if (prev[id] !== undefined && Math.abs(prev[id] - center) < 0.5) return prev;
      return { ...prev, [id]: center };
    });
  };

  return (
    <View style={[styles.shell, { paddingBottom: bottomInset }]}>
      <View style={styles.container}>
        {targetLeft !== null && (
          <Animated.View
            pointerEvents="none"
            style={[styles.slidingPill, { transform: [{ translateX: pillX }] }]}
          />
        )}

        {navItems.map((item) => {
          // A tab stays lit on its own sub-pages too, so /profile/payments keeps
          // the Profile tab lit.
          const isExact = pathname === item.path;
          const isActive = isExact || pathname.startsWith(`${item.path}/`);
          const color = isActive ? BrandColors.heading : BrandColors.secondary;

          const go = () => {
            // Only skip if already on the exact tab root; tapping Trips from
            // /trips/[tripId] or Profile from /profile/statistics returns to the tab root.
            if (isExact) return;
            if (targetLeft !== null && activeItem) {
              lastFocusedPillLeft = targetLeft;
              lastFocusedTabId = activeItem.id;
            }
            if (item.isCentral) {
              router.push(item.path as any);
            } else {
              router.navigate(item.path as any);
            }
          };

          if (item.isCentral) {
            return (
              <TouchableOpacity
                key={item.id}
                style={styles.scanWrapper}
                activeOpacity={0.85}
                onPress={go}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: isActive }}
              >
                <View style={[styles.scanContainer, isActive && styles.activeScanContainer]}>
                  <item.Icon color={BrandColors.onBrand} size={26} />
                </View>
              </TouchableOpacity>
            );
          }

          return (
            <TouchableOpacity
              key={item.id}
              style={styles.navItem}
              activeOpacity={0.7}
              onPress={go}
              onLayout={handleTabLayout(item.id)}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: isActive }}
            >
              <View style={styles.iconPill}>
                {isActive && item.id === 'home' ? (
                  <SolidHomeIcon size={22} />
                ) : isActive && item.id === 'friends' ? (
                  <SolidFriendsIcon size={22} />
                ) : (
                  <item.Icon
                    color={isActive ? BrandColors.onBrand : color}
                    fill={isActive ? BrandColors.onBrand : 'none'}
                    size={22}
                  />
                )}
              </View>
              <Text style={[styles.title, { color }]} numberOfLines={1}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  shell: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: BrandColors.background,
    paddingTop: 8,
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: BrandColors.border,
    // A soft shadow instead of a hard line, so the bar lifts off the page
    // rather than looking like a divider drawn on it.
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 12,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-around',
    width: '100%',
    maxWidth: MaxContentWidth,
    position: 'relative',
  },
  slidingPill: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: PILL_WIDTH,
    height: 30,
    borderRadius: 15,
    backgroundColor: BrandColors.base200,
  },
  navItem: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    flex: 1,
  },
  iconPill: {
    width: PILL_WIDTH,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  title: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 10,
  },
  scanWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    // Shell has paddingTop 8 and scanContainer is 56px tall (half = 28px),
    // so -36 centers the button right on the top edge of the navigation bar.
    marginTop: -36,
  },
  scanContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: BrandColors.base50,
    width: 56,
    height: 56,
    borderRadius: 28,
    shadowColor: BrandColors.base700,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 8,
  },
  activeScanContainer: {
    borderWidth: 3,
    borderColor: BrandColors.base700,
  },
}));
