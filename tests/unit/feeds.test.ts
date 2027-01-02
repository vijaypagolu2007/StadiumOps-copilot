import { Readable } from "node:stream";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PublicDataClient,
  applyClientFreshness,
  computeFeedHealth,
  toPublicContextSummary,
} from "@/domains/feeds/PublicDataClient";
import type {
  AlertsSnapshot,
  FeedEnvelope,
  TransitSnapshot,
  WeatherSnapshot,
} from "@/shared/dataTypes";

interface FeedClientModule {
  clearFeedCache: () => void;
  getFeedCacheStats: () => { entries: number; inFlight: number; maxEntries: number };
  fetchFeedEnvelope: (options: Record<string, unknown>) => Promise<{
    envelope: FeedEnvelope<unknown>;
    cacheState: string;
  }>;
  buildUnavailableEnvelope: (options: Record<string, unknown>) => FeedEnvelope<unknown>;
}

type ApiHandler = (
  req: Readable & { method: string; url: string; headers: Record<string, string> },
  res: {
    statusCode: number;
    setHeader: (name: string, value: string) => void;
    end: (chunk?: string) => void;
  },
) => Promise<void> | void;

async function loadApiModule<T>(fileName: string): Promise<T> {
  const absolutePath = path.resolve(process.cwd(), "api", fileName);
  return (await import(pathToFileURL(absolutePath).href)) as T;
}

async function invokeGet(fileName: string, query = "") {
  const mod = await loadApiModule<{ default: ApiHandler }>(fileName);
  const req = Readable.from([]) as Readable & {
    method: string;
    url: string;
    headers: Record<string, string>;
  };
  req.method = "GET";
  req.url = `/api/${fileName.replace(/\.js$/, "")}${query}`;
  req.headers = { host: "127.0.0.1:4173" };

  const headers: Record<string, string> = {};
  let raw = "";
  const res = {
    statusCode: 200,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    end(chunk = "") {
      raw += chunk;
    },
  };

  await mod.default(req, res);
  return {
    statusCode: res.statusCode,
    headers,
    body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
  };
}

function sampleOpenMeteoPayload(time = "2026-06-15T18:00") {
  return {
    current: {
      time,
      temperature_2m: 22.4,
      apparent_temperature: 23.1,
      relative_humidity_2m: 58,
      precipitation: 0.2,
      wind_speed_10m: 14.5,
      wind_gusts_10m: 24.0,
      weather_code: 2,
    },
    hourly: {
      time: [time, "2026-06-15T19:00"],
      temperature_2m: [22.4, 21.8],
      precipitation_probability: [20, 35],
      precipitation: [0.2, 0.4],
      wind_speed_10m: [14.5, 16.0],
      weather_code: [2, 61],
    },
  };
}

function sampleNwsPayload() {
  return {
    updated: "2026-06-15T18:00:00Z",
    features: [
      {
        id: "https://api.weather.gov/alerts/urn:oid:test-1",
        properties: {
          event: "Heat Advisory",
          severity: "Moderate",
          urgency: "Expected",
          certainty: "Likely",
          headline: "Heat Advisory issued for Foxborough\u0007\nStay hydrated",
          description: "High heat index values expected.",
          areaDesc: "Norfolk County, MA",
          effective: "2026-06-15T16:00:00Z",
          expires: "2026-06-16T00:00:00Z",
        },
      },
    ],
  };
}

