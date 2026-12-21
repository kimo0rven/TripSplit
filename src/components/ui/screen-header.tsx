import BackButton from '@/components/Button/back-button';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { themedStyles } from '@/constants/themed-styles';
import { type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  right?: ReactNode;
}

/**
 * Centered sub-screen header with a safe-area-aware back button.
 *
 * Uses a normal flex row (instead of absolute `top: 34`) and `useSafeAreaInsets`
 * so the back button never sits under the iPhone Dynamic Island / status bar
 * clock in iOS Add-to-Home-Screen mode and never gets covered by content below.
 */
export default function ScreenHeader({ title, subtitle, onBack, right }: ScreenHeaderProps) {
  const insets = useSafeAreaInsets();
  const topPad = Math.max(insets.top + Spacing.two, Spacing.four);

  return (
    <View style={[styles.shell, { paddingTop: topPad }]}>
      <View style={styles.row}>
        <View style={styles.side}>
          <BackButton onPress={onBack} />
        </View>
        <View style={styles.center}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {!!subtitle && (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          )}
        </View>
        <View style={[styles.side, styles.sideRight]}>{right}</View>
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  shell: {
    width: '100%',
    backgroundColor: BrandColors.background,
    paddingBottom: Spacing.one,
    paddingHorizontal: Spacing.three,
    zIndex: 2,
  },
  row: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: Spacing.one,
  },
  side: {
    width: 44,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  sideRight: {
    alignItems: 'flex-end',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  title: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 20,
    color: BrandColors.primary,
    textAlign: 'center',
  },
  subtitle: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
    textAlign: 'center',
  },
}));
