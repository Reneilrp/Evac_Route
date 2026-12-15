import { getDistanceMeters } from '../frontend/mobile/src/utils/astarRouter.js';
import { runAlgorithmComparison } from '../frontend/mobile/src/utils/routingComparison.js';

// Controlled 35x35 Zamboanga City urban lattice (1,225 nodes, 4,760 directed edges)
// Spanning Pasonanca -> Tumaga -> Tetuan -> Tugbungan -> Poblacion
const ROWS = 35, COLS = 35;
const latMin = 6.900, latMax = 6.955;
const lngMin = 122.055, lngMax = 122.105;
const dLat = (latMax - latMin) / (ROWS - 1);
const dLng = (lngMax - lngMin) / (COLS - 1);

const nodesMap = {};
const edgesBySource = {};
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    const id = r * COLS + c + 1;
    nodesMap[id] = { id, lat: latMin + r * dLat, lng: lngMin + c * dLng };
    edgesBySource[id] = [];
  }
}

const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    const id = r * COLS + c + 1;
    const u = nodesMap[id];
    for (const [dr, dc] of dirs) {
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
        const nid = nr * COLS + nc + 1;
        const v = nodesMap[nid];
        const lowLying = r < 14 && c > 12 && c < 26;
        edgesBySource[id].push({
          target_node: nid,
          distance: getDistanceMeters(u.lat, u.lng, v.lat, v.lng) / 1000,
          geometry: [[u.lng, u.lat], [(u.lng + v.lng) / 2, (u.lat + v.lat) / 2], [v.lng, v.lat]],
          flood_susceptibility: lowLying ? 'high' : 'low',
          min_elevation_meters: lowLying ? 2.5 : 14.0,
        });
      }
    }
  }
}

const pairs = [];
for (let i = 0; i < 30; i++) {
  const sr = 2 + (i % 10);
  const sc = 3 + ((i * 3) % 25);
  const er = 22 + ((i * 2) % 11);
  const ec = 5 + ((i * 5) % 27);
  pairs.push([
    [lngMin + sc * dLng, latMin + sr * dLat],
    [lngMin + ec * dLng, latMin + er * dLat],
  ]);
}

const scenarios = [
  {
    name: 'Low Flood (<15 cm) — Pedestrian',
    mode: 'pedestrian',
    hazards: [{ latitude: 6.925, longitude: 122.078, radius_meters: 220, hazard_type: 'flood', severity_level: 'low' }],
  },
  {
    name: 'Moderate-High Flood (15-30+ cm) — Motorcycle',
    mode: 'motorcycle',
    hazards: [
      { latitude: 6.922, longitude: 122.076, radius_meters: 350, hazard_type: 'flood', severity_level: 'medium' },
      { latitude: 6.932, longitude: 122.084, radius_meters: 300, hazard_type: 'flood', severity_level: 'high' },
    ],
  },
  {
    name: 'Multi-Hazard Exclusion (Flood + Fire + Quake) — Car',
    mode: 'car',
    hazards: [
      { latitude: 6.918, longitude: 122.075, radius_meters: 400, hazard_type: 'flood', severity_level: 'high' },
      { latitude: 6.928, longitude: 122.082, radius_meters: 350, hazard_type: 'fire', severity_level: 'high' },
      { latitude: 6.935, longitude: 122.072, radius_meters: 300, hazard_type: 'earthquake', severity_level: 'high' },
    ],
  },
];

// JIT warmup
runAlgorithmComparison({ nodesMap, edgesBySource, hazards: scenarios[0].hazards }, pairs.slice(0, 5), 'pedestrian');

console.log('=== A* vs. DIJKSTRA EMPIRICAL BENCHMARK (1,225 nodes, 4,760 edges) ===');
let totAMs = 0, totDMs = 0, totANodes = 0, totDNodes = 0;
for (const sc of scenarios) {
  const res = runAlgorithmComparison({ nodesMap, edgesBySource, hazards: sc.hazards }, pairs, sc.mode);
  totAMs += res.astar.meanMs;
  totDMs += res.dijkstra.meanMs;
  totANodes += res.astar.meanExpandedNodes;
  totDNodes += res.dijkstra.meanExpandedNodes;
  console.log(
    `${sc.name} | A*: ${res.astar.meanMs.toFixed(2)} ms (${res.astar.meanExpandedNodes.toFixed(1)} nodes) | ` +
    `Dijkstra: ${res.dijkstra.meanMs.toFixed(2)} ms (${res.dijkstra.meanExpandedNodes.toFixed(1)} nodes) | ` +
    `Node Reduction: ${res.nodeReductionPct.toFixed(1)}% | Speedup: ${res.speedupFactor.toFixed(2)}x | Optimal Match: ${res.optimalMatchPct.toFixed(0)}%`
  );
}
const avgAMs = totAMs / scenarios.length;
const avgDMs = totDMs / scenarios.length;
const avgANodes = totANodes / scenarios.length;
const avgDNodes = totDNodes / scenarios.length;
console.log(
  `OVERALL (90 trials) | A*: ${avgAMs.toFixed(2)} ms (${avgANodes.toFixed(1)} nodes) | ` +
  `Dijkstra: ${avgDMs.toFixed(2)} ms (${avgDNodes.toFixed(1)} nodes) | ` +
  `Node Reduction: ${(((avgDNodes - avgANodes) / avgDNodes) * 100).toFixed(1)}% | Speedup: ${(avgDMs / avgAMs).toFixed(2)}x`
);
