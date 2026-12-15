import assert from 'node:assert';
import {
  calculateOfflineRoute,
  fetchMapboxDirectionsRoute,
  isHazardImpassableForMode,
} from './astarRouter.js';

console.log('🧪 Starting A* & Mapbox Perimeter / Road Corridor / Egress Mode Tests...\n');

// Helper: Builds a deterministic synthetic graph (>= 20 nodes so calculateOfflineRoute uses it directly)
// Layout:
//   Node 1 (West: 122.060, 6.920) --- direct edge (1 -> 2, 1.0km) ---> Node 2 (East: 122.070, 6.920)
//   Node 1 -> Node 3 (North: 122.065, 6.925, 0.7km) -> Node 2 (0.7km)   [North bypass, total 1.4km]
//   Node 1 -> Node 4 (South: 122.065, 6.915, 0.75km) -> Node 2 (0.75km) [South bypass, total 1.5km]
function buildSyntheticGraph() {
  const nodesMap = {
    1: { id: 1, lat: 6.920, lng: 122.060 },
    2: { id: 2, lat: 6.920, lng: 122.070 },
    3: { id: 3, lat: 6.925, lng: 122.065 },
    4: { id: 4, lat: 6.915, lng: 122.065 },
    // Extra node inside west perimeter for Egress Mode tests
    5: { id: 5, lat: 6.920, lng: 122.063 },
  };
  for (let id = 100; id < 120; id++) {
    nodesMap[id] = { id, lat: 7.1 + id * 0.001, lng: 122.3 };
  }

  const edgesBySource = {
    1: [
      { target_node: 2, distance: 1.0, geometry: [[122.060, 6.920], [122.070, 6.920]] },
      { target_node: 3, distance: 0.7, geometry: [[122.060, 6.920], [122.065, 6.925]] },
      { target_node: 4, distance: 0.75, geometry: [[122.060, 6.920], [122.065, 6.915]] },
    ],
    3: [
      { target_node: 2, distance: 0.7, geometry: [[122.065, 6.925], [122.070, 6.920]] },
      { target_node: 1, distance: 0.7, geometry: [[122.065, 6.925], [122.060, 6.920]] },
    ],
    4: [
      { target_node: 2, distance: 0.75, geometry: [[122.065, 6.915], [122.070, 6.920]] },
      { target_node: 1, distance: 0.75, geometry: [[122.065, 6.915], [122.060, 6.920]] },
    ],
    // Egress node 5 (inside west perimeter) has two exits:
    // North exit (5 -> 3 -> 2) and South exit (5 -> 4 -> 2)
    5: [
      { target_node: 3, distance: 0.6, geometry: [[122.063, 6.920], [122.065, 6.925]] },
      { target_node: 4, distance: 0.65, geometry: [[122.063, 6.920], [122.065, 6.915]] },
    ],
  };

  return { nodesMap, edgesBySource };
}

// 1. Severity passability matrix check
console.log('1. Testing isHazardImpassableForMode...');
assert.strictEqual(isHazardImpassableForMode({ hazard_type: 'building_fire', severity_level: 'low' }, 'car'), true);
assert.strictEqual(isHazardImpassableForMode({ hazard_type: 'road_block', severity_level: 'high' }, '4_wheel'), true);
assert.strictEqual(isHazardImpassableForMode({ hazard_type: 'road_block', severity_level: 'low' }, 'car'), false);
assert.strictEqual(isHazardImpassableForMode({ hazard_type: 'flood', severity_level: 'high' }, 'car'), true);
assert.strictEqual(isHazardImpassableForMode({ hazard_type: 'flood', severity_level: 'high' }, 'boat'), false);
assert.strictEqual(isHazardImpassableForMode({ hazard_type: 'flood', severity_level: 'low' }, 'pedestrian'), false);
console.log('✅ Passability matrix verified.\n');

