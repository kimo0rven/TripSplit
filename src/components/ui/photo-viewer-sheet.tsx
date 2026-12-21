import { useBottomSheetHost } from '@/components/ui/bottom-sheet';
import SmartImage from '@/components/ui/smart-image';
import { themedStyles } from '@/constants/themed-styles';
import { BrandColors, Spacing } from '@/constants/theme';
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

interface PhotoViewerSheetProps {
  /** Currently viewed image URI, or null when closed. */
  uri: string | null;
  /** Full list of image URIs in this set, so users can tap thumbnails to switch. */
  uris?: string[];
  /** Called when the user picks a different thumbnail in the set. */
  onSelect?: (uri: string) => void;
  title?: string;
  /** Optional trip id hint forwarded to SmartImage when renewing member QR URLs. */
  tripId?: string;
  onClose: () => void;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Stacked bottom sheet rendered inside an open BottomSheet's `overlay` slot.
 *
 * Because it lives inside the parent BottomSheet's Modal, it always appears
 * cleanly on top across Web, iOS, and Android (avoiding sibling-Modal z-order
 * bugs where the image ended up behind the sheet).
 */
export default function PhotoViewerSheet({
  uri,
  uris,
  onSelect,
  title = 'Receipt photo',
  tripId,
  onClose,
}: PhotoViewerSheetProps) {
  const host = useBottomSheetHost();
  const { height: winH } = useWindowDimensions();
  const visible = Boolean(uri);
  const [shownUri, setShownUri] = useState<string | null>(uri);
  const [backdrop] = useState(() => new Animated.Value(visible ? 1 : 0));
  const [translateY] = useState(() => new Animated.Value(visible ? 0 : 340));
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!visible || !host) return;
    return host.registerOverlay(() => onCloseRef.current());
  }, [visible, host]);

  useEffect(() => {
    if (uri) {
      setShownUri(uri);
      backdrop.setValue(0);
      translateY.setValue(340);
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(translateY, {
          toValue: 0,
          damping: 26,
          stiffness: 280,
          mass: 0.9,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    } else if (shownUri) {
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 0,
          duration: 150,
          easing: Easing.in(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(translateY, {
          toValue: 360,
          duration: 170,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(({ finished }) => {
        if (finished) setShownUri(null);
      });
    }
  }, [uri, shownUri, backdrop, translateY]);

  if (!shownUri) return null;

  const list = uris && uris.length > 0 ? uris : [shownUri];
  const activeIndex = list.indexOf(shownUri);
  const headerTitle =
    list.length > 1 && activeIndex >= 0 ? `${title} (${activeIndex + 1} of ${list.length})` : title;
  const imageHeight = Math.min(Math.max(winH * 0.52, 260), 540);

  return (
    <View style={styles.root} pointerEvents="box-none">
      <Animated.View
        style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}
        pointerEvents="none"
      />
      <Pressable
        style={styles.dismissArea}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close photo viewer"
      />
      <Animated.View style={[styles.sheetWrap, { transform: [{ translateY }] }]}>
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <View style={styles.grabber} />
          <View style={styles.headerRow}>
            <Text style={styles.title} numberOfLines={1}>
              {headerTitle}
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => [styles.closePill, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Close image"
            >
              <X size={16} color={BrandColors.primary} />
              <Text style={styles.closePillText}>Close</Text>
            </Pressable>
          </View>

          <View style={[styles.imageFrame, { height: imageHeight }]}>
            <SmartImage uri={shownUri} tripId={tripId} style={styles.image} contentFit="contain" />
          </View>

          {list.length > 1 && onSelect && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.thumbScroll}
              contentContainerStyle={styles.thumbStrip}
            >
              {list.map((itemUri) => {
                const selected = itemUri === shownUri;
                return (
                  <Pressable
                    key={itemUri}
                    onPress={() => onSelect(itemUri)}
                    style={[styles.thumbWrap, selected && styles.thumbWrapSelected]}
                    accessibilityRole="imagebutton"
                  >
                    <SmartImage uri={itemUri} tripId={tripId} style={styles.thumb} contentFit="cover" />
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.footerCloseBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <X size={16} color={BrandColors.onBrand} />
            <Text style={styles.footerCloseText}>Close photo</Text>
          </Pressable>
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}

const styles = themedStyles(() => ({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    zIndex: 30,
  },
  backdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  dismissArea: {
    flex: 1,
  },
  sheetWrap: {
    maxHeight: '94%',
  },
  sheet: {
    backgroundColor: BrandColors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: Spacing.three,
    gap: Spacing.three,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: BrandColors.border,
    marginTop: Spacing.two,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  title: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 17,
    color: BrandColors.primary,
  },
  closePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: BrandColors.inputField,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  closePillText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  imageFrame: {
    width: '100%',
    borderRadius: 16,
    backgroundColor: '#000000',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  thumbScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  thumbStrip: {
    alignItems: 'center',
    gap: Spacing.two,
  },
  thumbWrap: {
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  thumbWrapSelected: {
    borderColor: BrandColors.base50,
  },
  thumb: {
    width: 56,
    height: 56,
  },
  footerCloseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    backgroundColor: BrandColors.base50,
    borderRadius: 14,
    paddingVertical: 13,
  },
  footerCloseText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.onBrand,
  },
  pressed: {
    opacity: 0.78,
  },
}));
