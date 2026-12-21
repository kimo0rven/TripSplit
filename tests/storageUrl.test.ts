import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  extractStoragePath,
  isManagedStorageUrl,
  isSignedUrlExpired,
  signedUrlExpiry,
} from '../src/utils/storageUrl.ts';

const makeJwt = (payload: Record<string, unknown>) => {
  const b64url = (value: unknown) =>
    Buffer.from(JSON.stringify(value))
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.sig`;
};

const signedUrl = (path: string, exp?: number, extra = '') => {
  const token = exp !== undefined ? makeJwt({ url: `TripSplit/${path}`, exp }) : 'not-a-jwt';
  return `https://cjgtwvqicfijphofmcye.supabase.co/storage/v1/object/sign/TripSplit/${path}?token=${token}${extra}`;
};

test('extractStoragePath reads 2-, 3-, and 4-segment signed storage URLs', () => {
  assert.equal(
    extractStoragePath(signedUrl('uid123/1730000000-abc.jpg', 2_000_000_000, '&t=1730000001')),
    'uid123/1730000000-abc.jpg',
  );
  assert.equal(
    extractStoragePath(signedUrl('uid123/pay-qr-1730000000.png', 2_000_000_000)),
    'uid123/pay-qr-1730000000.png',
  );
  assert.equal(
    extractStoragePath(signedUrl('receipts/trip_1/1730000000-a1b2.jpg', 2_000_000_000)),
    'receipts/trip_1/1730000000-a1b2.jpg',
  );
  assert.equal(
    extractStoragePath(signedUrl('notes/trip_1/note-9/photo.webp', 2_000_000_000)),
    'notes/trip_1/note-9/photo.webp',
  );
});

test('extractStoragePath rejects local, external, traversal, or wrong-bucket URLs', () => {
  assert.equal(extractStoragePath('file:///data/user/0/photo.jpg'), null);
  assert.equal(extractStoragePath('blob:https://tripsplit-14f93.web.app/1234'), null);
  assert.equal(extractStoragePath('https://example.com/avatar.jpg'), null);
  assert.equal(
    extractStoragePath('https://abc.supabase.co/storage/v1/object/sign/OtherBucket/u/a.jpg?token=x'),
    null,
  );
  assert.equal(
    extractStoragePath('https://abc.supabase.co/storage/v1/object/sign/TripSplit/u/../a.jpg?token=x'),
    null,
  );
  assert.equal(
    extractStoragePath('https://abc.supabase.co/storage/v1/object/sign/TripSplit/onlyone.jpg?token=x'),
    null,
  );
  assert.equal(isManagedStorageUrl('file:///tmp/x.jpg'), false);
  assert.equal(isManagedStorageUrl(signedUrl('receipts/t1/a.jpg', 2_000_000_000)), true);
});

test('signedUrlExpiry decodes JWT exp and ignores malformed tokens', () => {
  const exp = 1_900_000_000;
  assert.equal(signedUrlExpiry(signedUrl('u1/a.jpg', exp)), exp);
  assert.equal(signedUrlExpiry(signedUrl('u1/a.jpg', exp, '&t=999')), exp);
  assert.equal(signedUrlExpiry(signedUrl('u1/a.jpg')), null);
  assert.equal(signedUrlExpiry('https://example.com/plain.jpg'), null);
  assert.equal(signedUrlExpiry(null), null);
});

test('isSignedUrlExpired detects expired and soon-to-expire links using buffer', () => {
  const nowSec = 1_800_000_000;
  const nowMs = nowSec * 1000;
  const day = 60 * 60 * 24;

  // Already expired
  assert.equal(isSignedUrlExpired(signedUrl('receipts/t1/a.jpg', nowSec - 60), day, nowMs), true);
  // Expiring within 24h buffer
  assert.equal(isSignedUrlExpired(signedUrl('receipts/t1/a.jpg', nowSec + 3600), day, nowMs), true);
  // Still valid well beyond 24h buffer
  assert.equal(
    isSignedUrlExpired(signedUrl('receipts/t1/a.jpg', nowSec + day * 10), day, nowMs),
    false,
  );
  // Local/external URLs are never considered expired managed URLs
  assert.equal(isSignedUrlExpired('file:///cache/a.jpg', day, nowMs), false);
});