// 2. High Flood / Building Fire Perimeter avoidance (piercing direct edge with endpoints outside)
console.log('2. Testing High Flood & Building Fire perimeter detour in offline A*...');
const centerPerimeter = {
  id: 901,
  name: 'Central Block Fire Perimeter',
  latitude: 6.920,
  longitude: 122.065,
  radius_meters: 150,
  geometry_type: 'perimeter',
  hazard_type: 'building_fire',
  severity_level: 'medium',
  is_active: true,
  corridor_coordinates: [
    [122.0635, 6.9185],
    [122.0665, 6.9185],
    [122.0665, 6.9215],
    [122.0635, 6.9215],
    [122.0635, 6.9185],
  ],
};
const g1 = buildSyntheticGraph();
const resFire = calculateOfflineRoute(
  [122.060, 6.920],
  [122.070, 6.920],
  { ...g1, hazards: [centerPerimeter] },
  'car'
);
assert.strictEqual(resFire.status, 'success');
// Must take North bypass (1 -> 3 -> 2) instead of piercing center (1 -> 2)
assert.ok(
  resFire.path.some((pt) => Math.abs(pt[1] - 6.925) < 0.0005),
  'Route must detour via North bypass around Building Fire perimeter'
);
console.log('✅ Building Fire perimeter detour verified.\n');

// 3. Low-severity Flood perimeter caution warning when forced to cross
console.log('3. Testing Low-severity perimeter caution warning when unavoidable...');
const lowFloodPerimeter = {
  ...centerPerimeter,
  id: 902,
  name: 'Low Flood Vicinity',
  hazard_type: 'flood',
  severity_level: 'low',
};
const singleEdgeGraph = buildSyntheticGraph();
singleEdgeGraph.edgesBySource[1] = [
  { target_node: 2, distance: 1.0, geometry: [[122.060, 6.920], [122.070, 6.920]] },
];
const resCaution = calculateOfflineRoute(
  [122.060, 6.920],
  [122.070, 6.920],
  { ...singleEdgeGraph, hazards: [lowFloodPerimeter] },
  'pedestrian'
);
assert.strictEqual(resCaution.status, 'success');
assert.ok(
  resCaution.warnings.some((w) => w.toLowerCase().includes('not recommended') && w.includes('Low Flood Vicinity')),
  `Expected 'not recommended' warning for Low Flood perimeter, got: ${JSON.stringify(resCaution.warnings)}`
);
console.log('✅ Low-severity caution warning verified.\n');

// 4. Road Corridor polyline precision fix (must NOT block parallel road 100m away via bogus radius circle)
console.log('4. Testing road_corridor polyline precision (no bogus start-point circle block)...');
const southCorridor = {
  id: 903,
  name: 'South Street Blocked',
  latitude: 6.919,
  longitude: 122.060,
  radius_meters: 500, // length of corridor, NOT a 500m circle around (122.060, 6.919)!
  geometry_type: 'road_corridor',
  hazard_type: 'flood',
  severity_level: 'high',
  is_active: true,
  corridor_coordinates: [
    [122.060, 6.919],
    [122.065, 6.919],
  ],
};
const gCorridor = buildSyntheticGraph();
const resCorridor = calculateOfflineRoute(
  [122.060, 6.920],
  [122.070, 6.920],
  { ...gCorridor, hazards: [southCorridor] },
  'car'
);
assert.strictEqual(resCorridor.status, 'success');
// Direct path (lat 6.920) is ~110m north of southCorridor (lat 6.919), so it MUST stay open!
assert.strictEqual(
  resCorridor.path.some((pt) => Math.abs(pt[1] - 6.925) < 0.0005),
  false,
  'Parallel road ~110m away must NOT be blocked by a 500m-long road_corridor'
);
console.log('✅ Road corridor polyline precision verified.\n');

