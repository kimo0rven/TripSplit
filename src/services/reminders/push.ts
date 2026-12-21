import { readPath, writeUpdates } from '@/services/offline/offlineStore';
import { callServer, hasServer } from '@/services/server/appServer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import { Platform, Share } from 'react-native';
import { notify } from '@/services/notifications/inbox';
import { formatMoney } from '@/utils/money';

const supported = Platform.OS !== 'web';

if (supported) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/** This phone's push address, so signing out can take it off the account. */
const PHONE_TOKEN_KEY = 'tripsplit.pushToken';
/** Remembered once we've asked the OS for notification permission on this install. */
const PUSH_PROMPTED_KEY = 'tripsplit.pushPrompted';

/** Checks the phone's current OS notification permission without showing a prompt. */
export async function getPushPermission(): Promise<PushPermission> {
  if (!supported) return 'unsupported';
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return 'granted';
    return current.canAskAgain ? 'denied' : 'blocked';
  } catch {
    return 'denied';
  }
}

/**
 * Registers the phone for pushes on launch: prompts the OS permission dialog
 * once per install, then respects the user's answer on all future launches.
 */
export async function registerPushTokenOnce(userId: string): Promise<PushPermission> {
  if (!supported || !userId) return 'unsupported';
  const alreadyPrompted = await AsyncStorage.getItem(PUSH_PROMPTED_KEY).catch(() => null);
  if (!alreadyPrompted) {
    await AsyncStorage.setItem(PUSH_PROMPTED_KEY, '1').catch(() => {});
    return registerPushToken(userId, { ask: true });
  }
  return registerPushToken(userId, { ask: false });
}

/**
 * Stops pushes for this account reaching this phone, before signing out.
 * Without it, the next person to sign in on the phone would get the last
 * person's notifications. Only clears the account's token when it is this
 * phone's, so signing out of an old phone doesn't silence the new one.
 */
export async function forgetPushToken(userId: string): Promise<void> {
  if (!supported || !userId) return;
  try {
    const mine = await AsyncStorage.getItem(PHONE_TOKEN_KEY);
    if (!mine) return;
    const stored = await readPath('userPrivate/' + userId + '/pushToken', { preferCache: false });
    if (stored === mine) await writeUpdates({ ['userPrivate/' + userId + '/pushToken']: null });
    await AsyncStorage.removeItem(PHONE_TOKEN_KEY);
  } catch (error) {
    console.warn('Could not remove the push address:', error);
  }
}

/** What happened when the app tried to turn on push for this phone. */
export type PushPermission = 'granted' | 'denied' | 'blocked' | 'unsupported';

/**
 * Saves this phone's push address on the user so friends can send it a reminder.
 *
 * With `ask` false it never shows the system prompt: it only registers a phone
 * that already allowed notifications. The prompt belongs on a screen that
 * explains why (the setup step, or settings), not out of nowhere at sign-up.
 */
export async function registerPushToken(
  userId: string,
  { ask = true }: { ask?: boolean } = {},
): Promise<PushPermission> {
  if (!supported || !userId) return 'unsupported';
  try {
    // Android 13+ only shows the permission prompt once a channel exists, and
    // every push lands in a channel; this is the one Expo's push service uses.
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'TripSplit',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 120, 200],
        lightColor: '#FEBB1B',
      });
    }

    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted;
    let canAskAgain = current.canAskAgain;
    if (!granted && ask && canAskAgain) {
      const answer = await Notifications.requestPermissionsAsync();
      granted = answer.granted;
      canAskAgain = answer.canAskAgain;
    }
    // Android stops showing the prompt after it is refused; only Settings can
    // turn notifications back on then.
    if (!granted) return canAskAgain ? 'denied' : 'blocked';

    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    const { data } = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    // Kept private: only the server reads it, to send this person pushes.
    const stored = await readPath('userPrivate/' + userId + '/pushToken', { preferCache: false });
    if (stored !== data) await writeUpdates({ ['userPrivate/' + userId + '/pushToken']: data });
    await AsyncStorage.setItem(PHONE_TOKEN_KEY, data).catch(() => {});
    return 'granted';
  } catch (error) {
    // Push is a nicety; a phone that cannot register just gets reminders by message.
    console.warn('Could not register for push notifications:', error);
    // Permission may well have been given; only the push address failed.
    const after = await Notifications.getPermissionsAsync().catch(() => null);
    return after?.granted ? 'granted' : 'denied';
  }
}

