export const FALLBACK_MAPBOX_TOKEN =
  process.env.EXPO_PUBLIC_MAPBOX_TOKEN ||
  process.env.MAPBOX_TOKEN ||
  '';

export const MAPBOX_PUBLIC_TOKEN =
  process.env.EXPO_PUBLIC_MAPBOX_TOKEN ||
  process.env.MAPBOX_TOKEN ||
  FALLBACK_MAPBOX_TOKEN;

// Zamboanga City Geographical Boundaries
export const ZAMBOANGA_BOUNDS = {
  minLng: 121.75,
  maxLng: 122.45,
  minLat: 6.70,
  maxLat: 7.52,
};

// Strategic Zamboanga City Reference Points
export const ZAMBOANGA_RESCUER_BASE = [122.0750, 6.9210]; // Gov. Camins / City Hall / CDRRMO EOC
export const ZAMBOANGA_VICTIM_DEFAULT = [122.0618, 6.9142]; // Baliwasan Coastal Flood Zone
export const ZAMBOANGA_SHELTER_DEFAULT = [122.0573, 6.9126]; // Baliwasan Gym Evacuation Center
export const ZAMBOANGA_WMSU = [122.0614, 6.9152]; // WMSU Campus (Baliwasan)
export const ZAMBOANGA_TETUAN = [122.0865, 6.9214]; // Tetuan Landmark

/**
 * Validates whether a given [longitude, latitude] coordinate is inside Zamboanga City.
 * Prevents emulators (e.g. Googleplex Mountain View, CA) from breaking local navigation.
 */
export function isValidZamboangaLocation(coords) {
  if (!coords) return false;
  let lng;
  let lat;
  if (Array.isArray(coords) && coords.length >= 2) {
    lng = Number(coords[0]);
    lat = Number(coords[1]);
  } else if (coords.latitude && coords.longitude) {
    lat = Number(coords.latitude);
    lng = Number(coords.longitude);
  } else {
    return false;
  }

  if (isNaN(lng) || isNaN(lat)) return false;

  return (
    lng >= ZAMBOANGA_BOUNDS.minLng &&
    lng <= ZAMBOANGA_BOUNDS.maxLng &&
    lat >= ZAMBOANGA_BOUNDS.minLat &&
    lat <= ZAMBOANGA_BOUNDS.maxLat
  );
}

/**
 * Normalizes and clamps GPS coordinates to strictly stay inside Zamboanga City.
 * If raw GPS is outside Zamboanga (e.g. testing on Android emulator or laptop),
 * returns the designated Zamboanga City base location.
 */
export function clampToZamboanga(rawCoords, fallback = ZAMBOANGA_RESCUER_BASE) {
  if (!rawCoords) return fallback;

  let lng;
  let lat;
  if (Array.isArray(rawCoords) && rawCoords.length >= 2) {
    const a = Number(rawCoords[0]);
    const b = Number(rawCoords[1]);
    if (a > 100) {
      lng = a;
      lat = b;
    } else {
      lng = b;
      lat = a;
    }
  } else if (rawCoords.latitude && rawCoords.longitude) {
    lat = Number(rawCoords.latitude);
    lng = Number(rawCoords.longitude);
  } else {
    return fallback;
  }

  if (isNaN(lng) || isNaN(lat)) return fallback;

  if (
    lng >= ZAMBOANGA_BOUNDS.minLng &&
    lng <= ZAMBOANGA_BOUNDS.maxLng &&
    lat >= ZAMBOANGA_BOUNDS.minLat &&
    lat <= ZAMBOANGA_BOUNDS.maxLat
  ) {
    return [lng, lat];
  }

  // Outside Zamboanga -> anchor inside Zamboanga for testing purpose
  return fallback;
}

/**
 * Creates a GeoJSON Feature representing a 20-meter square geofence perimeter around [lng, lat].
 * @param {[number, number]} center - [lng, lat]
 * @returns {object|null} GeoJSON Feature (Polygon)
 */
