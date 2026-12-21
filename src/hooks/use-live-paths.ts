import { subscribeToDataRefresh, watchPath } from '@/services/offline/offlineStore';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

const pathsOverlap = (a: string, b: string): boolean =>
  a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

/**
 * Watches Firebase RTDB paths in real time while the current screen is focused
 * and triggers a debounced `onChanged` callback whenever new data arrives.
 *
 * Listeners automatically detach when the screen blurs or unmounts so inactive
 * tabs never keep open subscriptions running.
 */
export function useLivePaths(
  paths: readonly (string | null | undefined | false)[],
  onChanged: () => void,
  debounceMs = 90,
): void {
  const onChangedRef = useRef(onChanged);

  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);

  const pathKey = paths
    .filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
    .map((entry) => entry.replace(/^\/+/, ''))
    .join('|');

  useFocusEffect(
    useCallback(() => {
      if (!pathKey) return;
      const watched = pathKey.split('|');

      let timer: ReturnType<typeof setTimeout> | null = null;
      const schedule = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          onChangedRef.current();
        }, debounceMs);
      };

      const unsubs = watched.map((path) => watchPath(path));
      const unsubRefresh = subscribeToDataRefresh((changedPath) => {
        if (watched.some((path) => pathsOverlap(path, changedPath))) {
          schedule();
        }
      });
      const appState = AppState.addEventListener('change', (state) => {
        if (state === 'active') schedule();
      });

      return () => {
        if (timer) clearTimeout(timer);
        unsubs.forEach((unsub) => unsub());
        unsubRefresh();
        appState.remove();
      };
    }, [pathKey, debounceMs]),
  );
}
