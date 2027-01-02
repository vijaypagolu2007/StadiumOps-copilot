import { Component, Show } from "solid-js";
import type {
  AlertsSnapshot,
  DataProvenance,
  FeedEnvelope,
  TelemetryStatus,
  TransitSnapshot,
  VenueMetadata,
  WeatherSnapshot,
} from "@/shared/dataTypes";
import { isSafeHttpUrl, ProvenanceBadge } from "./ProvenanceBadge";

export interface DataHealthStripProps {
  venue: VenueMetadata;
  weather: FeedEnvelope<WeatherSnapshot> | null;
  alerts: FeedEnvelope<AlertsSnapshot> | null;
  transit: FeedEnvelope<TransitSnapshot> | null;
  telemetryStatus: TelemetryStatus;
  loading: boolean;
}

const ROOF_LABEL: Record<VenueMetadata["roofType"], string> = {
  open: "Open-air",
  retractable: "Retractable roof",
  fixed: "Fixed roof",
};

function telemetryBadgeStatus(status: TelemetryStatus): DataProvenance["status"] {
  if (status === "connected") return "live";
  if (status === "stale") return "stale";
  return "unavailable";
}

function telemetryNote(status: TelemetryStatus): string {
  switch (status) {
    case "connected":
      return "Authorized WebSocket telemetry connected.";
    case "connecting":
      return "Connecting to authorized telemetry WebSocket…";
    case "reconnecting":
      return "Reconnecting to telemetry WebSocket with backoff…";
    case "stale":
      return "Telemetry stream stale; fallback simulation active.";
    case "closed":
      return "WebSocket closed; local simulation active.";
    case "idle":
    case "unavailable":
    default:
      return "Unavailable · Simulation active (no authorized WS URL).";
  }
}

export const DataHealthStrip: Component<DataHealthStripProps> = (props) => {
  const weatherStatus = () =>
    props.weather?.provenance.status ?? (props.loading ? "stale" : "unavailable");
  const alertsStatus = () =>
    props.alerts?.provenance.status ?? (props.loading ? "stale" : "unavailable");
  const transitStatus = () =>
    props.transit?.provenance.status ?? (props.loading ? "stale" : "unavailable");

  const weatherNote = () => {
    if (props.loading && !props.weather) return "Fetching Open-Meteo current & 12h forecast…";
    if (!props.weather) return "Not loaded yet.";
    if (props.weather.data) {
      return `${props.weather.data.weatherLabel} · ${props.weather.data.temperatureC.toFixed(1)} °C`;
    }
    return props.weather.provenance.note ?? props.weather.error ?? "Open-Meteo unavailable.";
  };

  const alertsNote = () => {
    if (props.loading && !props.alerts) return "Checking official NWS alerts…";
    if (!props.alerts) {
      return props.venue.supportsNws ? "Not loaded yet." : "NWS covers US venues only.";
    }
    if (!props.venue.supportsNws) {
      return props.alerts.provenance.note ?? "NWS covers US venues only.";
    }
    if (props.alerts.data) {
      const count = props.alerts.data.activeCount;
      return count === 0 ? "0 active official alerts." : `${count} active official alert${count === 1 ? "" : "s"}.`;
    }
    return props.alerts.provenance.note ?? props.alerts.error ?? "NWS feed unavailable.";
  };

  const transitNote = () => {
    if (props.loading && !props.transit) return "Checking transit GTFS-RT feed…";
    if (!props.transit) {
      return props.venue.supportsGtfsRt
        ? "Loading MBTA GTFS-RT protobuf feed…"
        : "No keyless GTFS-RT feed integrated.";
    }
    if (props.transit.data && props.transit.data.supported) {
      return `MBTA: ${props.transit.data.activeAlertCount} alerts · ${props.transit.data.activeVehicleCount} vehicles`;
    }
    return props.transit.provenance.note ?? "No keyless GTFS-RT feed integrated.";
  };

  return (
    <section
      id="overview"
      class="health-strip section-anchor"
      aria-label="Verified venue metadata and feed health status"
    >
      <div class="venue-meta-row">
        <div class="venue-identity">
          <h2 class="venue-official-name">{props.venue.officialName}</h2>
          <span class="venue-location">
            {props.venue.commercialName !== props.venue.officialName
              ? `${props.venue.commercialName} · `
              : ""}
            {props.venue.hostArea} ({props.venue.country})
          </span>
        </div>

        <div class="venue-facts">
          <span class="venue-fact">
            Capacity: <strong>{props.venue.capacity.toLocaleString()}</strong>
            <Show when={isSafeHttpUrl(props.venue.sources.venueInfoUrl)}>
              {" "}
              (
              <a
                href={props.venue.sources.venueInfoUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                FIFA source ↗
              </a>
              )
            </Show>
          </span>
          <span class="venue-fact">
            Roof: <strong>{ROOF_LABEL[props.venue.roofType]}</strong>
          </span>
          <span class="venue-fact mono">
            {props.venue.latitude.toFixed(4)}, {props.venue.longitude.toFixed(4)}
          </span>
          <span class="venue-fact mono">{props.venue.timezone}</span>
        </div>
      </div>

      <div class="health-pills">
        <div class="health-pill-card">
          <div class="health-pill-top">
            <span class="health-pill-name">Weather (Open-Meteo)</span>
            <ProvenanceBadge
              status={weatherStatus()}
              provenance={props.weather?.provenance}
              expandable={Boolean(props.weather?.provenance)}
            />
          </div>
          <p class="health-pill-note">{weatherNote()}</p>
        </div>

        <div class="health-pill-card">
          <div class="health-pill-top">
            <span class="health-pill-name">Alerts (NWS)</span>
            <ProvenanceBadge
              status={alertsStatus()}
              provenance={props.alerts?.provenance}
              expandable={Boolean(props.alerts?.provenance)}
            />
          </div>
          <p class="health-pill-note">{alertsNote()}</p>
        </div>

        <div class="health-pill-card">
          <div class="health-pill-top">
            <span class="health-pill-name">Transit (GTFS-RT)</span>
            <ProvenanceBadge
              status={transitStatus()}
              provenance={props.transit?.provenance}
              expandable={Boolean(props.transit?.provenance)}
            />
          </div>
          <p class="health-pill-note">{transitNote()}</p>
        </div>

        <div class="health-pill-card">
          <div class="health-pill-top">
            <span class="health-pill-name">Crowd Telemetry (WS / Sim)</span>
            <ProvenanceBadge
              status={telemetryBadgeStatus(props.telemetryStatus)}
              label={props.telemetryStatus === "connected" ? "LIVE WS" : "SIM ACTIVE"}
            />
          </div>
          <p class="health-pill-note">{telemetryNote(props.telemetryStatus)}</p>
        </div>
      </div>
    </section>
  );
};
