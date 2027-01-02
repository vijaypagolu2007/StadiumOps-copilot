import { Component, For, Show } from "solid-js";
import type { ThemeMode } from "@/app/theme";
import { VENUE_METADATA } from "@/shared/venueMetadata";
import { formatClock } from "./ProvenanceBadge";

export interface HeaderProps {
  venueId: string;
  language: string;
  theme: ThemeMode;
  refreshing: boolean;
  lastRefreshAt: string | null;
  hasLiveFeed: boolean;
  onVenueChange: (venueId: string) => void;
  onLanguageChange: (language: string) => void;
  onToggleTheme: () => void;
  onRefresh: () => void;
}

const US_GTFS_VENUES = VENUE_METADATA.filter((v) => v.supportsNws && v.supportsGtfsRt);
const US_NWS_VENUES = VENUE_METADATA.filter((v) => v.supportsNws && !v.supportsGtfsRt);
const INTL_WEATHER_VENUES = VENUE_METADATA.filter((v) => !v.supportsNws);

const NAV_ITEMS = [
  { href: "#overview", label: "Overview" },
  { href: "#live-feeds", label: "Live Feeds" },
  { href: "#digital-twin", label: "Digital Twin" },
  { href: "#copilot", label: "Copilot" },
  { href: "#decisions", label: "Decisions" },
];

export const Header: Component<HeaderProps> = (props) => {
  return (
    <header class="cmd-header">
      <div class="header-top">
        <div class="brand-group">
          <div class="brand-mark" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <rect x="2.5" y="5" width="19" height="14" rx="4.5" stroke="currentColor" stroke-width="1.8" />
              <line x1="12" y1="5" x2="12" y2="19" stroke="currentColor" stroke-width="1.4" opacity="0.7" />
              <circle cx="12" cy="12" r="2.8" stroke="currentColor" stroke-width="1.6" />
              <circle cx="18.2" cy="8.2" r="1.4" fill="currentColor" />
            </svg>
          </div>
          <div class="brand-copy">
            <div class="brand-title-row">
              <h1 class="brand-title">StadiumOps Copilot</h1>
              <span class="version-badge">v2.0</span>
            </div>
            <p class="brand-tagline">
              World Cup 2026 venue operations command center · Verified public context paired with labeled local simulation.
            </p>
          </div>
        </div>

        <nav class="jump-nav" aria-label="Section navigation">
          <For each={NAV_ITEMS}>
            {(item) => (
              <a class="jump-link" href={item.href}>
                {item.label}
              </a>
            )}
          </For>
        </nav>
      </div>

      <div class="controls-bar" role="region" aria-label="Command center controls">
        <div class="control-field venue-field">
          <label class="control-label" for="venueSelect">
            Host Venue
          </label>
          <select
            id="venueSelect"
            class="control-select"
            value={props.venueId}
            onChange={(e) => props.onVenueChange(e.currentTarget.value)}
          >
            <optgroup label="US · Weather + NWS + GTFS-RT (Boston)">
              <For each={US_GTFS_VENUES}>
                {(venue) => (
                  <option value={venue.id}>
                    {venue.city} — {venue.officialName} ({venue.commercialName})
                  </option>
                )}
              </For>
            </optgroup>
            <optgroup label="US · Weather + NWS">
              <For each={US_NWS_VENUES}>
                {(venue) => (
                  <option value={venue.id}>
                    {venue.city} — {venue.officialName}
                  </option>
                )}
              </For>
            </optgroup>
            <optgroup label="CA/MX · Weather Only">
              <For each={INTL_WEATHER_VENUES}>
                {(venue) => (
                  <option value={venue.id}>
                    {venue.city} ({venue.country}) — {venue.officialName}
                  </option>
                )}
              </For>
            </optgroup>
          </select>
        </div>

        <div class="control-field lang-field">
          <label class="control-label" for="languageSelect">
            Broadcast Language
          </label>
          <select
            id="languageSelect"
            class="control-select"
            value={props.language}
            onChange={(e) => props.onLanguageChange(e.currentTarget.value)}
          >
            <option value="en">English</option>
            <option value="es">Spanish</option>
            <option value="fr">French</option>
            <option value="ar">Arabic</option>
            <option value="hi">Hindi</option>
            <option value="ja">Japanese</option>
          </select>
        </div>

        <div class="controls-actions">
          <button
            type="button"
            id="themeToggle"
            class="toolbar-btn"
            aria-pressed={props.theme === "dark"}
            aria-label={`Switch to ${props.theme === "dark" ? "light" : "dark"} theme`}
            onClick={props.onToggleTheme}
          >
            <Show
              when={props.theme === "dark"}
              fallback={
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linejoin="round"
                  />
                </svg>
              }
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="4.5" stroke="currentColor" stroke-width="2" />
                <path
                  d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                />
              </svg>
            </Show>
            <span>{props.theme === "dark" ? "Dark" : "Light"}</span>
          </button>

          <button
            type="button"
            id="refreshDataBtn"
            class="toolbar-btn"
            disabled={props.refreshing}
            onClick={props.onRefresh}
            aria-label="Refresh public weather, alerts, and transit feeds"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              class={props.refreshing ? "spin" : ""}
            >
              <path
                d="M20 11a8 8 0 1 0 1.3 4.4M20 4v7h-7"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>{props.refreshing ? "Refreshing…" : "Refresh Data"}</span>
          </button>

          <div
            class={`mode-pill ${props.hasLiveFeed ? "hybrid" : "offline"}`}
            role="status"
            aria-live="polite"
            title={
              props.hasLiveFeed
                ? "Verified external feeds connected alongside local operations simulation"
                : "Running local simulation because live public feeds are unavailable or not yet loaded"
            }
          >
            <span class={`status-dot ${props.hasLiveFeed ? "low" : "watch"}`} aria-hidden="true" />
            <span>{props.hasLiveFeed ? "Hybrid: Live + Sim" : "Offline Sim"}</span>
          </div>

          <span class="refresh-meta" aria-live="polite">
            {props.lastRefreshAt ? `Last refresh ${formatClock(props.lastRefreshAt)}` : "Not yet refreshed"}
          </span>
        </div>
      </div>
    </header>
  );
};
