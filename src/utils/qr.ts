/**
 * QR payloads used across the app.
 *
 * We encode a small link (not a bare code) so a QR can say *what* it is:
 *   https://tripsplit-14f93.web.app/j?code=AB12CD  -> join a trip
 *   tripsplit://friend?uid=abc123                  -> add a friend
 *
 * The trip QR uses an https link on purpose: any phone camera can open that one,
 * and the page it lands on hands the code back to the app. The scanner in
 * src/app/scan.tsx still reads the older `tripsplit://` trip links too, so QRs
 * shared before this change keep working.
 */

export type QrPayload =
  | { type: 'trip'; code: string }
  | { type: 'friend'; uid: string }
  | { type: 'unknown'; raw: string };

/**
 * Where a QR points so that *any* camera can open it.
 *
 * This is the Firebase Hosting site's address. The page at /j on that site
 * forwards the code to the app (see public/j.html), and the app rewrites
 * the incoming link to the join screen (see src/app/+native-intent.ts).
 */
export const JOIN_QR_ORIGIN = 'https://tripsplit-14f93.web.app';

const ALLOWED_WEB_HOSTS = new Set([
  'tripsplit-14f93.web.app',
  'tripsplit-14f93.firebaseapp.com',
]);

const INVITE_CODE_RE = /^[A-Za-z0-9]{4,16}$/;
const SAFE_UID_RE = /^[A-Za-z0-9_-]{4,128}$/;

export const buildTripQr = (code: string): string =>
  `${JOIN_QR_ORIGIN}/j?code=${encodeURIComponent(code)}`;

export const buildFriendQr = (uid: string): string =>
  `tripsplit://friend?uid=${encodeURIComponent(uid)}`;

/** Safely decodes a URI component without throwing on malformed `%` sequences. */
const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
};

/** Reads the first value of a query param out of a link-like string. */
const readParam = (value: string, key: string): string => {
  const match = value.match(new RegExp(`[?&]${key}=([^&#\\s]+)`));
  return match ? safeDecode(match[1]) : '';
};

const isTripSplitUrl = (value: string): boolean => {
  if (/^tripsplit:\/\//i.test(value)) return true;
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      return ALLOWED_WEB_HOSTS.has(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  }
  return false;
};

export const parseQrPayload = (raw: string): QrPayload => {
  const value = (raw || '').trim();
  if (!value) return { type: 'unknown', raw: value };

  if (value.includes('://')) {
    if (!isTripSplitUrl(value)) {
      return { type: 'unknown', raw: value };
    }

    // Friend link.
    const uid = readParam(value, 'uid');
    if (uid && SAFE_UID_RE.test(uid)) {
      return { type: 'friend', uid };
    }

    // Trip link via query param.
    const code = readParam(value, 'code');
    if (code && INVITE_CODE_RE.test(code)) {
      return { type: 'trip', code: code.toUpperCase() };
    }

    // Legacy trip link whose path ends with "/join/<CODE>", e.g. "tripsplit://join/AB12CD".
    const withoutQuery = value.split(/[?#]/)[0];
    const parts = withoutQuery.split('/').filter(Boolean);
    const prev = (parts[parts.length - 2] || '').toLowerCase();
    const last = parts[parts.length - 1] || '';
    if (parts.length >= 3 && prev === 'join' && INVITE_CODE_RE.test(last)) {
      return { type: 'trip', code: last.toUpperCase() };
    }

    return { type: 'unknown', raw: value };
  }

  // A bare invite code typed straight into the QR.
  if (INVITE_CODE_RE.test(value)) {
    return { type: 'trip', code: value.toUpperCase() };
  }

  return { type: 'unknown', raw: value };
};
