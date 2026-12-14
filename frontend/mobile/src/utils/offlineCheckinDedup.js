export const OFFLINE_CHECKIN_QUEUE_KEY = 'OFFLINE_CHECKIN_QUEUE';
export const OFFLINE_RECENT_SCANS_KEY = 'OFFLINE_RECENT_CHECKIN_SCANS';
export const DEFAULT_DEDUP_WINDOW_MS = 12 * 60 * 60 * 1000; // 12 hours

/**
 * Extracts a canonical household identifier independent of 5-second rotating TOTP timestamps/HMACs.
 */
export function extractCanonicalFamilyKey(payload = {}) {
  if (payload.family_profile_id != null && String(payload.family_profile_id).trim() !== '') {
    return `family:${String(payload.family_profile_id).trim()}`;
  }
  const raw = String(payload.qr_code_hash || '').trim();
  if (!raw) return null;

  const parts = raw.split(':');
  // Rotating 4-part (familyId:timestamp:hmac:headcount) or 3-part (familyId:timestamp:hmac)
  if ((parts.length === 4 || parts.length === 3) && parts[0].trim() !== '') {
    return `family:${parts[0].trim()}`;
  }
  return `hash:${raw}`;
}

export function buildDedupKey(payload = {}) {
  const shelterId = payload.shelter_id ?? payload.target_shelter_id ?? 'unknown';
  const familyKey = extractCanonicalFamilyKey(payload);
  if (!familyKey) return null;
  const action = String(payload.action || 'checkin').toLowerCase();
  return `${shelterId}:${familyKey}:${action}`;
}

async function readJson(storage, key, fallback) {
  const raw = await storage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch (_e) {
    return fallback;
  }
}

/**
 * Deduplicated offline check-in enqueue using canonical family key + 12-hour local ledger.
 */
export async function enqueueDeduplicatedCheckin(payload, storage, nowMs = Date.now(), dedupWindowMs = DEFAULT_DEDUP_WINDOW_MS) {
  const queue = await readJson(storage, OFFLINE_CHECKIN_QUEUE_KEY, []);
  const recentMap = await readJson(storage, OFFLINE_RECENT_SCANS_KEY, {});
  const dedupKey = buildDedupKey(payload);

  // Prune expired ledger entries
  for (const [k, entry] of Object.entries(recentMap)) {
    if (!entry?.scannedAtMs || nowMs - entry.scannedAtMs > dedupWindowMs) {
      delete recentMap[k];
    }
  }

  // 1. Check active pending queue for same canonical family at same shelter
  if (dedupKey) {
    const existingQueued = queue.find((item) => item.dedupKey === dedupKey || buildDedupKey(item.payload) === dedupKey);
    if (existingQueued) {
      return {
        status: 'duplicate_blocked',
        item: existingQueued,
        reason: 'Duplicate scan blocked: this IDP household is already queued for check-in at this shelter.',
      };
    }

    // 2. Check recent offline scan ledger (prevents re-scanning even after queue flushed)
    const recentEntry = recentMap[dedupKey];
    if (recentEntry && nowMs - recentEntry.scannedAtMs <= dedupWindowMs) {
      return {
        status: 'duplicate_blocked',
        item: recentEntry,
        reason: 'Duplicate scan blocked: this IDP household was already scanned at this shelter.',
      };
    }
  }

  const clientScanUuid =
    payload.client_scan_uuid ||
    `scan_${nowMs}_${Math.random().toString(36).substring(2, 10)}`;

  const enrichedPayload = {
    ...payload,
    client_scan_uuid: clientScanUuid,
    is_offline_sync: true,
    action: payload.action || 'checkin',
  };

  const checkinItem = {
    id: `checkin_${nowMs}_${Math.random().toString(36).substring(2, 7)}`,
    dedupKey,
    payload: enrichedPayload,
    queuedAt: new Date(nowMs).toISOString(),
  };

  queue.push(checkinItem);
  await storage.setItem(OFFLINE_CHECKIN_QUEUE_KEY, JSON.stringify(queue));

  if (dedupKey) {
    recentMap[dedupKey] = {
      id: checkinItem.id,
      client_scan_uuid: clientScanUuid,
      scannedAtMs: nowMs,
    };
    await storage.setItem(OFFLINE_RECENT_SCANS_KEY, JSON.stringify(recentMap));
  }

  return {
    status: 'queued',
    item: checkinItem,
  };
}
