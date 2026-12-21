import { BrandColors } from '@/constants/theme';
import { Eye, EyeOff, Lock, LucideIcon, Mail } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

interface UserInputFieldProps {
  title: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  secureTextEntry?: boolean;
  keyboardType?: 'default' | 'email-address' | 'numeric';
  leftIcon?: LucideIcon;
  /** Turns the box into a taller one that wraps, for notes and longer text. */
  multiline?: boolean;
  /** How tall that taller box starts, in pixels. */
  minHeight?: number;
  /** False shows the value as read-only, greyed out. */
  editable?: boolean;
}

export default function UserInputField({
  title,
  placeholder,
  value,
  onChangeText,
  secureTextEntry = false,
  keyboardType,
  leftIcon: LeftIconComponent,
  multiline = false,
  minHeight,
  editable = true,
}: UserInputFieldProps) {
  const [isPasswordHidden, setIsPasswordHidden] = useState(secureTextEntry);
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View style={styles.contentWrapper}>
      <Text style={styles.label}>{title}</Text>

      <View style={styles.inputContainer}>
        {LeftIconComponent && (
          <View style={styles.leftIconContainer}>
            <LeftIconComponent size={18} color={BrandColors.secondary} />
          </View>
        )}

        <TextInput
          style={[
            styles.fieldStyle,
            isFocused && styles.fieldStyleFocused,
            LeftIconComponent ? styles.fieldWithLeftIcon : null,
            secureTextEntry ? styles.fieldWithRightIcon : null,
            multiline ? styles.fieldStyleMultiline : null,
            multiline && minHeight ? { minHeight } : null,
            !editable ? styles.fieldReadOnly : null,
          ]}
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
          editable={editable}
          placeholder={placeholder}
          placeholderTextColor={BrandColors.secondary}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={isPasswordHidden}
          keyboardType={keyboardType}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
        />

        {secureTextEntry && (
          <Pressable
            onPress={() => setIsPasswordHidden(!isPasswordHidden)}
            style={styles.rightIconContainer}
            hitSlop={8}
          >
            {isPasswordHidden ? (
              <EyeOff size={18} color={BrandColors.secondary} />
            ) : (
              <Eye size={18} color={BrandColors.secondary} />
            )}
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function EmailField({
  title,
  placeholder,
  value,
  onChangeText,
  editable,
}: UserInputFieldProps) {
  return (
    <UserInputField
      title={title}
      placeholder={placeholder}
      value={value}
      onChangeText={onChangeText}
      keyboardType="email-address"
      leftIcon={Mail}
      editable={editable}
    />
  );
}

export function TextField({
  title,
  placeholder,
  value,
  onChangeText,
  keyboardType = 'default',
  multiline,
  minHeight,
  editable,
}: UserInputFieldProps) {
  return (
    <UserInputField
      title={title}
      placeholder={placeholder}
      value={value}
      onChangeText={onChangeText}
      keyboardType={keyboardType}
      multiline={multiline}
      minHeight={minHeight}
      editable={editable}
    />
  );
}

export function TextfieldLeftIcon({
  title,
  placeholder,
  value,
  leftIcon,
  onChangeText,
  keyboardType,
  editable,
}: UserInputFieldProps) {
  return (
    <UserInputField
      title={title}
      placeholder={placeholder}
      value={value}
      onChangeText={onChangeText}
      leftIcon={leftIcon}
      keyboardType={keyboardType}
      editable={editable}
    />
  );
}

export function PasswordField({
  title,
  placeholder,
  value,
  onChangeText,
  editable,
}: UserInputFieldProps) {
  return (
    <UserInputField
      title={title}
      placeholder={placeholder}
      value={value}
      onChangeText={onChangeText}
      secureTextEntry={true}
      leftIcon={Lock}
      editable={editable}
    />
  );
}

const styles = themedStyles(() => ({
  fieldReadOnly: {
    color: BrandColors.primary,
    opacity: 0.7,
  },
  contentWrapper: {
    width: '100%',
  },
  label: {
    fontSize: 14,
    color: BrandColors.primary,
    marginBottom: 6,
    fontFamily: 'PlusJakartaSans-Bold',
  },
  inputContainer: {
    position: 'relative',
    width: '100%',
    justifyContent: 'center',
  },
  fieldText: {
    fontFamily: 'PlusJakartaSans-Regular',
  },
  leftIconContainer: {
    position: 'absolute',
    left: 12,
    zIndex: 1,
  },
  rightIconContainer: {
    position: 'absolute',
    right: 12,
    zIndex: 1,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fieldStyle: {
    backgroundColor: BrandColors.inputField,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 14,
    color: BrandColors.primary,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  fieldStyleFocused: {
    borderColor: BrandColors.primary,
  },
  fieldWithLeftIcon: {
    paddingLeft: 40,
  },
  fieldWithRightIcon: {
    paddingRight: 40,
  },
  fieldStyleMultiline: {
    paddingTop: 12,
    minHeight: 96,
  },
}));
