import { Component, Show } from "solid-js";
import type {
  AlertsSnapshot,
  FeedEnvelope,
  TransitSnapshot,
  VenueMetadata,
  WeatherSnapshot,
} from "@/shared/dataTypes";
import { ProvenanceBadge } from "./ProvenanceBadge";

export interface KPIBarProps {
  venue: VenueMetadata;
  weather: FeedEnvelope<WeatherSnapshot> | null;
  alerts: FeedEnvelope<AlertsSnapshot> | null;
  transit: FeedEnvelope<TransitSnapshot> | null;
  telemetryConnected: boolean;
  riskScore: number;
  riskNote: string;
  waitScore: number;
  waitNote: string;
  accessScore: number;
  accessNote: string;
  wasteScore: number;
  wasteNote: string;
}

export const KPIBar: Component<KPIBarProps> = (props) => {
  const weatherData = () => props.weather?.data ?? null;
  const alertsData = () => props.alerts?.data ?? null;
  const transitData = () => props.transit?.data ?? null;

  const weatherStatus = () => props.weather?.provenance.status ?? "unavailable";
  const alertsContextStatus = () => {
    const nws = props.alerts?.provenance.status;
    const tr = props.transit?.provenance.status;
    if (nws === "live" || tr === "live") return "live" as const;
    if (nws === "stale" || tr === "stale") return "stale" as const;
    return "unavailable" as const;
  };

  const alertsHeadline = () => {
    const nwsSupported = props.venue.supportsNws && alertsData() !== null;
    const gtfsSupported = props.venue.supportsGtfsRt && transitData()?.supported === true;
    if (!nwsSupported && !gtfsSupported) return "N/A";
    const nwsCount = nwsSupported ? alertsData()!.activeCount : 0;
    const gtfsCount = gtfsSupported ? transitData()!.relevantAlertCount : 0;
    return String(nwsCount + gtfsCount);
  };

  const alertsNote = () => {
    const parts: string[] = [];
    if (props.venue.supportsNws) {
      parts.push(alertsData() ? `NWS: ${alertsData()!.activeCount}` : "NWS: unavailable");
    } else {
      parts.push("NWS: US only");
    }
    if (props.venue.supportsGtfsRt) {
      parts.push(
        transitData()?.supported
          ? `MBTA: ${transitData()!.relevantAlertCount} relevant`
          : "MBTA: unavailable",
      );
    } else {
      parts.push("GTFS-RT: N/A");
    }
    return parts.join(" · ");
  };

  const opsStatus = () => (props.telemetryConnected ? "live" : "simulated");

  return (
    <section class="kpi-container" aria-label="Verified live context and simulated operating metrics">
      <div class="kpi-group live-group">
        <div class="kpi-group-head">
          <h2 class="kpi-group-title">Verified Live Context</h2>
          <ProvenanceBadge
            status={weatherStatus()}
            label={weatherStatus() === "live" ? "EXTERNAL LIVE" : weatherStatus().toUpperCase()}
          />
        </div>
        <div class="kpi-grid-2">
          <article class="metric-card">
            <div class="metric-head">
              <span class="metric-label">Weather</span>
              <ProvenanceBadge
                status={weatherStatus()}
                provenance={props.weather?.provenance}
                expandable={Boolean(props.weather?.provenance)}
              />
            </div>
            <Show
              when={weatherData()}
              fallback={
                <>
                  <div class="metric-value">
                    <span>Unavailable</span>
                  </div>
                  <p class="metric-note">Open-Meteo feed unavailable or loading.</p>
                </>
              }
            >
              {(w) => (
                <>
                  <div class="metric-value">
                    <span>{w().temperatureC.toFixed(1)}</span>
                    <span class="metric-unit">°C</span>
                  </div>
                  <p class="metric-note">
                    {w().weatherLabel} · Wind {w().windSpeedKmh.toFixed(0)} km/h · Precip{" "}
                    {w().precipitationMm.toFixed(1)} mm
                  </p>
                </>
              )}
            </Show>
          </article>

          <article class="metric-card">
            <div class="metric-head">
              <span class="metric-label">Active Alerts</span>
              <ProvenanceBadge
                status={alertsContextStatus()}
                provenance={props.alerts?.provenance ?? props.transit?.provenance}
                expandable={Boolean(props.alerts?.provenance ?? props.transit?.provenance)}
              />
            </div>
            <div class="metric-value">
              <span>{alertsHeadline()}</span>
              <Show when={alertsHeadline() !== "N/A"}>
                <span class="metric-unit">alerts</span>
              </Show>
            </div>
            <p class="metric-note">{alertsNote()}</p>
          </article>
        </div>
      </div>

      <div class="kpi-group sim-group">
        <div class="kpi-group-head">
          <h2 class="kpi-group-title">Operations KPIs</h2>
          <ProvenanceBadge
            status={opsStatus()}
            label={props.telemetryConnected ? "LIVE TELEMETRY" : "SIMULATED"}
          />
        </div>
        <div class="kpi-grid-4">
          <article class="metric-card">
            <div class="metric-head">
              <span class="metric-label">Crowd Risk</span>
              <ProvenanceBadge status={opsStatus()} />
            </div>
            <div class="metric-value">
              <span>{props.riskScore}</span>
              <span class="metric-unit">/100</span>
            </div>
            <p class="metric-note">{props.riskNote}</p>
          </article>

          <article class="metric-card">
            <div class="metric-head">
              <span class="metric-label">Fan Wait</span>
              <ProvenanceBadge status={opsStatus()} />
            </div>
            <div class="metric-value">
              <span>{props.waitScore}</span>
              <span class="metric-unit">min</span>
            </div>
            <p class="metric-note">{props.waitNote}</p>
          </article>

          <article class="metric-card">
            <div class="metric-head">
              <span class="metric-label">Accessible Routes</span>
              <ProvenanceBadge status={opsStatus()} />
            </div>
            <div class="metric-value">
              <span>{props.accessScore}</span>
              <span class="metric-unit">%</span>
            </div>
            <p class="metric-note">{props.accessNote}</p>
          </article>

          <article class="metric-card">
            <div class="metric-head">
              <span class="metric-label">Waste Diversion</span>
              <ProvenanceBadge status={opsStatus()} />
            </div>
            <div class="metric-value">
              <span>{props.wasteScore}</span>
              <span class="metric-unit">%</span>
            </div>
            <p class="metric-note">{props.wasteNote}</p>
          </article>
        </div>
      </div>
    </section>
  );
};