describe("api/_feedClient.js caching, retries, timeout, and stale fallback", () => {
  let feedClient: FeedClientModule;

  beforeEach(async () => {
    feedClient = await loadApiModule<FeedClientModule>("_feedClient.js");
    feedClient.clearFeedCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    feedClient.clearFeedCache();
  });

  it("caches fresh responses and deduplicates concurrent in-flight calls", async () => {
    const fetchMock = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return new Response(JSON.stringify({ value: 42 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const baseOpts = {
      cacheKey: "dedup:test",
      url: "https://api.open-meteo.com/v1/forecast",
      source: "Test Source",
      unit: "units",
      ttlMs: 60_000,
      fetchImpl: fetchMock,
      transform: (payload: { value: number }) => ({
        data: payload,
        sourceTimestamp: "2026-06-15T18:00:00.000Z",
      }),
    };

    const [first, second] = await Promise.all([
      feedClient.fetchFeedEnvelope(baseOpts),
      feedClient.fetchFeedEnvelope(baseOpts),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.envelope.provenance.status).toBe("live");
    expect(second.envelope.provenance.status).toBe("live");

    const cached = await feedClient.fetchFeedEnvelope(baseOpts);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cached.cacheState).toBe("hit");
    expect(feedClient.getFeedCacheStats().entries).toBe(1);
  });

  it("retries bounded times on 429 (honoring Retry-After) and 500", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "0" },
        }),
      )
      .mockResolvedValueOnce(new Response("server error", { status: 500 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );

    const result = await feedClient.fetchFeedEnvelope({
      cacheKey: "retry:test",
      url: "https://api.open-meteo.com/v1/forecast",
      source: "Retry Source",
      unit: "units",
      ttlMs: 30_000,
      maxRetries: 2,
      fetchImpl: fetchMock,
      transform: (payload: { ok: boolean }) => ({
        data: payload,
        sourceTimestamp: "2026-06-15T18:00:00.000Z",
      }),
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.cacheState).toBe("miss");
    expect(result.envelope.provenance.status).toBe("live");
  });

  it("returns stale fallback preserving original sourceTimestamp when refresh fails", async () => {
    let clockMs = Date.parse("2026-06-15T18:00:00.000Z");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ temp: 20 }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response("boom", { status: 503 }));

    const opts = {
      cacheKey: "stale:test",
      url: "https://api.open-meteo.com/v1/forecast",
      source: "Weather Source",
      unit: "°C",
      ttlMs: 1_000,
      maxRetries: 0,
      now: () => clockMs,
      fetchImpl: fetchMock,
      transform: (payload: { temp: number }) => ({
        data: payload,
        sourceTimestamp: "2026-06-15T17:59:00.000Z",
      }),
    };

    const live = await feedClient.fetchFeedEnvelope(opts);
    expect(live.envelope.provenance.status).toBe("live");

    clockMs += 5_000;
    const stale = await feedClient.fetchFeedEnvelope(opts);
    expect(stale.cacheState).toBe("stale");
    expect(stale.envelope.provenance.status).toBe("stale");
    expect(stale.envelope.provenance.quality).toBe("degraded");
    expect(stale.envelope.provenance.sourceTimestamp).toBe(
      "2026-06-15T17:59:00.000Z",
    );
    expect(stale.envelope.data).toEqual({ temp: 20 });
    expect(stale.envelope.error).toBe("upstream_http_503");
  });

  it("rejects timeouts, malformed JSON, and invalid transformed schemas safely", async () => {
    const abortingFetch = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    );

    const timedOut = await feedClient.fetchFeedEnvelope({
      cacheKey: "timeout:test",
      url: "https://api.open-meteo.com/v1/forecast",
      source: "Timeout Source",
      unit: "°C",
      ttlMs: 60_000,
      timeoutMs: 15,
      maxRetries: 0,
      fetchImpl: abortingFetch,
      transform: (p: unknown) => ({ data: p, sourceTimestamp: null }),
    });
    expect(timedOut.cacheState).toBe("error");
    expect(timedOut.envelope.provenance.status).toBe("unavailable");
    expect(timedOut.envelope.error).toBe("upstream_timeout");

    const badJson = await feedClient.fetchFeedEnvelope({
      cacheKey: "badjson:test",
      url: "https://api.open-meteo.com/v1/forecast",
      source: "JSON Source",
      unit: "°C",
      ttlMs: 60_000,
      maxRetries: 0,
      fetchImpl: vi.fn(async () => new Response("{not-json", { status: 200 })),
      transform: (p: unknown) => ({ data: p, sourceTimestamp: null }),
    });
    expect(badJson.envelope.provenance.status).toBe("unavailable");
    expect(badJson.envelope.error).toBe("upstream_malformed_json");

    const badSchema = await feedClient.fetchFeedEnvelope({
      cacheKey: "badschema:test",
      url: "https://api.open-meteo.com/v1/forecast",
      source: "Schema Source",
      unit: "°C",
      ttlMs: 60_000,
      maxRetries: 0,
      fetchImpl: vi.fn(
        async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
      ),
      transform: () => null,
    });
    expect(badSchema.envelope.provenance.status).toBe("unavailable");
    expect(badSchema.envelope.error).toBe("upstream_schema_invalid");
  });
});

