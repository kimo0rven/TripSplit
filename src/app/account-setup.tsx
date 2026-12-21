import Back from '@/components/Button/back-button';
import PrimaryButton from '@/components/Button/primary-button';
import BigButtonOptions from '@/components/ui/big-button-options';
import { TextField } from '@/components/ui/text-input-field';
import { auth } from '@/config/firebase';
import { currencies } from '@/constants/currencies';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { updateAuthProfile, updateUserData } from '@/services/Firebase/userService';
import { registerPushToken } from '@/services/reminders/push';
import { uploadAvatar } from '@/services/Supabase/storageService';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { Camera, Check, Plus, Users } from 'lucide-react-native';
import { useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { themedStyles } from '@/constants/themed-styles';

const TOTAL_STEPS = 4;
const CURRENCIES = currencies;

export default function AccountSetup() {
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState(1);
  const [fullname, setFullname] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [selectedCurrency, setSelectedCurrency] = useState<string>('PHP');
  const [avatarUri, setAvatarUri] = useState<string | null>(null);

  const hasFullname = fullname.trim().length > 0;
  const pickImage = async () => {
    setSaveError('');
    try {
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permissionResult.granted) {
        setSaveError('Permission to access your photo library is needed to pick a profile photo.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      const uri = result.assets?.[0]?.uri;
      if (!result.canceled && uri) {
        setAvatarUri(uri);
      }
    } catch (err) {
      console.error('Could not open photo library:', err);
      setSaveError('Could not open your photo library. Please try again.');
    }
  };

  /**
   * The notifications step: shows the system prompt, then moves on whatever
   * the answer. If the phone already refused it (Android then never shows the
   * prompt again), it says so and offers the phone's settings instead.
   */
  const [askingNotifications, setAskingNotifications] = useState(false);
  /** 'blocked' when the phone will no longer show the notification prompt. */
  const [notificationNote, setNotificationNote] = useState<'' | 'blocked'>('');

  const handleEnableNotifications = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid || askingNotifications) return;
    setNotificationNote('');
    setAskingNotifications(true);
    try {
      const result = await registerPushToken(uid, { ask: true });
      if (result === 'blocked') {
        setNotificationNote('blocked');
        return;
      }
      setCurrentStep((step) => step + 1);
    } finally {
      setAskingNotifications(false);
    }
  };

  const handleContinue = async () => {
    if (saving || askingNotifications) return;
    if (currentStep === 1 && !hasFullname) return;
    if (currentStep === 3) {
      await handleEnableNotifications();
      return;
    }

    if (currentStep < TOTAL_STEPS) {
      setCurrentStep((step) => step + 1);
      return;
    }

    setSaving(true);
    setSaveError('');

    try {
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error('No user is signed in.');

      // The photo is a nice-to-have: if the upload fails, keep going so
      // the profile still saves and setup can finish.
      let photoURL: string | undefined;
      if (avatarUri) {
        try {
          photoURL = await uploadAvatar(avatarUri, uid);
        } catch (uploadErr) {
          console.warn('Avatar upload failed, continuing without a photo:', uploadErr);
          photoURL = undefined;
        }
      }

      // Saving the name is what lets the app leave the setup screen, so it
      // must not fail because of the photo or the currency.
      try {
        await updateAuthProfile({
          displayName: fullname.trim(),
          ...(photoURL ? { photoURL } : {}),
        });
      } catch (profileErr) {
        if (!photoURL) throw profileErr;
        await updateAuthProfile({ displayName: fullname.trim() });
      }

      // The default currency and the name are optional extras; a failure here
      // should not stop the user from finishing setup. The name still has to be
      // written to the database, otherwise friends see "Friend" instead of it.
      try {
        await updateUserData({
          fullname: fullname.trim(),
          currency: selectedCurrency,
          ...(photoURL ? { photoURL } : {}),
        });
      } catch (profileErr) {
        console.warn('Could not save your name and default currency:', profileErr);
      }

      router.replace('/dashboard');
    } catch (err) {
      console.error('Failed to save account setup:', err);
      setSaveError('Something went wrong saving your profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = () => {
    if (saving || askingNotifications) return;
    if (currentStep < TOTAL_STEPS) {
      setCurrentStep((step) => step + 1);
      return;
    }

    router.replace('/dashboard');
  };

  const handleBack = () => {
    setCurrentStep((step) => Math.max(1, step - 1));
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 1:
        return (
          <>
            <Text style={styles.title}>Set up your profile</Text>
            <Text style={styles.subtitle}>
              This is how friends will recognize you when you split expenses together.
            </Text>
            <Pressable
              accessibilityLabel="Upload profile picture"
              accessibilityRole="button"
              onPress={pickImage}
              style={styles.avatarButton}
            >
              {avatarUri ? (
                <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
              ) : (
                <Camera color={BrandColors.secondary} size={32} strokeWidth={1.75} />
              )}
              <View style={styles.addAvatarButton}>
                <Plus color={BrandColors.onBrand} size={18} strokeWidth={2.5} />
              </View>
            </Pressable>

            <TextField
              title="Full Name"
              placeholder="e.g Alex Rivera"
              value={fullname}
              onChangeText={setFullname}
            />
          </>
        );
      case 2:
        return (
          <>
            <Text style={styles.title}>Default Currency</Text>
            <Text style={styles.subtitle}>
              We'll use this for new trips and your spending totals. You can change it per trip
              anytime.
            </Text>
            <BigButtonOptions
              choices={CURRENCIES}
              selectedValue={selectedCurrency}
              onSelect={(currency) => setSelectedCurrency(currency.value)}
            />
          </>
        );
      case 3:
        return (
          <View style={{ gap: Spacing.five }}>
            <View style={styles.topLayer}>
              <View style={styles.bellContainer}>
                <Users size={32} color={BrandColors.info} />
              </View>
            </View>
            <View>
              <Text style={styles.title}>Stay in the loop</Text>
              <Text style={styles.subtitle}>
                Turn on notifications so you never miss when someone adds an expense or settles up.
              </Text>
            </View>
            <View style={styles.tipsWrapper}>
              <View style={styles.tipContainer}>
                <Check color={BrandColors.success} />
                <Text style={styles.tipText}>New expenses added to your trips</Text>
              </View>
              <View style={styles.tipContainer}>
                <Check color={BrandColors.success} />
                <Text style={styles.tipText}>Payment reminders and confirmations</Text>
              </View>
              <View style={styles.tipContainer}>
                <Check color={BrandColors.success} />
                <Text style={styles.tipText}>Trip invites from friends</Text>
              </View>
            </View>
          </View>
        );
      default:
        return (
          <>
            <View style={styles.allSetContainer}>
              <View style={styles.allSetIconContainer}>
                <Check size={32} color={BrandColors.success} />
              </View>
              <View>
                <Text style={styles.allSet}>You're all set!</Text>
              </View>
            </View>
          </>
        );
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.contentWrapper}>
            <View style={styles.topSection}>
              <View style={styles.topBar}>
                {currentStep > 1 && (
                  <View style={styles.backButtonContainer}>
                    <Back onPress={handleBack} />
                  </View>
                )}

                <View style={styles.steps}>
                  {Array.from({ length: TOTAL_STEPS }, (_, index) => {
                    const step = index + 1;
                    return (
                      <View
                        key={step}
                        style={[
                          styles.step,
                          step === currentStep ? styles.activeStep : styles.inactiveStep,
                        ]}
                      />
                    );
                  })}
                </View>

                {currentStep === 3 && (
                  <Pressable style={styles.skipButton} onPress={handleSkip}>
                    <Text style={styles.skipText}>Skip</Text>
                  </Pressable>
                )}
              </View>

              <View style={styles.sectionContainer}>{renderStepContent()}</View>
            </View>

            <View style={styles.continueSection}>
              {!!saveError && <Text style={styles.saveErrorText}>{saveError}</Text>}
              {currentStep === 3 && notificationNote === 'blocked' && (
                <Text style={styles.saveErrorText}>
                  Notifications are turned off for TripSplit on this phone.{' '}
                  <Text style={styles.settingsLink} onPress={() => void Linking.openSettings()}>
                    Open settings
                  </Text>{' '}
                  to turn them on, then tap Try again.
                </Text>
              )}
              <PrimaryButton
                onPress={handleContinue}
                title={
                  saving
                    ? 'Saving...'
                    : currentStep === 3
                      ? askingNotifications
                        ? 'Asking…'
                        : notificationNote === 'blocked'
                          ? 'Try again'
                          : 'Enable Notifications'
                      : currentStep === TOTAL_STEPS
                        ? 'Finish'
                        : 'Continue'
                }
                buttonColor={BrandColors.base50}
                textColor={BrandColors.onBrand}
                borderColor={BrandColors.base50}
                borderWidth={0}
                disabled={saving || askingNotifications || (currentStep === 1 && !hasFullname)}
              />
              {currentStep === 3 && (
                <Pressable style={styles.notNowButton} onPress={handleSkip}>
                  <Text style={styles.notNowText}>Not Now</Text>
                </Pressable>
              )}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  settingsLink: {
    fontFamily: 'PlusJakartaSans-Bold',
    color: BrandColors.info,
    textDecorationLine: 'underline',
  },
  safeArea: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  flex: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BrandColors.background,
    padding: 24,
  },
  contentWrapper: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.one,
    justifyContent: 'space-between',
    gap: Spacing.five,
  },
  topBar: {
    width: '100%',
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  topSection: {
    width: '100%',
    gap: Spacing.five,
  },
  steps: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  step: {
    height: 8,
    borderRadius: 4,
  },
  activeStep: {
    width: 32,
    backgroundColor: BrandColors.base50,
  },
  inactiveStep: {
    width: 8,
    backgroundColor: BrandColors.disabled,
  },
  skipButton: {
    position: 'absolute',
    right: 0,
    paddingVertical: Spacing.one,
  },
  backButtonContainer: {
    position: 'absolute',
    left: -Spacing.two,
    zIndex: 1,
  },
  sectionContainer: {
    alignItems: 'stretch',
    gap: Spacing.two,
  },
  avatarButton: {
    width: 100,
    height: 100,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 64,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: BrandColors.disabled,
    backgroundColor: BrandColors.surfaceAlt,
    position: 'relative',
    marginVertical: Spacing.two,
  },
  addAvatarButton: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 36,
    height: 36,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BrandColors.base50,
    borderWidth: 3,
    borderColor: BrandColors.background,
    overflow: 'visible',
  },
  avatarImage: {
    width: 100,
    height: 100,
    borderRadius: 50,
  },
  continueSection: {
    width: '100%',
    alignItems: 'stretch',
  },
  saveErrorText: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 13,
    color: '#FF4D4D',
    textAlign: 'center',
    marginBottom: Spacing.two,
  },
  title: {
    fontFamily: 'PlusJakartaSans-Bold',
    color: BrandColors.primary,
    fontSize: 24,
    textAlign: 'center',
  },
  subtitle: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 14,
    color: BrandColors.secondary,
    textAlign: 'center',
  },
  skipText: {
    fontFamily: 'PlusJakartaSans-Medium',
    color: BrandColors.secondary,
    fontSize: 14,
  },
  topLayer: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  bellContainer: {
    backgroundColor: BrandColors.infoBg,
    padding: 10,
    borderRadius: 15,
    width: 90,
    height: 90,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tipsWrapper: {
    gap: 10,
  },
  tipContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 15,
    backgroundColor: BrandColors.surfaceAlt,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  tipText: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 14,
    color: BrandColors.primary,
  },
  notNowButton: {
    paddingVertical: Spacing.two,
    alignItems: 'center',
  },
  notNowText: {
    fontFamily: 'PlusJakartaSans-Medium',
    color: BrandColors.secondary,
    fontSize: 14,
  },
  allSetContainer: {
    paddingTop: 150,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
  },
  allSetIconContainer: {
    backgroundColor: BrandColors.successBg,
    padding: 10,
    borderRadius: 15,
    width: 90,
    height: 90,
    justifyContent: 'center',
    alignItems: 'center',
  },
  allSet: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 32,
    color: BrandColors.primary,
  },
}));
