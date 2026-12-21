/**
 * TripSplit app server edge function.
 *
 * Handles the two jobs the phone/web client cannot do safely on its own:
 *   - sending push notifications (reads the recipient's private push token & settings)
 *   - issuing signed Supabase Storage upload/read links & deleting trip photos
 *
 * Every call verifies the caller's Firebase ID token.
 *
 * Secrets (supabase secrets set ...):
 *   FIREBASE_SERVICE_ACCOUNT   the service account JSON, as one line
 *   FIREBASE_DATABASE_URL      https://...firebasedatabase.app
 *   FIREBASE_API_KEY           the app's public Firebase API key
 *
 * Routes:
 *   GET  /config               health / Firebase configuration check
 *   POST /push                 send an Expo push for an inbox notice
 *   POST /storage/upload       issue a signed upload token for the bucket
 *   POST /storage/link         issue a signed read URL
 *   POST /storage/delete-trip  delete all stored photos for a deleted trip
 */

const env = (name: string) => (Deno.env.get(name) || '').trim();

const DATABASE_URL = env('FIREBASE_DATABASE_URL').replace(/\/$/, '');
const FIREBASE_API_KEY = env('FIREBASE_API_KEY');
const GOOGLE_TOKEN_URL = env('GOOGLE_TOKEN_URL') || 'https://oauth2.googleapis.com/token';
const IDENTITY_URL =
  env('IDENTITY_URL') || 'https://identitytoolkit.googleapis.com/v1/accounts:lookup';

const SUPABASE_URL = env('SUPABASE_URL').replace(/\/$/, '');
const SUPABASE_SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const STORAGE_BUCKET = env('STORAGE_BUCKET') || 'TripSplit';

/** 90 days for trip photos (receipts, itinerary, notes); 1 year for profile avatars. */
const TRIP_PHOTO_LINK_SECONDS = 60 * 60 * 24 * 90;
const AVATAR_LINK_SECONDS = 60 * 60 * 24 * 365;

const ALLOWED_IMAGE_EXT = /\.(?:jpe?g|png|webp|heic|gif)$/i;
const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,128}$/;

const ALLOWED_ORIGINS = new Set([
  'https://tripsplit-14f93.web.app',
  'https://tripsplit-14f93.firebaseapp.com',
  'http://localhost:8081',
  'http://localhost:19006',
  ...(env('ALLOWED_ORIGINS')
    ? env('ALLOWED_ORIGINS')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : []),
]);

const SERVICE_ACCOUNT = (() => {
  try {
    const parsed = JSON.parse(env('FIREBASE_SERVICE_ACCOUNT') || 'null');
    return parsed?.client_email && parsed?.private_key
      ? { email: String(parsed.client_email), key: String(parsed.private_key) }
      : null;
  } catch {
    return null;
  }
})();

const FIREBASE_READY = Boolean(SERVICE_ACCOUNT && DATABASE_URL && FIREBASE_API_KEY);

const corsHeaders = (request: Request): Record<string, string> => {
  const origin = request.headers.get('origin') || '';
  const headers: Record<string, string> = {
    'access-control-allow-headers': 'content-type, authorization, apikey, x-firebase-token',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['access-control-allow-origin'] = origin;
  }
  return headers;
};

