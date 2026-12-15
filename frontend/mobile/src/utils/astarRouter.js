import { getZamboangaBaselineRoadGraph } from './zamboangaRoadGraph.js';
import {
  parseHazardCoordinates,
  getHazardBoundingBox,
  isPointInHazard,
  doesSegmentIntersectHazard,
} from './zamboangaGeo.js';

// Robust Haversine distance calculator in meters
export function getDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

let db = null;

function getDb() {
  if (!db) {
    try {
      // Lazy load expo-sqlite only in React Native runtime
      // eslint-disable-next-line no-undef
      const SQLite = require('expo-sqlite');
      if (SQLite?.openDatabaseSync) {
        db = SQLite.openDatabaseSync('evac_route.db');
      }
    } catch (e) {
      // Database uninitialized or running in Node environment
    }
  }
  return db;
}

/**
 * Severity-driven passability matrix unified across Circle, Road Corridor, and Area Perimeter.
 */
export function isHazardImpassableForMode(hazard, transportationMode = 'pedestrian') {
  if (!hazard) return false;
  if (hazard.is_fixed_flood_spot && !hazard.is_active) return false;

  const type = (hazard.hazard_type || 'flood').toString().toLowerCase();
  const sev = (hazard.severity_level || 'medium').toString().toLowerCase();

  if (['earthquake', 'siege', 'chemical_spill', 'chemical', 'building_fire', 'fire'].includes(type)) {
    return true;
  }

  if (['landslide', 'road_block', 'debris', 'roadblock', 'structural_collapse'].includes(type)) {
    return sev === 'high' || sev === 'critical';
  }

  if (type === 'flood') {
    const mode = (transportationMode || 'pedestrian').toLowerCase();
    const isBoat = mode === 'water_rescue' || mode === 'boat';
    const isHighClearance =
      mode === 'high_clearance_truck' || mode === '4_wheel' || mode === 'truck' || mode === '4x4';

    if (sev === 'high' || sev === 'critical') {
      return !isBoat;
    }
    if (sev === 'medium') {
      return !isHighClearance;
    }
    if (sev === 'low') {
      return isBoat;
    }
  }

  return sev === 'high' || sev === 'critical';
}

function buildHazardExcludePoints(h) {
  const pts = [];
  const cLng = parseFloat(h.longitude);
  const cLat = parseFloat(h.latitude);
  const radMeters = parseFloat(h.radius_meters || 150);
  const parsed = parseHazardCoordinates(h);

  if (h.geometry_type === 'perimeter' && Array.isArray(parsed) && parsed.length >= 4) {
    const uniqueVerts = parsed.slice(0, parsed.length - 1);
    let cx = 0;
    let cy = 0;
    for (const [vx, vy] of uniqueVerts) {
      cx += vx;
      cy += vy;
    }
    cx /= uniqueVerts.length;
    cy /= uniqueVerts.length;
    pts.push(`point(${cx.toFixed(6)} ${cy.toFixed(6)})`);
    const step = Math.max(1, Math.floor(uniqueVerts.length / 4));
    for (let i = 0; i < uniqueVerts.length && pts.length < 5; i += step) {
      pts.push(`point(${uniqueVerts[i][0].toFixed(6)} ${uniqueVerts[i][1].toFixed(6)})`);
    }
    return pts;
  }

  if (h.geometry_type === 'road_corridor' && Array.isArray(parsed) && parsed.length >= 2) {
    const firstPt = parsed[0];
    const midPt = parsed[Math.floor(parsed.length / 2)];
    const lastPt = parsed[parsed.length - 1];
    pts.push(`point(${firstPt[0]} ${firstPt[1]})`);
    pts.push(`point(${midPt[0]} ${midPt[1]})`);
    pts.push(`point(${lastPt[0]} ${lastPt[1]})`);
    return pts;
  }

  const deltaLat = radMeters / 111320;
  const cosLat = Math.cos((cLat * Math.PI) / 180);
  const deltaLng = radMeters / (111320 * (cosLat > 0 ? cosLat : 1));
  pts.push(`point(${cLng} ${cLat})`);
  pts.push(`point(${cLng} ${(cLat + deltaLat).toFixed(6)})`);
  pts.push(`point(${cLng} ${(cLat - deltaLat).toFixed(6)})`);
  pts.push(`point(${(cLng + deltaLng).toFixed(6)} ${cLat})`);
  pts.push(`point(${(cLng - deltaLng).toFixed(6)} ${cLat})`);
  return pts;
}

/**
 * Removes dead-end cul-de-sac spurs and micro-loops (e.g., when a synthetic detour
 * waypoint forces Mapbox to turn down a side alley and immediately return to the
 * exact same street junction). Preserves 100% verbatim real-road vertices only.
 */
export function trimSelfRetracingSpurs(coords, maxLoopMeters = 900) {
  if (!Array.isArray(coords) || coords.length < 4) return coords || [];

  const result = [];
  let i = 0;
  while (i < coords.length) {
    let bestJump = -1;
    let loopLen = 0;

    for (let j = i + 1; j < coords.length; j++) {
      loopLen += getDistanceMeters(
        coords[j - 1][1],
        coords[j - 1][0],
        coords[j][1],
        coords[j][0]
      );
      if (loopLen > maxLoopMeters) break;

      if (j > i + 1) {
        const returnDist = getDistanceMeters(
          coords[i][1],
          coords[i][0],
          coords[j][1],
          coords[j][0]
        );
        // Never collapse the entire route from start to destination
        const isFullRoute = i === 0 && j === coords.length - 1;
        if (!isFullRoute && returnDist <= 18) {
          bestJump = j;
        }
      }
    }

    result.push(coords[i]);
    if (bestJump !== -1) {
      i = bestJump + 1;
    } else {
      i += 1;
    }
  }

  // Ensure exact destination vertex is retained
  const origLast = coords[coords.length - 1];
  const resLast = result[result.length - 1];
  if (origLast && resLast && (origLast[0] !== resLast[0] || origLast[1] !== resLast[1])) {
    result.push(origLast);
  }

  return result;
}

