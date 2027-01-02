import { safeHttpsUrl, sanitizeExternalText } from "./_shared.js";

export const DEFAULT_TIMEOUT_MS = 6_000;
export const DEFAULT_MAX_RETRIES = 2;
export const MAX_RETRY_AFTER_MS = 2_000;
export const BASE_RETRY_DELAY_MS = 200;
export const MAX_CACHE_ENTRIES = 64;
const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

const feedCache = new Map();
const inFlightRequests = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerValue, fallbackMs) {
  if (typeof headerValue !== "string" || headerValue.trim().length === 0) {
    return Math.min(fallbackMs, MAX_RETRY_AFTER_MS);
  }
  const numericSeconds = Number(headerValue.trim());
  if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
    return Math.min(Math.round(numericSeconds * 1000), MAX_RETRY_AFTER_MS);
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    return Math.min(Math.max(0, dateMs - Date.now()), MAX_RETRY_AFTER_MS);
  }
  return Math.min(fallbackMs, MAX_RETRY_AFTER_MS);
}

function computeFreshnessMs(nowMs, sourceTimestamp, fetchedAt) {
  const referenceIso = sourceTimestamp || fetchedAt;
  const referenceMs = Date.parse(referenceIso);
  if (!Number.isFinite(referenceMs)) return null;
  return Math.max(0, nowMs - referenceMs);
}

function setBoundedCacheEntry(key, entry, maxEntries = MAX_CACHE_ENTRIES) {
  if (feedCache.has(key)) {
    feedCache.delete(key);
  }
  feedCache.set(key, entry);
  while (feedCache.size > maxEntries) {
    const oldestKey = feedCache.keys().next().value;
    if (oldestKey === undefined) break;
    feedCache.delete(oldestKey);
  }
}

function summarizeError(error) {
  if (!error) return "upstream_request_failed";
  if (error.name === "AbortError") return "upstream_timeout";
  if (typeof error.publicCode === "string" && error.publicCode.length > 0) {
    return error.publicCode;
  }
  if (error instanceof SyntaxError) return "upstream_malformed_json";
  return sanitizeExternalText(error.message || "upstream_request_failed", 160);
}

function createPublicError(code, status = 502) {
  const error = new Error(code);
  error.publicCode = code;
  error.status = status;
  return error;
}

export function clearFeedCache() {
  feedCache.clear();
  inFlightRequests.clear();
}

export function getFeedCacheStats() {
  return {
    entries: feedCache.size,
    inFlight: inFlightRequests.size,
    maxEntries: MAX_CACHE_ENTRIES,
  };
}

export function buildUnavailableEnvelope({
  source,
  sourceUrl,
  unit,
  ttlMs,
  note,
  error,
  data = null,
}) {
  const fetchedAt = new Date().toISOString();
  const safeUrl = safeHttpsUrl(sourceUrl, "https://example.invalid");
  const envelope = {
    data,
    provenance: {
      status: "unavailable",
      quality: "unavailable",
      source: sanitizeExternalText(source, 120) || "Public data feed",
      sourceUrl: safeUrl,
      fetchedAt,
      sourceTimestamp: null,
      ttlMs,
      freshnessMs: null,
      unit: sanitizeExternalText(unit, 48) || "status",
      ...(note ? { note: sanitizeExternalText(note, 300) } : {}),
    },
  };
  if (error) {
    envelope.error = sanitizeExternalText(error, 160);
  }
  return envelope;
}

function buildStaleEnvelope(cachedEntry, nowMs, errorCode) {
  const original = cachedEntry.envelope;
  const freshnessMs = computeFreshnessMs(
    nowMs,
    original.provenance.sourceTimestamp,
    original.provenance.fetchedAt,
  );
  return {
    data: original.data,
    provenance: {
      ...original.provenance,
      status: "stale",
      quality: "degraded",
      freshnessMs,
      note: sanitizeExternalText(
        `Serving last cached snapshot because live refresh failed (${errorCode}).`,
        300,
      ),
    },
    error: errorCode,
  };
}

