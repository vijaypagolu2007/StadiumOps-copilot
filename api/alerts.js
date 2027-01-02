import { buildUnavailableEnvelope, fetchFeedEnvelope } from "./_feedClient.js";
import {
  getQueryParam,
  json,
  normalizeIsoTimestamp,
  requireMethod,
  safeHttpsUrl,
  sanitizeExternalText,
} from "./_shared.js";
import { NWS_DOCS_URL, getVenueById } from "./_venues.js";

const ALERTS_TTL_MS = 2 * 60 * 1000;
const MAX_ALERTS = 25;
const VALID_SEVERITIES = new Set([
  "Extreme",
  "Severe",
  "Moderate",
  "Minor",
  "Unknown",
]);
const VALID_URGENCIES = new Set([
  "Immediate",
  "Expected",
  "Future",
  "Past",
  "Unknown",
]);

function normalizeSeverity(value) {
  return VALID_SEVERITIES.has(value) ? value : "Unknown";
}

function normalizeUrgency(value) {
  return VALID_URGENCIES.has(value) ? value : "Unknown";
}

function transformNwsPayload(venue, payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.features)) {
    return null;
  }

  const alerts = [];
  for (const feature of payload.features.slice(0, MAX_ALERTS)) {
    const props = feature?.properties;
    if (!props || typeof props !== "object") continue;
    const rawId = sanitizeExternalText(String(feature.id || props.id || ""), 200);
    const event = sanitizeExternalText(props.event || "Weather alert", 120);
    const headline = sanitizeExternalText(
      props.headline || `${event} in effect`,
      240,
    );
    const description = sanitizeExternalText(props.description || "", 500);
    const areaDesc = sanitizeExternalText(props.areaDesc || venue.hostArea, 240);
    const sourceUrl = safeHttpsUrl(feature.id || props["@id"], NWS_DOCS_URL);

    alerts.push({
      id: rawId || `nws-${venue.id}-${alerts.length + 1}`,
      event: event || "Weather alert",
      severity: normalizeSeverity(props.severity),
      urgency: normalizeUrgency(props.urgency),
      certainty: sanitizeExternalText(props.certainty || "Unknown", 64) || "Unknown",
      headline: headline || event || "Weather alert",
      description,
      areaDesc,
      effectiveAt: normalizeIsoTimestamp(props.effective),
      expiresAt: normalizeIsoTimestamp(props.expires),
      sourceUrl,
    });
  }

  const sourceTimestamp = normalizeIsoTimestamp(payload.updated);
  return {
    sourceTimestamp,
    quality: "verified",
    data: {
      venueId: venue.id,
      country: venue.country,
      supported: true,
      activeCount: payload.features.length,
      alerts,
    },
    ...(alerts.length === 0
      ? { note: "No active NWS weather alerts at this stadium coordinate." }
      : {}),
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

  if (!venue.supportsNws) {
    res.setHeader("X-Feed-Cache", "unsupported");
    json(
      res,
      200,
      buildUnavailableEnvelope({
        source: "National Weather Service (NWS) Alerts API",
        sourceUrl: NWS_DOCS_URL,
        unit: "alerts",
        ttlMs: ALERTS_TTL_MS,
        note: `NWS active alerts cover the 11 US host venues only; no verified official alerts feed is configured for ${venue.officialName} (${venue.country}).`,
      }),
    );
    return;
  }

  const url = `https://api.weather.gov/alerts/active?point=${venue.latitude.toFixed(4)},${venue.longitude.toFixed(4)}`;
  const userAgent =
    process.env.NWS_USER_AGENT ||
    "StadiumOpsCopilot/2.0 (https://github.com/stadiumops-copilot; ops@stadiumops.example)";

  const { envelope, cacheState } = await fetchFeedEnvelope({
    cacheKey: `alerts:${venue.id}`,
    url,
    publicSourceUrl: NWS_DOCS_URL,
    source: "National Weather Service (NWS) Alerts API",
    unit: "alerts",
    ttlMs: ALERTS_TTL_MS,
    headers: {
      Accept: "application/geo+json",
      "User-Agent": userAgent,
    },
    transform: (payload) => transformNwsPayload(venue, payload),
  });

  res.setHeader("X-Feed-Cache", cacheState);
  json(res, 200, envelope);
}
