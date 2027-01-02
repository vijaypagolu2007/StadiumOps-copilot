import type {
  AlertsSnapshot,
  FeedEnvelope,
  FeedHealthSummary,
  PublicContextSummaryInput,
  TransitSnapshot,
  VenueMetadata,
  VenuePublicContext,
  WeatherSnapshot,
} from "@/shared/dataTypes";
import {
  AlertsFeedEnvelopeSchema,
  TransitFeedEnvelopeSchema,
  VenueResponseSchema,
  VenuesResponseSchema,
  WeatherFeedEnvelopeSchema,
} from "@/shared/schemas";
import type { VenueId } from "@/shared/types";
import { getVenueMetadata } from "@/shared/venueMetadata";

const DEFAULT_REQUEST_TIMEOUT_MS = 8_000;
const WEATHER_DEFAULT_TTL_MS = 5 * 60 * 1000;
const ALERTS_DEFAULT_TTL_MS = 2 * 60 * 1000;
const TRANSIT_DEFAULT_TTL_MS = 60 * 1000;

export interface FeedRequestOptions {
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  nowMs?: number | undefined;
}

export interface PublicDataClientOptions {
  baseUrl?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  timeoutMs?: number | undefined;
}

function buildUnavailableEnvelope<T>(
  source: string,
  sourceUrl: string,
  unit: string,
  ttlMs: number,
  error: string,
  note: string,
  nowMs = Date.now(),
): FeedEnvelope<T> {
  return {
    data: null,
    provenance: {
      status: "unavailable",
      quality: "unavailable",
      source,
      sourceUrl,
      fetchedAt: new Date(nowMs).toISOString(),
      sourceTimestamp: null,
      ttlMs,
      freshnessMs: null,
      unit,
      note,
    },
    error,
  };
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * Re-evaluates freshness on the client so cached or delayed snapshots whose
 * TTL has elapsed are visibly downgraded to status="stale", quality="degraded".
 */
export function applyClientFreshness<T>(
  envelope: FeedEnvelope<T>,
  nowMs = Date.now(),
): FeedEnvelope<T> {
  if (envelope.provenance.status === "unavailable") return envelope;
  const referenceIso =
    envelope.provenance.sourceTimestamp ?? envelope.provenance.fetchedAt;
  const referenceMs = Date.parse(referenceIso);
  if (!Number.isFinite(referenceMs)) return envelope;
  const freshnessMs = Math.max(0, nowMs - referenceMs);
  const expired =
    envelope.provenance.ttlMs > 0 && freshnessMs > envelope.provenance.ttlMs;

  if (expired && envelope.provenance.status === "live") {
    return {
      ...envelope,
      provenance: {
        ...envelope.provenance,
        status: "stale",
        quality: "degraded",
        freshnessMs,
        note:
          envelope.provenance.note ??
          "Snapshot exceeded its freshness TTL; refresh recommended.",
      },
    };
  }

  return {
    ...envelope,
    provenance: {
      ...envelope.provenance,
      freshnessMs,
    },
  };
}

export function computeFeedHealth(
  weather: FeedEnvelope<WeatherSnapshot>,
  alerts: FeedEnvelope<AlertsSnapshot>,
  transit: FeedEnvelope<TransitSnapshot>,
): FeedHealthSummary {
  const statuses = [
    weather.provenance.status,
    alerts.provenance.status,
    transit.provenance.status,
  ];
  const liveCount = statuses.filter((s) => s === "live").length;
  const staleCount = statuses.filter((s) => s === "stale").length;
  const unavailableCount = statuses.filter((s) => s === "unavailable").length;
  return {
    liveCount,
    staleCount,
    unavailableCount,
    degraded: staleCount > 0 || weather.provenance.status !== "live",
  };
}

export function toPublicContextSummary(
  context: VenuePublicContext | null | undefined,
): PublicContextSummaryInput | undefined {
  if (!context) return undefined;
  return {
    weather: context.weather.data
      ? {
          status: context.weather.provenance.status,
          temperatureC: context.weather.data.temperatureC,
          weatherLabel: context.weather.data.weatherLabel,
          windGustsKmh: context.weather.data.windGustsKmh,
          precipitationMm: context.weather.data.precipitationMm,
          sourceTimestamp: context.weather.provenance.sourceTimestamp,
        }
      : {
          status: context.weather.provenance.status,
          sourceTimestamp: context.weather.provenance.sourceTimestamp,
        },
    alerts: context.alerts.data
      ? {
          status: context.alerts.provenance.status,
          activeCount: context.alerts.data.activeCount,
          headlines: context.alerts.data.alerts
            .slice(0, 5)
            .map((alert) => alert.headline),
          sourceTimestamp: context.alerts.provenance.sourceTimestamp,
        }
      : {
          status: context.alerts.provenance.status,
          sourceTimestamp: context.alerts.provenance.sourceTimestamp,
        },
    transit: context.transit.data
      ? {
          status: context.transit.provenance.status,
          provider: context.transit.data.provider,
          activeAlertCount: context.transit.data.activeAlertCount,
          relevantAlertCount: context.transit.data.relevantAlertCount,
          activeVehicleCount: context.transit.data.activeVehicleCount,
          headlines: context.transit.data.alerts
            .slice(0, 5)
            .map((alert) => alert.header),
          sourceTimestamp: context.transit.provenance.sourceTimestamp,
        }
      : {
          status: context.transit.provenance.status,
          sourceTimestamp: context.transit.provenance.sourceTimestamp,
        },
  };
}

function linkAbortSignals(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
  };
}