function buildPerpendicularDetourWaypoints(origin, dest, hazard, clearanceMeters = 140, scale = 1.15) {
  const bbox = getHazardBoundingBox(hazard, clearanceMeters);
  const hLng = (bbox.minLng + bbox.maxLng) / 2;
  const hLat = (bbox.minLat + bbox.maxLat) / 2;
  const cosLat = Math.cos((hLat * Math.PI) / 180) || 1;

  // Direction vector origin -> dest in local meters
  const vx = (dest[0] - origin[0]) * cosLat;
  const vy = dest[1] - origin[1];
  const vLen = Math.hypot(vx, vy) || 1;

  // Unit perpendicular vectors (left & right of travel axis)
  const px = -vy / vLen;
  const py = vx / vLen;

  const minHalfDeg = Math.max(0.0012, clearanceMeters / 111320);
  const halfLng = Math.max(minHalfDeg, (bbox.maxLng - bbox.minLng) / 2);
  const halfLat = Math.max(minHalfDeg, (bbox.maxLat - bbox.minLat) / 2);

  return [
    [hLng + px * halfLng * scale, hLat + py * halfLat * scale],
    [hLng - px * halfLng * scale, hLat - py * halfLat * scale],
  ];
}

/**
 * Scores a real-road polyline against active hazards using the same hazard-penalty model
 * as offline A*, so if the nearest road has a hazard penalty, the 2nd nearest clear road wins.
 */
export function scoreRoadPathAgainstHazards(
  coords,
  distanceMeters,
  activeHazards,
  mode = 'pedestrian',
  enclosingKeys = new Set()
) {
  const baseDist = Number.isFinite(distanceMeters) && distanceMeters > 0 ? distanceMeters : 1;
  if (!Array.isArray(coords) || coords.length < 2 || !Array.isArray(activeHazards) || activeHazards.length === 0) {
    return { impassableHazard: null, penalizedHazard: null, penaltyMultiplier: 1, effectiveCost: baseDist };
  }

  let impassableHazard = null;
  let penalizedHazard = null;
  let penaltyMultiplier = 1;

  for (const h of activeHazards) {
    if (!h || enclosingKeys.has(h.id ?? h)) continue;
    const isImpassable = isHazardImpassableForMode(h, mode);
    const bufferMeters = isImpassable ? 10 : 5;

    let intersects = false;
    for (let i = 0; i < coords.length - 1; i++) {
      if (doesSegmentIntersectHazard(coords[i], coords[i + 1], h, bufferMeters)) {
        intersects = true;
        break;
      }
    }
    if (!intersects) continue;

    if (isImpassable) {
      if (!impassableHazard) impassableHazard = h;
      penaltyMultiplier = 99999;
    } else {
      if (!penalizedHazard) penalizedHazard = h;
      const basePenalty = computeSingleHazardCost(
        {
          ...h,
          hazard_type: (h.hazard_type || 'flood').toLowerCase(),
          severity_level: (h.severity_level || 'medium').toLowerCase(),
          enclosesOrigin: false,
        },
        mode
      );
      const effectiveMult = h.geometry_type === 'perimeter' ? Math.max(2.5, basePenalty) : Math.max(1.8, basePenalty);
      penaltyMultiplier = Math.max(penaltyMultiplier, effectiveMult);
    }
  }

  return {
    impassableHazard,
    penalizedHazard,
    penaltyMultiplier,
    effectiveCost: impassableHazard ? Infinity : baseDist * penaltyMultiplier,
  };
}

