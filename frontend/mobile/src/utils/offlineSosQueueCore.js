export const OFFLINE_SOS_QUEUE_KEY = 'OFFLINE_SOS_QUEUE';

/**
 * Pure, testable core for queueing and flushing offline SOS requests.
 * Preserves EVERY remaining queued item on transient network/server/auth failures
 * so emergency SOS payloads are never lost on reconnect races.
 */
export async function enqueueOfflineSosItem(payload, storage, nowMs = Date.now()) {
  const stored = await storage.getItem(OFFLINE_SOS_QUEUE_KEY);
  let queue = [];
  try {
    const parsed = stored ? JSON.parse(stored) : [];
    queue = Array.isArray(parsed) ? parsed : [];
  } catch {
    queue = [];
  }

  const item = {
    id: `sos_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    payload,
    queuedAt: new Date(nowMs).toISOString(),
  };
  queue.push(item);
  await storage.setItem(OFFLINE_SOS_QUEUE_KEY, JSON.stringify(queue));
  return { item, count: queue.length };
}

export async function getOfflineSosQueueLength(storage) {
  const stored = await storage.getItem(OFFLINE_SOS_QUEUE_KEY);
  if (!stored) return 0;
  try {
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export async function flushOfflineSosItems(storage, sendPayload) {
  const stored = await storage.getItem(OFFLINE_SOS_QUEUE_KEY);
  if (!stored) return { sent: 0, remaining: 0, dropped: 0 };

  let queue;
  try {
    const parsed = JSON.parse(stored);
    queue = Array.isArray(parsed) ? parsed : [];
  } catch {
    return { sent: 0, remaining: 0, dropped: 0 };
  }

  if (queue.length === 0) {
    return { sent: 0, remaining: 0, dropped: 0 };
  }

  const remaining = [];
  let sent = 0;
  let dropped = 0;

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    try {
      await sendPayload(item.payload, item);
      sent += 1;
    } catch (error) {
      const status = error?.response?.status;
      // Network error (no response), timeout, auth refresh pending (401), rate-limit (429), or server 5xx:
      // Stop attempting further sends now and PRESERVE this item AND all later queued items!
      const isRetryable =
        !error?.response ||
        status === 401 ||
        status === 408 ||
        status === 429 ||
        status >= 500;

      if (isRetryable) {
        remaining.push(...queue.slice(i));
        break;
      }

      // Permanent 4xx validation error on this specific item — drop only this item and continue
      dropped += 1;
    }
  }

  // Merge with any new SOS item that may have been enqueued while this flush was in flight
  try {
    const latestStored = await storage.getItem(OFFLINE_SOS_QUEUE_KEY);
    const latestQueue = latestStored ? JSON.parse(latestStored) : [];
    if (Array.isArray(latestQueue)) {
      const knownIds = new Set(queue.map((q) => q.id));
      for (const newest of latestQueue) {
        if (newest?.id && !knownIds.has(newest.id)) {
          remaining.push(newest);
        }
      }
    }
  } catch {
    // Keep computed remaining array if storage read fails
  }

  await storage.setItem(OFFLINE_SOS_QUEUE_KEY, JSON.stringify(remaining));
  return { sent, remaining: remaining.length, dropped };
}
