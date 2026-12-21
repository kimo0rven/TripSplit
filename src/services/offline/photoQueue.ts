import {
  isAuthReady,
  isConnected,
  isPermissionDenied,
  isWritePending,
  newId,
  notifyPathChanged,
  onClearOfflineData,
  readPath,
  writeUpdates,
} from '@/services/offline/offlineStore';
import { hasServer } from '@/services/server/appServer';
import { optimizeImage, RECEIPT_IMAGE } from '@/services/Supabase/optimizeImage';
import { uploadLocalFile } from '@/services/Supabase/uploadFile';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

const QUEUE_KEY = 'tripsplit:pending-photos';
const PENDING_DIR_NAME = 'pending-photos';
const MAX_QUEUED_PHOTOS = 20;
const MAX_PERMANENT_FAILURES = 3;

export type PhotoRecordKind = 'expenses' | 'settlements' | 'itinerary' | 'notes';
export type PhotoArrayField = 'receiptUrls' | 'proofUrls' | 'photoUrls';

export interface PendingPhoto {
  id: string;
  createdAt: string;
  /** Persistent local file:// URI under Paths.document/pending-photos/. */
  localUri: string;
  /** Target bucket path, e.g. `receipts/<tripId>/<filename>.jpg`. */
  storagePath: string;
  /** Target Firebase RTDB record path, e.g. `trips/<tripId>/expenses/<id>`. */
  recordPath: string;
  /** Array field name on the record where the uploaded URL will be appended. */
  field: PhotoArrayField;
  /** Legacy single-URL field to set when empty (used on expenses). */
  legacyField?: 'receiptUrl';
  /** Count of non-network failures before dropping an unrecoverable job. */
  failures?: number;
}

export interface QueuePhotoInput {
  localUri: string;
  storagePath: string;
  recordPath: string;
  field: PhotoArrayField;
  legacyField?: 'receiptUrl';
}

/**
 * Native phones keep copied files safely in the app's document directory
 * across restarts. Browsers cannot persist picked file handles across reloads,
 * so web stays text-first when offline.
 */
export const canQueuePhotosOffline = (): boolean => Platform.OS !== 'web';

/** True when an upload error looks like a dropped/missing network rather than a refusal. */
export function isOfflinePhotoError(error: unknown): boolean {
  if (!isConnected()) return true;
  if (isPermissionDenied(error)) return false;
  const name = String((error as { name?: unknown })?.name ?? '');
  const message = String((error as { message?: unknown })?.message ?? '');
  if (name === 'AbortError') return true;
  return /network request failed|failed to fetch|timed out|offline|network error|load failed|internet connection appears/i.test(
    message,
  );
}

let memo: PendingPhoto[] | null = null;
let loadPromise: Promise<PendingPhoto[]> | null = null;
let flushing = false;
let queueChain: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

const withQueueLock = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = queueChain.then(fn, fn);
  queueChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
};

const notifyListeners = (): void => {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Never let one UI subscriber break others.
    }
  });
};

export const subscribeToPhotoQueue = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

async function loadQueue(): Promise<PendingPhoto[]> {
  if (memo !== null) return memo;
  if (!loadPromise) {
    loadPromise = AsyncStorage.getItem(QUEUE_KEY)
      .then((raw) => {
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? (parsed as PendingPhoto[]) : [];
      })
      .catch(() => [])
      .then((list) => {
        memo = list;
        return list;
      });
  }
  return loadPromise;
}

async function saveQueue(list: PendingPhoto[]): Promise<void> {
  memo = list;
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(list)).catch(() => {});
  notifyListeners();
}

function pendingDirectory(): Directory {
  const dir = new Directory(Paths.document, PENDING_DIR_NAME);
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }
  return dir;
}

function safeDeleteLocalFile(uri: string): void {
  if (!canQueuePhotosOffline() || !uri) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Non-fatal cleanup.
  }
}

