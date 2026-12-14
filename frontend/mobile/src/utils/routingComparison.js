import { performance } from 'node:perf_hooks';
import { findNearestNode, getDistanceMeters } from './astarRouter.js';

function computeHazardMultiplier(edgeGeometry, hazardsWithBounds, mode) {
  if (!hazardsWithBounds.length || !Array.isArray(edgeGeometry) || edgeGeometry.length === 0) {
    return 1.0;
  }
  let maxMult = 1.0;
  for (const pt of edgeGeometry) {
    const [lng, lat] = pt;
    for (const h of hazardsWithBounds) {
      if (lat < h.minLat || lat > h.maxLat || lng < h.minLng || lng > h.maxLng) continue;
      const dist = getDistanceMeters(lat, lng, h.lat, h.lng);
      if (dist <= h.radius) {
        const type = (h.hazard_type || 'flood').toLowerCase();
        const sev = (h.severity_level || h.severity || 'medium').toLowerCase();
        let mult = 1.0;
        if (['fire', 'earthquake', 'siege', 'chemical_spill', 'landslide'].includes(type)) {
          mult = 99999;
        } else if (sev === 'high') {
          mult = 99999;
        } else if (sev === 'medium') {
          mult = mode === 'car' ? 2.5 : 50.0;
        } else {
          mult = mode === 'pedestrian' ? 3.0 : 1.25;
        }
        if (mult > maxMult) maxMult = mult;
      }
    }
  }
  return maxMult;
}

function runShortestPath({ userLocation, shelterLocation, preloadedData, transportationMode = 'car', useHeuristic = true }) {
  const [userLng, userLat] = userLocation;
  const [shelterLng, shelterLat] = shelterLocation;
  const { nodesMap, edgesBySource, hazards = [] } = preloadedData;
  const nodesList = Object.values(nodesMap);
  const startNode = findNearestNode(userLat, userLng, nodesList);
  const endNode = findNearestNode(shelterLat, shelterLng, nodesList);
  if (!startNode || !endNode) {
    return { status: 'error', path: [], expandedNodes: 0, totalCostKm: Infinity };
  }

  const hazardsWithBounds = hazards.map((h) => {
    const rad = parseFloat(h.radius_meters ?? 0);
    const hLat = parseFloat(h.latitude ?? 0);
    const hLng = parseFloat(h.longitude ?? 0);
    const dLat = rad / 111320;
    const cosLat = Math.cos((hLat * Math.PI) / 180);
    const dLng = rad / (111320 * (cosLat > 0 ? cosLat : 1));
    return {
      ...h,
      lat: hLat,
      lng: hLng,
      radius: rad,
      minLat: hLat - dLat,
      maxLat: hLat + dLat,
      minLng: hLng - dLng,
      maxLng: hLng + dLng,
    };
  });
  const hasFlood = hazardsWithBounds.some((h) => (h.hazard_type || 'flood').toLowerCase() === 'flood');

  const openSet = [startNode.id];
  const closedSet = new Set();
  const cameFrom = {};
  const gScore = { [startNode.id]: 0 };
  const hStart = useHeuristic
    ? getDistanceMeters(startNode.lat, startNode.lng, endNode.lat, endNode.lng) / 1000
    : 0;
  const fScore = { [startNode.id]: hStart };

  let expandedNodes = 0;

  while (openSet.length > 0) {
    openSet.sort((a, b) => (fScore[a] ?? Infinity) - (fScore[b] ?? Infinity));
    const currentId = openSet.shift();
    if (closedSet.has(currentId)) continue;
    closedSet.add(currentId);
    expandedNodes++;

    if (currentId === endNode.id) {
      const path = [];
      let curr = currentId;
      while (cameFrom[curr]) {
        const step = cameFrom[curr];
        path.unshift(...step.geometry);
        curr = step.fromNode;
      }
      return {
        status: 'success',
        path: [userLocation, ...path, shelterLocation],
        expandedNodes,
        totalCostKm: gScore[currentId],
      };
    }

    const edges = edgesBySource[currentId] || [];
    for (const edge of edges) {
      const neighborId = edge.target_node;
      if (closedSet.has(neighborId)) continue;
      const geom = typeof edge.geometry === 'string' ? JSON.parse(edge.geometry) : edge.geometry;
      const hazardMult = computeHazardMultiplier(geom, hazardsWithBounds, transportationMode);
      const terrainMult =
        hasFlood && (edge.flood_susceptibility === 'high' || (edge.min_elevation_meters && edge.min_elevation_meters < 4.0))
          ? 1.3
          : 1.0;

      const tentativeG = gScore[currentId] + edge.distance * hazardMult * terrainMult;
      if (tentativeG < (gScore[neighborId] ?? Infinity)) {
        cameFrom[neighborId] = { fromNode: currentId, geometry: geom };
        gScore[neighborId] = tentativeG;
        const nNode = nodesMap[neighborId];
        const h =
          useHeuristic && nNode
            ? getDistanceMeters(nNode.lat, nNode.lng, endNode.lat, endNode.lng) / 1000
            : 0;
        fScore[neighborId] = tentativeG + h;
        if (!openSet.includes(neighborId)) {
          openSet.push(neighborId);
        }
      }
    }
  }

  return { status: 'no_safe_route', path: [], expandedNodes, totalCostKm: Infinity };
}

