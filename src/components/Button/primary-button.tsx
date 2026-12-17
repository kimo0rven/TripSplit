import { BrandColors, isBrandYellow, Spacing } from '@/constants/theme';
import { useState } from 'react';
import { Animated, Platform, Pressable, Text } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

interface PrimaryButtonProps {
  title: string;
  onPress: () => void;
  buttonColor: string;
  textColor: string;
  borderColor: string;
  borderWidth: number;
  disabled?: boolean;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export default function PrimaryButton({
  onPress,
  title,
  buttonColor,
  textColor,
  borderColor,
  borderWidth,
  disabled = false,
}: PrimaryButtonProps) {
  const [scale] = useState(() => new Animated.Value(1));

  const pressIn = () => {
    Animated.spring(scale, {
      toValue: 0.97,
      damping: 18,
      stiffness: 350,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  const pressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      damping: 16,
      stiffness: 300,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        disabled={disabled}
        style={[
          styles.button,
          { backgroundColor: buttonColor },
          { borderColor: borderColor },
          { borderWidth: borderWidth },
          disabled && styles.disabled,
        ]}
        onPress={onPress}
        onPressIn={pressIn}
        onPressOut={pressOut}
      >
        {/* On the brand yellow the text is always dark, in light and dark mode. */}
        <Text
          style={[
            styles.buttonText,
            { color: isBrandYellow(buttonColor) ? BrandColors.onBrand : textColor },
          ]}
        >
          {title}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  button: {
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    borderRadius: 15,
  },
  buttonText: {
    fontFamily: 'PlusJakartaSans-Bold',
    color: BrandColors.background,
    fontSize: 14,
  },
  disabled: {
    opacity: 0.6,
  },
}));
