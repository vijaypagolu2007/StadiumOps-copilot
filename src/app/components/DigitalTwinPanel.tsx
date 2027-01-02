import { Component, createMemo, createSignal, For, Show } from "solid-js";
import { DigitalTwin } from "@/domains/crowd/DigitalTwin";
import type { ZoneId } from "@/shared/types";
import { zoneKeys } from "@/shared/data";
import { densityBand, levelFor, levelText } from "@/domains/decision";
import type { StoreState } from "@/store/useOpsStore";
import { ProvenanceBadge } from "./ProvenanceBadge";

interface DigitalTwinPanelProps {
  state: StoreState;
}

function bandLabel(rawValue: number | null): string {
  const band = densityBand(rawValue);
  if (band === "low") return "Low";
  if (band === "watch") return "Watch";
  if (band === "high") return "High";
  if (band === "critical") return "Critical";
  return "Fallback";
}

function zoneLabelFor(zoneId: ZoneId): string {
  const entry = zoneKeys.find(([key]) => key === zoneId);
  return entry ? entry[1] : zoneId;
}

export const DigitalTwinPanel: Component<DigitalTwinPanelProps> = (props) => {
  const [selectedZone, setSelectedZone] = createSignal<ZoneId | null>("east");
  const [showOverlays, setShowOverlays] = createSignal(true);

  const venue = () => props.state.venueMetadata;
  const metrics = () => props.state.currentMetrics ?? { risk: 50, wait: 10, access: 95, waste: 70 };
  const status = () => levelFor(metrics().risk);
  const statusClass = () =>
    status() === "critical"
      ? "critical"
      : status() === "high"
        ? "high"
        : status() === "medium"
          ? "medium"
          : "low";

  const numericZones = createMemo<Partial<Record<ZoneId, number | null>>>(() => {
    const raw = props.state.currentZones;
    const out: Partial<Record<ZoneId, number | null>> = {};
    for (const [key] of zoneKeys) {
      const zoneId = key as ZoneId;
      const val = raw?.[zoneId];
      out[zoneId] = typeof val === "number" && Number.isFinite(val) ? val : null;
    }
    return out;
  });

  const isLiveTelemetry = () => props.state.telemetryStatus === "connected";

  const activeZoneInfo = createMemo(() => {
    const id = selectedZone();
    if (!id) return null;
    const rawValue = numericZones()[id] ?? null;
    const rawOriginal = props.state.currentZones?.[id];
    const routes = (props.state.decision?.spatialChecks.routes ?? []).filter((route) =>
      route.blockers.some((b) => b.zoneId === id),
    );
    return {
      id,
      label: zoneLabelFor(id),
      value: rawValue,
      corruptRaw: typeof rawOriginal === "string" ? rawOriginal : null,
      band: bandLabel(rawValue),
      bandClass: (() => {
        const b = densityBand(rawValue);
        return b === "fallback" ? "unknown" : b === "watch" ? "medium" : b;
      })(),
      blockers: routes,
    };
  });

  const overlaysSummary = createMemo(() => {
    if (!showOverlays()) return "Action route overlays are hidden.";
    const summaries: string[] = [];
    for (const action of props.state.decision?.actions ?? []) {
      const text = `${action.title} ${action.dispatch}`.toLowerCase();
      if (text.includes("overflow lanes") || text.includes("e4-e7")) {
        summaries.push("temporary East Gate lanes E4 through E7 highlighted");
      }
      if (text.includes("south gate") || text.includes("redirect")) {
        summaries.push("fan redirect arrow from East Concourse to South Gate");
      }
      if (text.includes("transit") || text.includes("exit wave") || text.includes("platform")) {
        summaries.push("timed transit flow highlighted from bowl to Transit Plaza");
      }
      if (action.physicalBackup || text.includes("mobility cart") || text.includes("accessible")) {
        summaries.push("mobility backup markers on the step-free route");
      }
      if (text.includes("multilingual") || text.includes("led")) {
        summaries.push("multilingual LED alert mapped to north display boards");
      }
    }
    return summaries.length
      ? `Generated action overlays: ${Array.from(new Set(summaries)).join("; ")}.`
      : "No generated action overlays for the current plan.";
  });

  const mapSummary = createMemo(
    () =>
      zoneKeys
        .map(([key, label]) => {
          const val = numericZones()[key as ZoneId] ?? null;
          if (val === null) return `${label} is using fallback telemetry`;
          return `${label} is ${bandLabel(val)} at ${val} percent`;
        })
        .join(", ") + ".",
  );

  return (
    <article id="digital-twin" class="panel section-anchor">
      <div class="panel-header">
        <div class="panel-title-wrap">
          <div class="panel-title-line">
            <h2 class="panel-title">Stadium Digital Twin</h2>
            <ProvenanceBadge
              status={isLiveTelemetry() ? "live" : "simulated"}
              label={isLiveTelemetry() ? "LIVE WS" : "SIMULATED"}
            />
          </div>
          <p class="panel-subtitle" id="venueMeta">
            {venue().officialName}, {venue().city}. Capacity model: {venue().capacity.toLocaleString()} fans.
          </p>
        </div>
        <div class="panel-header-actions">
          <button
            type="button"
            id="toggleOverlaysBtn"
            class="ghost-btn"
            style="min-height: 36px; padding: 6px 10px; font-size: 0.78rem;"
            aria-pressed={showOverlays()}
            onClick={() => setShowOverlays((prev) => !prev)}
          >
            {showOverlays() ? "Hide overlays" : "Show overlays"}
          </button>
          <span class="status-pill">
            <span id="mapStatusDot" class={`status-dot ${statusClass()}`} aria-hidden="true" />
            <span id="mapStatus">{levelText(metrics().risk)}</span>
          </span>
        </div>
      </div>

      <div class="panel-body">
        <div class="twin-svg-frame">
          <span class="twin-watermark">
            <ProvenanceBadge
              status={isLiveTelemetry() ? "live" : "simulated"}
              label={isLiveTelemetry() ? "LIVE" : "SIMULATED"}
            />
          </span>
          <DigitalTwin
            density={numericZones()}
            actions={props.state.decision?.actions ?? []}
            selectedZone={selectedZone()}
            onSelectZone={(id) => setSelectedZone(id)}
            showOverlays={showOverlays()}
          />
        </div>

        <div class="legend-grid" aria-label="Crowd density legend">
          <span class="legend-item">
            <i class="swatch" style="background: var(--zone-low-fill);" /> Low (&lt;56%)
          </span>
          <span class="legend-item">
            <i class="swatch" style="background: var(--zone-watch-fill);" /> Watch (56–75%)
          </span>
          <span class="legend-item">
            <i class="swatch" style="background: var(--zone-high-fill);" /> High (76–89%)
          </span>
          <span class="legend-item">
            <i class="swatch" style="background: var(--zone-critical-fill);" /> Critical (90%+)
          </span>
          <span class="legend-item">
            <i class="swatch" style="background: var(--zone-unknown-fill);" /> Fallback
          </span>
        </div>

        <Show when={activeZoneInfo()}>
          {(info) => (
            <div class="zone-detail-card" role="region" aria-live="polite" aria-label="Selected zone details">
              <div class="zone-detail-head">
                <h3 class="zone-detail-title">{info().label}</h3>
                <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
                  <span class={`priority ${info().bandClass}`}>{info().band}</span>
                  <ProvenanceBadge status={isLiveTelemetry() ? "live" : "simulated"} />
                </div>
              </div>
              <div class="feed-meta-line">
                <span class="mono">
                  Density: <strong>{info().value !== null ? `${info().value}%` : "Fallback (unavailable)"}</strong>
                </span>
                <Show when={info().corruptRaw}>
                  <span class="tag-chip warn">Raw feed: {info().corruptRaw}</span>
                </Show>
                <span>
                  {isLiveTelemetry()
                    ? "Verified WebSocket zone reading."
                    : "Simulated local zone model — not live turnstile data."}
                </span>
              </div>
              <Show
                when={info().blockers.length > 0}
                fallback={
                  <p class="action-copy" style="margin: 0;">
                    No active spatial route blockers linked to this zone in the current plan.
                  </p>
                }
              >
                <p class="action-copy" style="margin: 0;">
                  <strong>Active route blockers:</strong>{" "}
                  {info()
                    .blockers.map((r) => `${r.label} (${r.status})`)
                    .join("; ")}
                </p>
              </Show>
            </div>
          )}
        </Show>

        <p class="sr-only" id="mapA11ySummary" aria-live="polite">
          {mapSummary()}
        </p>
        <p class="sr-only" id="actionOverlaySummary" aria-live="polite">
          {overlaysSummary()}
        </p>

        <div class="section-head-row">
          <p class="section-label">Select zone to inspect</p>
          <span class="refresh-meta">Click map or press Enter/Space</span>
        </div>

        <div class="zone-list-grid" id="zoneList">
          <For each={zoneKeys}>
            {([key, label]) => {
              const zoneId = key as ZoneId;
              const rawVal = () => numericZones()[zoneId] ?? null;
              const barPct = () => rawVal() ?? 0;
              const band = () => densityBand(rawVal());
              const barClass = () => (band() === "fallback" ? "unknown" : band());
              const isSelected = () => selectedZone() === zoneId;
              return (
                <button
                  type="button"
                  class={`zone-chip-btn${isSelected() ? " selected" : ""}`}
                  aria-pressed={isSelected()}
                  onClick={() => setSelectedZone(zoneId)}
                >
                  <div class="row-top">
                    <span class="row-name">{label}</span>
                    <span class="row-meta">
                      {rawVal() !== null ? `${rawVal()}% · ${bandLabel(rawVal())}` : "Fallback"}
                    </span>
                  </div>
                  <div class="bar" aria-hidden="true">
                    <span class={barClass()} style={`width: ${barPct()}%`} />
                  </div>
                </button>
              );
            }}
          </For>
        </div>
      </div>
    </article>
  );
};