export class PublicDataClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly defaultTimeoutMs: number;
  private activeContextSeq = 0;
  private activeContextController: AbortController | null = null;

  constructor(options: PublicDataClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.defaultTimeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  private async requestValidatedFeed<T>(
    path: string,
    schema: { safeParse: (value: unknown) => { success: true; data: FeedEnvelope<T> } | { success: false } },
    fallbackMeta: { source: string; sourceUrl: string; unit: string; ttlMs: number },
    options: FeedRequestOptions = {},
  ): Promise<FeedEnvelope<T>> {
    const nowMs = options.nowMs ?? Date.now();
    const { signal, cleanup } = linkAbortSignals(
      options.signal,
      options.timeoutMs ?? this.defaultTimeoutMs,
    );

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal,
      });

      if (!response.ok) {
        return buildUnavailableEnvelope<T>(
          fallbackMeta.source,
          fallbackMeta.sourceUrl,
          fallbackMeta.unit,
          fallbackMeta.ttlMs,
          `http_${response.status}`,
          `Feed proxy returned HTTP ${response.status}.`,
          nowMs,
        );
      }

      const payload: unknown = await response.json();
      const parsed = schema.safeParse(payload);
      if (!parsed.success) {
        return buildUnavailableEnvelope<T>(
          fallbackMeta.source,
          fallbackMeta.sourceUrl,
          fallbackMeta.unit,
          fallbackMeta.ttlMs,
          "invalid_feed_schema",
          "Feed payload failed Zod v4 validation and was rejected.",
          nowMs,
        );
      }

      return applyClientFreshness(parsed.data, nowMs);
    } catch (error) {
      if (options.signal?.aborted) {
        throw error;
      }
      const code = isAbortError(error)
        ? "request_timeout"
        : error instanceof SyntaxError
          ? "malformed_json"
          : "network_error";
      return buildUnavailableEnvelope<T>(
        fallbackMeta.source,
        fallbackMeta.sourceUrl,
        fallbackMeta.unit,
        fallbackMeta.ttlMs,
        code,
        code === "request_timeout"
          ? "Feed request timed out before a response arrived."
          : code === "malformed_json"
            ? "Feed proxy returned malformed JSON."
            : "Network error while contacting feed proxy.",
        nowMs,
      );
    } finally {
      cleanup();
    }
  }

  fetchWeather(
    venueId: VenueId,
    options?: FeedRequestOptions,
  ): Promise<FeedEnvelope<WeatherSnapshot>> {
    const meta = getVenueMetadata(venueId);
    return this.requestValidatedFeed(
      `/api/weather?venueId=${encodeURIComponent(venueId)}`,
      WeatherFeedEnvelopeSchema,
      {
        source: "Open-Meteo Weather Forecast API",
        sourceUrl: meta.sources.weatherUrl,
        unit: "°C, %, mm, km/h",
        ttlMs: WEATHER_DEFAULT_TTL_MS,
      },
      options,
    );
  }

  fetchAlerts(
    venueId: VenueId,
    options?: FeedRequestOptions,
  ): Promise<FeedEnvelope<AlertsSnapshot>> {
    const meta = getVenueMetadata(venueId);
    return this.requestValidatedFeed(
      `/api/alerts?venueId=${encodeURIComponent(venueId)}`,
      AlertsFeedEnvelopeSchema,
      {
        source: "National Weather Service (NWS) Alerts API",
        sourceUrl:
          meta.sources.alertsUrl ??
          "https://www.weather.gov/documentation/services-web-api",
        unit: "alerts",
        ttlMs: ALERTS_DEFAULT_TTL_MS,
      },
      options,
    );
  }

  fetchTransit(
    venueId: VenueId,
    options?: FeedRequestOptions,
  ): Promise<FeedEnvelope<TransitSnapshot>> {
    const meta = getVenueMetadata(venueId);
    return this.requestValidatedFeed(
      `/api/transit?venueId=${encodeURIComponent(venueId)}`,
      TransitFeedEnvelopeSchema,
      {
        source: meta.gtfsRtProvider
          ? `${meta.gtfsRtProvider} GTFS-RT`
          : "GTFS-RT Transit Feed",
        sourceUrl:
          meta.sources.transitUrl ??
          "https://www.mbta.com/developers/gtfs-realtime",
        unit: "vehicles & alerts",
        ttlMs: TRANSIT_DEFAULT_TTL_MS,
      },
      options,
    );
  }

  async fetchVenueMetadata(
    venueId: VenueId,
    options: FeedRequestOptions = {},
  ): Promise<VenueMetadata> {
    const { signal, cleanup } = linkAbortSignals(
      options.signal,
      options.timeoutMs ?? this.defaultTimeoutMs,
    );
    try {
      const response = await this.fetchImpl(
        `${this.baseUrl}/api/venue?venueId=${encodeURIComponent(venueId)}`,
        { method: "GET", headers: { Accept: "application/json" }, signal },
      );
      if (!response.ok) return getVenueMetadata(venueId);
      const parsed = VenueResponseSchema.safeParse(await response.json());
      return parsed.success ? parsed.data.venue : getVenueMetadata(venueId);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      return getVenueMetadata(venueId);
    } finally {
      cleanup();
    }
  }

  async fetchAllVenues(
    options: FeedRequestOptions = {},
  ): Promise<VenueMetadata[] | null> {
    const { signal, cleanup } = linkAbortSignals(
      options.signal,
      options.timeoutMs ?? this.defaultTimeoutMs,
    );
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/venue`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal,
      });
      if (!response.ok) return null;
      const parsed = VenuesResponseSchema.safeParse(await response.json());
      return parsed.success ? parsed.data.venues : null;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      return null;
    } finally {
      cleanup();
    }
  }

  /**
   * Race-free fetch for all public feeds of a venue. Cancels any prior
   * in-flight context fetch and returns null if superseded or aborted.
   */
  async fetchVenuePublicContext(
    venueId: VenueId,
    options: FeedRequestOptions = {},
  ): Promise<VenuePublicContext | null> {
    this.activeContextController?.abort();
    const requestSeq = ++this.activeContextSeq;
    const controller = new AbortController();
    this.activeContextController = controller;

    const onCallerAbort = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        controller.abort();
      } else {
        options.signal.addEventListener("abort", onCallerAbort, { once: true });
      }
    }

    try {
      const requestOpts: FeedRequestOptions = {
        signal: controller.signal,
        timeoutMs: options.timeoutMs,
        nowMs: options.nowMs,
      };
      const [weather, alerts, transit] = await Promise.all([
        this.fetchWeather(venueId, requestOpts),
        this.fetchAlerts(venueId, requestOpts),
        this.fetchTransit(venueId, requestOpts),
      ]);

      if (requestSeq !== this.activeContextSeq || controller.signal.aborted) {
        return null;
      }

      return {
        venueId,
        weather,
        alerts,
        transit,
        fetchedAt: new Date(options.nowMs ?? Date.now()).toISOString(),
      };
    } catch (error) {
      if (
        requestSeq !== this.activeContextSeq ||
        controller.signal.aborted ||
        isAbortError(error)
      ) {
        return null;
      }
      throw error;
    } finally {
      options.signal?.removeEventListener("abort", onCallerAbort);
      if (this.activeContextController === controller) {
        this.activeContextController = null;
      }
    }
  }

  cancelPending(): void {
    this.activeContextSeq += 1;
    this.activeContextController?.abort();
    this.activeContextController = null;
  }
}