describe("Public feed endpoints (/api/weather, /api/alerts, /api/venue)", () => {
  beforeEach(async () => {
    const feedClient = await loadApiModule<FeedClientModule>("_feedClient.js");
    feedClient.clearFeedCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes Open-Meteo payloads and caches /api/weather responses", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify(sampleOpenMeteoPayload()), { status: 200 }),
      );

    const invalid = await invokeGet("weather.js", "?venueId=invalid");
    expect(invalid.statusCode).toBe(400);

    const first = await invokeGet("weather.js", "?venueId=boston");
    expect(first.statusCode).toBe(200);
    expect(first.headers["x-feed-cache"]).toBe("miss");
    const provenance = first.body["provenance"] as Record<string, unknown>;
    const data = first.body["data"] as Record<string, unknown>;
    expect(provenance["status"]).toBe("live");
    expect(data["temperatureC"]).toBe(22.4);
    expect((data["hourly"] as unknown[]).length).toBe(2);

    const second = await invokeGet("weather.js", "?venueId=boston");
    expect(second.headers["x-feed-cache"]).toBe("hit");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("serves NWS alerts for US venues and honest unavailable for CA/MX venues", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify(sampleNwsPayload()), { status: 200 }),
      );

    const boston = await invokeGet("alerts.js", "?venueId=boston");
    expect(boston.statusCode).toBe(200);
    expect(boston.headers["x-feed-cache"]).toBe("miss");
    const bostonData = boston.body["data"] as AlertsSnapshot;
    expect(bostonData.activeCount).toBe(1);
    expect(bostonData.alerts[0]?.headline).not.toContain("\u0007");

    const toronto = await invokeGet("alerts.js", "?venueId=toronto");
    expect(toronto.statusCode).toBe(200);
    expect(toronto.headers["x-feed-cache"]).toBe("unsupported");
    expect(toronto.body["data"]).toBeNull();
    expect((toronto.body["provenance"] as Record<string, unknown>)["status"]).toBe(
      "unavailable",
    );

    const mexico = await invokeGet("alerts.js", "?venueId=mexico-city");
    expect(mexico.statusCode).toBe(200);
    expect((mexico.body["provenance"] as Record<string, unknown>)["status"]).toBe(
      "unavailable",
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("returns verified metadata for single and all 16 venues on /api/venue", async () => {
    const all = await invokeGet("venue.js");
    expect(all.statusCode).toBe(200);
    expect((all.body["venues"] as unknown[]).length).toBe(16);

    const one = await invokeGet("venue.js", "?venueId=boston");
    expect(one.statusCode).toBe(200);
    expect((one.body["venue"] as Record<string, unknown>)["supportsGtfsRt"]).toBe(
      true,
    );

    const bad = await invokeGet("venue.js", "?venueId=does-not-exist");
    expect(bad.statusCode).toBe(400);
  });
});

describe("PublicDataClient resilience, validation, and AbortController cancellation", () => {
  it("rejects HTTP errors, malformed JSON, and invalid Zod v4 payloads", async () => {
    const errorClient = new PublicDataClient({
      fetchImpl: vi.fn(async () => new Response("nope", { status: 502 })),
    });
    const httpErr = await errorClient.fetchWeather("boston");
    expect(httpErr.provenance.status).toBe("unavailable");
    expect(httpErr.error).toBe("http_502");

    const jsonClient = new PublicDataClient({
      fetchImpl: vi.fn(async () => new Response("{bad", { status: 200 })),
    });
    const jsonErr = await jsonClient.fetchAlerts("ny-nj");
    expect(jsonErr.provenance.status).toBe("unavailable");
    expect(jsonErr.error).toBe("malformed_json");

    const schemaClient = new PublicDataClient({
      fetchImpl: vi.fn(
        async () =>
          new Response(JSON.stringify({ data: { wrong: true }, provenance: {} }), {
            status: 200,
          }),
      ),
    });
    const schemaErr = await schemaClient.fetchTransit("boston");
    expect(schemaErr.provenance.status).toBe("unavailable");
    expect(schemaErr.error).toBe("invalid_feed_schema");
  });

  it("cancels superseded requests so slow responses never resolve as latest context", async () => {
    const abortSignals: Record<string, AbortSignal[]> = { boston: [], toronto: [] };
    const fetchMock = vi.fn((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input);
      const venueId = url.includes("boston") ? "boston" : "toronto";
      if (init?.signal) abortSignals[venueId]?.push(init.signal);

      if (venueId === "boston") {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      }

      const nowIso = "2026-06-15T18:00:00.000Z";
      const unavailableBody = {
        data: null,
        provenance: {
          status: "unavailable",
          quality: "unavailable",
          source: "Test",
          sourceUrl: "https://example.com",
          fetchedAt: nowIso,
          sourceTimestamp: null,
          ttlMs: 60_000,
          freshnessMs: null,
          unit: "test",
        },
      };
      return Promise.resolve(
        new Response(JSON.stringify(unavailableBody), { status: 200 }),
      );
    });

    const client = new PublicDataClient({ fetchImpl: fetchMock as typeof fetch });
    const firstPromise = client.fetchVenuePublicContext("boston");
    const secondPromise = client.fetchVenuePublicContext("toronto");

    const [firstResult, secondResult] = await Promise.all([
      firstPromise,
      secondPromise,
    ]);

    expect(firstResult).toBeNull();
    expect(abortSignals["boston"]?.every((s) => s.aborted)).toBe(true);
    expect(secondResult?.venueId).toBe("toronto");
  });

  it("downgrades expired live envelopes to stale and computes health/context summaries", () => {
    const weather: FeedEnvelope<WeatherSnapshot> = {
      data: {
        venueId: "boston",
        latitude: 42.0909,
        longitude: -71.2643,
        timezone: "America/New_York",
        observedAt: "2026-06-15T17:00:00.000Z",
        temperatureC: 21,
        apparentTemperatureC: 21,
        relativeHumidityPercent: 50,
        precipitationMm: 0,
        windSpeedKmh: 12,
        windGustsKmh: 20,
        weatherCode: 1,
        weatherLabel: "Mainly clear",
        units: {
          temperature: "°C",
          humidity: "%",
          precipitation: "mm",
          windSpeed: "km/h",
          precipitationProbability: "%",
        },
        hourly: [],
      },
      provenance: {
        status: "live",
        quality: "verified",
        source: "Open-Meteo",
        sourceUrl: "https://open-meteo.com",
        fetchedAt: "2026-06-15T17:00:00.000Z",
        sourceTimestamp: "2026-06-15T17:00:00.000Z",
        ttlMs: 300_000,
        freshnessMs: 0,
        unit: "°C",
      },
    };
    const alerts: FeedEnvelope<AlertsSnapshot> = {
      data: null,
      provenance: {
        status: "unavailable",
        quality: "unavailable",
        source: "NWS",
        sourceUrl: "https://www.weather.gov",
        fetchedAt: "2026-06-15T17:00:00.000Z",
        sourceTimestamp: null,
        ttlMs: 120_000,
        freshnessMs: null,
        unit: "alerts",
      },
    };
    const transit: FeedEnvelope<TransitSnapshot> = {
      data: null,
      provenance: {
        status: "unavailable",
        quality: "unavailable",
        source: "GTFS-RT",
        sourceUrl: "https://www.mbta.com",
        fetchedAt: "2026-06-15T17:00:00.000Z",
        sourceTimestamp: null,
        ttlMs: 60_000,
        freshnessMs: null,
        unit: "vehicles & alerts",
      },
    };

    const expired = applyClientFreshness(
      weather,
      Date.parse("2026-06-15T17:10:00.000Z"),
    );
    expect(expired.provenance.status).toBe("stale");
    expect(expired.provenance.quality).toBe("degraded");

    const health = computeFeedHealth(expired, alerts, transit);
    expect(health).toEqual({
      liveCount: 0,
      staleCount: 1,
      unavailableCount: 2,
      degraded: true,
    });

    const summary = toPublicContextSummary({
      venueId: "boston",
      weather,
      alerts,
      transit,
      fetchedAt: "2026-06-15T17:00:00.000Z",
    });
    expect(summary?.weather?.temperatureC).toBe(21);
    expect(summary?.alerts?.status).toBe("unavailable");
  });
});
