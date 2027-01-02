const CONTROL_CHARS_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const HTML_TAG_REGEX = /<[^>]*>/g;
const SCRIPT_TAG_REGEX = /<\s*\/?\s*script[^>]*>/gi;
const JAVASCRIPT_PROTOCOL_REGEX = /javascript\s*:/gi;
const MULTI_WHITESPACE_REGEX = /\s+/g;

export function json(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

export function requireMethod(req, res, method) {
  if (req.method !== method) {
    json(res, 405, { error: "method_not_allowed", expected: method });
    return false;
  }
  return true;
}

export async function readJson(req, res, maxBytes = 16_384) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBytes) {
        json(res, 413, { error: "payload_too_large" });
        return undefined;
      }
      chunks.push(chunk);
    }
    if (chunks.length === 0) return {};
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
      json(res, 400, { error: "json_object_required" });
      return undefined;
    }
    return parsed;
  } catch {
    json(res, 400, { error: "invalid_json" });
    return undefined;
  }
}

export function requireSameOrigin(req, res) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const requestHost = String(
      req.headers["x-forwarded-host"] || req.headers.host || "",
    ).split(",")[0];
    if (originHost === requestHost) return true;
  } catch {
    // Fall through to the rejection below.
  }
  json(res, 403, { error: "cross_origin_request_blocked" });
  return false;
}

export function requireEnv(keys) {
  const missing = keys.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    return { ok: false, missing };
  }
  return { ok: true, missing: [] };
}

export function traceId(req) {
  return req.headers["x-vercel-id"] || `local-${Date.now()}`;
}

export function getQueryParam(req, name) {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    return url.searchParams.get(name);
  } catch {
    return null;
  }
}

export function sanitizeExternalText(value, maxLength = 400) {
  if (typeof value !== "string") return "";
  const cleaned = value
    .replace(CONTROL_CHARS_REGEX, " ")
    .replace(SCRIPT_TAG_REGEX, " ")
    .replace(HTML_TAG_REGEX, " ")
    .replace(JAVASCRIPT_PROTOCOL_REGEX, "")
    .replace(MULTI_WHITESPACE_REGEX, " ")
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

export function safeHttpsUrl(value, fallbackUrl) {
  if (typeof value !== "string" || value.trim().length === 0) {
    return fallbackUrl;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return fallbackUrl;
    parsed.username = "";
    parsed.password = "";
    return parsed.toString();
  } catch {
    return fallbackUrl;
  }
}

export function normalizeIsoTimestamp(value) {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const trimmed = value.trim();
  // Open-Meteo returns YYYY-MM-DDTHH:MM in GMT when timezone=GMT.
  const candidate =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)
      ? `${trimmed}Z`
      : trimmed;
  const parsedMs = Date.parse(candidate);
  if (!Number.isFinite(parsedMs)) return null;
  return new Date(parsedMs).toISOString();
}