/**
 * End-to-end push test for Settings: ensures permission + token registration,
 * then asks the server to send a real Expo/FCM push back to this phone.
 */
export async function sendTestPush(
  userId: string,
): Promise<{ ok: boolean; message: string; blocked?: boolean }> {
  if (!supported) {
    return {
      ok: false,
      message: 'Push notifications only work on the Android/iOS app, not in a web browser.',
    };
  }
  if (!userId) return { ok: false, message: 'Sign in first.' };

  const permission = await registerPushToken(userId, { ask: true });
  if (permission === 'blocked') {
    return {
      ok: false,
      blocked: true,
      message: 'Notifications are blocked in phone settings. Turn them on for TripSplit first.',
    };
  }
  if (permission !== 'granted') {
    return { ok: false, message: 'Allow notifications to test push delivery.' };
  }

  const token =
    (await AsyncStorage.getItem(PHONE_TOKEN_KEY).catch(() => null)) ||
    ((await readPath('userPrivate/' + userId + '/pushToken', { preferCache: false }).catch(
      () => null,
    )) as string | null);

  if (!token) {
    return {
      ok: false,
      message:
        'Could not get a push token from Expo/FCM on this device. Check google-services.json and your internet connection.',
    };
  }

  if (!hasServer()) {
    return { ok: false, message: 'This build has no push server URL configured.' };
  }

  try {
    await callServer('/push/test', { token });
    return { ok: true, message: 'Test push sent! You should see a notification shortly.' };
  } catch (error: any) {
    return { ok: false, message: error?.message || 'Could not send the test push.' };
  }
}

export interface Reminder {
  debtorId: string;
  debtorName: string;
  amount: number;
  currency: string;
  tripId: string;
  tripName: string;
  fromName: string;
}

/**
 * Reminds someone they owe money through their notification settings: it lands in
 * their inbox and is pushed to their phone when they have one registered. Without
 * a push, it also opens the share sheet (or copies the
 * message on the web) so the reminder can go out another way.
 */
export async function remindDebtor(reminder: Reminder): Promise<'pushed' | 'shared' | 'declined'> {
  const money = formatMoney(reminder.amount, reminder.currency);
  const trip = reminder.tripName ? ' for ' + reminder.tripName : '';
  const first = (reminder.debtorName || 'there').split(' ')[0];
  const link = reminder.tripId ? Linking.createURL('/trips/' + reminder.tripId) : '';

  const result = await notify(
    reminder.debtorId,
    'reminders',
    'Payment reminder',
    reminder.fromName + ' reminds you that you owe ' + money + trip + '.',
    { tripId: reminder.tripId },
  );
  if (result === 'pushed') return 'pushed';
  // They switched reminders off, so do not work around it with a manual message.
  if (result === 'off') return 'declined';

  const message =
    'Hi ' +
    first +
    ', a friendly reminder: you owe ' +
    money +
    trip +
    '.' +
    (link ? ' Settle up: ' + link : '');
  if (Platform.OS === 'web' && !(navigator as any).share) {
    await (navigator as any).clipboard?.writeText(message);
  } else {
    await Share.share({ message });
  }
  return 'shared';
}

/** The trip a tapped notification belongs to, if any. */
export const tripIdFromNotification = (
  response: Notifications.NotificationResponse,
): string | undefined => {
  const id = response.notification.request.content.data?.tripId;
  return typeof id === 'string' && id ? id : undefined;
};