export async function fetchMapboxDirectionsRoute(userLocation, shelterLocation, mapboxToken, mode = 'pedestrian', hazards = []) {
  if (!mapboxToken || !userLocation || !shelterLocation) return null;
  
  const activeHazards = (hazards || []).filter(
    (h) =>
      h &&
      h.longitude != null &&
      h.latitude != null &&
      h.is_active !== false &&
      h.is_active !== 0 &&
      h.is_active !== '0'
  );
  const enclosingHazards = activeHazards.filter(
    (h) => isHazardImpassableForMode(h, mode) && isPointInHazard(userLocation, h, 0)
  );
  const enclosingKeys = new Set(enclosingHazards.map((h) => h.id ?? h));
  const avoidHazards = activeHazards.filter(
    (h) => !enclosingKeys.has(h.id ?? h) && isHazardImpassableForMode(h, mode)
  );
  
  let excludeParam = '';
  if (avoidHazards.length > 0) {
    const excludePoints = [];
    for (const h of avoidHazards.slice(0, 5)) {
      excludePoints.push(...buildHazardExcludePoints(h));
    }

    if (excludePoints.length > 0) {
      excludeParam = `&exclude=${encodeURIComponent(excludePoints.slice(0, 25).join(','))}`;
    }
  }

  // Mapbox Directions API only supports exclude=point(...) on the driving profile
  let profile = mode === 'pedestrian' ? 'walking' : mode === '4_wheel' || mode === 'car' ? 'driving' : 'cycling';
  if (excludeParam) {
    profile = 'driving';
  }

  // Helper to build Mapbox Directions API URL
  const buildUrl = (waypoints, useProfile, excludeStr, withAlternatives = false) => {
    const wpStr = waypoints.map(w => `${w[0]},${w[1]}`).join(';');
    const altStr = withAlternatives ? '&alternatives=true' : '';
    return `https://api.mapbox.com/directions/v5/mapbox/${useProfile}/${wpStr}?geometries=geojson&overview=full&steps=true${altStr}${excludeStr}&access_token=${mapboxToken}`;
  };

  const evaluateMapboxCandidates = (routes) => {
    const evaluated = [];
    for (const cand of routes || []) {
      const rawCoords = cand?.geometry?.coordinates;
      if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue;
      const trimmedCoords = trimSelfRetracingSpurs(rawCoords);
      const score = scoreRoadPathAgainstHazards(
        trimmedCoords,
        cand.distance || 0,
        activeHazards,
        mode,
        enclosingKeys
      );
      evaluated.push({
        route: {
          ...cand,
          geometry: { ...cand.geometry, coordinates: trimmedCoords },
        },
        score,
      });
    }
    return evaluated;
  };

  try {
    // Pass 1: Fetch direct real-road route + Mapbox alternatives with hazard exclusions
    const initialUrl = buildUrl([userLocation, shelterLocation], profile, excludeParam, true);
    const initialRes = await fetch(initialUrl);
    let initialData = await initialRes.json();

    // If strict multi-point exclusion returns NoRoute, retry with center-only exclusions
    // (or unconstrained probe strictly to identify which hazard blocks the corridor)
    if (
      (initialData?.code !== 'Ok' || !Array.isArray(initialData.routes) || initialData.routes.length === 0) &&
      avoidHazards.length > 0
    ) {
      const centerOnlyPoints = avoidHazards
        .slice(0, 5)
        .map((h) => `point(${parseFloat(h.longitude).toFixed(6)} ${parseFloat(h.latitude).toFixed(6)})`);
      const centerExcludeParam = centerOnlyPoints.length > 0
        ? `&exclude=${encodeURIComponent(centerOnlyPoints.join(','))}`
        : '';

      if (centerExcludeParam && centerExcludeParam !== excludeParam) {
        const retryRes = await fetch(buildUrl([userLocation, shelterLocation], profile, centerExcludeParam, true));
        initialData = await retryRes.json();
      }

      if (initialData?.code !== 'Ok' || !Array.isArray(initialData.routes) || initialData.routes.length === 0) {
        const probeRes = await fetch(buildUrl([userLocation, shelterLocation], profile, '', true));
        initialData = await probeRes.json();
      }
    }

    const cleanCandidates = [];
    let intersectedHazard = null;
    let penalizedHazard = null;

    if (initialData?.code === 'Ok' && Array.isArray(initialData.routes) && initialData.routes.length > 0) {
      const evaluated = evaluateMapboxCandidates(initialData.routes);
      for (const item of evaluated) {
        if (!item.score.impassableHazard) {
          cleanCandidates.push(item);
          if (!penalizedHazard && item.score.penalizedHazard) {
            penalizedHazard = item.score.penalizedHazard;
          }
        } else if (!intersectedHazard) {
          intersectedHazard = item.score.impassableHazard;
        }
      }
    }

    // Pass 2: If all direct Mapbox alternatives hit an impassable hazard, search parallel real-road
    // corridors across two perpendicular rings (Ring 1: nearby parallel streets ~140m; Ring 2: outer
    // parallel arterials ~320m) while ALWAYS keeping excludeParam active.
    // Also probe Ring 1 if the only Pass 1 candidate crosses a penalized warning hazard so a clear
    // 2nd-nearest real road can beat the penalized nearest road.
    const bestPass1 = cleanCandidates.length > 0
      ? [...cleanCandidates].sort((a, b) => a.score.effectiveCost - b.score.effectiveCost)[0]
      : null;
    const needsImpassableDetour = !bestPass1 && !!intersectedHazard;
    const needsPenaltyDetour = !!bestPass1 && bestPass1.score.penaltyMultiplier > 1 && !!penalizedHazard;

    const queryDetourRing = async (targetHazard, clearanceMeters, scale) => {
      const detourWaypoints = buildPerpendicularDetourWaypoints(
        userLocation,
        shelterLocation,
        targetHazard,
        clearanceMeters,
        scale
      );
      const responses = await Promise.all(
        detourWaypoints.map(async (wp) => {
          try {
            const detourUrl = buildUrl([userLocation, wp, shelterLocation], 'driving', excludeParam, true);
            const r = await fetch(detourUrl);
            return await r.json();
          } catch {
            return null;
          }
        })
      );
      const found = [];
      for (const resp of responses) {
        if (resp?.code === 'Ok' && Array.isArray(resp.routes) && resp.routes.length > 0) {
          for (const item of evaluateMapboxCandidates(resp.routes)) {
            if (!item.score.impassableHazard) {
              found.push(item);
            }
          }
        }
      }
      return found;
    };

    if (needsImpassableDetour) {
      // Ring 1: inner parallel real streets (~140m clearance)
      const ring1 = await queryDetourRing(intersectedHazard, 140, 1.15);
      cleanCandidates.push(...ring1);

      // Ring 2: outer parallel arterial roads (~320m clearance) if Ring 1 still hit the hazard
      if (cleanCandidates.length === 0) {
        const ring2 = await queryDetourRing(intersectedHazard, 320, 1.25);
        cleanCandidates.push(...ring2);
      }
    } else if (needsPenaltyDetour) {
      const ring1 = await queryDetourRing(penalizedHazard, 140, 1.15);
      cleanCandidates.push(...ring1);
    }

    // Pick the lowest effective-cost real-road route (nearest clear road -> 2nd nearest road if penalized)
    cleanCandidates.sort((a, b) => a.score.effectiveCost - b.score.effectiveCost);
    const selectedRoute = cleanCandidates.length > 0 ? cleanCandidates[0].route : null;

    // Never warp Mapbox coordinates off-road into buildings/empty lots.
    // If no hazard-free real-road route exists, return null so caller falls back cleanly.
    if (!selectedRoute) {
      return null;
    }

    const finalPath = trimSelfRetracingSpurs(selectedRoute.geometry.coordinates);
    const warnings = getPathWarnings(finalPath, activeHazards, mode, enclosingHazards);

    const allSteps = [];
    if (selectedRoute.legs) {
      for (const leg of selectedRoute.legs) {
        if (leg.steps) {
          allSteps.push(...leg.steps);
        }
      }
    }
    return {
      status: 'success',
      path: finalPath,
      distanceMeters: selectedRoute.distance,
      durationSeconds: selectedRoute.duration,
      warnings,
      isEgressRoute: enclosingHazards.length > 0,
      steps: allSteps.map(s => {
          let rawInst = s.maneuver?.instruction || 'Proceed Forward';
          let cleanInst = rawInst
            .replace(/head\s+(north|south|east|west|northwest|northeast|southwest|southeast)/gi, 'Proceed Forward')
            .replace(/\b(north|south|east|west|northwest|northeast|southwest|southeast)\b/gi, 'Forward')
            .replace(/make a u-turn/gi, 'Turn Around (Backward)')
            .replace(/u-turn/gi, 'Turn Around (Backward)');

          return {
            instruction: cleanInst,
            type: s.maneuver?.type || 'straight',
            modifier: s.maneuver?.modifier || '',
            distanceMeters: Math.round(s.distance || 0),
            name: s.name || '',
            location: s.maneuver?.location || null,
          };
        }),
    };
  } catch (err) {
    console.warn('Mapbox Directions API fetch failed, falling back to A* graph:', err);
  }
  return null;
}

