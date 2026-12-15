import assert from 'node:assert/strict';
import { calculateOfflineRoute, getDistanceMeters } from './astarRouter.js';
import { getZamboangaBaselineRoadGraph } from './zamboangaRoadGraph.js';

// 1. Verify full Zamboanga arterial graph loads cleanly with 50+ connected junctions
const baseline = getZamboangaBaselineRoadGraph();
const nodeCount = Object.keys(baseline.nodesMap).length;
assert.ok(nodeCount >= 50, `Expected >= 50 Zamboanga arterial nodes, got ${nodeCount}`);

// 2. Screenshot 1 regression: Pasonanca -> Muruk Court with legacy 9-node preloaded graph
// Previously snapped both endpoints to Node 5 and drew a 3-point 90-degree L-shape!
const legacySmallGraph = {
  nodesMap: {
    1: { id: 1, lat: 6.915, lng: 122.085 },
    5: { id: 5, lat: 6.9312, lng: 122.0954 },
  },
  edgesBySource: {
    1: [{ target_node: 5, distance: 2.0, geometry: [[122.085, 6.915], [122.0954, 6.9312]] }],
    5: [{ target_node: 1, distance: 2.0, geometry: [[122.0954, 6.9312], [122.085, 6.915]] }],
  },
  hazards: [],
};

const pasonanca = [122.0715, 6.9388];
const murukCourt = [122.1045, 6.9685];
const murukRes = calculateOfflineRoute(pasonanca, murukCourt, legacySmallGraph, 'pedestrian');

assert.equal(murukRes.status, 'success');
assert.ok(
  murukRes.path.length >= 6,
  `Expected multi-waypoint road-following path from Pasonanca to Muruk Court, got ${murukRes.path.length} points`
);
assert.ok(murukRes.distanceMeters > 4000 && murukRes.distanceMeters < 15000, `Unexpected distance: ${murukRes.distanceMeters}`);

// Verify it is NOT a 90-degree synthetic L-shape ([start, [endLng, startLat], end])
const isSyntheticLShape =
  murukRes.path.length === 3 &&
  murukRes.path[1][0] === murukCourt[0] &&
  murukRes.path[1][1] === pasonanca[1];
assert.equal(isSyntheticLShape, false, 'Route must never fall back to a synthetic 90-degree L-shape');

// 3. Verify offline A* preserves hazard_type & severity_level and actively detours around a high flood
const floodOnLunzuran = {
  id: 99,
  name: 'Severe Lunzuran Flood',
  latitude: 6.9495,
  longitude: 122.0875,
  radius_meters: 400,
  hazard_type: 'flood',
  severity_level: 'high',
  is_active: true,
};

const detourRes = calculateOfflineRoute(
  pasonanca,
  murukCourt,
  { hazards: [floodOnLunzuran] },
  'pedestrian'
);
assert.equal(detourRes.status, 'success');
const entersFloodCenter = detourRes.path.some(
  (pt) => getDistanceMeters(pt[1], pt[0], floodOnLunzuran.latitude, floodOnLunzuran.longitude) < 200
);
assert.equal(entersFloodCenter, false, 'Offline A* must detour around high-severity flood hazard');

console.log(`✅ Zamboanga offline arterial routing verified (${nodeCount} nodes, Pasonanca→Muruk: ${murukRes.path.length} pts / ${(murukRes.distanceMeters / 1000).toFixed(2)} km, flood detour confirmed)!`);
