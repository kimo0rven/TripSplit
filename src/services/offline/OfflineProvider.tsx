import {
  flushPendingWrites,
  forceSync as runForceSync,
  pendingCount,
  rejectedWriteCount,
  setAuthReady,
  startConnectionWatch,
  subscribeToConnection,
  subscribeToSync,
  subscribeToSyncActivity,
  SyncResult,
} from '@/services/offline/offlineStore';
import {
  flushPendingPhotos,
  pendingPhotoCount,
  subscribeToPhotoQueue,
} from '@/services/offline/photoQueue';
import { useAuth } from '@/services/Firebase/useAuth';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Offline status for the whole app.
 *
 * Three things live here:
 *   - the on/off line state, so the profile can say what is happening;
 *   - the queue of changes (and mobile photos) made while offline, which are
 *     sent the moment the connection comes back and the user returns to the app;
 *   - a manual sync, for the times the user would rather not wait.
 */

interface OfflineContextType {
  online: boolean;
  /** How many changes (including queued photos) are still waiting to reach the server. */
  pendingWrites: number;
  /** How many offline photos are waiting to upload on this device. */
  pendingPhotos: number;
  /** How many saved changes the server refused and that were dropped. */
  rejectedWrites: number;
  /** True while a sync the user asked for is running. */
  syncing: boolean;
  /** Sends waiting changes and re-reads the saved data, right now. */
  forceSync: () => Promise<SyncResult>;
}

const OfflineContext = createContext<OfflineContextType>({
  online: true,
  pendingWrites: 0,
  pendingPhotos: 0,
  rejectedWrites: 0,
  syncing: false,
  forceSync: async () => ({ online: true, sent: 0, remaining: 0, refreshed: 0 }),
});

export const OfflineProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, loading: authLoading } = useAuth();

  const [online, setOnline] = useState(true);
  const [pendingWrites, setPendingWrites] = useState(0);
  const [pendingPhotos, setPendingPhotos] = useState(0);
  const [rejectedWrites, setRejectedWrites] = useState(0);
  const [syncing, setSyncing] = useState(false);

  // Every database rule begins with `auth != null`, so nothing may be sent
  // until Firebase Auth has restored the session - otherwise each queued
  // change is refused and the console fills with permission errors.
  const signedIn = !authLoading && !!currentUser;

  // Declared before the sending effects below, so the gate is open by the time
  // they run. Setting this while rendering would be a side effect in the render
  // pass, which React may run more than once.
  useEffect(() => {
    setAuthReady(signedIn);
  }, [signedIn]);

  const refreshCounts = async (): Promise<void> => {
    const [writes, photos] = await Promise.all([pendingCount(), pendingPhotoCount()]);
    setPendingWrites(writes + photos);
    setPendingPhotos(photos);
    setRejectedWrites(rejectedWriteCount());
  };

  const sendQueued = async (): Promise<void> => {
    await flushPendingWrites();
    await flushPendingPhotos();
    await refreshCounts();
  };

  useEffect(() => {
    startConnectionWatch();

    const unsubscribeStatus = subscribeToConnection((isOnline) => setOnline(isOnline));
    const unsubscribeSync = subscribeToSync(() => {
      refreshCounts().catch(() => undefined);
    });
    const unsubscribePhotos = subscribeToPhotoQueue(() => {
      refreshCounts().catch(() => undefined);
    });

    const unsubscribeActivity = subscribeToSyncActivity(setSyncing);

    // Phones pause the app in the background; a connection that came back
    // while it was paused should be used as soon as it returns.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') sendQueued().catch(() => undefined);
    });

    return () => {
      unsubscribeStatus();
      unsubscribeSync();
      unsubscribePhotos();
      unsubscribeActivity();
      appState.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Signing in is the first moment the queue may be sent: a queue left over
  // from an earlier session is pushed as soon as there is someone to send it as.
  useEffect(() => {
    if (!signedIn) return;
    sendQueued().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn]);

  // Coming back online is the moment to push whatever was saved up.
  useEffect(() => {
    if (!online || !signedIn) return;
    sendQueued().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, signedIn]);

  // A slow connection can leave changes waiting with no state change to react
  // to, so the queue is retried on a short timer while online and pending.
  useEffect(() => {
    if (pendingWrites === 0 || !signedIn || !online) return;

    const timer = setInterval(() => {
      sendQueued().catch(() => undefined);
    }, 10000);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingWrites, online, signedIn]);

  const forceSync = async (): Promise<SyncResult> => {
    const result = await runForceSync();
    const uploadedPhotos = result.online ? await flushPendingPhotos() : 0;
    const [writesLeft, photosLeft] = await Promise.all([pendingCount(), pendingPhotoCount()]);
    setPendingWrites(writesLeft + photosLeft);
    setPendingPhotos(photosLeft);
    setRejectedWrites(rejectedWriteCount());
    return {
      ...result,
      sent: result.sent + uploadedPhotos,
      remaining: writesLeft + photosLeft,
    };
  };

  return (
    <OfflineContext.Provider
      value={{ online, pendingWrites, pendingPhotos, rejectedWrites, syncing, forceSync }}
    >
      {children}
    </OfflineContext.Provider>
  );
};

export const useOffline = (): OfflineContextType => useContext(OfflineContext);
