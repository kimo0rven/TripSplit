import Back from '@/components/Button/back-button';
import PrimaryButton from '@/components/Button/primary-button';
import Logo from '@/components/Logo/whitemode';
import { ThemedView } from '@/components/themed-view';
import { EmailField, PasswordField } from '@/components/ui/text-input-field';
import { BottomTabInset, BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { signUp } from '@/services/Firebase/authService';
import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

export default function SignUpScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isAgreed, setIsAgreed] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSignUp = async () => {
    if (loading) return;
    setError('');

    if (!email.trim() || !password || !confirmPassword) {
      setError('Please fill in all fields.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (!isAgreed) {
      setError('You must agree to the Terms and Conditions.');
      return;
    }

    setLoading(true);

    try {
      await signUp(email.trim(), password);
      // Verify the email first; the layout moves on to account setup after.
      router.replace({ pathname: '/verify-email', params: { sent: '1' } } as any);
    } catch (err: any) {
      console.error('Error during sign up:', err);
      setError(mapFirebaseError(err?.code));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.contentWrapper}>
            <View style={styles.backButtonContainer}>
              <Back
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/' as any))}
              />
            </View>

            <View style={styles.sectionContainer}>
              <Logo />
              <View style={styles.headerTextContainer}>
                <Text style={styles.subtitle}>Please enter your email & password to sign up</Text>
              </View>

              {!!error && <Text style={styles.errorText}>{error}</Text>}

              <EmailField
                title="Email"
                placeholder="Enter your email"
                value={email}
                onChangeText={(text) => setEmail(text)}
                keyboardType="email-address"
              />

              <PasswordField
                title="Password"
                placeholder="Enter your password"
                value={password}
                onChangeText={(text) => setPassword(text)}
                secureTextEntry={true}
              />

              <PasswordField
                title="Confirm Password"
                placeholder="Confirm your password"
                value={confirmPassword}
                onChangeText={(text) => setConfirmPassword(text)}
                secureTextEntry={true}
              />

              <View style={styles.termsContainer}>
                <Pressable
                  style={[styles.checkbox, isAgreed && styles.checkboxChecked]}
                  onPress={() => setIsAgreed(!isAgreed)}
                  hitSlop={8}
                >
                  {isAgreed && <Check size={12} color={BrandColors.onBrand} strokeWidth={3} />}
                </Pressable>

                <Text style={styles.termsText}>
                  I Agree to TripSplit <Text style={styles.termsLink}>Terms and Conditions</Text>
                </Text>
              </View>
            </View>

            <View style={styles.buttonContainer}>
              <PrimaryButton
                onPress={handleSignUp}
                title={loading ? 'Creating Account...' : 'Create Account'}
                buttonColor={BrandColors.base50}
                textColor={BrandColors.onBrand}
                borderColor={BrandColors.base50}
                borderWidth={0}
                disabled={loading}
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

function mapFirebaseError(code?: string): string {
  switch (code) {
    case 'auth/email-already-in-use':
      return 'That email is already registered.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your connection.';
    case 'auth/configuration-not-found':
      return 'Firebase Authentication is not configured. Enable Email/Password sign-in in the Firebase Console.';
    default:
      return 'Failed to create an account. Please try again.';
  }
}

const styles = themedStyles(() => ({
  container: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
  },
  contentWrapper: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.six,
    justifyContent: 'space-between',
    paddingBottom: BottomTabInset + Spacing.three,
  },
  backButtonContainer: {
    alignSelf: 'flex-start',
    marginBottom: Spacing.two,
  },
  sectionContainer: {
    alignItems: 'center',
    gap: Spacing.four,
    width: '100%',
  },
  headerTextContainer: {
    width: '100%',
    alignItems: 'flex-start',
  },
  subtitle: {
    fontFamily: 'PlusJakartaSans-Regular',
    color: BrandColors.secondary,
    textAlign: 'left',
    fontSize: 14,
  },
  errorText: {
    fontFamily: 'PlusJakartaSans-Regular',
    color: '#FF4D4D',
    fontSize: 14,
    textAlign: 'center',
    width: '100%',
  },
  termsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 10,
    marginTop: Spacing.one,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: BrandColors.base50,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  checkboxChecked: {
    backgroundColor: BrandColors.base50,
    borderColor: BrandColors.base50,
  },
  termsText: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 13,
    color: BrandColors.secondary,
    flexShrink: 1,
  },
  termsLink: {
    color: BrandColors.base50,
    fontFamily: 'PlusJakartaSans-Bold',
    textDecorationLine: 'underline',
  },
  buttonContainer: {
    width: '100%',
    marginTop: Spacing.four,
  },
}));
