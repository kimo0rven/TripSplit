import ScreenHeader from '@/components/ui/screen-header';
import { useSafeBack } from '@/hooks/use-safe-back';
import PrimaryButton from '@/components/Button/primary-button';
import JoinTripSheet from '@/components/trip/join-trip-sheet';
import { TextField } from '@/components/ui/text-input-field';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { fetchTripPreview } from '@/services/Firebase/tripService';
import { savePendingJoinCode } from '@/services/joining/pendingJoinCodes';
import { isConnected } from '@/services/offline/offlineStore';
import { useAuth } from '@/services/Firebase/useAuth';
import { TripPreview } from '@/types/trips';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ticket } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

export default function JoinTripScreen() {
  const router = useRouter();
  const { currentUser } = useAuth();
  // A QR can open this screen with the code already filled in.
  const { code: codeParam } = useLocalSearchParams<{ code?: string }>();

  const [code, setCode] = useState((codeParam || '').toUpperCase());
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  /** Said when a code was kept for later because the phone is offline. */
  const [saved, setSaved] = useState('');
  const [preview, setPreview] = useState<TripPreview | null>(null);

  /**
   * Step one: look the code up without joining, so the person can see which
   * trip it is before they are added to it.
   */
  const handleLookUp = async (overrideCode?: string) => {
    const targetCode = (overrideCode ?? code).trim();
    if (!targetCode || joining) return;

    if (!currentUser?.uid) {
      await savePendingJoinCode(targetCode);
      router.replace('/auth/login');
      return;
    }

    setError('');
    setSaved('');

    // A code can only be looked up on the server. Offline, it is kept and
    // offered again on the dashboard once the phone is back online.
    if (!isConnected()) {
      await savePendingJoinCode(targetCode);
      setSaved(
        `You’re offline, so ${targetCode.toUpperCase()} was saved. Once you’re back online, it shows up on your dashboard to look up and join.`,
      );
      return;
    }

    setJoining(true);

    try {
      const found = await fetchTripPreview(targetCode);
      if (!found) {
        setError('That invite code is not valid. Please check it and try again.');
        return;
      }
      setPreview(found);
    } catch (err) {
      console.error('Failed to look up invite code:', err);
      setError('Could not check that code right now. Please try again.');
    } finally {
      setJoining(false);
    }
  };

  // A code that came from a QR link is synced into the box and looked up
  // straight away once signed in, including if another link arrives while mounted.
  const autoLookedUp = useRef('');
  useEffect(() => {
    const arrived = (codeParam || '').trim().toUpperCase();
    if (!arrived) return;
    setCode(arrived);
    if (autoLookedUp.current === arrived) return;
    if (!currentUser?.uid) return;

    autoLookedUp.current = arrived;
    void handleLookUp(arrived);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeParam, currentUser?.uid]);

  const handleBack = useSafeBack(currentUser ? '/dashboard' : '/');

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScreenHeader title="Join a Trip" onBack={handleBack} />

      <View style={styles.content}>
        <View style={styles.iconWrapper}>
          <Ticket size={32} color={BrandColors.onBrand} />
        </View>

        <View style={styles.textBlock}>
          <Text style={styles.title}>Got an invite code?</Text>
          <Text style={styles.subtitle}>
            Enter the code a friend shared with you to join their trip and start splitting expenses.
          </Text>
        </View>

        <TextField
          title="Invite code"
          placeholder="e.g. AB12CD"
          value={code}
          onChangeText={(text) => setCode(text.toUpperCase())}
        />

        {!!error && <Text style={styles.errorText}>{error}</Text>}
        {!!saved && <Text style={styles.savedText}>{saved}</Text>}

        <PrimaryButton
          title={joining ? 'Checking…' : !currentUser?.uid ? 'Sign in to join' : 'Find trip'}
          onPress={() => void handleLookUp()}
          buttonColor={BrandColors.base50}
          textColor={BrandColors.onBrand}
          borderColor={BrandColors.base50}
          borderWidth={0}
          disabled={!code.trim() || joining}
        />
      </View>

      {/* Step two: what the trip is, then join or ask the owner. */}
      <JoinTripSheet
        preview={preview}
        code={code}
        onClose={() => setPreview(null)}
        onJoined={(tripId) => {
          setPreview(null);
          router.replace(`/trips/${tripId}` as any);
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = themedStyles(() => ({
  flex: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  header: {
    paddingTop: 40,
    paddingHorizontal: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backWrapper: {
    position: 'absolute',
    left: 15,
    top: 34,
    zIndex: 1,
  },
  headerTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 20,
    color: BrandColors.primary,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'stretch',
    gap: Spacing.five,
    paddingHorizontal: 25,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingBottom: Spacing.six,
  },
  iconWrapper: {
    alignSelf: 'center',
    width: 80,
    height: 80,
    borderRadius: 20,
    backgroundColor: BrandColors.base400,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBlock: {
    alignItems: 'center',
    gap: Spacing.two,
  },
  title: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 24,
    color: BrandColors.primary,
    textAlign: 'center',
  },
  subtitle: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 14,
    color: BrandColors.secondary,
    textAlign: 'center',
  },
  savedText: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 13,
    color: BrandColors.primary,
    textAlign: 'center',
  },
  errorText: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 13,
    color: BrandColors.error,
    textAlign: 'center',
  },
}));