/**
 * Finds the nearest node to a given lat/lng coordinate.
 * Operates in memory if nodesList is provided, otherwise falls back to SQLite DB.
 */
export function findNearestNode(lat, lng, nodesList = null) {
  if (nodesList && nodesList.length > 0) {
    let nearestNode = null;
    let minDistanceSq = Infinity;
    for (const node of nodesList) {
      const dLat = node.lat - lat;
      const dLng = node.lng - lng;
      const distSq = dLat * dLat + dLng * dLng;
      if (distSq < minDistanceSq) {
        minDistanceSq = distSq;
        nearestNode = node;
      }
    }
    return nearestNode;
  }

  const database = getDb();
  if (!database) return null;

  try {
    // Quick squared-distance approximation in SQL to find nearest node
    const result = database.getAllSync(
      `SELECT id, lat, lng, 
              ((lat - ?)*(lat - ?) + (lng - ?)*(lng - ?)) as dist_sq 
       FROM nodes 
       ORDER BY dist_sq ASC 
       LIMIT 1`,
      [lat, lat, lng, lng]
    );

    return result.length > 0 ? result[0] : null;
  } catch (e) {
    console.error('Error finding nearest node:', e);
    return null;
  }
}

function computeSingleHazardCost(h, transportationMode) {
  const mode = (transportationMode || 'pedestrian').toLowerCase();
  const isBoat = mode === 'water_rescue' || mode === 'boat';
  const isHighClearance =
    mode === 'high_clearance_truck' || mode === '4_wheel' || mode === 'truck' || mode === '4x4';
  const isStandardCar = mode === 'car' || mode === 'medical_ambulance';
  const isTwoWheel = mode === '2_wheel' || mode === 'motorcycle' || mode === 'bike';
  const isPedestrian = mode === 'pedestrian' || mode === 'foot';

  if (isHazardImpassableForMode(h, mode)) {
    // Egress Mode: resident already inside this hazard gets finite high escape cost (50x)
    // to find the shortest real street exit, while all OTHER impassable hazards remain 99999.
    return h.enclosesOrigin ? 50 : 99999;
  }

  // Non-impassable caution penalties
  if (['landslide', 'road_block', 'debris', 'roadblock'].includes(h.hazard_type)) {
    if (h.severity_level === 'medium') {
      return isHighClearance ? 1.5 : 3.0;
    }
    return 1.5;
  }

  if (h.hazard_type === 'flood') {
    if (h.is_fixed_flood_spot && !h.is_active) {
      return isHighClearance || isBoat ? 1 : 1.2;
    }
    if (h.severity_level === 'high' && isBoat) {
      return 1;
    }
    if (h.severity_level === 'medium' && isHighClearance) {
      return 1.5;
    }
    if (h.severity_level === 'low') {
      if (isHighClearance) return 1;
      if (isStandardCar || isTwoWheel) return 1.4;
      if (isPedestrian) return 2.0;
      return 1.5;
    }
  }

  return 1.5;
}

/**
 * Calculates a cost multiplier for a road segment (an array of coordinate pairs [lng, lat])
 * based on active hazard zones (circle, road_corridor, perimeter) and the user's transportation mode.
 * Uses 2D bounding box pre-filtering before exact polygon/polyline intersection.
 */
