import assert from 'node:assert/strict';
import {
  OFFLINE_CHECKIN_QUEUE_KEY,
  extractCanonicalFamilyKey,
  enqueueDeduplicatedCheckin,
} from '../utils/offlineCheckinDedup.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    async getItem(k) { return map.has(k) ? map.get(k) : null; },
    async setItem(k, v) { map.set(k, String(v)); },
    async removeItem(k) { map.delete(k); },
  };
}

// 1. Canonical family key ignores rotating timestamp & HMAC
assert.equal(extractCanonicalFamilyKey({ qr_code_hash: '42:1700000000:abc123:4' }), 'family:42');
assert.equal(extractCanonicalFamilyKey({ qr_code_hash: '42:1700000006:xyz999:4' }), 'family:42');
assert.equal(extractCanonicalFamilyKey({ qr_code_hash: 'static_hash_99' }), 'hash:static_hash_99');

const storage = createMemoryStorage();
const baseNow = 1_700_000_000_000;

// 2. First offline scan succeeds and is queued with client_scan_uuid + is_offline_sync
const first = await enqueueDeduplicatedCheckin(
  { qr_code_hash: '42:1700000000:abc123:4', shelter_id: 7, actual_headcount: 4 },
  storage,
  baseNow
);
assert.equal(first.status, 'queued');
assert.ok(first.item.payload.client_scan_uuid);
assert.equal(first.item.payload.is_offline_sync, true);

// 3. Rescanning same family 6s later with DIFFERENT rotated TOTP hash is blocked!
const dup = await enqueueDeduplicatedCheckin(
  { qr_code_hash: '42:1700000006:xyz999:4', shelter_id: 7, actual_headcount: 4 },
  storage,
  baseNow + 6_000
);
assert.equal(dup.status, 'duplicate_blocked');
assert.equal(JSON.parse(await storage.getItem(OFFLINE_CHECKIN_QUEUE_KEY)).length, 1);

// 4. Different family at same shelter is allowed
const other = await enqueueDeduplicatedCheckin(
  { qr_code_hash: '43:1700000006:def456:3', shelter_id: 7, actual_headcount: 3 },
  storage,
  baseNow + 7_000
);
assert.equal(other.status, 'queued');
assert.equal(JSON.parse(await storage.getItem(OFFLINE_CHECKIN_QUEUE_KEY)).length, 2);

// 5. Same family after queue clears (synced) is STILL blocked within 12h recent ledger!
await storage.setItem(OFFLINE_CHECKIN_QUEUE_KEY, JSON.stringify([]));
const dupAfterFlush = await enqueueDeduplicatedCheckin(
  { qr_code_hash: '42:1700000060:newmac:4', shelter_id: 7, actual_headcount: 4 },
  storage,
  baseNow + 60_000
);
assert.equal(dupAfterFlush.status, 'duplicate_blocked');

console.log('✅ ALL OFFLINE QR DEDUPLICATION TESTS PASSED!');
