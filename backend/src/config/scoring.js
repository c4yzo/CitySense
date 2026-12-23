/**
 * Central configuration for duplicate radius, urban density zones, and severity scoring weights.
 */

const DUPLICATE_RADIUS_METERS = Number(process.env.DUPLICATE_RADIUS_METERS || 50);

const AI_MISMATCH_CONFIDENCE_THRESHOLD = Number(
  process.env.AI_MISMATCH_CONFIDENCE_THRESHOLD || 0.25
);

const URBAN_ZONES = Object.freeze([
  Object.freeze({
    name: 'Thiruvananthapuram City Core',
    district: 'Thiruvananthapuram',
    // [longitude, latitude]
    center: Object.freeze([76.9492, 8.5061]),
    radiusMeters: 12000,
  }),
  Object.freeze({
    name: 'Kochi Metro Core',
    district: 'Ernakulam',
    center: Object.freeze([76.2673, 9.9312]),
    radiusMeters: 15000,
  }),
  Object.freeze({
    name: 'Kozhikode City Core',
    district: 'Kozhikode',
    center: Object.freeze([75.7804, 11.2588]),
    radiusMeters: 12000,
  }),
]);

const SEVERITY_WEIGHTS = Object.freeze({
  baseVolume: 10,
  volumeMultiplier: 12,
  urbanBonus: 15,
  matchedVerificationBonus: 3,
});

const EARTH_RADIUS_METERS = 6371000;

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Compute great-circle Haversine distance in meters between two [lng, lat] points.
 */
function haversineDistanceMeters([lng1, lat1], [lng2, lat2]) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Determine whether [longitude, latitude] lies inside any configured urban zone.
 */
function evaluateUrbanZone(longitude, latitude, zones = URBAN_ZONES) {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    return { isUrbanArea: false, urbanZoneName: null };
  }

  for (const zone of zones) {
    const distance = haversineDistanceMeters([longitude, latitude], zone.center);
    if (distance <= zone.radiusMeters) {
      return { isUrbanArea: true, urbanZoneName: zone.name };
    }
  }

  return { isUrbanArea: false, urbanZoneName: null };
}

module.exports = {
  DUPLICATE_RADIUS_METERS,
  AI_MISMATCH_CONFIDENCE_THRESHOLD,
  URBAN_ZONES,
  SEVERITY_WEIGHTS,
  haversineDistanceMeters,
  evaluateUrbanZone,
};
