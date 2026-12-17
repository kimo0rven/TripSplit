import { BrandColors, Spacing } from '@/constants/theme';
import { ReactNode, useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { themedStyles } from '@/constants/themed-styles';

interface BottomSheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/** A tall card that slides up from the bottom, used for all the trip forms. */
export default function BottomSheet({
  visible,
  title,
  onClose,
  children,
  footer,
}: BottomSheetProps) {
  const [mounted, setMounted] = useState(visible);
  const [backdrop] = useState(() => new Animated.Value(visible ? 1 : 0));
  const [translateY] = useState(() => new Animated.Value(visible ? 0 : 320));

  useEffect(() => {
    if (visible) {
      setMounted(true);
      backdrop.setValue(0);
      translateY.setValue(320);
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 1,
          duration: 200,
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
    } else if (mounted) {
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 0,
          duration: 160,
          easing: Easing.in(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(translateY, {
          toValue: 340,
          duration: 180,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, mounted, backdrop, translateY]);

  if (!mounted) return null;

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {/*
        The keyboard handler wraps the whole overlay, not just the card, so the
        card is lifted above the keyboard instead of being covered by it. A
        modal on Android is its own window and does not resize with the
        keyboard, so it needs this on both platforms.
      */}
      <KeyboardAvoidingView
        style={styles.overlayWrapper}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        <View style={styles.overlay}>
          <Animated.View
            style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}
            pointerEvents="none"
          />
          <Pressable style={styles.dismissArea} onPress={onClose} />
          <Animated.View style={[styles.sheetWrap, { transform: [{ translateY }] }]}>
            <SafeAreaView edges={['bottom']} style={styles.sheet}>
              <View style={styles.grabber} />
              <View style={styles.headerRow}>
                <Text style={styles.title} numberOfLines={1}>
                  {title}
                </Text>
                <Pressable onPress={onClose} hitSlop={10} style={styles.closeButton}>
                  <Text style={styles.closeText}>Close</Text>
                </Pressable>
              </View>
              {children}
              {footer ? <View style={styles.footer}>{footer}</View> : null}
            </SafeAreaView>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  overlayWrapper: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.38)',
  },
  dismissArea: {
    flex: 1,
  },
  sheetWrap: {
    maxHeight: '92%',
  },
  sheet: {
    backgroundColor: BrandColors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: Spacing.three,
    maxHeight: '100%',
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: BrandColors.border,
    marginTop: Spacing.two,
    marginBottom: Spacing.two,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.two,
  },
  title: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 18,
    color: BrandColors.primary,
    flex: 1,
  },
  closeButton: {
    paddingHorizontal: Spacing.two,
  },
  closeText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 14,
    color: BrandColors.secondary,
  },
  footer: {
    paddingTop: Spacing.three,
    gap: Spacing.two,
  },
}));