function extensionFromPath(path: string): string {
  const match = /\.([a-zA-Z0-9]+)(?:\?|$)/.exec(path);
  const ext = (match?.[1] || '').toLowerCase();
  return ['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'].includes(ext) ? ext : 'jpg';
}

/**
 * Copies and optimizes a picked photo into the app's persistent offline queue
 * so it survives app restarts and uploads automatically on reconnect.
 */
export async function queuePhotoUpload(input: QueuePhotoInput): Promise<PendingPhoto> {
  if (!canQueuePhotosOffline()) {
    throw new Error('Offline photo queueing is only available in the mobile app.');
  }
  if (!input.localUri) throw new Error('No photo was selected.');

  const current = await loadQueue();
  if (current.length >= MAX_QUEUED_PHOTOS) {
    throw new Error(
      `Up to ${MAX_QUEUED_PHOTOS} photos can wait offline at once. Reconnect to finish uploading them first.`,
    );
  }

  let sourceUri = input.localUri;
  let storagePath = input.storagePath;
  const isGif = extensionFromPath(input.localUri) === 'gif';
  if (!isGif) {
    try {
      const result = await optimizeImage(input.localUri, RECEIPT_IMAGE);
      if (result.optimized) {
        sourceUri = result.uri;
        storagePath = input.storagePath.replace(/\.[a-zA-Z0-9]+$/, '.jpg');
      }
    } catch {
      // Keep original file if compression fails.
    }
  }

  const id = newId();
  const ext = extensionFromPath(storagePath);
  const dir = pendingDirectory();
  const dest = new File(dir, `${id}.${ext}`);
  await new File(sourceUri).copy(dest);

  const job: PendingPhoto = {
    id,
    createdAt: new Date().toISOString(),
    localUri: dest.uri,
    storagePath,
    recordPath: input.recordPath.replace(/^\/+/, ''),
    field: input.field,
    ...(input.legacyField ? { legacyField: input.legacyField } : {}),
  };

  await withQueueLock(async () => {
    const latest = await loadQueue();
    await saveQueue([...latest, job]);
  });

  return job;
}

/** Synchronous snapshot of queued photos for one record path. */
export function pendingPhotosFor(recordPath: string): PendingPhoto[] {
  if (!memo || !recordPath) return [];
  const clean = recordPath.replace(/^\/+/, '');
  return memo.filter((item) => item.recordPath === clean);
}

/** Removes specific queued photos (e.g., when the user removes a photo while editing offline). */
export async function removePendingPhotosByUri(
  recordPath: string,
  removedLocalUris: string[],
): Promise<void> {
  if (!removedLocalUris.length) return;
  const clean = recordPath.replace(/^\/+/, '');
  const removedSet = new Set(removedLocalUris);

  await withQueueLock(async () => {
    const latest = await loadQueue();
    const kept: PendingPhoto[] = [];
    let changed = false;
    for (const item of latest) {
      if (item.recordPath === clean && removedSet.has(item.localUri)) {
        safeDeleteLocalFile(item.localUri);
        changed = true;
      } else {
        kept.push(item);
      }
    }
    if (changed) await saveQueue(kept);
  });
}

/**
 * Resolves photo URIs before saving a record: keeps already-uploaded `https://`
 * links, uploads new local photos when online, and falls back to queueing new
 * local photos on native when offline (or if the connection drops mid-upload).
 */
export async function resolvePhotoUris(
  uris: string[],
  existingQueuedUris: string[],
  upload: (localUri: string) => Promise<string>,
): Promise<{
  uploadedUrls: string[];
  toQueue: string[];
  removedQueuedUris: string[];
}> {
  const existingSet = new Set(existingQueuedUris);
  const keptQueued = new Set(uris.filter((uri) => existingSet.has(uri)));
  const removedQueuedUris = existingQueuedUris.filter((uri) => !keptQueued.has(uri));

  const uploadedUrls: string[] = [];
  const toQueue: string[] = [];

  for (const uri of uris) {
    if (/^https?:\/\//.test(uri)) {
      uploadedUrls.push(uri);
      continue;
    }
    if (existingSet.has(uri)) {
      // Already stored in the offline queue for this record.
      continue;
    }
    if (!isConnected() && canQueuePhotosOffline()) {
      toQueue.push(uri);
      continue;
    }
    try {
      uploadedUrls.push(await upload(uri));
    } catch (error) {
      if (canQueuePhotosOffline() && isOfflinePhotoError(error)) {
        toQueue.push(uri);
        continue;
      }
      throw error;
    }
  }

  return { uploadedUrls, toQueue, removedQueuedUris };
}

