/* global describe, test, expect */
import {
  createCirclePolygon,
  tilePixelToLngLat,
  getHaversineDistance,
  getZamboangaIsolationMaskGeoJSON,
  getZamboangaBoundaryLineGeoJSON,
  ZAMBOANGA_MAX_BOUNDS,
  ZAMBOANGA_MIN_ZOOM,
  parseHazardCoordinates,
  isPointInPolygon,
  doSegmentsIntersect,
  doesSegmentIntersectPolygon,
  buildRoadSnappedPerimeter,
  clipRoadsToPerimeterPolygons,
  doesLineTouchBounds,
} from './mapHelper';

describe('createCirclePolygon', () => {
  test('returns a valid GeoJSON Polygon Feature', () => {
    const center = [122.06, 6.91];
    const radius = 100;
    const polygon = createCirclePolygon(center, radius, 32);

    expect(polygon.type).toBe('Feature');
    expect(polygon.geometry.type).toBe('Polygon');
    expect(polygon.geometry.coordinates).toBeInstanceOf(Array);
    
    const coords = polygon.geometry.coordinates[0];
    // 32 points + 1 closing point = 33 points
    expect(coords).toHaveLength(33);
    // Start and end points must be identical
    expect(coords[0]).toEqual(coords[32]);
  });
});

describe('tilePixelToLngLat', () => {
  test('correctly converts tile and pixel offset to coordinates at zoom level 15', () => {
    const result = tilePixelToLngLat(27493, 14828, 128, 128, 15);
    expect(result.lng).toBeCloseTo(122.05, 2);
    expect(result.lat).toBeCloseTo(16.84, 2);
  });
});

describe('getHaversineDistance', () => {
  test('calculates correct distance between two points', () => {
    const p1 = { lat: 6.91, lng: 122.06 };
    const p2 = { lat: 6.91, lng: 122.07 };
    
    const dist = getHaversineDistance(p1, p2);
    expect(dist).toBeGreaterThan(1000); // approx ~1.1km
    expect(dist).toBeLessThan(1200);
  });

  test('returns 0 distance for the same coordinate', () => {
    const p = { lat: 6.91, lng: 122.06 };
    expect(getHaversineDistance(p, p)).toBe(0);
  });
});

describe('Zamboanga City Map Isolation Constraints & GeoJSON Helpers', () => {
  test('exports valid geographical bounds enclosing Zamboanga City', () => {
    const [[minLng, minLat], [maxLng, maxLat]] = ZAMBOANGA_MAX_BOUNDS;
    expect(minLng).toBeLessThan(121.90);
    expect(maxLng).toBeGreaterThan(122.40);
    expect(minLat).toBeLessThan(6.85);
    expect(maxLat).toBeGreaterThan(7.40);
    expect(ZAMBOANGA_MIN_ZOOM).toBeGreaterThanOrEqual(10);
  });

  test('creates inverted polygon mask covering external world with Zamboanga hole', () => {
    const mask = getZamboangaIsolationMaskGeoJSON();
    expect(mask.type).toBe('FeatureCollection');
    expect(mask.features).toHaveLength(1);
    
    const geom = mask.features[0].geometry;
    expect(geom.type).toBe('Polygon');
    // Outer ring + inner hole ring
    expect(geom.coordinates).toHaveLength(2);
    // Outer world ring
    expect(geom.coordinates[0]).toEqual([
      [-180, -90],
      [180, -90],
      [180, 90],
      [-180, 90],
      [-180, -90],
    ]);
    // Inner ring is closed perimeter
    const innerRing = geom.coordinates[1];
    expect(innerRing.length).toBeGreaterThan(20);
    expect(innerRing[0]).toEqual(innerRing[innerRing.length - 1]);
  });

  test('creates boundary LineString for administrative glowing perimeter', () => {
    const line = getZamboangaBoundaryLineGeoJSON();
    expect(line.type).toBe('FeatureCollection');
    expect(line.features[0].geometry.type).toBe('LineString');
    const coords = line.features[0].geometry.coordinates;
    expect(coords.length).toBeGreaterThan(20);
    expect(coords[0]).toEqual(coords[coords.length - 1]);
  });
});

