import assert from 'node:assert';
import {
  classifyResidentHazardAlert,
  shouldBypassDestinationProximityModal,
  doesCachedRouteViolateActiveHazards,
} from './perimeterAlertHelper.js';

console.log('🧪 Starting Resident Inside-Perimeter Alert Classification Tests...\n');

const blockRing = [
  [122.070, 6.920],
  [122.074, 6.920],
  [122.074, 6.924],
  [122.070, 6.924],
  [122.070, 6.920],
];

const highFloodPerimeter = {
  id: 801,
  name: 'Tumaga Deep Flood Perimeter',
  latitude: 6.922,
  longitude: 122.072,
  radius_meters: 250,
  geometry_type: 'perimeter',
  corridor_coordinates: blockRing,
  hazard_type: 'flood',
  severity_level: 'high',
  is_active: true,
};

const lowFirePerimeter = {
  id: 802,
  name: 'Tetuan Compound Fire',
  latitude: 6.922,
  longitude: 122.072,
  radius_meters: 150,
  geometry_type: 'perimeter',
  corridor_coordinates: blockRing,
  hazard_type: 'building_fire',
  severity_level: 'low',
  is_active: true,
};

const lowFloodPerimeter = {
  id: 803,
  name: 'Ankle-Deep Flood Vicinity',
  latitude: 6.922,
  longitude: 122.072,
  radius_meters: 250,
  geometry_type: 'perimeter',
  corridor_coordinates: blockRing,
  hazard_type: 'flood',
  severity_level: 'low',
  is_active: true,
};

// 1. Inside High Flood perimeter -> inside_impassable, persistent, PERIMETER
const r1 = classifyResidentHazardAlert([122.072, 6.922], [highFloodPerimeter], 'pedestrian');
assert.strictEqual(r1.tier, 'inside_impassable');
assert.strictEqual(r1.isPersistent, true);
assert.strictEqual(r1.geometryLabel, 'PERIMETER');
assert.strictEqual(r1.hazard.id, 801);

// 2. Inside Low Building Fire perimeter -> inside_impassable (fire is always impassable), persistent
const r2 = classifyResidentHazardAlert([122.072, 6.922], [lowFirePerimeter], 'pedestrian');
assert.strictEqual(r2.tier, 'inside_impassable');
assert.strictEqual(r2.isPersistent, true);
assert.strictEqual(r2.hazard.id, 802);

// 3. Inside Low Flood perimeter -> inside_caution (Amber), persistent
const r3 = classifyResidentHazardAlert([122.072, 6.922], [lowFloodPerimeter], 'pedestrian');
assert.strictEqual(r3.tier, 'inside_caution');
assert.strictEqual(r3.isPersistent, true);
assert.strictEqual(r3.geometryLabel, 'PERIMETER');
assert.strictEqual(r3.hazard.id, 803);

// 4. 120m outside perimeter (within 300m buffer) -> nearby, non-persistent
const r4 = classifyResidentHazardAlert([122.0751, 6.922], [highFloodPerimeter], 'pedestrian');
assert.strictEqual(r4.tier, 'nearby');
assert.strictEqual(r4.isPersistent, false);
assert.strictEqual(r4.hazard.id, 801);

// 5. Inside BOTH Low Flood and Building Fire -> prioritizes inside_impassable (Fire)
const r5 = classifyResidentHazardAlert(
  [122.072, 6.922],
  [lowFloodPerimeter, lowFirePerimeter],
  'pedestrian'
);
assert.strictEqual(r5.tier, 'inside_impassable');
assert.strictEqual(r5.hazard.id, 802);

// 6. Far from all hazards -> clear
const r6 = classifyResidentHazardAlert([122.095, 6.950], [highFloodPerimeter, lowFloodPerimeter], 'pedestrian');
assert.strictEqual(r6.tier, 'clear');
assert.strictEqual(r6.hazard, null);
assert.strictEqual(r6.isPersistent, false);

// 7. Regression tests for I1 (1-tap Safe Route Out bypass) & I5 (segment-level cached route invalidation)
const shelterOutsideButWithin500m = { id: 10, name: 'Nearby Safe School', latitude: 6.9255, longitude: 122.072 };
assert.strictEqual(
  shouldBypassDestinationProximityModal(r1, shelterOutsideButWithin500m, [highFloodPerimeter], 'pedestrian'),
  true,
  'Resident trapped inside an impassable perimeter must bypass DestinationProximityModal for an outside shelter'
);

const secondFirePerimeter = {
  ...lowFirePerimeter,
  id: 899,
  corridor_coordinates: [
    [122.070, 6.925],
    [122.074, 6.925],
    [122.074, 6.927],
    [122.070, 6.927],
    [122.070, 6.925],
  ],
};
assert.strictEqual(
  shouldBypassDestinationProximityModal(r1, shelterOutsideButWithin500m, [highFloodPerimeter, secondFirePerimeter], 'pedestrian'),
  false,
  'Must NOT bypass warning if the target shelter itself sits strictly inside a DIFFERENT impassable hazard'
);

// Cached route piercing highFloodPerimeter between two vertices sitting outside it MUST be invalidated
const piercingCachedPath = [[122.065, 6.922], [122.080, 6.922]];
assert.strictEqual(
  doesCachedRouteViolateActiveHazards(piercingCachedPath, [122.065, 6.922], [highFloodPerimeter], 'pedestrian'),
  true,
  'Cached route piercing a perimeter between vertices must be invalidated'
);

// Cached Egress route starting inside enclosing highFloodPerimeter (exiting cleanly) must NOT be falsely invalidated
const egressCachedPath = [[122.072, 6.922], [122.080, 6.922]];
assert.strictEqual(
  doesCachedRouteViolateActiveHazards(egressCachedPath, [122.072, 6.922], [highFloodPerimeter], 'pedestrian'),
  false,
  'Cached Egress route exiting an enclosing perimeter must not be falsely invalidated'
);

console.log('✅ ALL RESIDENT INSIDE-PERIMETER ALERT CLASSIFICATION TESTS PASSED!');