export async function pendingPhotoCount(): Promise<number> {
  if (!canQueuePhotosOffline()) return 0;
  return (await loadQueue()).length;
}

function isPermanentUploadError(error: unknown): boolean {
  if (isPermissionDenied(error)) return true;
  const message = String((error as { message?: unknown })?.message ?? '');
  return /can’t add files|not yours|no file was selected|403|400/i.test(message);
}

/**
 * Uploads queued offline photos one by one once online and attaches each new
 * signed URL onto its Firebase record.
 */
export async function flushPendingPhotos(): Promise<number> {
  if (!canQueuePhotosOffline() || !isConnected() || !isAuthReady() || !hasServer() || flushing) {
    return 0;
  }
  flushing = true;

  try {
    let uploaded = 0;
    const snapshot = [...(await loadQueue())];
    if (snapshot.length === 0) return 0;

    for (const job of snapshot) {
      if (!isConnected() || !isAuthReady()) break;

      // Never attach photos before the offline-created parent record itself has synced.
      if (await isWritePending(job.recordPath)) continue;

      // If the local temp file disappeared, drop the stale queue entry cleanly.
      let exists = false;
      try {
        exists = new File(job.localUri).exists;
      } catch {
        exists = false;
      }
      if (!exists) {
        await dropJob(job.id);
        continue;
      }

      // Check that the parent record still exists on the server.
      let record: Record<string, unknown> | null = null;
      try {
        const raw = await readPath(job.recordPath, {
          preferCache: false,
          allowCache: false,
          backgroundRefresh: false,
        });
        record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
      } catch {
        // Network issue reading the record — stop and try again on next flush.
        break;
      }

      if (!record) {
        // Parent record was deleted before this photo uploaded — clean up quietly.
        safeDeleteLocalFile(job.localUri);
        await dropJob(job.id);
        continue;
      }

      try {
        const signedUrl = await uploadLocalFile(job.localUri, job.storagePath);
        const existingRaw = record[job.field];
        const existing = Array.isArray(existingRaw)
          ? existingRaw.filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u))
          : [];
        const nextList = existing.includes(signedUrl) ? existing : [...existing, signedUrl];

        const updates: Record<string, unknown> = {
          [`${job.recordPath}/${job.field}`]: nextList,
        };
        if (job.legacyField && !record[job.legacyField]) {
          updates[`${job.recordPath}/${job.legacyField}`] = nextList[0];
        }

        await writeUpdates(updates);
        safeDeleteLocalFile(job.localUri);
        await dropJob(job.id);
        notifyPathChanged(job.recordPath);
        uploaded += 1;
      } catch (error) {
        if (isPermanentUploadError(error)) {
          const nextFailures = (job.failures ?? 0) + 1;
          if (nextFailures >= MAX_PERMANENT_FAILURES) {
            console.warn('Dropped offline photo after repeated server refusals:', error);
            safeDeleteLocalFile(job.localUri);
            await dropJob(job.id);
          } else {
            await markJobFailure(job.id, nextFailures);
          }
          continue;
        }
        // Transient network error — stop for now and retry later.
        console.warn('Could not upload queued photo yet:', error);
        break;
      }
    }

    return uploaded;
  } finally {
    flushing = false;
  }
}

async function dropJob(id: string): Promise<void> {
  await withQueueLock(async () => {
    const latest = await loadQueue();
    const next = latest.filter((item) => item.id !== id);
    if (next.length !== latest.length) await saveQueue(next);
  });
}

