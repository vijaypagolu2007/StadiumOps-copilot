import { Component, createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { JSX } from "solid-js";
import type { ActionCommand, ZoneId } from "@/shared/types";
import { densityBand } from "./density";

export interface DigitalTwinProps {
  density: Partial<Record<ZoneId, number | null>>;
  actions: ActionCommand[];
  reducedMotion?: boolean | undefined;
  selectedZone?: ZoneId | null | undefined;
  onSelectZone?: ((zoneId: ZoneId) => void) | undefined;
  showOverlays?: boolean | undefined;
}

interface ZoneMeta {
  id: ZoneId;
  label: string;
  shortLabel: string;
}

const ZONE_META: Record<ZoneId, ZoneMeta> = {
  north: { id: "north", label: "North Gate", shortLabel: "North Gate" },
  south: { id: "south", label: "South Gate", shortLabel: "South Gate" },
  west: { id: "west", label: "West Concourse", shortLabel: "West" },
  east: { id: "east", label: "East Concourse", shortLabel: "East" },
  transit: { id: "transit", label: "Transit Plaza", shortLabel: "Transit" },
  fan: { id: "fan", label: "Fan Zone", shortLabel: "Fan Zone" },
  bowl: { id: "bowl", label: "Lower Bowl", shortLabel: "Lower Bowl" },
};

function bandDisplayLabel(value: number | null): string {
  const band = densityBand(value);
  if (band === "fallback") return "Fallback";
  if (band === "critical") return "Critical";
  if (band === "high") return "High";
  if (band === "watch") return "Watch";
  return "Low";
}

function bandCssClass(value: number | null): string {
  const band = densityBand(value);
  return band === "fallback" ? "unknown" : band === "watch" ? "medium" : band;
}

export const DigitalTwin: Component<DigitalTwinProps> = (props) => {
  let frame = 0;
  const [animatedDensity, setAnimatedDensity] = createSignal(props.density);
  const [prefersReduced, setPrefersReduced] = createSignal(false);

  onMount(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!media) return;
    setPrefersReduced(media.matches);
    const onChange = (event: Event & { matches?: boolean }) => {
      if (typeof event.matches === "boolean") setPrefersReduced(event.matches);
    };
    media.addEventListener("change", onChange);
    onCleanup(() => media.removeEventListener("change", onChange));
  });

  createEffect(() => {
    cancelAnimationFrame(frame);
    const next = props.density;
    if (props.reducedMotion || prefersReduced()) {
      setAnimatedDensity(next);
      return;
    }
    frame = requestAnimationFrame(() => setAnimatedDensity(next));
  });

  onCleanup(() => cancelAnimationFrame(frame));

  const val = (id: ZoneId): number | null => {
    const v = animatedDensity()[id];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };

  const readingText = (id: ZoneId, compact = false): string => {
    const v = val(id);
    if (v === null) return "N/A · Fallback";
    return compact ? `${v}% · ${bandDisplayLabel(v)}` : `${v}% density · ${bandDisplayLabel(v)}`;
  };

  const ariaForZone = (id: ZoneId): string => {
    const v = val(id);
    const meta = ZONE_META[id];
    return `${meta.label}: ${v === null ? "fallback telemetry" : `${v} percent density, ${bandDisplayLabel(v)}`}. Activate to inspect details.`;
  };

  const handleZoneActivate = (id: ZoneId) => {
    props.onSelectZone?.(id);
  };

  const handleZoneKeyDown = (event: Event & { key: string }, id: ZoneId) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleZoneActivate(id);
    }
  };

  const zoneGroupProps = (id: ZoneId) => {
    const bandClass = bandCssClass(val(id));
    const isSelected = props.selectedZone === id;
    return {
      class: `map-zone-group band-${bandClass}${isSelected ? " selected" : ""}`,
      tabindex: 0,
      role: "button" as const,
      "aria-pressed": isSelected,
      "aria-label": ariaForZone(id),
      "data-zone-id": id,
      onClick: () => handleZoneActivate(id),
      onKeyDown: (event: Event & { key: string }) => handleZoneKeyDown(event, id),
    };
  };

  const getOverlays = (): JSX.Element[] => {
    if (props.showOverlays === false) return [];
    const parts: JSX.Element[] = [];
    const seen = new Set<string>();

    for (const action of props.actions) {
      const text = `${action.title} ${action.dispatch}`.toLowerCase();
      if (!seen.has("lanes") && (text.includes("overflow lanes") || text.includes("e4-e7"))) {
        seen.add("lanes");
        parts.push(
          <g>
            <rect class="overlay-zone" x="580" y="176" width="20" height="128" rx="6" />
            <text class="overlay-label" x="590" y="166" text-anchor="middle">
              E4–E7
            </text>
          </g>,
        );
      }
      if (!seen.has("redirect") && (text.includes("south gate") || text.includes("redirect"))) {
        seen.add("redirect");
        parts.push(
          <g>
            <path class="overlay-line" d="M542 308 C510 388, 434 434, 356 446" />
            <circle class="overlay-marker" cx="542" cy="308" r="7" />
            <text class="overlay-label" x="454" y="400" text-anchor="middle">
              South Gate redirect
            </text>
          </g>,
        );
      }
      if (
        !seen.has("transit") &&
        (text.includes("transit") || text.includes("exit wave") || text.includes("platform"))
      ) {
        seen.add("transit");
        parts.push(
          <g>
            <rect class="overlay-zone" x="34" y="34" width="112" height="76" rx="10" />
            <path class="overlay-line" d="M188 344 C150 306, 118 228, 92 114" />
            <text class="overlay-label" x="158" y="170">
              Timed transit flow
            </text>
          </g>,
        );
      }
      if (
        !seen.has("mobility") &&
        (action.physicalBackup || text.includes("mobility cart") || text.includes("accessible"))
      ) {
        seen.add("mobility");
        parts.push(
          <g>
            <circle class="overlay-marker" cx="176" cy="206" r="7" />
            <circle class="overlay-marker" cx="240" cy="226" r="7" />
            <text class="overlay-label" x="212" y="186" text-anchor="middle">
              Mobility backup
            </text>
          </g>,
        );
      }
      if (!seen.has("led") && (text.includes("multilingual") || text.includes("led"))) {
        seen.add("led");
        parts.push(
          <g>
            <rect class="overlay-zone" x="220" y="116" width="200" height="16" rx="4" />
            <text class="overlay-label" x="320" y="128" text-anchor="middle">
              Multilingual LED active
            </text>
          </g>,
        );
      }
    }
    return parts;
  };

  return (
    <svg
      class="stadium-map"
      id="stadiumMap"
      viewBox="0 0 640 520"
      role="group"
      aria-labelledby="mapTitle mapDesc"
    >
      <title id="mapTitle">Interactive stadium crowd digital twin (simulated telemetry)</title>
      <desc id="mapDesc">
        Architectural schematic of stadium concourses, gates, transit plaza, fan zone, and bowl.
        Select any zone with mouse or keyboard to inspect simulated crowd density and route blockers.
      </desc>
      <defs>
        <marker
          id="arrowHead"
          markerWidth="9"
          markerHeight="7"
          refX="8"
          refY="3.5"
          orient="auto"
        >
          <path d="M0,0 L9,3.5 L0,7 Z" style="fill: var(--map-overlay)" />
        </marker>
        <pattern
          id="opsGrid"
          width="32"
          height="32"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M32 0 L0 0 0 32"
            fill="none"
            stroke="var(--border)"
            stroke-width="0.6"
            opacity="0.45"
          />
        </pattern>
      </defs>

      {/* Architectural blueprint backdrop */}
      <rect x="0" y="0" width="640" height="520" rx="12" fill="var(--map-bg)" />
      <rect x="0" y="0" width="640" height="520" rx="12" fill="url(#opsGrid)" />

      {/* Outer perimeter apron */}
      <rect
        x="22"
        y="22"
        width="596"
        height="476"
        rx="24"
        fill="var(--map-shell)"
        stroke="var(--map-shell-stroke)"
        stroke-width="2"
      />

      {/* Interactive Zones */}
      <g {...zoneGroupProps("north")}>
        <rect
          class={`map-zone ${bandCssClass(val("north"))}`}
          x="166"
          y="34"
          width="308"
          height="74"
          rx="10"
        />
        <text class="map-label" x="320" y="66" text-anchor="middle">
          North Gate
        </text>
        <text class="map-small" x="320" y="88" text-anchor="middle">
          {readingText("north")}
        </text>
      </g>

      <g {...zoneGroupProps("south")}>
        <rect
          class={`map-zone ${bandCssClass(val("south"))}`}
          x="166"
          y="412"
          width="308"
          height="74"
          rx="10"
        />
        <text class="map-label" x="320" y="446" text-anchor="middle">
          South Gate
        </text>
        <text class="map-small" x="320" y="468" text-anchor="middle">
          {readingText("south")}
        </text>
      </g>

      <g {...zoneGroupProps("west")}>
        <rect
          class={`map-zone ${bandCssClass(val("west"))}`}
          x="38"
          y="132"
          width="108"
          height="256"
          rx="12"
        />
        <text class="map-label" x="92" y="252" text-anchor="middle">
          West
        </text>
        <text class="map-small" x="92" y="274" text-anchor="middle">
          {readingText("west", true)}
        </text>
      </g>

      <g {...zoneGroupProps("east")}>
        <rect
          class={`map-zone ${bandCssClass(val("east"))}`}
          x="494"
          y="132"
          width="108"
          height="256"
          rx="12"
        />
        <text class="map-label" x="548" y="252" text-anchor="middle">
          East
        </text>
        <text class="map-small" x="548" y="274" text-anchor="middle">
          {readingText("east", true)}
        </text>
      </g>

      <g {...zoneGroupProps("transit")}>
        <rect
          class={`map-zone ${bandCssClass(val("transit"))}`}
          x="38"
          y="34"
          width="108"
          height="74"
          rx="10"
        />
        <text class="map-label" x="92" y="66" text-anchor="middle">
          Transit
        </text>
        <text class="map-small" x="92" y="88" text-anchor="middle">
          {readingText("transit", true)}
        </text>
      </g>

      <g {...zoneGroupProps("fan")}>
        <rect
          class={`map-zone ${bandCssClass(val("fan"))}`}
          x="494"
          y="34"
          width="108"
          height="74"
          rx="10"
        />
        <text class="map-label" x="548" y="66" text-anchor="middle">
          Fan Zone
        </text>
        <text class="map-small" x="548" y="88" text-anchor="middle">
          {readingText("fan", true)}
        </text>
      </g>

      <g {...zoneGroupProps("bowl")}>
        <ellipse
          class={`map-zone ${bandCssClass(val("bowl"))}`}
          cx="320"
          cy="260"
          rx="162"
          ry="132"
        />
        <text class="map-label" x="320" y="352" text-anchor="middle">
          Lower Bowl
        </text>
        <text class="map-small" x="320" y="372" text-anchor="middle">
          {readingText("bowl", true)}
        </text>
      </g>

      {/* Architectural Pitch (decorative, pointer-events none) */}
      <g pointer-events="none">
        <rect
          x="218"
          y="194"
          width="204"
          height="132"
          rx="6"
          fill="var(--map-field)"
          stroke="var(--map-field-line)"
          stroke-width="2"
        />
        {/* Halfway line & center circle */}
        <line
          x1="320"
          y1="194"
          x2="320"
          y2="326"
          stroke="var(--map-field-line)"
          stroke-width="1.5"
        />
        <circle
          cx="320"
          cy="260"
          r="24"
          fill="none"
          stroke="var(--map-field-line)"
          stroke-width="1.5"
        />
        <circle cx="320" cy="260" r="2.5" fill="var(--map-field-line)" />
        {/* Penalty areas */}
        <rect
          x="218"
          y="224"
          width="34"
          height="72"
          fill="none"
          stroke="var(--map-field-line)"
          stroke-width="1.5"
        />
        <rect
          x="388"
          y="224"
          width="34"
          height="72"
          fill="none"
          stroke="var(--map-field-line)"
          stroke-width="1.5"
        />
        <rect
          x="218"
          y="242"
          width="14"
          height="36"
          fill="none"
          stroke="var(--map-field-line)"
          stroke-width="1.2"
        />
        <rect
          x="408"
          y="242"
          width="14"
          height="36"
          fill="none"
          stroke="var(--map-field-line)"
          stroke-width="1.2"
        />
      </g>

      {/* Step-free accessible corridor */}
      <path
        class="route"
        d="M92 108 C118 156, 146 186, 196 206 C246 226, 266 268, 320 296 C374 324, 444 328, 548 352"
      />
      <text class="overlay-label" x="320" y="314" text-anchor="middle">
        Step-free route
      </text>

      {/* Orientation compass */}
      <g pointer-events="none" opacity="0.72">
        <text
          x="592"
          y="482"
          text-anchor="end"
          fill="var(--text-subtle)"
          font-size="10"
          font-family="var(--font-mono)"
        >
          N ↑ · SCHEMATIC
        </text>
      </g>

      {/* Generated Action Overlays */}
      <Show when={props.showOverlays !== false}>
        <g role="group" aria-label="Generated action map overlays">
          <For each={getOverlays()}>{(overlay) => overlay}</For>
        </g>
      </Show>
    </svg>
  );
};
