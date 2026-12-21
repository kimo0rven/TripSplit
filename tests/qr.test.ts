import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildFriendQr, buildTripQr, parseQrPayload } from '../src/utils/qr.ts';

test('parses valid TripSplit trip and friend QR payloads', () => {
  assert.deepEqual(parseQrPayload(buildTripQr('ab12cd')), { type: 'trip', code: 'AB12CD' });
  assert.deepEqual(parseQrPayload('tripsplit://join/ab12cd'), { type: 'trip', code: 'AB12CD' });
  assert.deepEqual(parseQrPayload('https://tripsplit-14f93.web.app/j?code=ab12cd#frag'), {
    type: 'trip',
    code: 'AB12CD',
  });
  assert.deepEqual(parseQrPayload(buildFriendQr('user_1234')), {
    type: 'friend',
    uid: 'user_1234',
  });
  assert.deepEqual(parseQrPayload('AB12CD'), { type: 'trip', code: 'AB12CD' });
});

test('rejects malformed URI encodings, non-TripSplit URLs, and non-join app routes', () => {
  assert.equal(parseQrPayload('https://tripsplit-14f93.web.app/j?code=%E0%A4%A').type, 'unknown');
  assert.equal(parseQrPayload('https://evil.example.com/j?code=AB12CD').type, 'unknown');
  assert.equal(parseQrPayload('https://evil.example.com/?uid=user_1234').type, 'unknown');
  assert.equal(parseQrPayload('https://tripsplit-14f93.web.app/dashboard').type, 'unknown');
  assert.equal(parseQrPayload('https://example.com/menu').type, 'unknown');
});