async function fetchWithRetry({
  url,
  headers,
  timeoutMs,
  maxRetries,
  fetchImpl,
  parseResponse,
}) {
  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers,
        signal: controller.signal,
      });

      if (!response.ok) {
        if (RETRYABLE_STATUS_CODES.has(response.status) && attempt < maxRetries) {
          const retryDelay = parseRetryAfterMs(
            response.headers?.get?.("retry-after"),
            BASE_RETRY_DELAY_MS * 2 ** attempt,
          );
          clearTimeout(timer);
          await sleep(retryDelay);
          continue;
        }
        throw createPublicError(`upstream_http_${response.status}`, response.status);
      }

      return await parseResponse(response);
    } catch (error) {
      lastError = error;
      if (error?.name === "AbortError") {
        // Respect the strict per-request timeout; do not amplify timeouts.
        throw createPublicError("upstream_timeout", 504);
      }
      if (error?.publicCode) {
        throw error;
      }
      if (attempt < maxRetries) {
        await sleep(Math.min(BASE_RETRY_DELAY_MS * 2 ** attempt, MAX_RETRY_AFTER_MS));
        continue;
      }
      throw createPublicError(summarizeError(error), 502);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError || createPublicError("upstream_request_failed", 502);
}

/**
 * Fetches a public feed with bounded TTL caching, request deduplication,
 * strict AbortController timeout, bounded retries on 429/5xx, and
 * stale-while-error fallback preserving original sourceTimestamp.
 */
export async function fetchFeedEnvelope({
  cacheKey,
  url,
  publicSourceUrl,
  source,
  unit,
  ttlMs,
  headers = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxRetries = DEFAULT_MAX_RETRIES,
  fetchImpl = globalThis.fetch,
  parseResponse = (response) => response.json(),
  transform,
  note,
  now = () => Date.now(),
}) {
  const nowMs = now();
  const safeUrl = safeHttpsUrl(publicSourceUrl || url, "https://example.invalid");
  const cachedEntry = feedCache.get(cacheKey);

  if (cachedEntry && nowMs < cachedEntry.expiresAtMs) {
    const freshAge = computeFreshnessMs(
      nowMs,
      cachedEntry.envelope.provenance.sourceTimestamp,
      cachedEntry.envelope.provenance.fetchedAt,
    );
    return {
      envelope: {
        ...cachedEntry.envelope,
        provenance: {
          ...cachedEntry.envelope.provenance,
          freshnessMs: freshAge,
        },
      },
      cacheState: "hit",
    };
  }

  if (inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  const requestPromise = (async () => {
    try {
      const rawPayload = await fetchWithRetry({
        url,
        headers,
        timeoutMs,
        maxRetries,
        fetchImpl,
        parseResponse,
      });

      const transformed = transform(rawPayload);
      if (!transformed || transformed.data === null || transformed.data === undefined) {
        throw createPublicError("upstream_schema_invalid", 502);
      }

      const fetchedMs = now();
      const fetchedAt = new Date(fetchedMs).toISOString();
      const sourceTimestamp = transformed.sourceTimestamp || null;
      const envelope = {
        data: transformed.data,
        provenance: {
          status: "live",
          quality: transformed.quality || "verified",
          source: sanitizeExternalText(source, 120),
          sourceUrl: safeUrl,
          fetchedAt,
          sourceTimestamp,
          ttlMs,
          freshnessMs: computeFreshnessMs(fetchedMs, sourceTimestamp, fetchedAt),
          unit: sanitizeExternalText(unit, 48),
          ...(transformed.note || note
            ? { note: sanitizeExternalText(transformed.note || note, 300) }
            : {}),
        },
      };

      setBoundedCacheEntry(cacheKey, {
        envelope,
        expiresAtMs: fetchedMs + ttlMs,
      });

      return { envelope, cacheState: "miss" };
    } catch (error) {
      const errorCode = summarizeError(error);
      if (cachedEntry) {
        return {
          envelope: buildStaleEnvelope(cachedEntry, now(), errorCode),
          cacheState: "stale",
        };
      }
      return {
        envelope: buildUnavailableEnvelope({
          source,
          sourceUrl: safeUrl,
          unit,
          ttlMs,
          note: "Live feed is temporarily unavailable and no cached snapshot exists.",
          error: errorCode,
        }),
        cacheState: "error",
      };
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, requestPromise);
  return requestPromise;
}
