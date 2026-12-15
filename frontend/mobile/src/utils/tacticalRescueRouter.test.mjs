import assert from 'node:assert';
import {
  getHaversineDistanceMeters,
  getRescuerCapabilityProfile,
  evaluateHazardsForRescuer,
  fetchTacticalRescueRoute,
} from './tacticalRescueRouter.js';

console.log('🧪 Starting Tactical Rescue Router & Roadblock Engine Tests...\n');

// 1. Test Rescuer Capability Profile
const boatProfile = getRescuerCapabilityProfile({ unit_type: 'marine_boat' }, { rescue_role: 'boat_pilot' });
assert.strictEqual(boatProfile.isWaterCraft, true, 'Marine unit should be water craft');
assert.strictEqual(boatProfile.isHighClearanceTruck, false);

const truckProfile = getRescuerCapabilityProfile({ unit_type: 'high_clearance_4x4' }, { rescue_role: 'heavy_driver' });
assert.strictEqual(truckProfile.isHighClearanceTruck, true, '4x4 unit should be high clearance');
assert.strictEqual(truckProfile.isWaterCraft, false);

console.log('✅ 1. Rescuer capability profiling verified.');

// 2. Test Hazard Differentiation (Floods vs Roadblocks)
const mockHazards = [
  { id: 1, name: 'San Jose Flood', hazard_type: 'flood', severity_level: 'medium', latitude: 6.915, longitude: 122.075, radius_meters: 100 },
  { id: 2, name: 'Baliwasan Deep Flood', hazard_type: 'flood', severity_level: 'high', latitude: 6.918, longitude: 122.078, radius_meters: 150 },
  { id: 3, name: 'Armed Hostage Zone', hazard_type: 'siege', severity_level: 'critical', latitude: 6.920, longitude: 122.080, radius_meters: 200 },
];

// Boat pilot: All floods are passable water channels
const boatEvalWithoutBlockades = evaluateHazardsForRescuer(mockHazards, boatProfile, []);
assert.strictEqual(boatEvalWithoutBlockades.passableFloods.length, 2, 'Boat can traverse both medium and deep floods');
assert.strictEqual(boatEvalWithoutBlockades.criticalObstacles.length, 1, 'Only siege is critical obstacle');

// Truck driver: Medium flood passable, high flood impassable
const truckEvalWithoutBlockades = evaluateHazardsForRescuer(mockHazards, truckProfile, []);
assert.strictEqual(truckEvalWithoutBlockades.passableFloods.length, 1, '4x4 truck can wade medium flood');
assert.strictEqual(truckEvalWithoutBlockades.criticalObstacles.length, 2, 'High flood and siege are critical obstacles');

console.log('✅ 2. Flood penetrability verified: boats navigate all floods, 4x4 trucks wade medium floods.');

// 3. Test Multi-Roadblock Injection
const customRoadblocks = [
  { id: 'rb-1', number: 1, label: 'Roadblock #1 (Collapsed Wall)', latitude: 6.913, longitude: 122.073, radius_meters: 50 },
  { id: 'rb-2', number: 2, label: 'Roadblock #2 (Downed Bridge)', latitude: 6.914, longitude: 122.074, radius_meters: 60 },
  { id: 'rb-3', number: 3, label: 'Roadblock #3 (Concrete Debris)', latitude: 6.916, longitude: 122.076, radius_meters: 45 },
];

// Boat pilot WITH Roadblocks
const boatEvalWithBlockades = evaluateHazardsForRescuer(mockHazards, boatProfile, customRoadblocks);
assert.strictEqual(boatEvalWithBlockades.criticalObstacles.length, 1 + 3, 'All 3 custom roadblocks must be added as critical obstacles');
assert.ok(boatEvalWithBlockades.criticalObstacles.some(o => o.name.includes('Roadblock #1')));
assert.ok(boatEvalWithBlockades.criticalObstacles.some(o => o.name.includes('Roadblock #2')));
assert.ok(boatEvalWithBlockades.criticalObstacles.some(o => o.name.includes('Roadblock #3')));

// Truck driver WITH Roadblocks
const truckEvalWithBlockades = evaluateHazardsForRescuer(mockHazards, truckProfile, customRoadblocks);
assert.strictEqual(truckEvalWithBlockades.criticalObstacles.length, 2 + 3, 'Both existing critical obstacles + 3 roadblocks');

