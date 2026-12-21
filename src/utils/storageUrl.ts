/**
 * Helpers for Supabase Storage signed URLs.
 *
 * Every stored photo in TripSplit lives in the private `TripSplit` bucket and
 * is saved in Firebase as a signed URL containing both the permanent object
 * path and a JWT `token` with an `exp` timestamp. Parsing those fields lets the
 * app detect expiring links and request fresh ones from the server without
 * changing any existing database records.
 */

export const DEFAULT_STORAGE_BUCKET = 'TripSplit';

/** Renew links when they have less than 24 hours left. */
export const DEFAULT_RENEW_BUFFER_SECONDS = 60 * 60 * 24;

const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Extracts the bucket-relative object path from a Supabase Storage signed URL,
 * e.g. `https://.../storage/v1/object/sign/TripSplit/receipts/t1/a.jpg?token=...`
 * -> `receipts/t1/a.jpg`. Returns null for non-matching or local URIs.
 */
export function extractStoragePath(
  uri: string | null | undefined,
  bucket = DEFAULT_STORAGE_BUCKET,
): string | null {
  if (!uri || !/^https?:\/\//i.test(uri)) return null;
  const marker = `/storage/v1/object/sign/${bucket}/`;
  const idx = uri.indexOf(marker);
  if (idx === -1) return null;

  const after = uri.slice(idx + marker.length);
  const rawPath = after.split(/[?#]/, 1)[0];
  if (!rawPath) return null;

  const rawParts = rawPath.split('/');
  if (rawParts.length < 2 || rawParts.length > 4) return null;

  const decoded: string[] = [];
  for (const part of rawParts) {
    let segment: string;
    try {
      segment = decodeURIComponent(part);
    } catch {
      return null;
    }
    if (!segment || segment === '.' || segment === '..' || !SAFE_SEGMENT.test(segment)) {
      return null;
    }
    decoded.push(segment);
  }

  return decoded.join('/');
}

/** True when `uri` points at a signed object in our Supabase Storage bucket. */
export function isManagedStorageUrl(
  uri: string | null | undefined,
  bucket = DEFAULT_STORAGE_BUCKET,
): boolean {
  return extractStoragePath(uri, bucket) !== null;
}

function decodeBase64Url(input: string): string | null {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const b64 = normalized + pad;
    if (typeof atob === 'function') {
      return atob(b64);
    }
    const maybeBuffer = (
      globalThis as {
        Buffer?: { from: (s: string, enc: string) => { toString: (enc: string) => string } };
      }
    ).Buffer;
    if (maybeBuffer) {
      return maybeBuffer.from(b64, 'base64').toString('utf8');
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Reads the JWT `exp` claim (Unix seconds) from a Supabase signed URL's
 * `?token=...` query parameter, or null if missing or unreadable.
 */
export function signedUrlExpiry(uri: string | null | undefined): number | null {
  if (!uri) return null;
  const match = /[?&]token=([^&#]+)/.exec(uri);
  if (!match?.[1]) return null;

  let token: string;
  try {
    token = decodeURIComponent(match[1]);
  } catch {
    return null;
  }

  const parts = token.split('.');
  if (parts.length < 2) return null;
  const decoded = decodeBase64Url(parts[1]);
  if (!decoded) return null;

  try {
    const payload = JSON.parse(decoded) as { exp?: unknown };
    return typeof payload?.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : null;
  } catch {
    return null;
  }
}

/**
 * True when a Supabase signed URL is already expired or will expire within
 * `bufferSeconds` (defaults to 24 hours). Returns false for local/external URLs
 * or URLs without a readable `exp` claim.
 */
export function isSignedUrlExpired(
  uri: string | null | undefined,
  bufferSeconds = DEFAULT_RENEW_BUFFER_SECONDS,
  nowMs = Date.now(),
): boolean {
  if (!isManagedStorageUrl(uri)) return false;
  const exp = signedUrlExpiry(uri);
  if (exp === null) return false;
  return exp <= Math.floor(nowMs / 1000) + bufferSeconds;
}
