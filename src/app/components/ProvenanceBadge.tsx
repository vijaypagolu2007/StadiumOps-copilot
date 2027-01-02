import { Component, Show } from "solid-js";
import type { DataProvenance, DataStatus } from "@/shared/dataTypes";

const STATUS_META: Record<DataStatus, { label: string; ariaLabel: string }> = {
  live: { label: "LIVE", ariaLabel: "Live verified external data" },
  simulated: { label: "SIMULATED", ariaLabel: "Simulated local operations model" },
  historical: { label: "HISTORICAL", ariaLabel: "Historical series recorded from session" },
  stale: { label: "STALE", ariaLabel: "Stale cached data awaiting refresh" },
  unavailable: { label: "UNAVAILABLE", ariaLabel: "Feed unavailable or unsupported" },
};

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function formatFreshness(ms: number | null | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < MS_PER_SECOND) return "<1s ago";
  if (ms < MS_PER_MINUTE) return `${Math.round(ms / MS_PER_SECOND)}s ago`;
  if (ms < MS_PER_HOUR) return `${Math.round(ms / MS_PER_MINUTE)}m ago`;
  return `${(ms / MS_PER_HOUR).toFixed(1)}h ago`;
}

export function formatClock(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 19);
  }
}

const StatusIcon: Component<{ status: DataStatus }> = (props) => (
  <svg
    width="11"
    height="11"
    viewBox="0 0 12 12"
    aria-hidden="true"
    style="flex: 0 0 auto;"
  >
    <Show when={props.status === "live"}>
      <circle cx="6" cy="6" r="4" fill="currentColor" />
    </Show>
    <Show when={props.status === "simulated"}>
      <rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6" />
      <circle cx="6" cy="6" r="1.4" fill="currentColor" />
    </Show>
    <Show when={props.status === "historical"}>
      <circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" stroke-width="1.4" />
      <path d="M6 3.5V6l2 1.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
    </Show>
    <Show when={props.status === "stale"}>
      <path d="M6 1.5L11 10H1Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
      <path d="M6 4.7v2.4M6 8.5v.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
    </Show>
    <Show when={props.status === "unavailable"}>
      <circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" stroke-width="1.4" />
      <path d="M3.2 8.8L8.8 3.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
    </Show>
  </svg>
);

export interface ProvenanceBadgeProps {
  status: DataStatus;
  label?: string | undefined;
  provenance?: DataProvenance | undefined;
  expandable?: boolean | undefined;
}

export const ProvenanceBadge: Component<ProvenanceBadgeProps> = (props) => {
  const meta = () => STATUS_META[props.status];
  const displayLabel = () => props.label ?? meta().label;
  const isExpandable = () => Boolean(props.expandable && props.provenance);

  return (
    <Show
      when={isExpandable()}
      fallback={
        <span
          class={`prov-badge ${props.status}`}
          aria-label={meta().ariaLabel}
          title={props.provenance?.note ?? meta().ariaLabel}
        >
          <StatusIcon status={props.status} />
          <span>{displayLabel()}</span>
        </span>
      }
    >
      <details class="prov-details">
        <summary
          class={`prov-badge interactive ${props.status}`}
          aria-label={`${meta().ariaLabel}. Click to inspect source provenance`}
        >
          <StatusIcon status={props.status} />
          <span>{displayLabel()}</span>
        </summary>
        <Show when={props.provenance}>
          {(prov) => (
            <div class="prov-drawer">
              <dl>
                <dt>Source</dt>
                <dd>{prov().source}</dd>
                <dt>Quality</dt>
                <dd>{prov().quality}</dd>
                <dt>Fetched</dt>
                <dd>{formatClock(prov().fetchedAt)}</dd>
                <dt>Source TS</dt>
                <dd>{formatClock(prov().sourceTimestamp)}</dd>
                <dt>Freshness</dt>
                <dd>{formatFreshness(prov().freshnessMs)}</dd>
                <dt>Unit</dt>
                <dd>{prov().unit || "—"}</dd>
                <dt>TTL</dt>
                <dd>{Math.round(prov().ttlMs / MS_PER_SECOND)}s</dd>
              </dl>
              <Show when={prov().note}>
                <p style="margin: 4px 0 0; color: var(--text-muted); font-size: 0.75rem;">
                  {prov().note}
                </p>
              </Show>
              <Show when={isSafeHttpUrl(prov().sourceUrl)}>
                <a
                  href={prov().sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style="font-size: 0.75rem; font-weight: 600;"
                >
                  Open source attribution ↗
                </a>
              </Show>
            </div>
          )}
        </Show>
      </details>
    </Show>
  );
};