console.log('✅ 3. Multi-roadblock injection verified: All chained field roadblocks are enforced as absolute critical detours for ALL units.');

// 4. Test Haversine Distance
const d = getHaversineDistanceMeters(6.9126, 122.0729, 6.9150, 122.0750);
assert.ok(d > 300 && d < 400, `Distance should be ~350m, got ${d}`);

console.log('✅ 4. Haversine distance engine verified.');

// 5. Test Offline A* Road-Graph Fallback when Mapbox token is absent/offline
const mockOfflineGraph = {
  nodesMap: {
    1: { id: 1, lat: 6.9210, lng: 122.0750 },
    2: { id: 2, lat: 6.9170, lng: 122.0700 },
    3: { id: 3, lat: 6.9142, lng: 122.0618 },
  },
  edgesBySource: {
    1: [
      {
        target_node: 2,
        distance: 700,
        geometry: [[122.0750, 6.9210], [122.0725, 6.9190], [122.0700, 6.9170]],
      },
    ],
    2: [
      {
        target_node: 3,
        distance: 950,
        geometry: [[122.0700, 6.9170], [122.0660, 6.9155], [122.0618, 6.9142]],
      },
    ],
  },
};

const offlineRoute = await fetchTacticalRescueRoute(
  [122.0750, 6.9210],
  [122.0618, 6.9142],
  '',
  truckProfile,
  [],
  [],
  mockOfflineGraph
);
assert.ok(offlineRoute && offlineRoute.coordinates.length > 3, 'Offline route should follow multi-segment A* road graph');
assert.strictEqual(offlineRoute.tacticalTelemetry.strategy, 'offline_astar');

console.log('✅ 5. Offline A* road-graph fallback verified (avoids L-shape straight cuts).');

// 6. Test road_block, landslide, and building_fire classification + Victim-in-Perimeter Final Approach
console.log('🔥 6. Testing building_fire/road_block classification & Victim-in-Perimeter Final Approach...');
const perimeterHazards = [
  {
    id: 701,
    name: 'San Jose Fire Perimeter',
    hazard_type: 'building_fire',
    severity_level: 'low',
    latitude: 6.915,
    longitude: 122.065,
    radius_meters: 150,
    geometry_type: 'perimeter',
    corridor_coordinates: [
      [122.064, 6.914],
      [122.066, 6.914],
      [122.066, 6.916],
      [122.064, 6.916],
      [122.064, 6.914],
    ],
  },
  {
    id: 702,
    name: 'Blocked Highway Landslide',
    hazard_type: 'road_block',
    severity_level: 'high',
    latitude: 6.918,
    longitude: 122.070,
    radius_meters: 100,
    geometry_type: 'perimeter',
    corridor_coordinates: [
      [122.069, 6.917],
      [122.071, 6.917],
      [122.071, 6.919],
      [122.069, 6.919],
      [122.069, 6.917],
    ],
  },
];

const truckPerimeterEval = evaluateHazardsForRescuer(perimeterHazards, truckProfile, []);
assert.strictEqual(
  truckPerimeterEval.criticalObstacles.length,
  2,
  'building_fire (any severity) and high road_block must be critical obstacles for rescue trucks'
);

const origFetch = globalThis.fetch;
const rescueUrls = [];
globalThis.fetch = async (url) => {
  rescueUrls.push(String(url));
  return {
    ok: true,
    json: async () => ({
      code: 'Ok',
      routes: [
        {
          distance: 900,
          duration: 110,
          geometry: {
            coordinates: [
              [122.075, 6.921],
              [122.072, 6.915],
              [122.065, 6.915], // victim inside San Jose Fire Perimeter
            ],
          },
          legs: [{ steps: [{ distance: 900, duration: 110, name: 'Approach Rd', maneuver: { instruction: 'Proceed forward', type: 'depart' } }] }],
        },
      ],
    }),
  };
};