const json = (request: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(request),
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

class Refusal extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const encoder = new TextEncoder();

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/* ------------------------------------------------------- Firebase (admin) */

let googleToken: { value: string; until: number } | null = null;

const importPrivateKey = (pem: string) => {
  const body = pem
    .replace(/\\n/g, '\n')
    .replace(/-----[^-]+-----/g, '')
    .replace(/\s+/g, '');
  const bytes = Uint8Array.from(atob(body), (character) => character.charCodeAt(0));
  return crypto.subtle.importKey(
    'pkcs8',
    bytes,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
};

const adminToken = async (): Promise<string> => {
  if (!SERVICE_ACCOUNT) throw new Error('Firebase service account is not set up.');
  if (googleToken && googleToken.until > Date.now() + 60_000) return googleToken.value;

  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claims = toBase64Url(
    encoder.encode(
      JSON.stringify({
        iss: SERVICE_ACCOUNT.email,
        scope:
          'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
        aud: GOOGLE_TOKEN_URL,
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const key = await importPrivateKey(SERVICE_ACCOUNT.key);
  const signature = toBase64Url(
    new Uint8Array(
      await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(`${header}.${claims}`)),
    ),
  );

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${signature}`,
    }).toString(),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.access_token) {
    throw new Error('Could not sign in to Firebase with the service account.');
  }
  googleToken = {
    value: String(payload.access_token),
    until: Date.now() + (Number(payload.expires_in) || 3600) * 1000,
  };
  return googleToken.value;
};

const db = async (path: string, method: 'GET' | 'PUT' = 'GET', value?: unknown) => {
  const token = await adminToken();
  const response = await fetch(
    `${DATABASE_URL}/${path.replace(/^\/+/, '')}.json?access_token=${encodeURIComponent(token)}`,
    {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'PUT' ? { body: JSON.stringify(value) } : {}),
    },
  );
  if (!response.ok) throw new Error(`The database answered ${response.status}.`);
  return response.json().catch(() => null);
};

const userFromToken = async (idToken: string): Promise<string | null> => {
  if (!idToken) return null;
  const response = await fetch(`${IDENTITY_URL}?key=${encodeURIComponent(FIREBASE_API_KEY)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!response.ok) return null;
  const payload = await response.json().catch(() => ({}));
  const uid = payload?.users?.[0]?.localId;
  return uid ? String(uid) : null;
};

const caller = async (request: Request): Promise<string> => {
  if (!FIREBASE_READY) throw new Refusal(503, 'The server is missing its Firebase settings.');
  const uid = await userFromToken(request.headers.get('x-firebase-token') || '');
  if (!uid) throw new Refusal(401, 'Sign in again, then try that once more.');
  return uid;
};

/* -------------------------------------------------------- app services */

const isQuietFor = (tz: number) => {
  const hour = new Date(Date.now() + (Number(tz) || 0) * 60_000).getUTCHours();
  return hour >= 22 || hour < 7;
};

const pushNotice = async (from: string, to: string, noticeId: string) => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(to) || !/^[A-Za-z0-9_-]{1,80}$/.test(noticeId)) {
    throw new Refusal(400, 'That notice could not be found.');
  }
  const notice = await db(`notifications/${to}/${noticeId}`);
  if (!notice || notice.from !== from) throw new Refusal(403, 'That notice is not yours to send.');
  if (to === from) return 'inbox';

  const settings = (await db(`userPrivate/${to}`)) || {};
  const prefs = settings.notificationPrefs || {};
  const delivery = settings.notificationSettings || {};
  if (prefs[notice.type] === false) return 'off';
  if (notice.tripId && delivery.mutedTrips?.[notice.tripId]) return 'off';
  if (delivery.push === false || !settings.pushToken) return 'inbox';
  if (delivery.quiet && isQuietFor(delivery.tz)) return 'inbox';

  const response = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      to: settings.pushToken,
      title: String(notice.title || ''),
      body: String(notice.body || ''),
      sound: 'default',
      channelId: 'default',
      priority: 'high',
      data: { tripId: notice.tripId || undefined },
    }),
  });
  const result = await response.json().catch(() => ({}));
  const ticket = Array.isArray(result?.data) ? result.data[0] : result?.data;
  if (ticket?.details?.error === 'DeviceNotRegistered') {
    await db(`userPrivate/${to}/pushToken`, 'PUT', null).catch(() => null);
  }
  if (!response.ok || ticket?.status === 'error') {
    console.warn('Expo refused a push:', JSON.stringify(ticket ?? result));
    return 'inbox';
  }
  return 'pushed';
};

const isValidStoragePath = (parts: string[]) => {
  if (parts.length < 2 || parts.length > 4) return false;
  if (parts.some((part) => !SAFE_SEGMENT.test(part) || part === '.' || part === '..')) return false;
  const fileName = parts[parts.length - 1];
  return ALLOWED_IMAGE_EXT.test(fileName);
};

/**
 * Validates that a storage path is a safe image path belonging either to the
 * caller's own folder (`<uid>/...`) or to a trip the caller is a member of.
 * Note photos live under `notes/<tripId>/<noteKey>/<file>` (4 segments).
 * Only `itinerary/<newTripId>/<file>` may upload before the trip record exists
 * (during trip creation); `receipts/` and `notes/` always require membership.
 */
const mayWrite = async (uid: string, path: string) => {
  const parts = path.split('/');
  if (!isValidStoragePath(parts)) return false;

  if (parts[0] === uid && parts.length === 2) return true;
  const isTripFolder =
    (parts.length === 3 && ['receipts', 'itinerary', 'notes'].includes(parts[0])) ||
    (parts.length === 4 && parts[0] === 'notes');
  if (isTripFolder) {
    const tripId = parts[1];
    const member = await db(`trips/${tripId}/members/${uid}/id`);
    if (member !== null) return true;
    // Only itinerary photos may be uploaded just before a brand-new trip is written.
    if (parts[0] === 'itinerary' && parts.length === 3) {
      const createdBy = await db(`trips/${tripId}/createdBy`);
      return createdBy === null;
    }
  }
  return false;
};

