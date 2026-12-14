import assert from 'node:assert/strict';
import {
  DEFAULT_ROUTE_STALE_MS,
  getRouteFreshnessState,
  shouldAutoRecalculateRoute,
} from './routeFreshness.js';

const base = 1_700_000_000_000;

assert.equal(DEFAULT_ROUTE_STALE_MS, 300_000);

// None when no route has been calculated yet
assert.equal(getRouteFreshnessState(null, base).status, 'none');
assert.equal(getRouteFreshnessState(null, base).isStale, false);

// Fresh (< 3 min)
const fresh = getRouteFreshnessState(base, base + 60_000);
assert.equal(fresh.status, 'fresh');
assert.equal(fresh.isStale, false);
assert.equal(fresh.ageMinutes, 1);

// Aging (3-4.9 min)
const aging = getRouteFreshnessState(base, base + 210_000);
assert.equal(aging.status, 'aging');
assert.equal(aging.isStale, false);

// Stale (>= 5 min)
const stale = getRouteFreshnessState(base, base + 305_000);
assert.equal(stale.status, 'stale');
assert.equal(stale.isStale, true);
assert.equal(stale.ageMinutes, 5);
assert.match(stale.label, /5 min/i);

// Clock skew guard: device clock jumped backward
const skew = getRouteFreshnessState(base + 10_000, base);
assert.equal(skew.ageMs, 0);
assert.equal(skew.isStale, false);

// Non-finite nowMs guard (never produces NaN)
const nanNow = getRouteFreshnessState(Date.now() - 60_000, Number.NaN);
assert.equal(Number.isFinite(nanNow.ageMs), true);
assert.equal(Number.isFinite(nanNow.ageMinutes), true);
assert.doesNotMatch(nanNow.label, /NaN/);

// Auto-recalculation triggers
assert.equal(shouldAutoRecalculateRoute({ calculatedAtMs: base, nowMs: base + 301_000 }).shouldRecalculate, true);
assert.equal(shouldAutoRecalculateRoute({ calculatedAtMs: base, nowMs: base + 30_000, hazardVersionChanged: true }).shouldRecalculate, true);
assert.equal(shouldAutoRecalculateRoute({ calculatedAtMs: base, nowMs: base + 30_000, movedMeters: 60 }).shouldRecalculate, true);
assert.equal(shouldAutoRecalculateRoute({ calculatedAtMs: base, nowMs: base + 30_000, reconnected: true }).shouldRecalculate, true);
assert.equal(shouldAutoRecalculateRoute({ calculatedAtMs: base, nowMs: base + 30_000 }).shouldRecalculate, false);

console.log('✅ ALL ROUTE FRESHNESS TESTS PASSED!');