function getHazardCostMultiplier(geometryCoords, hazardsWithBounds, transportationMode) {
  if (!hazardsWithBounds || hazardsWithBounds.length === 0 || !Array.isArray(geometryCoords) || geometryCoords.length === 0) {
    return 1;
  }

  let maxMultiplier = 1;

  if (geometryCoords.length < 2) {
    const coord = geometryCoords[0];
    if (!coord) return 1;
    for (const h of hazardsWithBounds) {
      if (coord[1] >= h.minLat && coord[1] <= h.maxLat && coord[0] >= h.minLng && coord[0] <= h.maxLng) {
        if (isPointInHazard(coord, h, 0)) {
          maxMultiplier = Math.max(maxMultiplier, computeSingleHazardCost(h, transportationMode));
          if (maxMultiplier >= 99999) return 99999;
        }
      }
    }
    return maxMultiplier;
  }

  for (let i = 0; i < geometryCoords.length - 1; i++) {
    const start = geometryCoords[i];
    const end = geometryCoords[i + 1];
    const segMinLat = Math.min(start[1], end[1]);
    const segMaxLat = Math.max(start[1], end[1]);
    const segMinLng = Math.min(start[0], end[0]);
    const segMaxLng = Math.max(start[0], end[0]);

    for (const h of hazardsWithBounds) {
      const bboxOverlaps =
        segMaxLat >= h.minLat &&
        segMinLat <= h.maxLat &&
        segMaxLng >= h.minLng &&
        segMinLng <= h.maxLng;

      if (bboxOverlaps && doesSegmentIntersectHazard(start, end, h, 0)) {
        const mult = computeSingleHazardCost(h, transportationMode);
        maxMultiplier = Math.max(maxMultiplier, mult);
        if (maxMultiplier >= 99999) return 99999;
      }
    }
  }
  return maxMultiplier;
}

/**
 * Selects the optimal target facility based on active hazards and threat types (REV-02).
 * e.g., Hostile threats (siege, war, active shooter) -> Police Stations / Military Outposts.
 * Chemical/Gas spills -> Hospitals / Medical Facilities.
 * Building Fire -> Fire Stations / Safe Zones.
 */
export function determineTargetFacility(userLat, userLng, facilities, activeHazards, requestedCategory = 'all') {
  if (!facilities || facilities.length === 0) return null;

  // 1. CDRRMO Validation Directive: Check for Earthquake Hazards (Highest Life-Safety Priority)
  const earthquakeThreat = (activeHazards || []).find(h => 
    h.hazard_type === 'earthquake' || 
    h.disaster_category === 'earthquake' ||
    (h.name && h.name.toLowerCase().includes('earthquake'))
  );

  if (earthquakeThreat) {
    // During earthquakes: strictly filter out covered courts, multi-story buildings, and enclosed structures.
    // Route IDPs exclusively to designated open fields away from trees and buildings.
    const openFields = facilities.filter(f => {
      const fType = (f.facility_type || f.type || '').toLowerCase();
      const fName = (f.name || '').toLowerCase();

      // Absolute exclusion of roofed/walled structures during seismic shaking
      if (['covered_court', 'multi_story_building', 'enclosed_building', 'gymnasium', 'building'].includes(fType)) {
        return false;
      }
      if (fName.includes('covered court') || fName.includes('gymnasium') || fName.includes('building')) {
        return false;
      }

      // Permitted open field safe zones
      if (fType === 'open_field' || fType === 'safe_zone') {
        return true;
      }
      let allowed = f.allowed_hazards;
      if (typeof allowed === 'string') {
        try { allowed = JSON.parse(allowed); } catch { allowed = null; }
      }
      if (Array.isArray(allowed) && allowed.includes('earthquake')) {
        return true;
      }
      return false;
    });

    if (openFields.length > 0) {
      return findClosestFacility(
        userLat,
        userLng,
        openFields,
        '⚠️ EARTHQUAKE ACTIVE (CDRRMO Standard): Enclosed buildings & covered courts strictly excluded. Routing to verified Open Field Safe Zone.'
      );
    }
  }

  // 2. Flood Hazard Prioritization (CDRRMO Standard: High-Ground & Permanent Evacuation Centers)
  const floodThreat = (activeHazards || []).find(h =>
    h.hazard_type === 'flood' ||
    h.disaster_category === 'flood' ||
    (h.name && h.name.toLowerCase().includes('flood'))
  );

  if (floodThreat) {
    const highGroundOrPermanent = facilities.filter(f => {
      if (f.status === 'closed') return false;
      const fType = (f.facility_type || f.type || '').toLowerCase();
      const elev = Number(f.elevation_meters || f.elevation || 0);
      const isPermanent = fType === 'permanent_shelter' || fType === 'evacuation_center' || f.is_permanent || f.type === 'primary';
      return isPermanent || elev >= 15;
    });

    if (highGroundOrPermanent.length > 0) {
      // Prioritize permanent evacuation centers first, then high elevation
      const permanentCenters = highGroundOrPermanent.filter(f => {
        const fType = (f.facility_type || f.type || '').toLowerCase();
        return fType === 'permanent_shelter' || fType === 'evacuation_center' || f.is_permanent || f.type === 'primary';
      });

      const selectedPool = permanentCenters.length > 0 ? permanentCenters : highGroundOrPermanent;

      return findClosestFacility(
        userLat,
        userLng,
        selectedPool,
        '🌊 FLOOD HAZARD ACTIVE (CDRRMO Standard): Prioritizing high-elevation permanent evacuation centers on safe high ground.'
      );
    }
  }

  // 3. Dynamic CDRRMO Custom-Pinned Safe Zone Override (Overrides default nearest shelter)
  const customPinnedSafeZones = facilities.filter(f => {
    if (f.status === 'closed') return false;
    return (
      f.is_pinned === true ||
      f.is_custom_pinned === true ||
      f.is_cdrmo_pinned === true ||
      (f.pinned_by && f.facility_type === 'safe_zone')
    );
  });

  if (customPinnedSafeZones.length > 0) {
    return findClosestFacility(
      userLat,
      userLng,
      customPinnedSafeZones,
      '🚩 CDRRMO TACTICAL DIRECTIVE: Custom-pinned safe zone takes command priority over nearest default shelter.'
    );
  }

  // Direct category preference (REV-03: Resident choice of Safe Zone vs Assembly Point vs Shelter)
  if (requestedCategory && requestedCategory !== 'all') {
    let filtered = [];
    if (requestedCategory === 'safe_zone') {
      filtered = facilities.filter(f => f.facility_type === 'safe_zone');
    } else if (requestedCategory === 'assembly_point') {
      filtered = facilities.filter(f => f.facility_type === 'assembly_point');
    } else if (requestedCategory === 'shelter') {
      filtered = facilities.filter(f => f.facility_type === 'evacuation_center' || !f.facility_type);
    }
    if (filtered.length > 0) {
      return findClosestFacility(userLat, userLng, filtered, `Targeting requested ${requestedCategory.replace('_', ' ')}.`);
    }
  }

  // Check for hostile man-made threats (siege, war, active shooter, etc.)
  const hostileThreat = (activeHazards || []).find(h => 
    ['siege', 'war', 'active_shooter', 'civil_unrest'].includes(h.hazard_type) ||
    (h.disaster_category === 'man_made' && h.severity_level === 'high')
  );

  if (hostileThreat) {
    const policeOrMilitary = facilities.filter(f => 
      ['police_station', 'military_base'].includes(f.facility_type) || f.is_secured_facility === 1 || f.is_secured_facility === true
    );
    if (policeOrMilitary.length > 0) {
      return findClosestFacility(userLat, userLng, policeOrMilitary, '👮 HOSTILE THREAT ACTIVE: Rerouting to nearest Police Station / Military Base for armed protection.');
    }
  }

  // Check for chemical or toxic gas spills
  const chemicalThreat = (activeHazards || []).find(h => 
    ['chemical_spill', 'gas_leak'].includes(h.hazard_type)
  );

  if (chemicalThreat) {
    const hospitals = facilities.filter(f => f.facility_type === 'hospital');
    if (hospitals.length > 0) {
      return findClosestFacility(userLat, userLng, hospitals, '🧪 TOXIC HAZARD DETECTED: Rerouting to Medical Decontamination Hospital.');
    }
  }

  // Check for building fires
  const fireThreat = (activeHazards || []).find(h => 
    ['building_fire', 'explosion'].includes(h.hazard_type)
  );

  if (fireThreat) {
    const fireDepots = facilities.filter(f => ['fire_station', 'safe_zone'].includes(f.facility_type));
    if (fireDepots.length > 0) {
      return findClosestFacility(userLat, userLng, fireDepots, '🔥 FIRE HAZARD DETECTED: Rerouting to Fire Station / Assembly Safe Zone.');
    }
  }

  // Pillar 2: Fallback to closest open evacuation center / shelter within authorized surge capacity limit (120%)
  const availableSurgeFacilities = facilities.filter(f => {
    if (f.status === 'closed') return false;
    const max = Number(f.max_capacity || f.capacity || 0);
    const curr = Number(f.current_occupancy || f.occupancy || 0);
    if (max > 0 && curr >= Math.ceil(max * 1.20)) {
      return false; // Exceeded 120% maximum surge capacity limit
    }
    return true;
  });

  const pool = availableSurgeFacilities.length > 0 ? availableSurgeFacilities : facilities;
  return findClosestFacility(userLat, userLng, pool, null);
}

