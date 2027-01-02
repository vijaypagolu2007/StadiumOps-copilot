import {
  json,
  readJson,
  requireMethod,
  requireSameOrigin,
  traceId,
} from "./_shared.js";

function isValidDensity(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

export default async function handler(req, res) {
  if (!requireMethod(req, res, "POST")) return;
  if (!requireSameOrigin(req, res)) return;
  const body = await readJson(req, res);
  if (!body) return;
  const zones =
    body.zones && typeof body.zones === "object" && !Array.isArray(body.zones)
      ? body.zones
      : {};
  const alerts = Object.entries(zones)
    .filter(([, value]) => !isValidDensity(value) || value >= 90)
    .map(([zone, value]) => ({
      id: isValidDensity(value) ? `density-${zone}` : `fallback-${zone}`,
      zone,
      priority: isValidDensity(value) && value >= 90 ? "critical" : "high",
    }));

  json(res, 200, {
    traceId: traceId(req),
    accepted: true,
    quality: alerts.some((alert) => alert.id.startsWith("fallback"))
      ? "degraded"
      : "clean",
    alerts,
  });
}