export function create20mGeofenceSquare(center) {
  if (!center || center.length < 2) return null;
  const lng = Number(center[0]);
  const lat = Number(center[1]);
  if (isNaN(lng) || isNaN(lat)) return null;

  // In Zamboanga (~6.9 deg N):
  // 20 meters latitude: 20 / 110574 = ~0.0001808 deg
  // 20 meters longitude: 20 / (110574 * cos(6.9 * pi / 180)) = ~0.0001822 deg
  const deltaLat = 20 / 110574;
  const deltaLng = 20 / (110574 * Math.cos((lat * Math.PI) / 180));

  return {
    type: 'Feature',
    properties: {
      radiusMeters: 20,
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [lng - deltaLng, lat - deltaLat],
        [lng + deltaLng, lat - deltaLat],
        [lng + deltaLng, lat + deltaLat],
        [lng - deltaLng, lat + deltaLat],
        [lng - deltaLng, lat - deltaLat],
      ]],
    },
  };
}

/**
 * Creates a GeoJSON Feature representing a circular polygon of radiusInMeters around center [lng, lat].
 * @param {[number, number]} center - [lng, lat]
 * @param {number} radiusInMeters - radius in meters
 * @param {number} points - number of perimeter vertices
 * @param {object} properties - optional GeoJSON properties
 * @returns {object|null} GeoJSON Feature (Polygon)
 */
export function createCirclePolygon(center, radiusInMeters, points = 32, properties = {}) {
  if (!center || center.length < 2) return null;
  const lng = Number(center[0]);
  const lat = Number(center[1]);
  if (isNaN(lng) || isNaN(lat)) return null;

  const radius = Math.max(radiusInMeters || 30, 10);
  const coords = [];
  const distanceX = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  const distanceY = radius / 110540;

  for (let i = 0; i < points; i++) {
    const theta = (i / points) * (2 * Math.PI);
    const x = distanceX * Math.cos(theta);
    const y = distanceY * Math.sin(theta);
    coords.push([lng + x, lat + y]);
  }
  coords.push(coords[0]);

  return {
    type: 'Feature',
    properties: {
      radiusMeters: radius,
      ...properties,
    },
    geometry: {
      type: 'Polygon',
      coordinates: [coords],
    },
  };
}

/**
 * Creates a GeoJSON Feature representing a road hazard corridor line segment
 * @param {[number, number]} center - [lng, lat]
 * @param {number} radiusInMeters - radius in meters
 * @param {object} properties - optional GeoJSON properties
 * @param {Array<[number, number]>|string|null} corridorCoordinates - optional road-snapped coordinates
 * @returns {object|null} GeoJSON Feature (LineString)
 */
export function createHazardRoadCorridorLine(center, radiusInMeters = 50, propertiesOrCorridor = {}, maybeCorridor = null) {
  let properties = {};
  let parsedCoords = null;

  if (Array.isArray(propertiesOrCorridor) || typeof propertiesOrCorridor === 'string') {
    parsedCoords = propertiesOrCorridor;
    if (maybeCorridor && typeof maybeCorridor === 'object' && !Array.isArray(maybeCorridor)) {
      properties = maybeCorridor;
    }
  } else {
    properties = propertiesOrCorridor || {};
    parsedCoords = maybeCorridor;
  }

  if (typeof parsedCoords === 'string') {
    try {
      parsedCoords = JSON.parse(parsedCoords);
    } catch {
      parsedCoords = null;
    }
  }
  const radius = Math.max(30, radiusInMeters || 50);

  if (Array.isArray(parsedCoords) && parsedCoords.length >= 2) {
    return {
      type: 'Feature',
      properties: {
        radiusMeters: radius,
        ...properties,
      },
      geometry: {
        type: 'LineString',
        coordinates: parsedCoords,
      },
    };
  }

  if (!center || center.length < 2) return null;
  const lng = Number(center[0]);
  const lat = Number(center[1]);
  if (isNaN(lng) || isNaN(lat)) return null;

  const distanceX = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  const distanceY = radius / 110540;

  return {
    type: 'Feature',
    properties: {
      radiusMeters: radius,
      ...properties,
    },
    geometry: {
      type: 'LineString',
      coordinates: [
        [lng - distanceX * 0.9, lat - distanceY * 0.45],
        [lng + distanceX * 0.9, lat + distanceY * 0.45],
      ],
    },
  };
}