async function markJobFailure(id: string, failures: number): Promise<void> {
  await withQueueLock(async () => {
    const latest = await loadQueue();
    const next = latest.map((item) => (item.id === id ? { ...item, failures } : item));
    await saveQueue(next);
  });
}

/** Deletes every queued local photo and clears the queue (used on sign-out). */
export async function clearPendingPhotos(): Promise<void> {
  await withQueueLock(async () => {
    const latest = await loadQueue();
    for (const item of latest) safeDeleteLocalFile(item.localUri);
    if (canQueuePhotosOffline()) {
      try {
        const dir = new Directory(Paths.document, PENDING_DIR_NAME);
        if (dir.exists) dir.delete();
      } catch {
        // Non-fatal cleanup.
      }
    }
    memo = [];
    loadPromise = Promise.resolve([]);
    await AsyncStorage.removeItem(QUEUE_KEY).catch(() => {});
    notifyListeners();
  });
}

onClearOfflineData(clearPendingPhotos);

const EMPTY_URIS: string[] = [];
const EMPTY_MAP: Record<string, string[]> = {};

/**
 * React hook returning persistent local file URIs queued to upload for a single
 * record (matched by `kind` + `itemId`, optionally scoped by `tripId`).
 */
export function usePendingPhotosForItem(
  kind: PhotoRecordKind,
  itemId: string | null | undefined,
  tripId?: string,
): string[] {
  const targetKey = canQueuePhotosOffline() && itemId ? `${kind}:${tripId ?? ''}:${itemId}` : '';
  const [state, setState] = useState<{ key: string; uris: string[] }>({
    key: '',
    uris: EMPTY_URIS,
  });

  useEffect(() => {
    if (!targetKey || !itemId) return;

    let active = true;
    const suffix = `/${kind}/${itemId}`;
    const exact = tripId ? `trips/${tripId}/${kind}/${itemId}` : null;

    const refresh = () => {
      loadQueue()
        .then((list) => {
          if (!active) return;
          const matching = list
            .filter((item) =>
              exact ? item.recordPath === exact : item.recordPath.endsWith(suffix),
            )
            .map((item) => item.localUri);
          setState({ key: targetKey, uris: matching });
        })
        .catch(() => {});
    };

    refresh();
    const unsub = subscribeToPhotoQueue(refresh);
    return () => {
      active = false;
      unsub();
    };
  }, [targetKey, kind, itemId, tripId]);

  return targetKey && state.key === targetKey ? state.uris : EMPTY_URIS;
}

/**
 * React hook returning a map of `itemId -> localUri[]` for all queued photos in
 * one trip section (e.g. every note in a trip's notes chat).
 */
export function usePendingPhotosMap(
  kind: PhotoRecordKind,
  tripId: string | null | undefined,
): Record<string, string[]> {
  const targetKey = canQueuePhotosOffline() && tripId ? `${kind}:${tripId}` : '';
  const [state, setState] = useState<{ key: string; byId: Record<string, string[]> }>({
    key: '',
    byId: EMPTY_MAP,
  });

  useEffect(() => {
    if (!targetKey || !tripId) return;

    let active = true;
    const prefix = `trips/${tripId}/${kind}/`;

    const refresh = () => {
      loadQueue()
        .then((list) => {
          if (!active) return;
          const map: Record<string, string[]> = {};
          for (const item of list) {
            if (!item.recordPath.startsWith(prefix)) continue;
            const id = item.recordPath.slice(prefix.length);
            if (!id || id.includes('/')) continue;
            (map[id] ??= []).push(item.localUri);
          }
          setState({ key: targetKey, byId: map });
        })
        .catch(() => {});
    };

    refresh();
    const unsub = subscribeToPhotoQueue(refresh);
    return () => {
      active = false;
      unsub();
    };
  }, [targetKey, kind, tripId]);

  return targetKey && state.key === targetKey ? state.byId : EMPTY_MAP;
}