try {
  const approachRoute = await fetchTacticalRescueRoute(
    [122.075, 6.921],
    [122.065, 6.915], // victim pinned INSIDE San Jose Fire Perimeter (id 701)
    'pk.test_token',
    truckProfile,
    perimeterHazards
  );
  assert.ok(approachRoute && approachRoute.coordinates.length >= 2);
  const rescueExcludeQuery = new URL(rescueUrls[0]).searchParams.get('exclude') || '';
  assert.ok(rescueExcludeQuery.includes('122.07'), 'Non-target obstacle (702) must be excluded');
  assert.ok(!rescueExcludeQuery.includes('122.065'), 'Victim-enclosing perimeter (701) must be exempt for final approach');
  assert.ok(
    approachRoute.tacticalTelemetry.statusText.toUpperCase().includes('APPROACHING'),
    `Expected approaching warning in statusText, got: ${approachRoute.tacticalTelemetry.statusText}`
  );
} finally {
  globalThis.fetch = origFetch;
}
console.log('✅ 6. Rescue building_fire/road_block classification & Victim-in-Perimeter Final Approach verified.');

// 7. Regression tests for Critical Review Finding C2:
//    - Online rescue route returned with excludeParam that STILL pierces en-route perimeter MUST trigger tangent detour
//    - Offline A* rescue fallback when victim is inside an impassable perimeter MUST exempt victim hazard & set isFinalApproachIntoHazard
console.log('🚑 7. Testing online rescue post-exclude collision verification & offline victim-in-perimeter exemption...');
const rescueDetourUrls = [];
let rescueFetchCount = 0;
globalThis.fetch = async (url) => {
  rescueDetourUrls.push(String(url));
  rescueFetchCount++;
  const coords =
    rescueFetchCount === 1
      ? [[122.075, 6.918], [122.070, 6.918], [122.065, 6.918]] // pierces perimeterHazards[1] (id 702 at 122.070, 6.918)
      : [[122.075, 6.918], [122.070, 6.922], [122.065, 6.918]]; // clean detour north
  return {
    ok: true,
    json: async () => ({
      code: 'Ok',
      routes: [
        {
          distance: 1100,
          duration: 120,
          geometry: { coordinates: coords },
          legs: [{ steps: [] }],
        },
      ],
    }),
  };
};
try {
  const detouredRescue = await fetchTacticalRescueRoute(
    [122.075, 6.918],
    [122.065, 6.918],
    'pk.test_token',
    truckProfile,
    [perimeterHazards[1]] // en-route high road_block perimeter
  );
  assert.strictEqual(
    rescueDetourUrls.length,
    2,
    'Online rescue route returned under excludeParam that still pierces an impassable perimeter MUST trigger tangent detour'
  );
  assert.ok(detouredRescue.coordinates.some((pt) => Math.abs(pt[1] - 6.922) < 0.0005));
} finally {
  globalThis.fetch = origFetch;
}

// Offline rescue fallback with victim inside San Jose Fire Perimeter (id 701)
const offlineRescueGraph = {
  nodesMap: {
    1: { id: 1, lat: 6.921, lng: 122.075 },
    2: { id: 2, lat: 6.918, lng: 122.070 },
    3: { id: 3, lat: 6.915, lng: 122.065 }, // victim inside perimeter 701
  },
  edgesBySource: {
    1: [{ target_node: 2, distance: 700, geometry: [[122.075, 6.921], [122.070, 6.918]] }],
    2: [{ target_node: 3, distance: 650, geometry: [[122.070, 6.918], [122.065, 6.915]] }],
  },
};
for (let id = 200; id < 220; id++) {
  offlineRescueGraph.nodesMap[id] = { id, lat: 7.2 + id * 0.001, lng: 122.3 };
}
const offlineApproach = await fetchTacticalRescueRoute(
  [122.075, 6.921],
  [122.065, 6.915],
  '',
  truckProfile,
  [perimeterHazards[0]], // victim inside building_fire perimeter
  [],
  offlineRescueGraph
);
assert.strictEqual(
  offlineApproach.tacticalTelemetry.isFinalApproachIntoHazard,
  true,
  'Offline rescue fallback must set isFinalApproachIntoHazard when victim is inside an impassable perimeter'
);
assert.ok(
  offlineApproach.tacticalTelemetry.statusText.toUpperCase().includes('APPROACHING'),
  `Offline rescue fallback statusText must indicate approaching hazard, got: ${offlineApproach.tacticalTelemetry.statusText}`
);
console.log('✅ 7. Online rescue detour verification & offline victim-in-perimeter exemption verified.');

console.log('\n🎉 ALL TACTICAL RESCUE ROUTER & ROADBLOCK ENGINE TESTS PASSED!');
