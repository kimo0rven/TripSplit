import { peekPreviousRoute, popPreviousRoute } from '@/utils/navHistory';
import { usePathname, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/**
 * Reliable back handler for both native and iOS/Android mobile web & PWAs.
 *
 * - Prefers `router.back()` when React Navigation has stack history.
 * - On web/iOS Safari & PWA, guards against WebKit `history.go(-1)` stalls or
 *   reloaded tabs (where `canGoBack()` is false) by falling back to the actual
 *   previous in-app page from `navHistory` before falling back to `fallback`.
 */
export function useSafeBack(fallback: string): () => void {
  const router = useRouter();
  const pathname = usePathname();
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyUntilRef = useRef(0);

  useEffect(
    () => () => {
      if (watchdogRef.current) clearTimeout(watchdogRef.current);
    },
    [],
  );

  return useCallback(() => {
    const now = Date.now();
    if (now < busyUntilRef.current) return;
    busyUntilRef.current = now + 220;

    const startPath =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.location.pathname
        : pathname;

    const previous = peekPreviousRoute(startPath);
    const target = previous && previous !== startPath ? previous : fallback;

    if (router.canGoBack()) {
      router.back();

      // On iOS Safari / standalone PWA, Expo Router's web history sync can
      // occasionally fail to transition after `window.history.go(-1)`. If the
      // URL has not moved after a short beat, navigate explicitly to `target`.
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        if (watchdogRef.current) clearTimeout(watchdogRef.current);
        watchdogRef.current = setTimeout(() => {
          watchdogRef.current = null;
          if (window.location.pathname === startPath) {
            popPreviousRoute(startPath);
            router.replace(target as any);
          }
        }, 240);
      }
      return;
    }

    popPreviousRoute(startPath);
    router.replace(target as any);
  }, [router, pathname, fallback]);
}
