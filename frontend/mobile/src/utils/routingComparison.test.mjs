import assert from 'node:assert/strict';
import { getDistanceMeters } from './astarRouter.js';
import {
  calculateAStarInstrumented,
  calculateDijkstraRoute,
  runAlgorithmComparison,
} from './routingComparison.js';

// Build controlled 15x15 Zamboanga spatial lattice
function buildLattice(rows = 15, cols = 15) {
  const latMin = 6.905, latMax = 6.945;
  const lngMin = 122.060, lngMax = 122.095;
  const dLat = (latMax - latMin) / (rows - 1);
  const dLng = (lngMax - lngMin) / (cols - 1);
  const nodesMap = {};
  const edgesBySource = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const id = r * cols + c + 1;
      nodesMap[id] = { id, lat: latMin + r * dLat, lng: lngMin + c * dLng };
      edgesBySource[id] = [];
    }
  }
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const id = r * cols + c + 1;
      const u = nodesMap[id];
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
          const nid = nr * cols + nc + 1;
          const v = nodesMap[nid];
          edgesBySource[id].push({
            target_node: nid,
            distance: getDistanceMeters(u.lat, u.lng, v.lat, v.lng) / 1000,
            geometry: [[u.lng, u.lat], [(u.lng + v.lng) / 2, (u.lat + v.lat) / 2], [v.lng, v.lat]],
            flood_susceptibility: r < 6 ? 'high' : 'low',
            min_elevation_meters: r < 6 ? 2.5 : 14.0,
          });
        }
      }
    }
  }
  return { nodesMap, edgesBySource };
}

const graph = buildLattice(15, 15);
const hazards = [
  { latitude: 6.925, longitude: 122.078, radius_meters: 280, hazard_type: 'flood', severity_level: 'high', severity: 'high' },
];
const origin = [122.062, 6.908];
const dest = [122.092, 6.942];

const astar = calculateAStarInstrumented(origin, dest, { ...graph, hazards }, 'pedestrian');
const dijkstra = calculateDijkstraRoute(origin, dest, { ...graph, hazards }, 'pedestrian');

assert.equal(astar.status, 'success');
assert.equal(dijkstra.status, 'success');
assert.ok(Math.abs(astar.totalCostKm - dijkstra.totalCostKm) < 0.001, 'A* and Dijkstra must find identically optimal hazard-weighted cost');
assert.ok(astar.expandedNodes < dijkstra.expandedNodes, `Expected A* (${astar.expandedNodes}) to expand fewer nodes than Dijkstra (${dijkstra.expandedNodes})`);

const summary = runAlgorithmComparison({ ...graph, hazards }, [[origin, dest]], 'pedestrian');
assert.equal(summary.trials, 1);
assert.ok(summary.nodeReductionPct > 0);
assert.equal(summary.astar.successRate, 100);
assert.equal(summary.dijkstra.successRate, 100);

console.log(`✅ A* vs Dijkstra comparison tests passed! Node reduction: ${summary.nodeReductionPct.toFixed(1)}%`);