function findClosestFacility(userLat, userLng, pool, customReason) {
  let closest = pool[0];
  let minDistance = Infinity;

  for (const f of pool) {
    const fLat = parseFloat(f.latitude ?? f.lat);
    const fLng = parseFloat(f.longitude ?? f.lng);
    const dist = getDistanceMeters(userLat, userLng, fLat, fLng);
    if (dist < minDistance) {
      minDistance = dist;
      closest = f;
    }
  }

  return {
    facility: closest,
    reason: customReason,
    distanceMeters: minDistance
  };
}

/**
 * Calculates a hazard-avoiding route from userLocation [lng, lat] to shelterLocation [lng, lat]
 * using the local SQLite road network graph. If preloadedData is provided, A* runs
 * entirely in memory with O(1) adjacency lookups.
 * 
 * Runs the A* (A-Star) pathfinding algorithm.
 */
export function calculateOfflineRoute(userLocation, shelterLocation, preloadedData = null, transportationMode = 'car') {
  if (!userLocation || !shelterLocation) {
    return null;
  }

  const [userLng, userLat] = userLocation;
  const [shelterLng, shelterLat] = shelterLocation;

  try {
    let nodesMap = null;
    let edgesBySource = null;
    let startNode = null;
    let endNode = null;
    let hazards = [];

    if (preloadedData && preloadedData.nodesMap && Object.keys(preloadedData.nodesMap).length >= 20) {
      nodesMap = preloadedData.nodesMap;
      edgesBySource = preloadedData.edgesBySource;
      hazards = preloadedData.hazards || [];

      const nodesList = Object.values(nodesMap);
      startNode = findNearestNode(userLat, userLng, nodesList);
      endNode = findNearestNode(shelterLat, shelterLng, nodesList);
    } else {
      // Automatically use the city-wide 55-node Zamboanga arterial graph whenever SQLite
      // only holds the legacy 9-node demo seed or is unavailable.
      const baseline = getZamboangaBaselineRoadGraph();
      nodesMap = baseline.nodesMap;
      edgesBySource = baseline.edgesBySource;
      hazards = preloadedData?.hazards || [];
      if (!hazards.length) {
        const database = getDb();
        if (database) {
          try {
            hazards = database.getAllSync(
              'SELECT id, name, lat AS latitude, lng AS longitude, radius AS radius_meters, geometry_type, corridor_coordinates, hazard_type, severity_level, 1 AS is_active FROM hazards'
            );
          } catch (_) {
            hazards = [];
          }
        }
      }
      const nodesList = Object.values(nodesMap);
      startNode = findNearestNode(userLat, userLng, nodesList);
      endNode = findNearestNode(shelterLat, shelterLng, nodesList);
    }

    if (!startNode || !endNode) {
      console.warn('Could not map GPS points to offline road network nodes.');
      return {
        status: 'no_safe_route',
        path: [],
        distanceMeters: 0,
        isEgressRoute: false,
        warnings: ['Offline road network unavailable for these coordinates'],
      };
    }

    // Pre-calculate shape-aware hazard bounds for fast 2D collision checks (circle, road_corridor, perimeter)
    const hazardsWithBounds = (hazards || [])
      .filter(h => h && h.latitude != null && h.longitude != null && (h.is_active !== false && h.is_active !== 0 || h.is_fixed_flood_spot))
      .map(h => {
        const rad = parseFloat(h.radius_meters ?? h.radius ?? 100);
        const hLat = parseFloat(h.latitude ?? h.lat ?? 0);
        const hLng = parseFloat(h.longitude ?? h.lng ?? 0);
        const _parsedCoords = parseHazardCoordinates(h);
        const prepared = {
          id: h.id,
          name: h.name || 'Hazard Zone',
          lat: hLat,
          lng: hLng,
          latitude: hLat,
          longitude: hLng,
          radius: rad,
          radius_meters: rad,
          geometry_type: h.geometry_type || 'circle',
          corridor_coordinates: h.corridor_coordinates || null,
          _parsedCoords,
          hazard_type: (h.hazard_type || 'flood').toLowerCase(),
          severity_level: (h.severity_level || 'medium').toLowerCase(),
          is_fixed_flood_spot: Boolean(h.is_fixed_flood_spot),
          is_active: h.is_active === undefined ? true : Boolean(h.is_active),
        };
        const bbox = getHazardBoundingBox(prepared, 5);
        const enclosesOrigin =
          isHazardImpassableForMode(prepared, transportationMode) &&
          isPointInHazard(userLocation, prepared, 0);

        return {
          ...prepared,
          enclosesOrigin,
          minLat: bbox.minLat,
          maxLat: bbox.maxLat,
          minLng: bbox.minLng,
          maxLng: bbox.maxLng,
        };
      });

    const enclosingHazards = hazardsWithBounds.filter((h) => h.enclosesOrigin);

    // A* Pathfinder Data Structures
    const openSet = [startNode.id];
    const cameFrom = {}; // Map node ID -> parent edge & parent node info
    const gScore = {}; // Cost from start node to current node
    const fScore = {}; // Estimated total cost (gScore + heuristic)

    gScore[startNode.id] = 0;
    fScore[startNode.id] = getDistanceMeters(startNode.lat, startNode.lng, endNode.lat, endNode.lng) / 1000; // in km

    const MAX_ASTAR_ITERATIONS = 4000; // Cap to prevent UI freeze on isolated graph targets
    let iterations = 0;

    while (openSet.length > 0) {
      iterations++;
      if (iterations > MAX_ASTAR_ITERATIONS) {
        console.warn(`A* search exceeded max iteration limit (${MAX_ASTAR_ITERATIONS}).`);
        return {
          status: 'no_safe_route',
          path: [],
          warnings: ['Offline road path search limit exceeded'],
        };
      }

      // Sort openSet by fScore to get the node with the lowest estimate
      openSet.sort((a, b) => (fScore[a] ?? Infinity) - (fScore[b] ?? Infinity));
      const currentId = openSet.shift();

      // If we reached the destination node, reconstruct the path
      if (currentId === endNode.id) {
        const path = reconstructPath(
          cameFrom,
          currentId,
          userLocation,
          shelterLocation,
          startNode
        );
        const warnings = getPathWarnings(path, hazardsWithBounds, transportationMode, enclosingHazards);
        let totalMeters = 0;
        for (let i = 0; i < path.length - 1; i++) {
          totalMeters += getDistanceMeters(path[i][1], path[i][0], path[i + 1][1], path[i + 1][0]);
        }
        return {
          status: 'success',
          path,
          distanceMeters: Math.round(totalMeters),
          warnings,
          isEgressRoute: enclosingHazards.length > 0,
          steps: [
            {
              instruction: 'Follow highlighted offline A* road corridor to shelter',
              type: 'straight',
              modifier: '',
              distanceMeters: Math.round(totalMeters),
              name: 'Offline Arterial Route',
              location: path[0] || userLocation,
            },
          ],
        };
      }

      // Query adjacent edges connecting to other nodes
      let edges = [];
      if (edgesBySource) {
        edges = edgesBySource[currentId] || [];
      } else {
        const database = getDb();
        try {
          edges = database ? database.getAllSync(
            'SELECT target_node, distance, geometry, flood_susceptibility, min_elevation_meters FROM edges WHERE source_node = ?',
            [currentId]
          ) : [];
        } catch (_) {
          // Fallback if legacy table without susceptibility columns
          edges = database ? database.getAllSync(
            'SELECT target_node, distance, geometry FROM edges WHERE source_node = ?',
            [currentId]
          ) : [];
        }
      }

      for (const edge of edges) {
        const neighborId = edge.target_node;
        const edgeGeometry = typeof edge.geometry === 'string' ? JSON.parse(edge.geometry) : edge.geometry;

        // DYNAMIC HAZARD AVOIDANCE
        // Calculate penalty based on intersecting hazards and transportation mode
        const hazardMultiplier = getHazardCostMultiplier(edgeGeometry, hazardsWithBounds, transportationMode);

        // Pre-baked terrain flood susceptibility avoidance:
        // If an active flood threat exists, flat catch-basin streets (flood_susceptibility === 'high' or min_elevation < 4m)
        // receive a mild avoidance penalty (1.3x) to naturally guide civilian traffic uphill away from river basins
        let terrainMultiplier = 1.0;
        if (edge.flood_susceptibility === 'high' || (edge.min_elevation_meters && edge.min_elevation_meters < 4.0)) {
          const hasFloodThreat = hazardsWithBounds.some(h => h.hazard_type === 'flood');
          if (hasFloodThreat) {
            terrainMultiplier = 1.3;
          }
        }

        // Remove Infinity check to allow "least dangerous" escape paths through 99999 penalty
        const tentativeGScore = gScore[currentId] + (edge.distance * hazardMultiplier * terrainMultiplier);

        if (tentativeGScore < (gScore[neighborId] ?? Infinity)) {
          // Record path step
          cameFrom[neighborId] = {
            fromNode: currentId,
            geometry: edgeGeometry
          };
          gScore[neighborId] = tentativeGScore;

          // Compute H (heuristic distance to destination)
          let neighborNode = null;
          if (nodesMap) {
            neighborNode = nodesMap[neighborId];
          } else {
            const database = getDb();
            neighborNode = database ? database.getAllSync('SELECT lat, lng FROM nodes WHERE id = ?', [neighborId])[0] : null;
          }

          const h = neighborNode 
            ? getDistanceMeters(neighborNode.lat, neighborNode.lng, endNode.lat, endNode.lng) / 1000 
            : 0;

          fScore[neighborId] = tentativeGScore + h;

          if (!openSet.includes(neighborId)) {
            openSet.push(neighborId);
          }
        }
      }
    }

    console.warn('A* pathfinding failed to find a safe path. Intersected by hazards?');
    return { status: 'no_safe_route', path: [] };
  } catch (e) {
    console.error('Error during A* offline routing calculation:', e);
    return { status: 'error', path: [] };
  }
}