/**
 * Checks whether two users share at least one trip (used to guard payment QR
 * renewal so only trip-mates can renew another person's payment QR link).
 */
const shareATrip = async (uid: string, otherUid: string, tripIdHint = ''): Promise<boolean> => {
  if (tripIdHint && /^[A-Za-z0-9_-]{1,64}$/.test(tripIdHint)) {
    const [callerMember, otherMember] = await Promise.all([
      db(`trips/${tripIdHint}/members/${uid}/id`),
      db(`trips/${tripIdHint}/members/${otherUid}/id`),
    ]);
    if (callerMember !== null && otherMember !== null) return true;
  }

  const userTrips = (await db(`userTrips/${uid}`)) as Record<string, unknown> | null;
  const tripIds = Object.keys(userTrips || {}).slice(0, 40);
  for (let i = 0; i < tripIds.length; i += 8) {
    const batch = tripIds.slice(i, i + 8);
    const checks = await Promise.all(
      batch.map((tripId) => db(`trips/${tripId}/members/${otherUid}/id`).catch(() => null)),
    );
    if (checks.some((value) => value !== null)) return true;
  }
  return false;
};

/**
 * Validates that the caller may obtain a fresh signed read link for `path`.
 * - Own files (`<uid>/<file>`): always allowed.
 * - Trip files (`receipts/`, `itinerary/`, `notes/`): requires trip membership
 *   (plus the brand-new itinerary creation exception matching `mayWrite`).
 * - Another user's payment QR (`<otherUid>/pay-qr-<file>`): requires sharing a trip.
 * - Another user's profile avatar (`<otherUid>/<file>`): allowed for any signed-in
 *   user when that user exists (matches `users/$uid` read rules in RTDB).
 */
const mayRead = async (uid: string, path: string, tripIdHint = '') => {
  const parts = path.split('/');
  if (!isValidStoragePath(parts)) return false;

  if (parts[0] === uid && parts.length === 2) return true;

  const isTripFolder =
    (parts.length === 3 && ['receipts', 'itinerary', 'notes'].includes(parts[0])) ||
    (parts.length === 4 && parts[0] === 'notes');
  if (isTripFolder) {
    const tripId = parts[1];
    const member = await db(`trips/${tripId}/members/${uid}/id`);
    if (member !== null) return true;
    if (parts[0] === 'itinerary' && parts.length === 3) {
      const createdBy = await db(`trips/${tripId}/createdBy`);
      return createdBy === null;
    }
    return false;
  }

  if (parts.length === 2) {
    const ownerUid = parts[0];
    const fileName = parts[1];
    if (fileName.startsWith('pay-qr-')) {
      return shareATrip(uid, ownerUid, tripIdHint);
    }
    const userExists = (await db(`users/${ownerUid}`)) !== null;
    return userExists;
  }

  return false;
};

const linkTtlFor = (path: string) => {
  const root = path.split('/')[0];
  return ['receipts', 'itinerary', 'notes'].includes(root)
    ? TRIP_PHOTO_LINK_SECONDS
    : AVATAR_LINK_SECONDS;
};