// 5. Egress Mode: Trapped resident inside impassable Perimeter A + second impassable Perimeter B on North exit
console.log('5. Testing Egress Mode (trapped inside Perimeter A while avoiding Perimeter B)...');
const enclosingPerimeterA = {
  id: 904,
  name: 'Enclosing Fire Block A',
  latitude: 6.920,
  longitude: 122.063,
  radius_meters: 120,
  geometry_type: 'perimeter',
  hazard_type: 'building_fire',
  severity_level: 'high',
  is_active: true,
  corridor_coordinates: [
    [122.0618, 6.9190],
    [122.0642, 6.9190],
    [122.0642, 6.9210],
    [122.0618, 6.9210],
    [122.0618, 6.9190],
  ],
};
const northBlockingPerimeterB = {
  id: 905,
  name: 'North Impassable Flood B',
  latitude: 6.925,
  longitude: 122.065,
  radius_meters: 150,
  geometry_type: 'perimeter',
  hazard_type: 'flood',
  severity_level: 'high',
  is_active: true,
  corridor_coordinates: [
    [122.0640, 6.9240],
    [122.0660, 6.9240],
    [122.0660, 6.9260],
    [122.0640, 6.9260],
    [122.0640, 6.9240],
  ],
};
const gEgress = buildSyntheticGraph();
const resEgress = calculateOfflineRoute(
  [122.063, 6.920], // Inside Perimeter A (snaps to node 5)
  [122.070, 6.920], // Safe shelter at node 2
  { ...gEgress, hazards: [enclosingPerimeterA, northBlockingPerimeterB] },
  'pedestrian'
);
assert.strictEqual(resEgress.status, 'success');
assert.strictEqual(resEgress.isEgressRoute, true, 'Must flag route as Egress Mode');
// Must escape via South exit (node 4 at lat 6.915) because North exit (node 3) is blocked by Perimeter B!
assert.ok(
  resEgress.path.some((pt) => Math.abs(pt[1] - 6.915) < 0.0005),
  'Egress route must avoid second impassable Perimeter B and take clear South exit'
);
assert.ok(
  resEgress.warnings.some((w) => w.toLowerCase().includes('exiting active') && w.includes('Enclosing Fire Block A')),
  `Expected egress warning, got: ${JSON.stringify(resEgress.warnings)}`
);
console.log('✅ Egress Mode verified (escapes enclosing perimeter while avoiding adjacent hazard).\n');

// 6. Online Mapbox Directions: perimeter exclusions, detour, and Egress Mode exemption
console.log('6. Testing fetchMapboxDirectionsRoute with perimeter exclude & Egress Mode...');
const originalFetch = globalThis.fetch;
const requestedUrls = [];
globalThis.fetch = async (url) => {
  requestedUrls.push(String(url));
  return {
    ok: true,
    json: async () => ({
      code: 'Ok',
      routes: [
        {
          distance: 850,
          duration: 120,
          geometry: {
            coordinates: [
              [122.063, 6.920], // starts inside enclosingPerimeterA
              [122.065, 6.915], // exits south
              [122.070, 6.920], // arrives at shelter
            ],
          },
          legs: [{ steps: [{ distance: 850, name: 'Exit Rd', maneuver: { instruction: 'Proceed forward', type: 'depart' } }] }],
        },
      ],
    }),
  };
};

