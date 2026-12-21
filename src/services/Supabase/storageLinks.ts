import { auth } from '@/config/firebase';
import { isConnected, onClearOfflineData } from '@/services/offline/offlineStore';
import { callServer, hasServer } from '@/services/server/appServer';
import {
  extractStoragePath,
  isSignedUrlExpired,
  signedUrlExpiry,
} from '@/utils/storageUrl';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'tripsplit:signed-links';
const MAX_CACHED_LINKS = 250;
const FAILURE_COOLDOWN_MS = 60_000;

interface CachedLink {
  url: string;
  /** Unix seconds when the renewed link expires. */
  exp: number;
  /** Last access time in ms, used for LRU trimming. */
  usedAt: number;
}

const cache = new Map<string, CachedLink>();
const inFlight = new Map<string, Promise<string | null>>();
const failedAt = new Map<string, number>();

let hydrated = false;
let hydratePromise: Promise<void> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

async function ensureHydrated(): Promise<void> {
  if (hydrated) return;
  if (!hydratePromise) {
    hydratePromise = (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, CachedLink>;
          const nowMs = Date.now();
          for (const [path, entry] of Object.entries(parsed || {})) {
            if (
              entry &&
              typeof entry.url === 'string' &&
              !isSignedUrlExpired(entry.url, undefined, nowMs)
            ) {
              cache.set(path, {
                url: entry.url,
                exp: Number(entry.exp) || signedUrlExpiry(entry.url) || 0,
                usedAt: Number(entry.usedAt) || nowMs,
              });
            }
          }
        }
      } catch {
        // Corrupt or unavailable storage simply starts with an empty cache.
      } finally {
        hydrated = true;
      }
    })();
  }
  await hydratePromise;
}

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    // Keep only the most recently used entries so AsyncStorage stays tiny.
    if (cache.size > MAX_CACHED_LINKS) {
      const sorted = Array.from(cache.entries()).sort((a, b) => b[1].usedAt - a[1].usedAt);
      cache.clear();
      for (const [path, entry] of sorted.slice(0, MAX_CACHED_LINKS)) {
        cache.set(path, entry);
      }
    }
    const payload = Object.fromEntries(cache.entries());
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload)).catch(() => {});
  }, 400);
}

/**
 * Synchronous check for an already-renewed link in memory.
 * Returns the fresh URL when available, otherwise the original URI unchanged.
 */
export function peekFreshStorageUrl(uri: string | null | undefined): string {
  if (!uri) return '';
  const path = extractStoragePath(uri);
  if (!path) return uri;
  const cached = cache.get(path);
  if (cached && !isSignedUrlExpired(cached.url)) {
    cached.usedAt = Date.now();
    return cached.url;
  }
  return uri;
}

/**
 * Ensures a Supabase Storage signed photo URL is fresh.
 *
 * - Local/external URIs pass through untouched.
 * - Valid signed URLs return immediately without a network call.
 * - Expiring or expired URLs (or failed loads when `force: true`) ask the
 *   server's `/storage/link` route for a fresh signed URL and cache it locally
 *   so every screen showing the same photo updates seamlessly.
 */
export async function resolveStorageUrl(
  uri: string | null | undefined,
  options: { tripId?: string; force?: boolean } = {},
): Promise<string> {
  if (!uri) return '';
  const path = extractStoragePath(uri);
  if (!path) return uri;

  await ensureHydrated();

  const cached = cache.get(path);
  if (!options.force) {
    if (cached && !isSignedUrlExpired(cached.url)) {
      cached.usedAt = Date.now();
      return cached.url;
    }
    if (!isSignedUrlExpired(uri)) {
      return uri;
    }
  } else if (cached && cached.url !== uri && !isSignedUrlExpired(cached.url)) {
    // Another image on screen already renewed this exact object after a failure.
    cached.usedAt = Date.now();
    return cached.url;
  }

  if (!isConnected() || !hasServer() || !auth.currentUser) {
    return cached?.url || uri;
  }

  const lastFailure = failedAt.get(path);
  if (!options.force && lastFailure && Date.now() - lastFailure < FAILURE_COOLDOWN_MS) {
    return uri;
  }

  let pending = inFlight.get(path);
  if (!pending) {
    const body: Record<string, unknown> = { path };
    if (options.tripId) body.tripId = options.tripId;
    pending = callServer<{ url?: string }>('/storage/link', body)
      .then((res) => {
        const fresh = typeof res?.url === 'string' && res.url ? res.url : null;
        if (fresh) {
          failedAt.delete(path);
          cache.set(path, {
            url: fresh,
            exp: signedUrlExpiry(fresh) ?? Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30,
            usedAt: Date.now(),
          });
          schedulePersist();
        }
        return fresh;
      })
      .catch(() => {
        failedAt.set(path, Date.now());
        return null;
      })
      .finally(() => {
        inFlight.delete(path);
      });
    inFlight.set(path, pending);
  }

  const renewed = await pending;
  return renewed || uri;
}

/** Clears cached renewed links (run on sign-out so accounts never share cache). */
export async function clearSignedLinkCache(): Promise<void> {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  cache.clear();
  inFlight.clear();
  failedAt.clear();
  hydrated = true;
  hydratePromise = null;
  await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
}

onClearOfflineData(clearSignedLinkCache);
