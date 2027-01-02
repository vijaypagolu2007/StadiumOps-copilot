import { Component, For, Show } from "solid-js";
import { averageKnown, clamp, getScenario, levelFor, zonePercent } from "@/domains/decision";
import type { StoreState } from "@/store/useOpsStore";
import { formatClock, formatFreshness, isSafeHttpUrl, ProvenanceBadge } from "./ProvenanceBadge";

export const LiveSignalsPanel: Component<{ state: StoreState }> = (props) => {
  const venue = () => props.state.venueMetadata;
  const scenario = () => getScenario(props.state.scenarioId);
  const metrics = () => props.state.currentMetrics ?? { wait: 11, access: 96, waste: 71, risk: 62 };
  const zones = () => props.state.currentZones;

  const weatherEnv = () => props.state.publicFeeds.weather;
  const alertsEnv = () => props.state.publicFeeds.alerts;
  const transitEnv = () => props.state.publicFeeds.transit;
  const isLiveTelemetry = () => props.state.telemetryStatus === "connected";

  const complianceValue = () => {
    const verification = props.state.decision?.verification ?? props.state.fanVerification;
    if (!verification || verification.status === "awaiting") return 0;
    return clamp(verification.complianceRate, 0, 100);
  };

  const riskBadgeClass = () =>
    metrics().risk >= 90 ? "critical" : metrics().risk >= 76 ? "high" : metrics().risk >= 56 ? "medium" : "low";

  return (
    <article id="live-feeds" class="panel section-anchor">
      <div class="panel-header">
        <div class="panel-title-wrap">
          <div class="panel-title-line">
            <h2 class="panel-title">Live Signals &amp; Operations Telemetry</h2>
          </div>
          <p class="panel-subtitle">
            Verified external public feeds separated from simulated internal venue operations.
          </p>
        </div>
        <span class="status-pill">
          <span class={`status-dot ${riskBadgeClass()}`} aria-hidden="true" />
          <span>{metrics().risk >= 76 ? "High load" : metrics().risk >= 56 ? "Watch" : "Nominal"}</span>
        </span>
      </div>

      <div class="panel-body signals-split">
        {/* (A) Verified Public Feeds */}
        <section class="subpanel" aria-label="Verified Public Feeds">
          <div class="section-head-row">
            <h3 class="section-label">Verified Public Feeds</h3>
            <ProvenanceBadge
              status={weatherEnv().provenance.status}
              label="EXTERNAL SOURCES"
            />
          </div>

          <Show when={props.state.externalFeedSecurity.flaggedCount > 0}>
            <div class="untrusted-banner" role="alert">
              <span>
                <strong>External text sanitizer:</strong> {props.state.externalFeedSecurity.flaggedCount} pattern
                {props.state.externalFeedSecurity.flaggedCount === 1 ? "" : "s"} neutralized from untrusted external feeds.
              </span>
            </div>
          </Show>

          {/* Weather Details */}
          <div class="feed-card">
            <div class="feed-card-head">
              <h4 class="feed-card-title">Weather · Open-Meteo</h4>
              <ProvenanceBadge
                status={weatherEnv().provenance.status}
                provenance={weatherEnv().provenance}
                expandable
              />
            </div>
            <Show
              when={weatherEnv().data}
              fallback={
                <p class="action-copy" style="margin: 0;">
                  {weatherEnv().provenance.note ?? weatherEnv().error ?? "Open-Meteo weather feed unavailable."}
                </p>
              }
            >
              {(w) => (
                <>
                  <div class="weather-stats-grid">
                    <div class="mini-stat">
                      <strong>{w().temperatureC.toFixed(1)} °C</strong>
                      <span>Temp ({w().weatherLabel})</span>
                    </div>
                    <div class="mini-stat">
                      <strong>{w().apparentTemperatureC.toFixed(1)} °C</strong>
                      <span>Feels like</span>
                    </div>
                    <div class="mini-stat">
                      <strong>{Math.round(w().relativeHumidityPercent)}%</strong>
                      <span>Humidity</span>
                    </div>
                    <div class="mini-stat">
                      <strong>{w().precipitationMm.toFixed(1)} mm</strong>
                      <span>Precipitation</span>
                    </div>
                    <div class="mini-stat">
                      <strong>{w().windSpeedKmh.toFixed(1)} km/h</strong>
                      <span>Wind speed</span>
                    </div>
                    <div class="mini-stat">
                      <strong>{w().windGustsKmh.toFixed(1)} km/h</strong>
                      <span>Wind gusts</span>
                    </div>
                  </div>
                  <div class="feed-meta-line">
                    <span>Observed {formatClock(w().observedAt, w().timezone)}</span>
                    <span>Age: {formatFreshness(weatherEnv().provenance.freshnessMs)}</span>
                    <Show when={isSafeHttpUrl(weatherEnv().provenance.sourceUrl)}>
                      <a href={weatherEnv().provenance.sourceUrl} target="_blank" rel="noopener noreferrer">
                        Open-Meteo source ↗
                      </a>
                    </Show>
                  </div>
                </>
              )}
            </Show>
          </div>

          {/* Official NWS Alerts */}
          <div class="feed-card">
            <div class="feed-card-head">
              <h4 class="feed-card-title">Official Alerts · NWS</h4>
              <ProvenanceBadge
                status={alertsEnv().provenance.status}
                provenance={alertsEnv().provenance}
                expandable
              />
            </div>

            <Show
              when={venue().supportsNws}
              fallback={
                <p class="action-copy" style="margin: 0;">
                  <strong>Unavailable for {venue().country}:</strong> National Weather Service active alerts cover US venues only.
                  No synthetic alerts are generated.
                </p>
              }
            >
              <div class="untrusted-banner">
                <span>Untrusted external feed — sanitized and never treated as copilot instructions.</span>
              </div>
              <Show
                when={alertsEnv().data}
                fallback={
                  <p class="action-copy" style="margin: 0;">
                    {alertsEnv().provenance.note ?? alertsEnv().error ?? "NWS alerts temporarily unavailable."}
                  </p>
                }
              >
                {(snapshot) => (
                  <Show
                    when={snapshot().alerts.length > 0}
                    fallback={
                      <p class="action-copy" style="margin: 0;">
                        0 active official NWS alerts for {venue().hostArea}.
                      </p>
                    }
                  >
                    <div class="alert-list">
                      <For each={snapshot().alerts.slice(0, 4)}>
                        {(alert) => (
                          <div
                            class={`alert-item${alert.severity === "Extreme" || alert.severity === "Severe" ? " severe" : ""}`}
                          >
                            <div class="alert-item-head">
                              <span class="alert-item-title">{alert.event}</span>
                              <span
                                class={`priority ${alert.severity === "Extreme" || alert.severity === "Severe" ? "critical" : alert.severity === "Moderate" ? "medium" : "low"}`}
                              >
                                {alert.severity}
                              </span>
                            </div>
                            <p class="alert-item-copy">{alert.headline}</p>
                            <div class="feed-meta-line">
                              <span>{alert.areaDesc}</span>
                              <Show when={alert.expiresAt}>
                                <span>Expires {formatClock(alert.expiresAt, venue().timezone)}</span>
                              </Show>
                            </div>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>
                )}
              </Show>
            </Show>
          </div>

          {/* Transit GTFS-RT */}
          <div class="feed-card">
            <div class="feed-card-head">
              <h4 class="feed-card-title">Transit · GTFS-RT</h4>
              <ProvenanceBadge
                status={transitEnv().provenance.status}
                provenance={transitEnv().provenance}
                expandable
              />
            </div>

            <Show
              when={venue().supportsGtfsRt && transitEnv().data?.supported ? transitEnv().data : null}
              fallback={
                <p class="action-copy" style="margin: 0;">
                  {transitEnv().provenance.note ??
                    `No verified keyless GTFS-RT feed is integrated for ${venue().city}. Hub profile: ${venue().transitHub}.`}
                </p>
              }
            >
              {(snapshot) => (
                <>
                  <div class="mini-grid">
                    <div class="mini-stat">
                      <strong class="num">
                        {snapshot().activeVehicleCount} ({snapshot().relevantVehicleCount} rel.)
                      </strong>
                      <span>Active MBTA vehicles</span>
                    </div>
                    <div class="mini-stat">
                      <strong class="num">
                        {snapshot().activeAlertCount} ({snapshot().relevantAlertCount} rel.)
                      </strong>
                      <span>Active MBTA service alerts</span>
                    </div>
                  </div>
                  <Show when={snapshot().railSummary.length > 0}>
                    <div class="chip-row">
                      <For each={snapshot().railSummary.slice(0, 6)}>
                        {(route) => (
                          <span class={`tag-chip${route.relevantToVenue ? " accent" : ""}`}>
                            {route.label}: {route.activeVehicles}v / {route.activeAlerts}a
                          </span>
                        )}
                      </For>
                    </div>
                  </Show>
                  <Show when={snapshot().alerts.length > 0}>
                    <div class="alert-list">
                      <For each={snapshot().alerts.slice(0, 3)}>
                        {(alert) => (
                          <div class="alert-item">
                            <div class="alert-item-head">
                              <span class="alert-item-title">{alert.header}</span>
                              <span class="tag-chip warn">{alert.effect}</span>
                            </div>
                            <p class="alert-item-copy">
                              {alert.routes.length > 0 ? `Routes: ${alert.routes.join(", ")} · ` : ""}
                              {alert.description}
                            </p>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>
                  <div class="feed-meta-line">
                    <span>Feed TS: {formatClock(snapshot().feedTimestamp, venue().timezone)}</span>
                    <span>Untrusted transit text sanitized</span>
                  </div>
                </>
              )}
            </Show>
          </div>

          {/* Crowd Telemetry WebSocket Status */}
          <div class="feed-card">
            <div class="feed-card-head">
              <h4 class="feed-card-title">Crowd Telemetry WebSocket</h4>
              <ProvenanceBadge
                status={isLiveTelemetry() ? "live" : props.state.telemetryStatus === "stale" ? "stale" : "unavailable"}
                label={isLiveTelemetry() ? "CONNECTED" : props.state.telemetryStatus === "stale" ? "STALE" : "UNAVAILABLE"}
              />
            </div>
            <p class="action-copy" style="margin: 0;">
              <Show
                when={isLiveTelemetry()}
                fallback="Unavailable · Simulation active. Live stadium turnstile/Wi-Fi telemetry requires an authorized WSS endpoint."
              >
                Connected to authorized telemetry stream. Last frame:{" "}
                {formatClock(props.state.telemetryLastFrameAt)} · Sequence gaps:{" "}
                {props.state.telemetrySequenceGaps}.
              </Show>
            </p>
          </div>
        </section>

        {/* (B) Simulated Internal Operations */}
        <section class="subpanel" aria-label="Simulated Internal Operations">
          <div class="section-head-row">
            <h3 class="section-label">Simulated Internal Operations</h3>
            <ProvenanceBadge status={isLiveTelemetry() ? "live" : "simulated"} />
          </div>

          <div class="feed-card">
            <div class="feed-card-head">
              <h4 class="feed-card-title">Zone Operating Load</h4>
              <ProvenanceBadge status={isLiveTelemetry() ? "live" : "simulated"} />
            </div>
            <div id="signalList">
              <For
                each={[
                  [
                    "Ingress pressure",
                    averageKnown([zones()?.north, zones()?.east, zones()?.south], 65),
                    "Simulated gate cameras and turnstiles",
                  ],
                  [
                    "Transit load",
                    zonePercent(zones()?.transit, scenario().zones.transit),
                    venue().transitHub,
                  ],
                  [
                    "Concourse flow",
                    averageKnown([zones()?.east, zones()?.west], 62),
                    props.state.corruption
                      ? "Corruption drill: Wi-Fi offline, fallback active"
                      : "Simulated concourse queue model",
                  ],
                  [
                    "Accessible assistance",
                    clamp(100 - (100 - metrics().access) * 2, 20, 100),
                    "Simulated lift uptime & step-free escort capacity",
                  ],
                  [
                    "Fan redirect compliance",
                    complianceValue(),
                    props.state.decision?.verification.evidence ??
                      props.state.fanVerification.evidence,
                  ],
                ]}
              >
                {([name, value, copy]) => {
                  const pct = value as number;
                  const level = levelFor(pct);
                  return (
                    <div class="signal-row">
                      <div class="row-top">
                        <span class="row-name">{name as string}</span>
                        <span class="row-meta">{pct}%</span>
                      </div>
                      <div class="bar" aria-hidden="true">
                        <span class={level} style={`width: ${pct}%`} />
                      </div>
                      <div class="action-copy">{copy as string}</div>
                    </div>
                  );
                }}
              </For>
            </div>
          </div>

          <div class="feed-card">
            <div class="feed-card-head">
              <h4 class="feed-card-title">Edge Threshold Alerts</h4>
              <ProvenanceBadge status="simulated" />
            </div>
            <div id="edgeAlertList" class="alert-list">
              <Show
                when={props.state.edgeAlerts.length > 0}
                fallback={
                  <p class="action-copy" style="margin: 0;">
                    No simulated threshold alerts active for the current scenario.
                  </p>
                }
              >
                <For each={props.state.edgeAlerts}>
                  {(alert) => (
                    <div
                      class={`alert-item${alert.priority === "critical" || alert.priority === "high" ? " severe" : ""}`}
                    >
                      <div class="alert-item-head">
                        <span class="alert-item-title">{alert.title}</span>
                        <span class={`priority ${alert.priority}`}>{alert.priority}</span>
                      </div>
                      <p class="alert-item-copy">{alert.summary}</p>
                    </div>
                  )}
                </For>
              </Show>
            </div>
          </div>

          <div class="feed-card">
            <div class="feed-card-head">
              <h4 class="feed-card-title">Sustainability Pulse</h4>
              <ProvenanceBadge status="simulated" />
            </div>
            <div class="mini-grid" id="sustainabilityGrid">
              <div class="mini-stat">
                <strong class="num">{metrics().waste}%</strong>
                <span>Simulated waste diverted</span>
              </div>
              <div class="mini-stat">
                <strong class="num">{Math.min(40, Math.max(26, 26 + props.state.tick * 2))}k</strong>
                <span>Scenario bottles avoided</span>
              </div>
              <div class="mini-stat">
                <strong class="num">{Math.min(18, Math.max(12, 18 - Math.floor(props.state.tick / 2)))}%</strong>
                <span>Modeled power headroom</span>
              </div>
              <div class="mini-stat">
                <strong class="num">{Math.min(13, Math.max(7, 7 + Math.floor(props.state.tick / 2)))} min</strong>
                <span>Modeled refill wait</span>
              </div>
            </div>
          </div>

          <div class="feed-card">
            <div class="feed-card-head">
              <h4 class="feed-card-title">Simulation Scenario Context</h4>
              <ProvenanceBadge status="simulated" />
            </div>
            <p class="action-copy" style="margin: 0;">
              Active drill: <strong>{scenario().label}</strong> (tick <span class="mono">{props.state.tick}</span>).
              No live internal turnstile, concession, or maintenance ticket feed is connected — synthetic anomalies are not masqueraded as live incidents.
            </p>
            <div class="chip-row">
              <span class={`tag-chip${props.state.corruption ? " warn" : ""}`}>
                {props.state.corruption ? "Corruption drill ON" : "Clean simulated frames"}
              </span>
              <span class={`tag-chip${props.state.lowCompliance ? " warn" : ""}`}>
                {props.state.lowCompliance ? "Low compliance drill ON" : "Normal compliance model"}
              </span>
              <span class={`tag-chip${props.state.apiDegraded ? " danger" : ""}`}>
                {props.state.apiDegraded ? "API degraded bypass" : "API path enabled"}
              </span>
            </div>
          </div>
        </section>
      </div>
    </article>
  );
};
