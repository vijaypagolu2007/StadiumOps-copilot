import { buildUnavailableEnvelope, fetchFeedEnvelope } from "./_feedClient.js";
import { decodeGtfsRtFeedMessage } from "./_gtfsRt.js";
import { getQueryParam, json, requireMethod } from "./_shared.js";
import { MBTA_GTFS_RT_DOCS_URL, getVenueById } from "./_venues.js";

const TRANSIT_TTL_MS = 60 * 1000;
const MBTA_ALERTS_URL = "https://cdn.mbta.com/realtime/Alerts.pb";
const MBTA_VEHICLES_URL = "https://cdn.mbta.com/realtime/VehiclePositions.pb";
const MAX_SAMPLE_ALERTS = 12;

const BOSTON_RELEVANT_ROUTES = new Set([
  "CR-Franklin",
  "CR-Foxboro",
  "CR-Providence",
  "CR-Needham",
  "Red",
  "Orange",
  "Blue",
  "Green-B",
  "Green-C",
  "Green-D",
  "Green-E",
]);

const ROUTE_LABELS = {
  "CR-Franklin": "Franklin / Foxboro Line",
  "CR-Foxboro": "Foxboro Event Rail",
  "CR-Providence": "Providence / Stoughton Line",
  "CR-Needham": "Needham Line",
  Red: "Red Line",
  Orange: "Orange Line",
  Blue: "Blue Line",
  "Green-B": "Green Line B",
  "Green-C": "Green Line C",
  "Green-D": "Green Line D",
  "Green-E": "Green Line E",
};

const FOXBORO_KEYWORDS = /\b(foxboro|foxborough|franklin|gillette|event train|commuter rail)\b/i;

function isRelevantRoute(routeId) {
  return BOSTON_RELEVANT_ROUTES.has(routeId);
}

function isRelevantAlert(alert) {
  if (alert.routes.some((route) => isRelevantRoute(route))) return true;
  return (
    FOXBORO_KEYWORDS.test(alert.header) ||
    FOXBORO_KEYWORDS.test(alert.description)
  );
}

function latestTimestamp(firstIso, secondIso) {
  const firstMs = firstIso ? Date.parse(firstIso) : 0;
  const secondMs = secondIso ? Date.parse(secondIso) : 0;
  const maxMs = Math.max(
    Number.isFinite(firstMs) ? firstMs : 0,
    Number.isFinite(secondMs) ? secondMs : 0,
  );
  return maxMs > 0 ? new Date(maxMs).toISOString() : null;
}

function buildMbtaHeaders() {
  const headers = { Accept: "application/x-protobuf" };
  if (process.env.MBTA_API_KEY) {
    headers["x-api-key"] = process.env.MBTA_API_KEY;
  }
  return headers;
}

async function fetchMbtaProtobufBundle() {
  const headers = buildMbtaHeaders();
  const [alertsRes, vehiclesRes] = await Promise.all([
    fetch(MBTA_ALERTS_URL, { headers, signal: AbortSignal.timeout(6_000) }),
    fetch(MBTA_VEHICLES_URL, { headers, signal: AbortSignal.timeout(6_000) }),
  ]);
  if (!alertsRes.ok) {
    const error = new Error(`mbta_alerts_http_${alertsRes.status}`);
    error.publicCode = `upstream_http_${alertsRes.status}`;
    throw error;
  }
  if (!vehiclesRes.ok) {
    const error = new Error(`mbta_vehicles_http_${vehiclesRes.status}`);
    error.publicCode = `upstream_http_${vehiclesRes.status}`;
    throw error;
  }
  const [alertsBuf, vehiclesBuf] = await Promise.all([
    alertsRes.arrayBuffer(),
    vehiclesRes.arrayBuffer(),
  ]);
  return { alertsBuf, vehiclesBuf };
}