/**
 * Resolves semantic colors for disaster hazards according to type:
 * - Flood hazard -> Blue (#0284c7, rgba(2, 132, 199, opacity))
 * - Fire hazard -> Red (#dc2626, rgba(220, 38, 38, opacity))
 * - Landslide hazard -> Brown (#8B4513, rgba(139, 69, 19, opacity))
 * - Earthquake -> Purple (#9333ea, rgba(147, 51, 234, opacity))
 * - Default / Alert -> Red/Orange alert
 */
export function getHazardColor(hazardType, opacity = 1) {
  const type = (hazardType || '').toString().toLowerCase();
  if (type.includes('flood') || type.includes('water') || type.includes('tsunami') || type.includes('surge')) {
    return opacity < 1 ? `rgba(2, 132, 199, ${opacity})` : '#0284c7';
  }
  if (type.includes('fire') || type.includes('explosion') || type.includes('smoke') || type.includes('wildfire')) {
    return opacity < 1 ? `rgba(220, 38, 38, ${opacity})` : '#dc2626';
  }
  if (type.includes('landslide') || type.includes('mudslide') || type.includes('rockfall') || type.includes('erosion')) {
    return opacity < 1 ? `rgba(139, 69, 19, ${opacity})` : '#8B4513';
  }
  if (type.includes('earthquake') || type.includes('tremor') || type.includes('fault')) {
    return opacity < 1 ? `rgba(147, 51, 234, ${opacity})` : '#9333ea';
  }
  return opacity < 1 ? `rgba(239, 68, 68, ${opacity})` : '#ef4444';
}

/**
 * Builds the appropriate 3-Mode GeoJSON Feature for a hazard:
 * - Mode 1 ('circle', default): Polygon circle radius
 * - Mode 2 ('road_corridor'): LineString snapped along the road/navigation path
 * - Mode 3 ('perimeter'): Road-snapped Polygon exterior ring
 */
export function buildHazardGeoJSONFeature(hazard, extraProperties = {}) {
  if (!hazard) return null;
  const lng = parseFloat(hazard.longitude);
  const lat = parseFloat(hazard.latitude);
  const radius = parseFloat(hazard.radius_meters || 50);

  const parsedCoords = parseHazardCoordinates(hazard);
  const isPerimeter =
    hazard.geometry_type === 'perimeter' &&
    Array.isArray(parsedCoords) &&
    parsedCoords.length >= 4;

  const isRoadCorridor =
    !isPerimeter &&
    (hazard.geometry_type === 'road_corridor' ||
      (hazard.geometry_type !== 'perimeter' && Array.isArray(parsedCoords) && parsedCoords.length >= 2));

  const hazardType = (hazard.hazard_type ?? 'hazard').toString().toLowerCase();
  const lineColor = extraProperties.lineColor || getHazardColor(hazardType, 1);
  const fillColor = extraProperties.fillColor || getHazardColor(hazardType, 0.28);

  const props = {
    id: hazard.id,
    name: hazard.name,
    radius,
    hazard_type: hazardType,
    severity: (hazard.severity_level ?? hazard.severity ?? 'medium').toString().toLowerCase(),
    geometry_type: isPerimeter ? 'perimeter' : isRoadCorridor ? 'road_corridor' : 'circle',
    hazard_color: lineColor,
    hazard_fill_color: fillColor,
    lineColor,
    ...extraProperties,
  };

  if (isPerimeter) {
    return {
      type: 'Feature',
      properties: props,
      geometry: {
        type: 'Polygon',
        coordinates: [parsedCoords],
      },
    };
  }
  if (isRoadCorridor) {
    return createHazardRoadCorridorLine([lng, lat], radius, props, parsedCoords);
  }
  return createCirclePolygon([lng, lat], radius, 64, props);
}