/**
 * Backtracks the A* parents map to compile the full sequence of coordinates.
 */
function reconstructPath(
  cameFrom,
  currentId,
  userLocation,
  shelterLocation,
  snapNode = null
) {
  let pathCoords = [];
  let curr = currentId;

  while (cameFrom[curr]) {
    const step = cameFrom[curr];
    // Add road geometries backwards
    pathCoords = [...step.geometry, ...pathCoords];
    curr = step.fromNode;
  }

  // If user and shelter snapped to the same local road junction, connect via that road node
  // (never warp vertices off-road)
  if (pathCoords.length === 0) {
    if (snapNode && snapNode.lng != null && snapNode.lat != null) {
      return [userLocation, [snapNode.lng, snapNode.lat], shelterLocation];
    }
    return [userLocation, shelterLocation];
  }

  // Prepend user actual GPS and append target shelter actual GPS to make the path start and end cleanly
  const finalPath = [userLocation, ...pathCoords, shelterLocation];
  
  // Deduplicate consecutive identical coordinates
  const cleanPath = [];
  for (let i = 0; i < finalPath.length; i++) {
    if (i === 0) {
      cleanPath.push(finalPath[i]);
    } else {
      const prev = cleanPath[cleanPath.length - 1];
      const curr = finalPath[i];
      if (prev[0] !== curr[0] || prev[1] !== curr[1]) {
        cleanPath.push(curr);
      }
    }
  }

  return cleanPath;
}