function transformMbtaFeeds(alertsFeed, vehiclesFeed) {
  const vehicleCounts = new Map();
  let activeVehicleCount = 0;
  let relevantVehicleCount = 0;

  for (const entity of vehiclesFeed.entities) {
    if (!entity.vehicle) continue;
    activeVehicleCount += 1;
    const routeId = entity.vehicle.routeId || "unknown";
    vehicleCounts.set(routeId, (vehicleCounts.get(routeId) || 0) + 1);
    if (isRelevantRoute(routeId)) relevantVehicleCount += 1;
  }

  const alertCounts = new Map();
  const parsedAlerts = [];
  let activeAlertCount = 0;
  let relevantAlertCount = 0;

  for (const entity of alertsFeed.entities) {
    if (!entity.alert) continue;
    activeAlertCount += 1;
    const relevant = isRelevantAlert(entity.alert);
    if (relevant) relevantAlertCount += 1;
    for (const routeId of entity.alert.routes) {
      alertCounts.set(routeId, (alertCounts.get(routeId) || 0) + 1);
    }
    parsedAlerts.push({
      id: entity.id || `mbta-alert-${activeAlertCount}`,
      effect: entity.alert.effect,
      cause: entity.alert.cause,
      severity: entity.alert.severity,
      header: entity.alert.header || "MBTA service alert",
      description: entity.alert.description,
      routes: entity.alert.routes,
      activeFrom: entity.alert.activeFrom,
      activeUntil: entity.alert.activeUntil,
      _relevant: relevant,
    });
  }

  parsedAlerts.sort((left, right) => Number(right._relevant) - Number(left._relevant));
  const sampleAlerts = parsedAlerts.slice(0, MAX_SAMPLE_ALERTS).map((item) => {
    const { _relevant, ...publicAlert } = item;
    void _relevant;
    return publicAlert;
  });

  const summaryRouteIds = [
    "CR-Franklin",
    "CR-Foxboro",
    "CR-Providence",
    "Red",
    "Orange",
    "Green-D",
    "Blue",
  ];
  const railSummary = summaryRouteIds.map((routeId) => ({
    routeId,
    label: ROUTE_LABELS[routeId] || routeId,
    activeVehicles: vehicleCounts.get(routeId) || 0,
    activeAlerts: alertCounts.get(routeId) || 0,
    relevantToVenue: true,
  }));

  const feedTimestamp = latestTimestamp(
    alertsFeed.header.timestamp,
    vehiclesFeed.header.timestamp,
  );

  return {
    sourceTimestamp: feedTimestamp,
    quality: "verified",
    data: {
      venueId: "boston",
      provider: "MBTA GTFS-RT",
      supported: true,
      feedTimestamp,
      activeVehicleCount,
      relevantVehicleCount,
      activeAlertCount,
      relevantAlertCount,
      railSummary,
      alerts: sampleAlerts,
      note: "Decoded live from MBTA GTFS-RT Alerts.pb and VehiclePositions.pb feeds; Franklin/Foxboro & rapid-transit connectors highlighted.",
    },
  };
}

export default async function handler(req, res) {
  if (!requireMethod(req, res, "GET")) return;
  const venueId = getQueryParam(req, "venueId");
  const venue = getVenueById(venueId);
  if (!venue) {
    json(res, 400, { error: "invalid_venue_id" });
    return;
  }

  if (!venue.supportsGtfsRt) {
    res.setHeader("X-Feed-Cache", "unsupported");
    json(
      res,
      200,
      buildUnavailableEnvelope({
        source: "GTFS-RT Transit Feed",
        sourceUrl: MBTA_GTFS_RT_DOCS_URL,
        unit: "vehicles & alerts",
        ttlMs: TRANSIT_TTL_MS,
        note: `No verified keyless GTFS-RT feed is integrated for ${venue.officialName} (${venue.transitHub}).`,
      }),
    );
    return;
  }

  const { envelope, cacheState } = await fetchFeedEnvelope({
    cacheKey: `transit:${venue.id}`,
    url: MBTA_ALERTS_URL,
    publicSourceUrl: MBTA_GTFS_RT_DOCS_URL,
    source: "MBTA GTFS-RT (Alerts + VehiclePositions)",
    unit: "vehicles & alerts",
    ttlMs: TRANSIT_TTL_MS,
    maxRetries: 0,
    fetchImpl: async () => {
      const bundle = await fetchMbtaProtobufBundle();
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => bundle,
      };
    },
    transform: (bundle) => {
      const alertsFeed = decodeGtfsRtFeedMessage(bundle.alertsBuf);
      const vehiclesFeed = decodeGtfsRtFeedMessage(bundle.vehiclesBuf);
      return transformMbtaFeeds(alertsFeed, vehiclesFeed);
    },
  });

  res.setHeader("X-Feed-Cache", cacheState);
  json(res, 200, envelope);
}
