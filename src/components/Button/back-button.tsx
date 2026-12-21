import { BrandColors, Spacing } from '@/constants/theme';
import { ArrowLeft } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

export default function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="Go back"
    >
      <View pointerEvents="none">
        <ArrowLeft size={22} color={BrandColors.primary} strokeWidth={2.2} />
      </View>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  button: {
    padding: Spacing.two,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.65,
  },
}));
