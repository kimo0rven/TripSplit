import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// SecureStore has no web implementation, so the browser falls back to localStorage.
const isWeb = Platform.OS === 'web';

export async function saveToken(token) {
  if (isWeb) {
    try {
      globalThis.localStorage?.setItem('userToken', token);
    } catch {
      // Safari private mode / restricted storage: Firebase Auth manages persistence itself.
    }
    return;
  }
  await SecureStore.setItemAsync('userToken', token);
}

export async function getToken() {
  if (isWeb) {
    try {
      return globalThis.localStorage?.getItem('userToken') ?? null;
    } catch {
      return null;
    }
  }
  return await SecureStore.getItemAsync('userToken');
}

export async function deleteToken() {
  if (isWeb) {
    try {
      globalThis.localStorage?.removeItem('userToken');
    } catch {
      // Ignore restricted storage errors on sign-out.
    }
    return;
  }
  await SecureStore.deleteItemAsync('userToken');
}
