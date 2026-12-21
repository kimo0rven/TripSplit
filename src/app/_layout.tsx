import LoadingScreen from '@/components/Loader/LoadingScreen';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import ErrorBoundary from '@/components/ui/error-boundary';
import { AuthProvider, useAuth } from '@/services/Firebase/useAuth';
import { OfflineProvider } from '@/services/offline/OfflineProvider';
import { useFonts } from 'expo-font';
import { Stack, usePathname, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { registerPushTokenOnce, tripIdFromNotification } from '@/services/reminders/push';
import { tidyMyData } from '@/services/Firebase/privateData';
import { BrandColors, FontAssets, isDarkTheme } from '@/constants/theme';
import { useThemeVersion } from '@/constants/themed-styles';
import { followAppearance } from '@/constants/appearance';
import { StatusBar } from 'expo-status-bar';
import { auth } from '@/config/firebase';
import { hasSeenOnboarding } from '@/utils/onboarding';
import { recordRoute, resetNavHistory } from '@/utils/navHistory';
import * as Notifications from 'expo-notifications';
import * as Updates from 'expo-updates';
import { AppState, Platform } from 'react-native';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';

SplashScreen.preventAutoHideAsync();

/**
 * Wraps every screen so that switching between light and dark redraws it
 * with the new colours. The key changes with the theme, which rebuilds the
 * screen's content but keeps where you are in the app.
 */
function ThemedScreen({ children }: { children: ReactNode }) {
  const themeVersion = useThemeVersion();
  return <Fragment key={themeVersion}>{children}</Fragment>;
}

const themedScreen = ({ children }: { children: ReactNode }) => (
  <ThemedScreen>{children}</ThemedScreen>
);

const MIN_LOADING_TIME = 1500;
const FORCE_LOADING_SCREEN = false;

function RootLayoutNav({
  fontsLoaded,
  fontError,
}: {
  fontsLoaded: boolean;
  fontError: Error | null;
}) {
  const router = useRouter();
  const segments = useSegments();
  const pathname = usePathname();

  const { currentUser, loading, mustVerifyEmail } = useAuth();
  const authInitialized = !loading;

  useEffect(() => {
    if (currentUser) {
      recordRoute(pathname);
    } else if (!loading) {
      resetNavHistory();
    }
  }, [pathname, currentUser, loading]);

  const [minTimeElapsed, setMinTimeElapsed] = useState(false);
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [onboardingSeen, setOnboardingSeen] = useState(true);
  const hasShownOnboardingRef = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setMinTimeElapsed(true);
    }, MIN_LOADING_TIME);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let active = true;
    void hasSeenOnboarding().then((seen) => {
      if (!active) return;
      setOnboardingSeen(seen);
      setOnboardingChecked(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const isReady =
    !FORCE_LOADING_SCREEN &&
    (fontsLoaded || !!fontError) &&
    minTimeElapsed &&
    authInitialized &&
    onboardingChecked;

  useEffect(() => {
    if (isReady) {
      SplashScreen.hideAsync();
    }
  }, [isReady]);

  useEffect(() => {
    if (!isReady) return;

    const inAuthGroup = segments[0] === 'auth' || !segments[0];
    const isAccountSetup = segments[0] === 'account-setup';
    const isVerifyEmail = segments[0] === 'verify-email';
    const isOnboarding = (segments[0] as string | undefined) === 'onboarding';
    const isJoinRoute =
      segments[0] === 'trips' && (segments[1] as string | undefined) === 'join';

    if (isOnboarding) {
      hasShownOnboardingRef.current = true;
      return;
    }

    if (currentUser) {
      // A new account verifies its email before anything else.
      if (mustVerifyEmail) {
        if (!isVerifyEmail) router.replace('/verify-email');
      } else if (!currentUser.displayName) {
        if (!isAccountSetup) {
          router.replace('/account-setup');
        }
      } else {
        if (inAuthGroup || isAccountSetup || isVerifyEmail) {
          router.replace('/dashboard');
        }
      }
    } else {
      // Let signed-out invite links (/trips/join?code=...) save their code and show the prompt.
      if (isJoinRoute) return;
      if (!onboardingSeen && !hasShownOnboardingRef.current) {
        hasShownOnboardingRef.current = true;
        router.replace('/onboarding' as any);
        return;
      }
      if (!inAuthGroup) {
        router.replace('/');
      }
    }
  }, [isReady, currentUser, mustVerifyEmail, onboardingSeen, segments]);

  const uid = currentUser?.uid;
  const readyForPush = Boolean(uid && currentUser?.displayName && !mustVerifyEmail);
  // Tidy private data on sign-in, and ask for notification permission once per
  // install once the user is past email verification & account setup.
  useEffect(() => {
    if (!uid) return;
    void tidyMyData(uid, auth.currentUser?.email).then(() => {
      if (readyForPush) return registerPushTokenOnce(uid);
    });
  }, [uid, readyForPush]);

  // Tapping a reminder opens the trip it is about.
  useEffect(() => {
    if (Platform.OS === 'web' || !uid) return;
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const tripId = tripIdFromNotification(response);
      if (tripId) router.push(`/trips/${tripId}` as any);
    });
    return () => subscription.remove();
  }, [uid, router]);

  // Redraws the status bar and page colour when the theme switches.
  useThemeVersion();

  // In "Same as phone", follow the phone when it switches between light and dark.
  useEffect(() => followAppearance(), []);

  // Listen to expo-updates' native state machine so updates downloaded on launch
  // (`checkAutomatically: ON_LOAD`) are never missed, AND keep checking when
  // returning to the foreground (at most once every 5 minutes).
  const { isUpdatePending, isUpdateAvailable } = Updates.useUpdates();
  const [webUpdateReady, setWebUpdateReady] = useState(false);
  const [otaUpdateReady, setOtaUpdateReady] = useState(false);
  const [otaDismissed, setOtaDismissed] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const webPromptedRef = useRef(false);
  const lastUpdateCheck = useRef(0);

  const otaEnabled = !__DEV__ && Platform.OS !== 'web' && Updates.isEnabled;
  const activeUpdatePrompt: 'ota' | 'web' | null =
    otaEnabled && (isUpdatePending || otaUpdateReady) && !otaDismissed
      ? 'ota'
      : webUpdateReady
        ? 'web'
        : null;

  // If native launch detected an available update that isn't downloaded yet, fetch it.
  useEffect(() => {
    if (!otaEnabled || !isUpdateAvailable || isUpdatePending) return;
    let active = true;
    void Updates.fetchUpdateAsync()
      .then((fetched) => {
        if (active && (fetched.isNew || fetched.isRollBackToEmbedded)) {
          setOtaUpdateReady(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [otaEnabled, isUpdateAvailable, isUpdatePending]);

  useEffect(() => {
    if (!otaEnabled) return;

    let active = true;
    const check = async () => {
      const now = Date.now();
      if (now - lastUpdateCheck.current < 5 * 60 * 1000) return;
      lastUpdateCheck.current = now;
      try {
        const result = await Updates.checkForUpdateAsync();
        if (result.isAvailable || result.isRollBackToEmbedded) {
          const fetched = await Updates.fetchUpdateAsync();
          if (active && (fetched.isNew || fetched.isRollBackToEmbedded)) {
            setOtaUpdateReady(true);
          }
        }
      } catch {
        // Offline or server unreachable; try again next time.
      }
    };

    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [otaEnabled]);

  // On Web / iOS Add-to-Home-Screen PWA, detect when a new service worker deploy
  // takes over so returning users get a clean prompt to refresh.
  useEffect(() => {
    if (__DEV__ || Platform.OS !== 'web') return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const sw = navigator.serviceWorker;
    const hadController = Boolean(sw.controller);
    let active = true;
    let lastWebCheck = 0;

    const notifyReady = () => {
      if (!active || webPromptedRef.current) return;
      webPromptedRef.current = true;
      setWebUpdateReady(true);
    };

    const onControllerChange = () => {
      if (hadController) notifyReady();
    };
    sw.addEventListener('controllerchange', onControllerChange);

    const checkWebUpdate = () => {
      const now = Date.now();
      if (now - lastWebCheck < 5 * 60 * 1000) return;
      lastWebCheck = now;
      sw.getRegistration()
        .then((reg) => {
          if (!reg) return;
          if (reg.waiting && hadController) {
            notifyReady();
            return;
          }
          void reg.update().catch(() => {});
        })
        .catch(() => {});
    };

    checkWebUpdate();
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkWebUpdate();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      active = false;
      sw.removeEventListener('controllerchange', onControllerChange);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, []);

  const handleApplyUpdate = async () => {
    if (applyingUpdate) return;
    setApplyingUpdate(true);
    try {
      if (activeUpdatePrompt === 'web') {
        if (typeof window !== 'undefined' && window.location?.reload) {
          window.location.reload();
        }
        return;
      }
      await Updates.reloadAsync();
    } catch {
      setApplyingUpdate(false);
      if (activeUpdatePrompt === 'web') setWebUpdateReady(false);
      else setOtaDismissed(true);
    }
  };

  if (!isReady) {
    return <LoadingScreen />;
  }

  return (
    <>
      {/* Light icons over the dark theme, dark icons over the light one. */}
      <StatusBar style={isDarkTheme() ? 'light' : 'dark'} />
      <Stack
        screenLayout={themedScreen}
        screenOptions={{
          headerShown: false,
          animation: 'fade',
          animationDuration: 150,
          // The page behind every screen, so a screen change never flashes white in the dark.
          contentStyle: { backgroundColor: BrandColors.background },
        }}
      >
        {/* Joining slides up as a full page, like a sheet that covers the screen. */}
        <Stack.Screen
          name="trips/join"
          options={{ animation: 'slide_from_bottom', animationDuration: 300 }}
        />
      </Stack>
      <ConfirmDialog
        visible={activeUpdatePrompt !== null}
        title="Update available"
        message={
          activeUpdatePrompt === 'web'
            ? 'A newer version of TripSplit is ready. Refresh now to get the latest updates and fixes.'
            : 'A newer version of TripSplit has been downloaded. Restart now to apply the latest updates and fixes.'
        }
        confirmLabel={activeUpdatePrompt === 'web' ? 'Refresh now' : 'Restart now'}
        cancelLabel="Later"
        busy={applyingUpdate}
        onConfirm={() => void handleApplyUpdate()}
        onCancel={() => {
          if (applyingUpdate) return;
          if (activeUpdatePrompt === 'web') setWebUpdateReady(false);
          else setOtaDismissed(true);
        }}
      />
    </>
  );
}

// Expo Router catches a thrown screen with this, so a crash shows a way back
// instead of the raw developer error.
export { ErrorBoundary };

export default function RootLayout() {
  const [loaded, error] = useFonts(FontAssets);

  return (
    <AuthProvider>
      <OfflineProvider>
        <RootLayoutNav fontsLoaded={loaded} fontError={error} />
      </OfflineProvider>
    </AuthProvider>
  );
}