/**
 * Calculates context-specific path warnings if the route crosses warning-level hazards
 * or exits an enclosing impassable hazard (Egress Mode).
 */
function getPathWarnings(pathCoords, hazards, transportationMode, enclosingHazards = []) {
  const warnings = new Set();

  for (const eh of enclosingHazards || []) {
    const geomLabel =
      eh.geometry_type === 'perimeter'
        ? 'perimeter'
        : eh.geometry_type === 'road_corridor'
        ? 'corridor'
        : 'zone';
    const typeLabel = (eh.hazard_type || 'hazard').replace(/_/g, ' ');
    warnings.add(
      `Exiting active ${typeLabel} ${geomLabel} "${eh.name || 'Hazard Zone'}" — proceed with extreme caution or trigger SOS if unable to move.`
    );
  }

  if (!hazards || hazards.length === 0 || !pathCoords || pathCoords.length === 0) {
    return Array.from(warnings);
  }

  const enclosingKeys = new Set((enclosingHazards || []).map((h) => h.id ?? h));

  for (let i = 0; i < pathCoords.length; i++) {
    const pt = pathCoords[i];
    const nextPt = i < pathCoords.length - 1 ? pathCoords[i + 1] : null;

    for (const h of hazards) {
      if (!h || enclosingKeys.has(h.id ?? h)) continue;
      const intersects = nextPt
        ? doesSegmentIntersectHazard(pt, nextPt, h, 0)
        : isPointInHazard(pt, h, 0);

      if (intersects) {
        const hType = (h.hazard_type || 'flood').toLowerCase();
        const sev = (h.severity_level || 'medium').toLowerCase();
        const name = h.name || 'Hazard Zone';
        if (h.geometry_type === 'perimeter') {
          warnings.add(
            `Route crosses active ${hType.replace(/_/g, ' ')} perimeter "${name}" — not recommended; proceed with caution.`
          );
        } else if (hType === 'flood') {
          if (sev === 'medium') {
            warnings.add(`Route passes through a medium flood zone at "${name}". Proceed with caution.`);
          } else if (sev === 'low') {
            warnings.add(`Route passes through a low flood zone at "${name}". Watch for minor flooding.`);
          }
        } else if (['landslide', 'road_block', 'debris'].includes(hType)) {
          warnings.add(`Route crosses ${sev} ${hType.replace(/_/g, ' ')} hazard at "${name}" — not recommended; proceed with caution.`);
        }
      }
    }
  }

  return Array.from(warnings);
}