try {
  // Egress case: origin inside enclosingPerimeterA, plus northBlockingPerimeterB outside
  const mapboxEgress = await fetchMapboxDirectionsRoute(
    [122.063, 6.920],
    [122.070, 6.920],
    'pk.test_token',
    'pedestrian',
    [enclosingPerimeterA, northBlockingPerimeterB]
  );
  assert.strictEqual(mapboxEgress.status, 'success');
  assert.strictEqual(mapboxEgress.isEgressRoute, true);
  // Start coordinate must NOT be warped off-road by sanitizePathFromHazards
  assert.deepStrictEqual(mapboxEgress.path[0], [122.063, 6.920], 'Origin inside enclosing perimeter must not be warped');
  // Exclude query parameter must exclude northBlockingPerimeterB (122.065 6.925), NOT enclosingPerimeterA (122.063 6.92)
  const excludeQuery = new URL(requestedUrls[0]).searchParams.get('exclude') || '';
  assert.ok(excludeQuery.length > 0, 'Non-enclosing Perimeter B must be in exclude param');
  assert.ok(excludeQuery.includes('122.065'), 'Exclude param must include Perimeter B centroid/boundary');
  assert.ok(!excludeQuery.includes('122.063'), 'Exclude param must exempt enclosing Perimeter A');
  assert.ok(
    mapboxEgress.warnings.some((w) => w.toLowerCase().includes('exiting active')),
    'Online Mapbox Egress Mode must attach egress warning'
  );
} finally {
  globalThis.fetch = originalFetch;
}
console.log('✅ Online Mapbox perimeter exclusions & Egress Mode verified.\n');

// 7. Regression tests for review findings (I4):
//    - id-less hazards must NOT cross-exempt each other
//    - is_active === undefined must be treated as active in fetchMapboxDirectionsRoute
//    - detour re-fetch must retain non-intersected exclusions
console.log('7. Testing id-less multi-hazard Egress separation & Mapbox is_active/detour retention...');
const idLessEnclosingA = { ...enclosingPerimeterA };
delete idLessEnclosingA.id;
const idLessBlockingB = { ...northBlockingPerimeterB };
delete idLessBlockingB.id;

const gIdLess = buildSyntheticGraph();
const resIdLess = calculateOfflineRoute(
  [122.063, 6.920],
  [122.070, 6.920],
  { ...gIdLess, hazards: [idLessEnclosingA, idLessBlockingB] },
  'pedestrian'
);
assert.strictEqual(resIdLess.status, 'success');
assert.ok(
  resIdLess.path.some((pt) => Math.abs(pt[1] - 6.915) < 0.0005),
  'Two id-less hazards must NOT cross-exempt each other in Egress Mode'
);

const undefActiveHazard = { ...northBlockingPerimeterB };
delete undefActiveHazard.is_active;
const otherImpassable = {
  ...centerPerimeter,
  id: 999,
  latitude: 6.915,
  longitude: 122.065,
  corridor_coordinates: [
    [122.064, 6.914],
    [122.066, 6.914],
    [122.066, 6.916],
    [122.064, 6.916],
    [122.064, 6.914],
  ],
};

const detourCallUrls = [];
let callIdx = 0;
globalThis.fetch = async (url) => {
  detourCallUrls.push(String(url));
  callIdx++;
  // First call returns route piercing undefActiveHazard; second call returns clean detour
  const coords =
    callIdx === 1
      ? [[122.060, 6.925], [122.065, 6.925], [122.070, 6.925]]
      : [[122.060, 6.925], [122.065, 6.929], [122.070, 6.925]];
  return {
    ok: true,
    json: async () => ({
      code: 'Ok',
      routes: [
        {
          distance: 1000,
          duration: 130,
          geometry: { coordinates: coords },
          legs: [{ steps: [] }],
        },
      ],
    }),
  };
};
try {
  await fetchMapboxDirectionsRoute(
    [122.060, 6.925],
    [122.070, 6.925],
    'pk.test_token',
    'car',
    [undefActiveHazard, otherImpassable]
  );
  assert.strictEqual(detourCallUrls.length, 2, 'Hazard with is_active: undefined must still trigger detour verification');
  const secondExclude = new URL(detourCallUrls[1]).searchParams.get('exclude') || '';
  assert.ok(secondExclude.includes('122.065'), 'Detour re-fetch must retain non-intersected hazard exclusions');
} finally {
  globalThis.fetch = originalFetch;
}
console.log('✅ id-less hazard separation, undefined is_active handling, and detour exclusion retention verified.\n');

console.log('🎉 ALL PERIMETER, CORRIDOR & EGRESS ROUTING TESTS PASSED!');
