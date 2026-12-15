import { isPointInHazard } from './zamboangaGeo.js';
import { isHazardImpassableForMode } from './astarRouter.js';

function getGeometryLabel(hazard) {
  const geom = (hazard?.geometry_type || 'circle').toLowerCase();
  if (geom === 'perimeter') return 'PERIMETER';
  if (geom === 'road_corridor') return 'CORRIDOR';
  return 'ZONE';
}

/**
 * Classifies a resident's current position relative to active hazards:
 * - 'inside_impassable': Physically inside an impassable perimeter/zone/corridor (persistent Red Danger + SOS)
 * - 'inside_caution':    Physically inside a Low/Medium passable caution perimeter/zone (persistent Amber Warning)
 * - 'nearby':            Outside but within 300m buffer of an active hazard (non-persistent advisory)
 * - 'clear':             Not inside or near any active hazard
 */
export function classifyResidentHazardAlert(userLocation, hazards = [], transportationMode = 'pedestrian') {
  if (!Array.isArray(userLocation) || userLocation.length < 2 || !Array.isArray(hazards) || hazards.length === 0) {
    return {
      tier: 'clear',
      hazard: null,
      isPersistent: false,
      geometryLabel: 'ZONE',
      insideHazards: [],
      nearbyHazards: [],
    };
  }

  const activeList = hazards.filter((h) => {
    if (!h) return false;
    const isActive = h.is_active === true || h.is_active === 1 || h.is_active === '1' || h.is_active === undefined;
    if (!isActive) return false;
    return true;
  });

  const insideHazards = [];
  const nearbyHazards = [];

  for (const h of activeList) {
    if (isPointInHazard(userLocation, h, 0)) {
      insideHazards.push(h);
      nearbyHazards.push(h);
    } else if (isPointInHazard(userLocation, h, 300)) {
      nearbyHazards.push(h);
    }
  }

  if (insideHazards.length > 0) {
    const impassableMatch = insideHazards.find((h) => isHazardImpassableForMode(h, transportationMode));
    if (impassableMatch) {
      return {
        tier: 'inside_impassable',
        hazard: impassableMatch,
        isPersistent: true,
        geometryLabel: getGeometryLabel(impassableMatch),
        insideHazards,
        nearbyHazards,
      };
    }

    const cautionMatch = insideHazards[0];
    return {
      tier: 'inside_caution',
      hazard: cautionMatch,
      isPersistent: true,
      geometryLabel: getGeometryLabel(cautionMatch),
      insideHazards,
      nearbyHazards,
    };
  }

  if (nearbyHazards.length > 0) {
    const prioritizedNearby =
      nearbyHazards.find(
        (h) =>
          ['flood', 'landslide', 'typhoon', 'tsunami', 'fire', 'building_fire', 'explosion', 'road_block'].includes(
            (h.hazard_type || '').toLowerCase()
          ) ||
          ['high', 'critical'].includes((h.severity_level || '').toLowerCase())
      ) || nearbyHazards[0];

    return {
      tier: 'nearby',
      hazard: prioritizedNearby,
      isPersistent: false,
      geometryLabel: getGeometryLabel(prioritizedNearby),
      insideHazards: [],
      nearbyHazards,
    };
  }

  return {
    tier: 'clear',
    hazard: null,
    isPersistent: false,
    geometryLabel: 'ZONE',
    insideHazards: [],
    nearbyHazards: [],
  };
}