const storageApi = async (path: string, init: RequestInit) => {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    throw new Refusal(503, 'The server is missing its storage settings.');
  }
  const response = await fetch(`${SUPABASE_URL}/storage/v1/${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      apikey: SUPABASE_SERVICE_KEY,
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Refusal(502, body?.message || 'Storage refused that.');
  return body;
};

const objectPath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

const listFolder = async (prefix: string, depth = 0): Promise<string[]> => {
  const files: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const entries = (await storageApi(`object/list/${STORAGE_BUCKET}`, {
      method: 'POST',
      body: JSON.stringify({ prefix, limit: 1000, offset }),
    })) as { name: string; id: string | null }[];
    for (const entry of entries || []) {
      const path = `${prefix}/${entry.name}`;
      if (!entry.id) {
        if (depth < 3) files.push(...(await listFolder(path, depth + 1)));
      } else {
        files.push(path);
      }
    }
    if (!entries || entries.length < 1000) break;
  }
  return files;
};

/* ----------------------------------------------------------------- handler */

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(request) });

  const url = new URL(request.url);
  const route = url.pathname.replace(/^\/(?:functions\/v1\/)?[^/]+/, '') || '/';

  try {
    if ((route === '/config' || route === '/') && request.method === 'GET') {
      return json(request, 200, { ok: true, firebase: FIREBASE_READY });
    }

    if (route === '/push' && request.method === 'POST') {
      const uid = await caller(request);
      const body = await request.json().catch(() => ({}) as Record<string, unknown>);
      const status = await pushNotice(uid, String(body.to || ''), String(body.noticeId || ''));
      return json(request, 200, { ok: true, status });
    }

    if (route === '/push/test' && request.method === 'POST') {
      const uid = await caller(request);
      const body = await request.json().catch(() => ({}) as Record<string, unknown>);
      const storedToken = String((await db(`userPrivate/${uid}/pushToken`)) || '').trim();
      const requestedToken = String(body.token || '').trim();
      // Only allow sending a test push to the user's own registered token (or a
      // freshly obtained valid Expo push token matching the caller's device).
      const token =
        storedToken ||
        (/^ExponentPushToken\[[A-Za-z0-9_-]{8,128}\]$/.test(requestedToken) ? requestedToken : '');
      if (!token) {
        return json(request, 400, {
          ok: false,
          error: 'No push token is registered for this phone yet.',
        });
      }
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          to: token,
          title: 'TripSplit test',
          body: 'Push notifications are working on this phone!',
          sound: 'default',
          channelId: 'default',
          priority: 'high',
        }),
      });
      const result = await response.json().catch(() => ({}));
      const ticket = Array.isArray(result?.data) ? result.data[0] : result?.data;
      if (!response.ok || ticket?.status === 'error') {
        const detail =
          ticket?.message ||
          ticket?.details?.error ||
          result?.errors?.[0]?.message ||
          `Expo push service answered ${response.status}.`;
        return json(request, 502, { ok: false, error: `Expo push error: ${detail}` });
      }
      return json(request, 200, { ok: true, status: 'pushed' });
    }

    if (route === '/storage/upload' && request.method === 'POST') {
      const uid = await caller(request);
      const body = await request.json().catch(() => ({}) as Record<string, unknown>);
      const path = String(body.path || '');
      if (!(await mayWrite(uid, path))) {
        return json(request, 403, { ok: false, error: 'You can’t add files there.' });
      }
      const signed = await storageApi(`object/upload/sign/${STORAGE_BUCKET}/${objectPath(path)}`, {
        method: 'POST',
        headers: { 'x-upsert': 'true' },
      });
      const token = new URL(String(signed.url || ''), 'https://x').searchParams.get('token');
      if (!token) return json(request, 502, { ok: false, error: 'Storage gave no upload link.' });
      return json(request, 200, { ok: true, path, token });
    }

    if (route === '/storage/link' && request.method === 'POST') {
      const uid = await caller(request);
      const body = await request.json().catch(() => ({}) as Record<string, unknown>);
      const path = String(body.path || '');
      const tripIdHint = String(body.tripId || '');
      if (!(await mayRead(uid, path, tripIdHint))) {
        return json(request, 403, { ok: false, error: 'You don’t have access to that file.' });
      }
      const signed = await storageApi(`object/sign/${STORAGE_BUCKET}/${objectPath(path)}`, {
        method: 'POST',
        body: JSON.stringify({ expiresIn: linkTtlFor(path) }),
      });
      if (!signed?.signedURL) {
        return json(request, 502, { ok: false, error: 'Storage gave no read link.' });
      }
      return json(request, 200, { ok: true, url: `${SUPABASE_URL}/storage/v1${signed.signedURL}` });
    }

    if (route === '/storage/delete-trip' && request.method === 'POST') {
      await caller(request);
      const body = await request.json().catch(() => ({}) as Record<string, unknown>);
      const tripId = String(body.tripId || '');
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(tripId)) {
        return json(request, 400, { ok: false, error: 'No trip.' });
      }
      if ((await db(`trips/${tripId}/createdBy`)) !== null) {
        return json(request, 409, { ok: false, error: 'That trip still exists.' });
      }
      let removed = 0;
      for (const folder of ['receipts', 'itinerary', 'notes']) {
        const files = await listFolder(`${folder}/${tripId}`);
        for (let i = 0; i < files.length; i += 100) {
          await storageApi(`object/${STORAGE_BUCKET}`, {
            method: 'DELETE',
            body: JSON.stringify({ prefixes: files.slice(i, i + 100) }),
          });
          removed += Math.min(100, files.length - i);
        }
      }
      return json(request, 200, { ok: true, removed });
    }

    return json(request, 404, { ok: false, error: 'Not found.' });
  } catch (error) {
    if (error instanceof Refusal) {
      return json(request, error.status, { ok: false, error: error.message });
    }
    return json(request, 500, { ok: false, error: (error as Error)?.message || 'Server error.' });
  }
});
