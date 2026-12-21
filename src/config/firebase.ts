import AsyncStorage from '@react-native-async-storage/async-storage';
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import { Database, getDatabase } from 'firebase/database';
import { Platform } from 'react-native';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  databaseURL: process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

const app: FirebaseApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
let auth: FirebaseAuth.Auth;

if (Platform.OS === 'web') {
  auth = FirebaseAuth.getAuth(app);
} else {
  const getReactNativePersistence = (FirebaseAuth as Record<string, unknown>)
    .getReactNativePersistence as ((storage: typeof AsyncStorage) => FirebaseAuth.Persistence) | undefined;
  try {
    auth = getReactNativePersistence
      ? FirebaseAuth.initializeAuth(app, {
          persistence: getReactNativePersistence(AsyncStorage),
        })
      : FirebaseAuth.getAuth(app);
  } catch (error) {
    // Fast refresh / hot reload re-enters after auth is already initialized.
    const code = (error as { code?: string })?.code;
    if (code !== 'auth/already-initialized') {
      console.warn('Could not initialize native auth persistence:', error);
    }
    auth = FirebaseAuth.getAuth(app);
  }
}

const db: Database = getDatabase(app);

export { app, auth, db };
