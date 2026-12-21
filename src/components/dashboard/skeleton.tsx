import { BrandColors, Spacing } from '@/constants/theme';
import { useEffect, useState } from 'react';
import { Animated, Platform, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

/** Grey pulsing blocks shown while the dashboard loads. */
export default function DashboardSkeleton() {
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
    <View style={styles.wrap}>
      {[72, 88, 56, 120].map((height, index) => (
        <Animated.View key={index} style={[styles.block, { height, opacity: pulse }]} />
      ))}
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: { gap: Spacing.three },
  block: { backgroundColor: BrandColors.border, borderRadius: 16 },
}));
