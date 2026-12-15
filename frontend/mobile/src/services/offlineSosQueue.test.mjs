import assert from 'node:assert/strict';
import {
  OFFLINE_SOS_QUEUE_KEY,
  enqueueOfflineSosItem,
  getOfflineSosQueueLength,
  flushOfflineSosItems,
} from '../utils/offlineSosQueueCore.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    async getItem(k) { return map.has(k) ? map.get(k) : null; },
    async setItem(k, v) { map.set(k, String(v)); },
    async removeItem(k) { map.delete(k); },
  };
}

const storage = createMemoryStorage();

// 1. Enqueue two SOS payloads while offline
await enqueueOfflineSosItem({ latitude: 6.91, longitude: 122.07, headcount: 3, hazard_type: 'flood' }, storage, 1000);
await enqueueOfflineSosItem({ latitude: 6.92, longitude: 122.08, headcount: 5, hazard_type: 'building_fire' }, storage, 2000);
assert.equal(await getOfflineSosQueueLength(storage), 2);

// 2. First reconnect attempt hits transient network failure (!error.response) -> MUST preserve ALL 2 items!
const failRes = await flushOfflineSosItems(storage, async () => {
  const err = new Error('Network Error');
  err.code = 'ERR_NETWORK';
  throw err;
});
assert.deepEqual(failRes, { sent: 0, remaining: 2, dropped: 0 });
assert.equal(
  await getOfflineSosQueueLength(storage),
  2,
  'Transient network failure on item #0 MUST NOT drop item #1 from AsyncStorage'
);

// 3. Second reconnect attempt hits 503 after sending item #0 -> item #1 preserved
let callCount = 0;
const partialRes = await flushOfflineSosItems(storage, async () => {
  callCount += 1;
  if (callCount === 2) {
    const err = new Error('Service Unavailable');
    err.response = { status: 503 };
    throw err;
  }
});
assert.deepEqual(partialRes, { sent: 1, remaining: 1, dropped: 0 });
assert.equal(await getOfflineSosQueueLength(storage), 1);

// 4. Third attempt succeeds -> remaining item sent & queue cleared
const sentPayloads = [];
const okRes = await flushOfflineSosItems(storage, async (payload) => {
  sentPayloads.push(payload);
});
assert.deepEqual(okRes, { sent: 1, remaining: 0, dropped: 0 });
assert.equal(await getOfflineSosQueueLength(storage), 0);
assert.equal(sentPayloads.length, 1);
assert.equal(sentPayloads[0].headcount, 5);
assert.equal(sentPayloads[0].hazard_type, 'building_fire');

// 5. Concurrent enqueue during an in-flight flush is never clobbered
await enqueueOfflineSosItem({ latitude: 6.91, longitude: 122.07, headcount: 2 }, storage, 3000);
const raceRes = await flushOfflineSosItems(storage, async () => {
  await enqueueOfflineSosItem({ latitude: 6.93, longitude: 122.09, headcount: 4 }, storage, 4000);
});
assert.equal(raceRes.sent, 1);
assert.equal(raceRes.remaining, 1);
assert.equal(await getOfflineSosQueueLength(storage), 1);

console.log('✅ ALL OFFLINE SOS QUEUE SYNC TESTS PASSED!');