export function calculateAStarInstrumented(userLocation, shelterLocation, preloadedData, transportationMode = 'car') {
  return runShortestPath({ userLocation, shelterLocation, preloadedData, transportationMode, useHeuristic: true });
}

export function calculateDijkstraRoute(userLocation, shelterLocation, preloadedData, transportationMode = 'car') {
  return runShortestPath({ userLocation, shelterLocation, preloadedData, transportationMode, useHeuristic: false });
}

function mean(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}
function sd(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
}

export function runAlgorithmComparison(preloadedData, originDestPairs, transportationMode = 'pedestrian') {
  const aTimes = [], dTimes = [], aNodes = [], dNodes = [];
  let aOk = 0, dOk = 0, costMatches = 0;

  for (const [origin, dest] of originDestPairs) {
    const t0 = performance.now();
    const aRes = calculateAStarInstrumented(origin, dest, preloadedData, transportationMode);
    aTimes.push(performance.now() - t0);
    aNodes.push(aRes.expandedNodes);
    if (aRes.status === 'success') aOk++;

    const t1 = performance.now();
    const dRes = calculateDijkstraRoute(origin, dest, preloadedData, transportationMode);
    dTimes.push(performance.now() - t1);
    dNodes.push(dRes.expandedNodes);
    if (dRes.status === 'success') dOk++;

    if (aRes.status === 'success' && dRes.status === 'success' && Math.abs(aRes.totalCostKm - dRes.totalCostKm) < 0.001) {
      costMatches++;
    }
  }

  const aMeanMs = mean(aTimes);
  const dMeanMs = mean(dTimes);
  const aMeanNodes = mean(aNodes);
  const dMeanNodes = mean(dNodes);

  return {
    trials: originDestPairs.length,
    optimalMatchPct: (costMatches / originDestPairs.length) * 100,
    astar: {
      meanMs: aMeanMs,
      sdMs: sd(aTimes),
      meanExpandedNodes: aMeanNodes,
      successRate: (aOk / originDestPairs.length) * 100,
    },
    dijkstra: {
      meanMs: dMeanMs,
      sdMs: sd(dTimes),
      meanExpandedNodes: dMeanNodes,
      successRate: (dOk / originDestPairs.length) * 100,
    },
    nodeReductionPct: dMeanNodes > 0 ? ((dMeanNodes - aMeanNodes) / dMeanNodes) * 100 : 0,
    speedupFactor: aMeanMs > 0 ? dMeanMs / aMeanMs : 1,
  };
}
