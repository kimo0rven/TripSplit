import { BrandColors, Spacing } from '@/constants/theme';
import { useEffect, useState } from 'react';
import { Animated, Platform, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

interface ListSkeletonProps {
  rows?: number;
  rowHeight?: number;
}

/** Pulsing grey rows shown in place of a list while it loads. */
export default function ListSkeleton({ rows = 4, rowHeight = 64 }: ListSkeletonProps) {
  const [pulse] = useState(() => new Animated.Value(0.4));

  useEffect(() => {
    const native = Platform.OS !== 'web';
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: native }),
        Animated.timing(pulse, { toValue: 0.4, duration: 700, useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.wrap} accessibilityRole="progressbar" accessibilityLabel="Loading">
      {Array.from({ length: rows }).map((_, index) => (
        <Animated.View key={index} style={[styles.row, { height: rowHeight, opacity: pulse }]} />
      ))}
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: { gap: Spacing.two, width: '100%' },
  row: { backgroundColor: BrandColors.border, borderRadius: 14 },
}));
