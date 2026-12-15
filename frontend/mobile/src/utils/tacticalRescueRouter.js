/**
 * Tactical Rescue Router Engine (Option 1: Capability- & Severity-Aware Engine)
 *
 * Designed specifically for QRT and Search & Rescue units:
 * - Differentiates between Marine Watercraft (Boats, Zodiacs) and High-Clearance Ground Vehicles (4x4 Trucks).
 * - Penetrates low/moderate flood zones directly (unlike civilians who must avoid all floods).
 * - Strictly detours around truly impassable barriers (severity === 'critical', collapsed structures, downed high-voltage wires, armed siege).
 */

import { calculateOfflineRoute, trimSelfRetracingSpurs } from './astarRouter.js';
import {
  parseHazardCoordinates,
  getHazardBoundingBox,
  isPointInHazard,
  doesSegmentIntersectHazard,
} from './zamboangaGeo.js';

async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function computePolylineMeters(coords) {
  if (!Array.isArray(coords) || coords.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    total += getHaversineDistanceMeters(coords[i][1], coords[i][0], coords[i + 1][1], coords[i + 1][0]);
  }
  return total;
}

// Helper to calculate Haversine distance in meters
export function getHaversineDistanceMeters(lat1, lon1, lat2, lon2) {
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

/**
 * Builds capability profile based on unit type and rescuer role
 */
export function getRescuerCapabilityProfile(assignedUnit, user) {
  const unitType = (assignedUnit?.unit_type || '').toLowerCase();
  const rescueRole = (user?.rescue_role || '').toLowerCase();

  const isWaterCraft =
    unitType.includes('water') ||
    unitType.includes('boat') ||
    unitType.includes('marine') ||
    rescueRole === 'boat_pilot' ||
    rescueRole === 'rescue_swimmer';

  const isHighClearanceTruck =
    unitType.includes('truck') ||
    unitType.includes('high_clearance') ||
    unitType.includes('heavy') ||
    rescueRole === 'heavy_driver';

  const isMedicalAmbulance =
    unitType.includes('ambulance') ||
    unitType.includes('medical') ||
    rescueRole === 'lead_medic';

  return {
    isWaterCraft,
    isHighClearanceTruck,
    isMedicalAmbulance,
    label: isWaterCraft
      ? '🚤 Marine Rescue Vessel'
      : isHighClearanceTruck
      ? '🛻 Heavy 4x4 High-Clearance Truck'
      : '🚑 Emergency Medical Unit',
  };
}

/**
 * Filters hazards into:
 * 1. Critical impassable hazards (must detour even for rescue units)
 * 2. Passable / penetrable hazards (can wade or boat through)
 */
export function evaluateHazardsForRescuer(hazards, capability, customRoadblocks = []) {
  const activeList = (hazards || []).filter(
    (h) =>
      h &&
      h.latitude &&
      h.longitude &&
      (h.is_active === true || h.is_active === 1 || h.is_active === '1' || h.is_active === undefined)
  );

  const criticalObstacles = [];
  const passableFloods = [];

  for (const h of activeList) {
    const hType = (h.hazard_type || '').toLowerCase();
    const sev = (h.severity_level || '').toLowerCase();
    const isCriticalSeverity = sev === 'critical';
    const isFireBlockade = ['building_fire', 'fire'].includes(hType);
    const isSevereBlockade =
      isFireBlockade ||
      (['debris', 'structural_collapse', 'roadblock', 'road_block', 'landslide', 'wall_collapse', 'siege', 'chemical', 'chemical_spill'].includes(hType) &&
        (sev === 'high' || isCriticalSeverity));

    if (capability.isWaterCraft) {
      // Marine boats: ALL flood zones are navigable water corridors
      if (hType === 'flood') {
        passableFloods.push(h);
      } else if (isCriticalSeverity || isSevereBlockade) {
        criticalObstacles.push(h);
      }
    } else if (capability.isHighClearanceTruck) {
      // 4x4 High-Clearance trucks: Low and Medium floods are passable
      if (hType === 'flood' && ['low', 'medium'].includes(sev)) {
        passableFloods.push(h);
      } else if (
        isCriticalSeverity ||
        isSevereBlockade ||
        (hType === 'flood' && sev === 'high')
      ) {
        criticalObstacles.push(h);
      }
    } else {
      // Ambulance / standard emergency vehicle: Only low flood passable; high/critical must detour
      if (hType === 'flood' && sev === 'low') {
        passableFloods.push(h);
      } else if (isCriticalSeverity || isSevereBlockade || hType === 'flood') {
        criticalObstacles.push(h);
      }
    }
  }

  // Inject user-dropped field roadblocks as absolute critical obstacles (impassable to ALL vehicles)
  for (const rb of (customRoadblocks || [])) {
    if (rb && rb.latitude && rb.longitude) {
      criticalObstacles.push({
        id: rb.id || `rb-${Date.now()}`,
        name: rb.label || 'Field Roadblock (Wall/Debris)',
        hazard_type: 'structural_collapse',
        severity_level: 'critical',
        latitude: parseFloat(rb.latitude),
        longitude: parseFloat(rb.longitude),
        radius_meters: parseFloat(rb.radius_meters || 50),
      });
    }
  }

  return { criticalObstacles, passableFloods };
}

/**
 * Computes tactical navigation route with capability & severity awareness
 */
export async function fetchTacticalRescueRoute(
  startCoord,
  endCoord,
  token,
  capability = { isWaterCraft: false, isHighClearanceTruck: true },
  hazards = [],
  customRoadblocks = [],
  offlineGraph = null
) {
  if (!startCoord || !endCoord) return null;

  const { criticalObstacles, passableFloods } = evaluateHazardsForRescuer(hazards, capability, customRoadblocks);

  // Victim-in-Perimeter Final Approach Exemption:
  // If the victim destination pin is already inside a critical hazard, exempt ONLY that hazard
  // from exclude/detour so the rescue unit can reach them while still avoiding all other obstacles.
  const targetEnclosingObstacles = criticalObstacles.filter((h) => isPointInHazard(endCoord, h, 0));
  const targetEnclosingKeys = new Set(targetEnclosingObstacles.map((h) => h.id ?? h));
  const enRouteObstacles = criticalObstacles.filter((h) => !targetEnclosingKeys.has(h.id ?? h));

  // If non-target critical obstacles exist, build shape-aware Mapbox exclude points
  let excludeParam = '';
  if (enRouteObstacles.length > 0) {
    const excludePoints = [];
    for (const h of enRouteObstacles.slice(0, 5)) {
      const parsed = parseHazardCoordinates(h);
      if (h.geometry_type === 'perimeter' && Array.isArray(parsed) && parsed.length >= 4) {
        const verts = parsed.slice(0, parsed.length - 1);
        let cx = 0;
        let cy = 0;
        for (const [vx, vy] of verts) {
          cx += vx;
          cy += vy;
        }
        cx /= verts.length;
        cy /= verts.length;
        excludePoints.push(`point(${cx.toFixed(6)} ${cy.toFixed(6)})`);
        const step = Math.max(1, Math.floor(verts.length / 4));
        for (let i = 0; i < verts.length && i < step * 4; i += step) {
          excludePoints.push(`point(${verts[i][0].toFixed(6)} ${verts[i][1].toFixed(6)})`);
        }
      } else if (h.geometry_type === 'road_corridor' && Array.isArray(parsed) && parsed.length >= 2) {
        const mid = parsed[Math.floor(parsed.length / 2)];
        excludePoints.push(`point(${parsed[0][0].toFixed(6)} ${parsed[0][1].toFixed(6)})`);
        excludePoints.push(`point(${mid[0].toFixed(6)} ${mid[1].toFixed(6)})`);
        excludePoints.push(`point(${parsed[parsed.length - 1][0].toFixed(6)} ${parsed[parsed.length - 1][1].toFixed(6)})`);
      } else {
        const cLng = parseFloat(h.longitude);
        const cLat = parseFloat(h.latitude);
        const radMeters = parseFloat(h.radius_meters || 50);

        const deltaLat = radMeters / 111320;
        const cosLat = Math.cos((cLat * Math.PI) / 180);
        const deltaLng = radMeters / (111320 * (cosLat > 0 ? cosLat : 1));

        excludePoints.push(`point(${cLng.toFixed(6)} ${cLat.toFixed(6)})`);
        excludePoints.push(`point(${cLng.toFixed(6)} ${(cLat + deltaLat).toFixed(6)})`);
        excludePoints.push(`point(${cLng.toFixed(6)} ${(cLat - deltaLat).toFixed(6)})`);
        excludePoints.push(`point(${(cLng + deltaLng).toFixed(6)} ${cLat.toFixed(6)})`);
        excludePoints.push(`point(${(cLng - deltaLng).toFixed(6)} ${cLat.toFixed(6)})`);
      }
    }
    if (excludePoints.length > 0) {
      excludeParam = `&exclude=${encodeURIComponent(excludePoints.slice(0, 15).join(','))}`;
    }
  }

  // 1. Try Mapbox Driving with critical obstacles excluded (passable floods are NOT excluded!)
  if (token) {
    try {
      let url = `https://api.mapbox.com/directions/v5/mapbox/driving/${startCoord[0]},${startCoord[1]};${endCoord[0]},${endCoord[1]}?geometries=geojson&overview=full&steps=true&alternatives=true${excludeParam}&access_token=${token}`;
      let data = await fetchJsonWithTimeout(url);

      // If strict multi-exclusion fails to find any route, retry with center-only exclusions
      if ((!data.routes || data.routes.length === 0) && excludeParam && enRouteObstacles.length > 0) {
        const centerOnly = enRouteObstacles.slice(0, 3).map(h => `point(${parseFloat(h.longitude).toFixed(6)} ${parseFloat(h.latitude).toFixed(6)})`).join(',');
        url = `https://api.mapbox.com/directions/v5/mapbox/driving/${startCoord[0]},${startCoord[1]};${endCoord[0]},${endCoord[1]}?geometries=geojson&overview=full&steps=true&alternatives=true&exclude=${encodeURIComponent(centerOnly)}&access_token=${token}`;
        data = await fetchJsonWithTimeout(url);
      }

      // If still no route due to over-restrictive exclusion, try unconstrained driving route
      if ((!data.routes || data.routes.length === 0)) {
        const cleanUrl = `https://api.mapbox.com/directions/v5/mapbox/driving/${startCoord[0]},${startCoord[1]};${endCoord[0]},${endCoord[1]}?geometries=geojson&overview=full&steps=true&alternatives=true&access_token=${token}`;
        const cleanData = await fetchJsonWithTimeout(cleanUrl);
        if (cleanData.code === 'Ok' && cleanData.routes && cleanData.routes.length > 0) {
          data = cleanData;
        }
      }

      // Verify EVERY candidate Mapbox rescue route (including alternatives) against ALL non-target
      // impassable obstacles so no route slices between sampled exclude points
      if (data.code === 'Ok' && data.routes && data.routes.length > 0 && enRouteObstacles.length > 0) {
        const sortedAlternatives = [...data.routes].sort((a, b) => (a.distance || 0) - (b.distance || 0));
        let clearAlternative = null;
        let hitObstacle = null;

        for (const alt of sortedAlternatives) {
          const rawCoords = alt.geometry?.coordinates || [];
          let altHit = null;
          for (let i = 0; i < rawCoords.length - 1; i++) {
            for (const obs of enRouteObstacles) {
              if (doesSegmentIntersectHazard(rawCoords[i], rawCoords[i + 1], obs, 10)) {
                altHit = obs;
                break;
              }
            }
            if (altHit) break;
          }
          if (!altHit) {
            clearAlternative = alt;
            break;
          }
          if (!hitObstacle) hitObstacle = altHit;
        }

        if (clearAlternative) {
          data = { ...data, routes: [clearAlternative] };
        } else if (hitObstacle) {
          const queryRescueDetourRing = async (clearanceMeters, scale) => {
            const bbox = getHazardBoundingBox(hitObstacle, clearanceMeters);
            const obsLng = (bbox.minLng + bbox.maxLng) / 2;
            const obsLat = (bbox.minLat + bbox.maxLat) / 2;
            const cosLat = Math.cos((obsLat * Math.PI) / 180) || 1;
            const vx = (endCoord[0] - startCoord[0]) * cosLat;
            const vy = endCoord[1] - startCoord[1];
            const vLen = Math.hypot(vx, vy) || 1;
            const px = -vy / vLen;
            const py = vx / vLen;
            const minHalfDeg = Math.max(0.001, clearanceMeters / 111320);
            const halfLng = Math.max(minHalfDeg, (bbox.maxLng - bbox.minLng) / 2);
            const halfLat = Math.max(minHalfDeg, (bbox.maxLat - bbox.minLat) / 2);

            const detourPoints = [
              [obsLng + px * halfLng * scale, obsLat + py * halfLat * scale],
              [obsLng - px * halfLng * scale, obsLat - py * halfLat * scale],
            ];

            const detourResponses = await Promise.all(
              detourPoints.map(async (dp) => {
                try {
                  const detourUrl = `https://api.mapbox.com/directions/v5/mapbox/driving/${startCoord[0]},${startCoord[1]};${dp[0].toFixed(6)},${dp[1].toFixed(6)};${endCoord[0]},${endCoord[1]}?geometries=geojson&overview=full&steps=true&alternatives=true${excludeParam}&access_token=${token}`;
                  return await fetchJsonWithTimeout(detourUrl);
                } catch {
                  return null;
                }
              })
            );

            const found = [];
            for (const detourData of detourResponses) {
              if (detourData?.code === 'Ok' && detourData.routes?.length > 0) {
                for (const cand of detourData.routes) {
                  const trimmed = trimSelfRetracingSpurs(cand.geometry.coordinates);
                  let stillHits = false;
                  for (let i = 0; i < trimmed.length - 1; i++) {
                    if (enRouteObstacles.some((obs) => doesSegmentIntersectHazard(trimmed[i], trimmed[i + 1], obs, 10))) {
                      stillHits = true;
                      break;
                    }
                  }
                  if (!stillHits) {
                    found.push({
                      ...cand,
                      geometry: { ...cand.geometry, coordinates: trimmed },
                    });
                  }
                }
              }
            }
            return found;
          };

          // Ring 1 (nearby parallel roads ~120m) -> Ring 2 (outer parallel arterials ~300m)
          let cleanRescueCandidates = await queryRescueDetourRing(120, 1.15);
          if (cleanRescueCandidates.length === 0) {
            cleanRescueCandidates = await queryRescueDetourRing(300, 1.25);
          }

          if (cleanRescueCandidates.length > 0) {
            cleanRescueCandidates.sort((a, b) => (a.distance || 0) - (b.distance || 0));
            data = { ...data, routes: [cleanRescueCandidates[0]] };
          }
        }
      }

      if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
        const route = data.routes[0];
        const rawSteps = (route.legs || []).flatMap((l) => l.steps || []);
        const steps = rawSteps.map((s) => ({
          name: s.name || '',
          instruction: (s.maneuver?.instruction || 'Proceed forward')
            .replace(/head\s+(north|south|east|west|northwest|northeast|southwest|southeast)/gi, 'Proceed forward')
            .replace(/\b(north|south|east|west|northwest|northeast|southwest|southeast)\b/gi, 'forward'),
          distanceMeters: Math.round(s.distance || 0),
          durationSeconds: Math.round(s.duration || 0),
          type: s.maneuver?.type || 'straight',
          modifier: s.maneuver?.modifier || '',
          location: s.maneuver?.location || null,
          lanes: s.intersections?.[0]?.lanes || null,
        }));

        const coordinates = trimSelfRetracingSpurs(route.geometry.coordinates);

        // Check if route traverses any passable flood zones (shape-aware across circle/corridor/perimeter)
        const penetratedFloods = [];
        for (let i = 0; i < coordinates.length - 1; i++) {
          for (const f of passableFloods) {
            if (doesSegmentIntersectHazard(coordinates[i], coordinates[i + 1], f, 15)) {
              if (!penetratedFloods.some((pf) => pf.id === f.id)) {
                penetratedFloods.push(f);
              }
            }
          }
        }

        const isWaterCorridor = capability.isWaterCraft;
        const isWadingRoute = !capability.isWaterCraft && penetratedFloods.length > 0;
        const isTargetInsideImpassable = targetEnclosingObstacles.length > 0;
        const isDetourActive = enRouteObstacles.length > 0 && excludeParam !== '';

        let tacticalStatusText = 'OPTIMAL TRANSIT • Direct clear corridor';
        let tacticalBadgeType = 'normal'; // 'normal' | 'wading' | 'water' | 'detour'

        if (isTargetInsideImpassable) {
          tacticalStatusText = `APPROACHING IMPASSABLE PERIMETER • Victim inside "${
            targetEnclosingObstacles[0]?.name || 'Critical Hazard'
          }"`;
          tacticalBadgeType = 'detour';
        } else if (isWaterCorridor) {
          tacticalStatusText = 'WATER ROUTE ACTIVE • Navigating flood basin / waterway directly';
          tacticalBadgeType = 'water';
        } else if (isWadingRoute) {
          tacticalStatusText = `TACTICAL WADING ACTIVE • Traversing flood zone (${
            penetratedFloods[0]?.name || 'Water clearance OK'
          })`;
          tacticalBadgeType = 'wading';
        } else if (isDetourActive) {
          tacticalStatusText = `CRITICAL DETOUR • Bypassing impassable barrier (${
            enRouteObstacles[0]?.name || 'Critical Hazard'
          })`;
          tacticalBadgeType = 'detour';
        }

        return {
          coordinates,
          distanceMeters: Math.round(route.distance || 0),
          durationSeconds: Math.round(route.duration || 0),
          steps,
          tacticalTelemetry: {
            strategy: isWaterCorridor
              ? 'water_corridor'
              : isWadingRoute
              ? 'flood_wading'
              : 'standard_road',
            badgeType: tacticalBadgeType,
            statusText: tacticalStatusText,
            penetratedFloods,
            detouredCriticalCount: enRouteObstacles.length,
            isFinalApproachIntoHazard: isTargetInsideImpassable,
            unitLabel: capability.label,
          },
        };
      }
    } catch (e) {
      console.warn('[TacticalRescueRouter] Mapbox API route failed, using tactical geodesic fallback:', e);
    }
  }

  const isWater = capability.isWaterCraft;
  const offlineMode = isWater
    ? 'water_rescue'
    : capability.isHighClearanceTruck
    ? 'high_clearance_truck'
    : 'medical_ambulance';

  // 2. Offline / API-failure A* road-network graph fallback (follows real Zamboanga road edges)
  try {
    const isTargetInsideImpassable = targetEnclosingObstacles.length > 0;
    // Exempt ONLY target-enclosing hazards so offline A* can approach a trapped victim inside a perimeter
    const astarHazards = [...(hazards || []), ...(enRouteObstacles || [])].filter(
      (h) => !targetEnclosingKeys.has(h?.id ?? h)
    );
    const preloadedData = offlineGraph?.nodesMap && offlineGraph?.edgesBySource
      ? { nodesMap: offlineGraph.nodesMap, edgesBySource: offlineGraph.edgesBySource, hazards: astarHazards }
      : null;

    const offlineResult = calculateOfflineRoute(startCoord, endCoord, preloadedData, offlineMode);
    const isDirectAstarFallback = offlineResult?.warnings?.some((w) => w.includes('Direct route trajectory'));
    if (
      offlineResult?.status === 'success' &&
      Array.isArray(offlineResult.path) &&
      offlineResult.path.length > 2 &&
      !isDirectAstarFallback
    ) {
      const roadDist = Math.round(computePolylineMeters(offlineResult.path));
      return {
        coordinates: offlineResult.path,
        distanceMeters: roadDist,
        durationSeconds: Math.round(roadDist / (isWater ? 9 : 11)),
        steps: [
          {
            instruction: isWater
              ? 'Follow flooded street / canal corridor (Offline A*)'
              : 'Follow offline street network route toward target',
            distanceMeters: roadDist,
            type: 'straight',
            modifier: '',
          },
          {
            instruction: 'Arrive at destination point',
            distanceMeters: 0,
            type: 'arrive',
            modifier: '',
          },
        ],
        tacticalTelemetry: {
          strategy: isWater ? 'water_corridor' : 'offline_astar',
          badgeType: isTargetInsideImpassable ? 'detour' : (isWater ? 'water' : (enRouteObstacles.length > 0 ? 'detour' : 'normal')),
          statusText: isTargetInsideImpassable
            ? `APPROACHING IMPASSABLE PERIMETER (OFFLINE A*) • Victim inside "${
                targetEnclosingObstacles[0]?.name || 'Critical Hazard'
              }"`
            : isWater
            ? 'WATER ROUTE (OFFLINE A*) • Local corridor active'
            : 'OFFLINE A* ROUTE • Street graph navigation',
          penetratedFloods: [],
          detouredCriticalCount: enRouteObstacles.length,
          isFinalApproachIntoHazard: isTargetInsideImpassable,
          unitLabel: capability.label,
          isFallback: true,
        },
      };
    }
  } catch (e) {
    console.warn('[TacticalRescueRouter] Offline A* fallback failed:', e);
  }

  // 3. Last-resort Geodesic Vector Fallback (when offline AND road graph has no connecting path)
  const directDist = getHaversineDistanceMeters(
    startCoord[1],
    startCoord[0],
    endCoord[1],
    endCoord[0]
  );

  return {
    coordinates: [startCoord, endCoord],
    distanceMeters: Math.round(directDist),
    durationSeconds: Math.round(directDist / (isWater ? 9 : 12)), // ~32 km/h water, ~43 km/h road
    steps: [
      {
        instruction: isWater
          ? 'Navigate direct waterway / flood basin vector to target'
          : 'Proceed direct tactical approach toward target',
        distanceMeters: Math.round(directDist),
        type: 'straight',
        modifier: '',
      },
      {
        instruction: 'Arrive at destination point',
        distanceMeters: 0,
        type: 'arrive',
        modifier: '',
      },
    ],
    tacticalTelemetry: {
      strategy: isWater ? 'water_corridor' : 'tactical_direct',
      badgeType: isWater ? 'water' : 'normal',
      statusText: isWater
        ? 'WATER ROUTE ACTIVE • Direct waterway transit corridor'
        : 'TACTICAL DIRECT • Direct tactical vector engaged',
      penetratedFloods: [],
      detouredCriticalCount: criticalObstacles.length,
      unitLabel: capability.label,
      isFallback: true,
    },
  };
}