// ============================================================================
// Unified Hazard Geometry Predicates (Circle | Road Corridor | Area Perimeter)
// ============================================================================

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dPhi = ((lat2 - lat1) * Math.PI) / 180;
  const dLambda = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function parseHazardCoordinates(hazard) {
  if (!hazard) return null;
  let coords = hazard.corridor_coordinates;
  if (typeof coords === 'string') {
    try {
      coords = JSON.parse(coords);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(coords) || coords.length === 0) return null;

  const valid = [];
  for (const pt of coords) {
    if (Array.isArray(pt) && pt.length >= 2) {
      const pLng = Number(pt[0]);
      const pLat = Number(pt[1]);
      if (Number.isFinite(pLng) && Number.isFinite(pLat)) {
        valid.push([pLng, pLat]);
      }
    }
  }

  if (hazard.geometry_type === 'perimeter') {
    let distinct = valid.length;
    if (
      distinct >= 2 &&
      valid[0][0] === valid[distinct - 1][0] &&
      valid[0][1] === valid[distinct - 1][1]
    ) {
      distinct--;
    }
    if (distinct < 3) return null;
    const last = valid[valid.length - 1];
    if (valid[0][0] !== last[0] || valid[0][1] !== last[1]) {
      valid.push([valid[0][0], valid[0][1]]);
    }
    return valid;
  }

  return valid.length >= 2 ? valid : null;
}

export function isPointInPolygon(point, ring) {
  if (!Array.isArray(point) || !Array.isArray(ring) || ring.length < 4) return false;
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects =
      (yi > py) !== (yj > py) &&
      px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function distancePointToSegmentMeters(pt, a, b) {
  if (!Array.isArray(pt) || !Array.isArray(a) || !Array.isArray(b)) return Infinity;
  const [px, py] = pt;
  const [ax, ay] = a;
  const [bx, by] = b;
  const cosLat = Math.cos((py * Math.PI) / 180);
  const dx = (bx - ax) * cosLat;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-16) {
    t = (((px - ax) * cosLat) * dx + (py - ay) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const projLng = ax + t * (bx - ax);
  const projLat = ay + t * (by - ay);
  return haversineMeters(py, px, projLat, projLng);
}

export function distancePointToPolylineMeters(pt, coords) {
  if (!Array.isArray(pt) || !Array.isArray(coords) || coords.length < 2) return Infinity;
  let minDist = Infinity;
  for (let i = 0; i < coords.length - 1; i++) {
    const d = distancePointToSegmentMeters(pt, coords[i], coords[i + 1]);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

export function distancePointToPolygonEdgeMeters(pt, ring) {
  if (!Array.isArray(pt) || !Array.isArray(ring) || ring.length < 4) return Infinity;
  if (isPointInPolygon(pt, ring)) return 0;
  return distancePointToPolylineMeters(pt, ring);
}

function orientation2D(p, q, r) {
  const val = (q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]);
  if (Math.abs(val) < 1e-12) return 0;
  return val > 0 ? 1 : 2;
}

function onSegment2D(p, q, r) {
  return (
    q[0] <= Math.max(p[0], r[0]) + 1e-12 &&
    q[0] >= Math.min(p[0], r[0]) - 1e-12 &&
    q[1] <= Math.max(p[1], r[1]) + 1e-12 &&
    q[1] >= Math.min(p[1], r[1]) - 1e-12
  );
}

export function doSegmentsIntersect(a1, a2, b1, b2) {
  const o1 = orientation2D(a1, a2, b1);
  const o2 = orientation2D(a1, a2, b2);
  const o3 = orientation2D(b1, b2, a1);
  const o4 = orientation2D(b1, b2, a2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment2D(a1, b1, a2)) return true;
  if (o2 === 0 && onSegment2D(a1, b2, a2)) return true;
  if (o3 === 0 && onSegment2D(b1, a1, b2)) return true;
  if (o4 === 0 && onSegment2D(b1, a2, b2)) return true;
  return false;
}

export function doesSegmentIntersectPolygon(a, b, ring) {
  if (!Array.isArray(a) || !Array.isArray(b) || !Array.isArray(ring) || ring.length < 4) {
    return false;
  }
  if (isPointInPolygon(a, ring) || isPointInPolygon(b, ring)) {
    return true;
  }
  for (let i = 0; i < ring.length - 1; i++) {
    if (doSegmentsIntersect(a, b, ring[i], ring[i + 1])) {
      return true;
    }
  }
  return false;
}

export function getHazardBoundingBox(hazard, marginMeters = 0) {
  const hLat = parseFloat(hazard?.latitude ?? hazard?.lat ?? 0);
  const hLng = parseFloat(hazard?.longitude ?? hazard?.lng ?? 0);
  const rad = parseFloat(hazard?.radius_meters ?? hazard?.radius ?? 100);
  const cosLat = Math.cos((hLat * Math.PI) / 180);
  const safeCos = cosLat > 0.01 ? cosLat : 1;

  const parsed = parseHazardCoordinates(hazard);
  const isPerimeter = hazard?.geometry_type === 'perimeter' && Array.isArray(parsed) && parsed.length >= 4;
  const isCorridor = hazard?.geometry_type === 'road_corridor' && Array.isArray(parsed) && parsed.length >= 2;

  if (isPerimeter || isCorridor) {
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of parsed) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    const pad = (isCorridor ? 25 : 0) + marginMeters;
    const dLat = pad / 110540;
    const dLng = pad / (111320 * safeCos);
    return {
      minLat: minLat - dLat,
      maxLat: maxLat + dLat,
      minLng: minLng - dLng,
      maxLng: maxLng + dLng,
    };
  }

  const totalRad = rad + marginMeters;
  const dLat = totalRad / 110540;
  const dLng = totalRad / (111320 * safeCos);
  return {
    minLat: hLat - dLat,
    maxLat: hLat + dLat,
    minLng: hLng - dLng,
    maxLng: hLng + dLng,
  };
}

export function isPointInHazard(pt, hazard, bufferMeters = 0) {
  if (!Array.isArray(pt) || pt.length < 2 || !hazard) return false;
  const parsed = hazard._parsedCoords !== undefined ? hazard._parsedCoords : parseHazardCoordinates(hazard);

  if (hazard.geometry_type === 'perimeter' && Array.isArray(parsed) && parsed.length >= 4) {
    if (isPointInPolygon(pt, parsed)) return true;
    return bufferMeters > 0 && distancePointToPolygonEdgeMeters(pt, parsed) <= bufferMeters;
  }

  if (hazard.geometry_type === 'road_corridor' && Array.isArray(parsed) && parsed.length >= 2) {
    return distancePointToPolylineMeters(pt, parsed) <= 25 + bufferMeters;
  }

  const hLat = parseFloat(hazard.latitude ?? hazard.lat ?? NaN);
  const hLng = parseFloat(hazard.longitude ?? hazard.lng ?? NaN);
  if (Number.isNaN(hLat) || Number.isNaN(hLng)) return false;
  const rad = parseFloat(hazard.radius_meters ?? hazard.radius ?? 100);
  return haversineMeters(pt[1], pt[0], hLat, hLng) <= rad + bufferMeters;
}

export function doesSegmentIntersectHazard(a, b, hazard, bufferMeters = 0) {
  if (!Array.isArray(a) || !Array.isArray(b) || !hazard) return false;
  const parsed = hazard._parsedCoords !== undefined ? hazard._parsedCoords : parseHazardCoordinates(hazard);

  if (hazard.geometry_type === 'perimeter' && Array.isArray(parsed) && parsed.length >= 4) {
    if (doesSegmentIntersectPolygon(a, b, parsed)) return true;
    if (bufferMeters > 0) {
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      return (
        distancePointToPolygonEdgeMeters(a, parsed) <= bufferMeters ||
        distancePointToPolygonEdgeMeters(mid, parsed) <= bufferMeters ||
        distancePointToPolygonEdgeMeters(b, parsed) <= bufferMeters
      );
    }
    return false;
  }

  const segDist = haversineMeters(a[1], a[0], b[1], b[0]);
  const numSteps = Math.max(2, Math.ceil(segDist / 20));
  for (let step = 0; step <= numSteps; step++) {
    const t = step / numSteps;
    const sample = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    if (isPointInHazard(sample, hazard, bufferMeters)) {
      return true;
    }
  }
  return false;
}

// Zamboanga City Centroid Coordinates by Barangay
export const BARANGAY_COORDS = {
  'Tetuan': [122.0886, 6.9192],
  'Baliwasan': [122.0571, 6.9150],
  'Tugbungan': [122.0975, 6.9231],
  'San Jose': [122.0673, 6.9118],
  'Santa Maria': [122.0789, 6.9322],
  'Pasonanca': [122.0677, 6.9458],
  'Tumaga': [122.0742, 6.9367],
  'San Roque': [122.0583, 6.9361],
  'Guiwan': [122.0972, 6.9278],
  'Putik': [122.1128, 6.9389],
  'Divisoria': [122.1283, 6.9492],
  'Boalan': [122.1211, 6.9442],
  'Sta. Catalina': [122.0850, 6.9078],
  'Zone I (Poblacion)': [122.0750, 6.9056],
  'Zone II (Poblacion)': [122.0780, 6.9070],
  'Zone III (Poblacion)': [122.0730, 6.9090],
  'Zone IV (Poblacion)': [122.0690, 6.9080],
  'Canelar': [122.0689, 6.9142],
  'Calarian': [122.0306, 6.9242],
  'Ayala': [121.9619, 6.9639],
  'Recodo': [121.9483, 6.9744],
  'Cawit': [121.9286, 6.9856],
  'Labuan': [121.9028, 7.0861],
  'Mercedes': [122.1481, 6.9639],
  'Culianan': [122.1642, 6.9750],
  'Vitali': [122.2858, 7.3736],
  'Curuan': [122.2389, 7.2389],
  'Manicahan': [122.1956, 7.0372],
  'Sangali': [122.2306, 7.0989],
  'Taluksangay': [122.1742, 6.9878],
  'Arena Blanco': [122.1333, 6.9028],
  'Rio Hondo': [122.0833, 6.9000],
  'Mampang': [122.1139, 6.9167],
  'Talon-Talon': [122.1000, 6.8972],
  'Licomo': [122.3358, 7.4484],
  'Manalipa': [122.2744, 6.8917],
  'Tumalutab': [122.3501, 6.9827],
  'Landang Gua': [122.2555, 6.9568],
  'Pasilmanta': [122.2741, 6.9921],
  'Buenavista': [122.2597, 7.2400],
  'Tictapul': [122.3256, 7.4177],
  'Limaong': [122.3350, 7.3909]
};

/**
 * Returns the nearest Zamboanga City barangay name for given lng and lat.
 */
export function getNearestBarangay(lng, lat) {
  const numLng = Number(lng);
  const numLat = Number(lat);
  if (isNaN(numLng) || isNaN(numLat)) return 'Zamboanga City';

  let closest = 'Zamboanga City';
  let minDist = Infinity;
  for (const [name, coords] of Object.entries(BARANGAY_COORDS)) {
    const dLng = coords[0] - numLng;
    const dLat = coords[1] - numLat;
    const distSq = dLng * dLng + dLat * dLat;
    if (distSq < minDist) {
      minDist = distSq;
      closest = name;
    }
  }
  return closest;
}

