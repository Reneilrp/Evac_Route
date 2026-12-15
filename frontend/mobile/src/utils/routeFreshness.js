export const DEFAULT_ROUTE_STALE_MS = 5 * 60 * 1000; // 5 minutes
export const AGING_ROUTE_MS = 3 * 60 * 1000; // 3 minutes
export const AUTO_RECALC_MOVE_METERS = 50;

/**
 * Computes age and freshness status for the currently cached evacuation route.
 * Clamps elapsed time to >= 0 to protect against device clock skew.
 */
export function getRouteFreshnessState(
  calculatedAtMs,
  nowMs = Date.now(),
  staleThresholdMs = DEFAULT_ROUTE_STALE_MS
) {
  if (typeof calculatedAtMs !== 'number' || !Number.isFinite(calculatedAtMs)) {
    return {
      ageMs: 0,
      ageMinutes: 0,
      isStale: false,
      status: 'none',
      label: '',
    };
  }

  const safeNowMs = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const ageMs = Math.max(0, safeNowMs - calculatedAtMs);
  const ageMinutes = Math.floor(ageMs / 60_000);
  const isStale = ageMs >= staleThresholdMs;

  if (isStale) {
    return {
      ageMs,
      ageMinutes,
      isStale: true,
      status: 'stale',
      label: `Offline route is ${ageMinutes} min${ageMinutes === 1 ? '' : 's'} old — Tap to refresh`,
    };
  }

  if (ageMs >= AGING_ROUTE_MS) {
    return {
      ageMs,
      ageMinutes,
      isStale: false,
      status: 'aging',
      label: `Route calculated ${ageMinutes} mins ago`,
    };
  }

  return {
    ageMs,
    ageMinutes,
    isStale: false,
    status: 'fresh',
    label: ageMinutes < 1 ? 'Route updated just now' : `Route updated ${ageMinutes} min${ageMinutes === 1 ? '' : 's'} ago`,
  };
}

/**
 * Determines whether the active evacuation route should be recalculated automatically.
 */
export function shouldAutoRecalculateRoute({
  calculatedAtMs,
  nowMs = Date.now(),
  staleThresholdMs = DEFAULT_ROUTE_STALE_MS,
  hazardVersionChanged = false,
  movedMeters = 0,
  reconnected = false,
} = {}) {
  if (hazardVersionChanged) {
    return { shouldRecalculate: true, reason: 'hazard_update' };
  }
  if (reconnected) {
    return { shouldRecalculate: true, reason: 'network_reconnected' };
  }
  if (typeof movedMeters === 'number' && movedMeters >= AUTO_RECALC_MOVE_METERS) {
    return { shouldRecalculate: true, reason: 'user_moved' };
  }
  const freshness = getRouteFreshnessState(calculatedAtMs, nowMs, staleThresholdMs);
  if (freshness.isStale) {
    return { shouldRecalculate: true, reason: 'route_stale' };
  }
  return { shouldRecalculate: false, reason: null };
}