describe('Area Perimeter Geometry & Road-Snapped Hull Helpers', () => {
  test('parseHazardCoordinates parses JSON string and auto-closes open perimeter ring', () => {
    const openRing = [
      [122.075, 6.920],
      [122.080, 6.920],
      [122.078, 6.924],
    ];
    const parsed = parseHazardCoordinates({
      geometry_type: 'perimeter',
      corridor_coordinates: JSON.stringify(openRing),
    });

    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toEqual(parsed[3]);
    expect(parseHazardCoordinates({ geometry_type: 'perimeter', corridor_coordinates: 'not-json' })).toBeNull();
    // Degenerate duplicate-vertex input [A, A, B] must return null
    expect(
      parseHazardCoordinates({
        geometry_type: 'perimeter',
        corridor_coordinates: [[122.075, 6.920], [122.075, 6.920], [122.080, 6.920]],
      })
    ).toBeNull();
  });

  test('isPointInPolygon and doesSegmentIntersectPolygon detect interior and piercing segments', () => {
    const square = [
      [122.070, 6.920],
      [122.074, 6.920],
      [122.074, 6.924],
      [122.070, 6.924],
      [122.070, 6.920],
    ];

    expect(isPointInPolygon([122.072, 6.922], square)).toBe(true);
    expect(isPointInPolygon([122.080, 6.930], square)).toBe(false);

    // Long segment with BOTH endpoints outside the square, cutting straight through the middle
    expect(doesSegmentIntersectPolygon([122.065, 6.922], [122.080, 6.922], square)).toBe(true);
    // Completely disjoint segment
    expect(doesSegmentIntersectPolygon([122.065, 6.930], [122.080, 6.930], square)).toBe(false);
    // Basic segment intersection sanity
    expect(doSegmentsIntersect([0, 0], [2, 2], [0, 2], [2, 0])).toBe(true);
    expect(doSegmentsIntersect([0, 0], [1, 0], [0, 1], [1, 1])).toBe(false);
  });

  test('buildRoadSnappedPerimeter encloses neighborhood road grid with expanded convex hull', () => {
    const anchor = [122.0790, 6.9214];
    const roadGrid = [
      // East-West street passing near anchor
      [[122.0778, 6.9214], [122.0790, 6.9214], [122.0802, 6.9214]],
      // North-South street intersecting anchor
      [[122.0790, 6.9202], [122.0790, 6.9214], [122.0790, 6.9226]],
      // Parallel side street inside 200m reach
      [[122.0782, 6.9221], [122.0798, 6.9221]],
    ];

    const result = buildRoadSnappedPerimeter(anchor, 220, roadGrid);

    expect(result.usedFallback).toBe(false);
    expect(result.reachMeters).toBe(220);
    expect(result.feature.geometry.type).toBe('Polygon');
    expect(result.polygonRing.length).toBeGreaterThanOrEqual(4);
    expect(result.polygonRing[0]).toEqual(result.polygonRing[result.polygonRing.length - 1]);
    expect(result.affectedRoadCount).toBeGreaterThanOrEqual(2);
    expect(result.affectedRoadSegments.length).toBeGreaterThanOrEqual(2);

    // Every enclosed road vertex must sit cleanly inside the expanded hull
    for (const seg of result.affectedRoadSegments) {
      for (const pt of seg) {
        expect(isPointInPolygon(pt, result.polygonRing)).toBe(true);
      }
    }
  });

  test('buildRoadSnappedPerimeter clips a long straight highway whose endpoints lie outside reach', () => {
    const anchor = [122.0790, 6.9214];
    // Highway stretching ~2km East-West, passing ~20m north of anchor
    const longHighway = [
      [[122.0700, 6.9216], [122.0880, 6.9216]],
    ];

    const result = buildRoadSnappedPerimeter(anchor, 200, longHighway);

    expect(result.affectedRoadCount).toBeGreaterThanOrEqual(1);
    expect(result.affectedRoadSegments.length).toBeGreaterThanOrEqual(1);
    expect(result.polygonRing[0]).toEqual(result.polygonRing[result.polygonRing.length - 1]);
  });

  test('buildRoadSnappedPerimeter falls back cleanly to 16-vertex polygon in sparse/empty areas', () => {
    const anchor = [122.0790, 6.9214];
    const result = buildRoadSnappedPerimeter(anchor, 25, []); // below 50m min -> clamped to 50m

    expect(result.usedFallback).toBe(true);
    expect(result.reachMeters).toBe(50);
    expect(result.affectedRoadCount).toBe(0);
    expect(result.polygonRing).toHaveLength(17); // 16 vertices + closing vertex
    expect(result.polygonRing[0]).toEqual(result.polygonRing[16]);
  });

  test('clipRoadsToPerimeterPolygons returns only road segments intersecting active perimeter hazards', () => {
    const square = [
      [122.070, 6.920],
      [122.074, 6.920],
      [122.074, 6.924],
      [122.070, 6.924],
      [122.070, 6.920],
    ];
    const perimeterHazards = [
      {
        id: 42,
        geometry_type: 'perimeter',
        hazard_type: 'flood',
        severity_level: 'high',
        is_active: true,
        corridor_coordinates: square,
      },
    ];
    const roads = [
      // Cuts right through the perimeter
      [[122.068, 6.922], [122.076, 6.922]],
      // Far away outside
      [[122.090, 6.940], [122.095, 6.940]],
    ];

    const fc = clipRoadsToPerimeterPolygons(roads, perimeterHazards);

    expect(fc.type).toBe('FeatureCollection');
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0].geometry.type).toBe('LineString');
    expect(fc.features[0].properties.hazard_id).toBe(42);
    expect(fc.features[0].properties.hazard_type).toBe('flood');
    expect(fc.features[0].properties.severity_level).toBe('high');

    // Every emitted highlight vertex must be clipped to the polygon boundary (not stretching outside to 122.068/122.076)
    for (const [lng, lat] of fc.features[0].geometry.coordinates) {
      expect(lng).toBeGreaterThanOrEqual(122.070 - 1e-6);
      expect(lng).toBeLessThanOrEqual(122.074 + 1e-6);
      expect(lat).toBeGreaterThanOrEqual(6.920 - 1e-6);
      expect(lat).toBeLessThanOrEqual(6.924 + 1e-6);
    }

    // Duplicate road lines from composite + rendered layers must be deduplicated
    const dupFc = clipRoadsToPerimeterPolygons([roads[0], roads[0]], perimeterHazards);
    expect(dupFc.features).toHaveLength(1);
  });

  test('doesLineTouchBounds catches long straight arterial piercing bbox with endpoints outside', () => {
    // Long highway from 122.050 to 122.100 at lat 6.922, passing straight through bbox [122.070..122.074, 6.920..6.924]
    expect(doesLineTouchBounds([[122.050, 6.922], [122.100, 6.922]], 122.070, 122.074, 6.920, 6.924)).toBe(true);
    expect(doesLineTouchBounds([[122.050, 6.935], [122.100, 6.935]], 122.070, 122.074, 6.920, 6.924)).toBe(false);
  });
});
