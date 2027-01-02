import type { VenueId } from "./types";

export type DataStatus =
  | "live"
  | "simulated"
  | "historical"
  | "stale"
  | "unavailable";

export type DataQuality =
  | "verified"
  | "degraded"
  | "unavailable"
  | "synthetic";

export type TelemetryStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "stale"
  | "unavailable"
  | "closed";

export type CountryCode = "US" | "CA" | "MX";
export type VenueRoofType = "open" | "retractable" | "fixed";

export interface DataProvenance {
  status: DataStatus;
  quality: DataQuality;
  source: string;
  sourceUrl: string;
  fetchedAt: string;
  sourceTimestamp: string | null;
  ttlMs: number;
  freshnessMs: number | null;
  unit: string;
  note?: string | undefined;
}

export interface FeedEnvelope<T> {
  data: T | null;
  provenance: DataProvenance;
  error?: string | undefined;
}

export interface WeatherForecastPoint {
  time: string;
  temperatureC: number;
  precipitationProbabilityPercent: number | null;
  precipitationMm: number;
  windSpeedKmh: number;
  weatherCode: number;
  weatherLabel: string;
}

export interface WeatherSnapshot {
  venueId: VenueId;
  latitude: number;
  longitude: number;
  timezone: string;
  observedAt: string;
  temperatureC: number;
  apparentTemperatureC: number;
  relativeHumidityPercent: number;
  precipitationMm: number;
  windSpeedKmh: number;
  windGustsKmh: number;
  weatherCode: number;
  weatherLabel: string;
  units: {
    temperature: "°C";
    humidity: "%";
    precipitation: "mm";
    windSpeed: "km/h";
    precipitationProbability: "%";
  };
  hourly: WeatherForecastPoint[];
}

export interface OfficialAlert {
  id: string;
  event: string;
  severity: "Extreme" | "Severe" | "Moderate" | "Minor" | "Unknown";
  urgency: "Immediate" | "Expected" | "Future" | "Past" | "Unknown";
  certainty: string;
  headline: string;
  description: string;
  areaDesc: string;
  effectiveAt: string | null;
  expiresAt: string | null;
  sourceUrl: string;
}

export interface AlertsSnapshot {
  venueId: VenueId;
  country: CountryCode;
  supported: boolean;
  activeCount: number;
  alerts: OfficialAlert[];
}

export interface TransitAlert {
  id: string;
  effect: string;
  cause: string;
  severity: string;
  header: string;
  description: string;
  routes: string[];
  activeFrom: string | null;
  activeUntil: string | null;
}

export interface TransitRouteSummary {
  routeId: string;
  label: string;
  activeVehicles: number;
  activeAlerts: number;
  relevantToVenue: boolean;
}

export interface TransitSnapshot {
  venueId: VenueId;
  provider: string;
  supported: boolean;
  feedTimestamp: string | null;
  activeVehicleCount: number;
  relevantVehicleCount: number;
  activeAlertCount: number;
  relevantAlertCount: number;
  railSummary: TransitRouteSummary[];
  alerts: TransitAlert[];
  note?: string | undefined;
}

export interface VenueMetadata {
  id: VenueId;
  officialName: string;
  commercialName: string;
  city: string;
  hostArea: string;
  country: CountryCode;
  region: "East" | "Central" | "West";
  latitude: number;
  longitude: number;
  timezone: string;
  capacity: number;
  standardCapacity: number;
  roofType: VenueRoofType;
  transitHub: string;
  transitProfile: string;
  baseRisk: number;
  baseWait: number;
  access: number;
  waste: number;
  supportsNws: boolean;
  supportsGtfsRt: boolean;
  gtfsRtProvider: string | null;
  sources: {
    venueInfoUrl: string;
    weatherUrl: string;
    alertsUrl: string | null;
    transitUrl: string | null;
  };
}

export interface VenuePublicContext {
  venueId: VenueId;
  weather: FeedEnvelope<WeatherSnapshot>;
  alerts: FeedEnvelope<AlertsSnapshot>;
  transit: FeedEnvelope<TransitSnapshot>;
  fetchedAt: string;
}

export interface PublicContextSummaryInput {
  weather?: {
    status: DataStatus;
    temperatureC?: number | undefined;
    weatherLabel?: string | undefined;
    windGustsKmh?: number | undefined;
    precipitationMm?: number | undefined;
    sourceTimestamp?: string | null | undefined;
  } | undefined;
  alerts?: {
    status: DataStatus;
    activeCount?: number | undefined;
    headlines?: string[] | undefined;
    sourceTimestamp?: string | null | undefined;
  } | undefined;
  transit?: {
    status: DataStatus;
    provider?: string | undefined;
    activeAlertCount?: number | undefined;
    relevantAlertCount?: number | undefined;
    activeVehicleCount?: number | undefined;
    headlines?: string[] | undefined;
    sourceTimestamp?: string | null | undefined;
  } | undefined;
}

export interface FeedHealthSummary {
  liveCount: number;
  staleCount: number;
  unavailableCount: number;
  degraded: boolean;
}
