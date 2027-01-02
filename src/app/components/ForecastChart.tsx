import { Component, createMemo, createSignal, For, Show } from "solid-js";
import type { DataProvenance, WeatherForecastPoint } from "@/shared/dataTypes";
import { ProvenanceBadge } from "./ProvenanceBadge";

export interface HistoryPoint {
  tick: number;
  timestamp: string;
  risk: number;
  wait: number;
  access: number;
  waste: number;
}

const CHART_WIDTH = 560;
const CHART_HEIGHT = 188;
const PAD_LEFT = 42;
const PAD_RIGHT = 38;
const PAD_TOP = 16;
const PAD_BOTTOM = 30;
const INNER_W = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const INNER_H = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

const HIST_WIDTH = 440;
const HIST_HEIGHT = 188;
const HIST_INNER_W = HIST_WIDTH - PAD_LEFT - PAD_RIGHT;

function formatHourLabel(iso: string, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(11, 16) || "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      ...(timeZone ? { timeZone } : {}),
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

export interface WeatherForecastChartProps {
  hourly: readonly WeatherForecastPoint[];
  timeZone?: string | undefined;
  provenance?: DataProvenance | undefined;
  error?: string | undefined;
}

export const WeatherForecastChart: Component<WeatherForecastChartProps> = (props) => {
  const [activeIndex, setActiveIndex] = createSignal(0);

  const points = createMemo(() => props.hourly.slice(0, 12));

  const bounds = createMemo(() => {
    const pts = points();
    if (!pts.length) return { minT: 0, maxT: 30, spanT: 30 };
    const temps = pts.map((p) => p.temperatureC);
    const minRaw = Math.min(...temps);
    const maxRaw = Math.max(...temps);
    const minT = Math.floor(minRaw - 2);
    const maxT = Math.ceil(maxRaw + 2);
    return { minT, maxT, spanT: Math.max(4, maxT - minT) };
  });

  const xFor = (idx: number, total: number) => {
    if (total <= 1) return PAD_LEFT + INNER_W / 2;
    return PAD_LEFT + (idx / (total - 1)) * INNER_W;
  };

  const yForTemp = (temp: number) => {
    const { minT, spanT } = bounds();
    return PAD_TOP + INNER_H - ((temp - minT) / spanT) * INNER_H;
  };

  const yForPrecip = (prob: number) => {
    const clamped = Math.max(0, Math.min(100, prob));
    return PAD_TOP + INNER_H - (clamped / 100) * INNER_H;
  };

  const tempPath = createMemo(() => {
    const pts = points();
    return pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${xFor(idx, pts.length).toFixed(1)} ${yForTemp(p.temperatureC).toFixed(1)}`)
      .join(" ");
  });

  const activePoint = createMemo(() => {
    const pts = points();
    if (!pts.length) return null;
    const safeIdx = Math.min(Math.max(0, activeIndex()), pts.length - 1);
    return pts[safeIdx] ?? null;
  });

  const yTicks = createMemo(() => {
    const { minT, maxT } = bounds();
    const mid = Math.round((minT + maxT) / 2);
    return [maxT, mid, minT];
  });

  const status = () => props.provenance?.status ?? (points().length > 0 ? "live" : "unavailable");

  return (
    <article class="panel" aria-label="12-hour weather forecast chart">
      <div class="panel-header">
        <div class="panel-title-wrap">
          <div class="panel-title-line">
            <h2 class="panel-title">12-Hour Weather Forecast</h2>
            <ProvenanceBadge
              status={status()}
              provenance={props.provenance}
              expandable={Boolean(props.provenance)}
            />
          </div>
          <p class="panel-subtitle">
            Open-Meteo hourly temperature (°C), precipitation probability (%), and wind speed (km/h).
          </p>
        </div>
        <div class="chart-legend" aria-hidden="true">
          <span class="chart-legend-item">
            <i class="legend-line" style="background: var(--accent);"></i>
            Temp (°C)
          </span>
          <span class="chart-legend-item">
            <i class="legend-bar" style="background: var(--info-strong); opacity: 0.55;"></i>
            Precip (%)
          </span>
        </div>
      </div>

      <div class="panel-body">
        <Show
          when={points().length > 0}
          fallback={
            <div class="empty-state" role="status">
              <strong>Hourly forecast unavailable</strong>
              <span>
                {props.error ??
                  "Open-Meteo hourly series has not loaded or is temporarily unreachable. No synthetic weather data is substituted."}
              </span>
            </div>
          }
        >
          <svg
            class="chart-svg"
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            role="group"
            aria-label="Open-Meteo 12-hour temperature and precipitation probability forecast"
          >
            {/* Horizontal grid lines */}
            <For each={yTicks()}>
              {(tick) => (
                <g>
                  <line
                    class="chart-gridline"
                    x1={PAD_LEFT}
                    x2={CHART_WIDTH - PAD_RIGHT}
                    y1={yForTemp(tick)}
                    y2={yForTemp(tick)}
                  />
                  <text
                    class="chart-axis-text"
                    x={PAD_LEFT - 6}
                    y={yForTemp(tick) + 4}
                    text-anchor="end"
                  >
                    {tick}°
                  </text>
                </g>
              )}
            </For>

            {/* Right axis precipitation ticks */}
            <For each={[100, 50, 0]}>
              {(pct) => (
                <text
                  class="chart-axis-text"
                  x={CHART_WIDTH - PAD_RIGHT + 6}
                  y={yForPrecip(pct) + 4}
                  text-anchor="start"
                >
                  {pct}%
                </text>
              )}
            </For>

            {/* Precipitation probability bars */}
            <For each={points()}>
              {(pt, idx) => {
                const prob = pt.precipitationProbabilityPercent ?? 0;
                const barW = Math.max(8, INNER_W / Math.max(points().length, 1) - 10);
                const cx = xFor(idx(), points().length);
                const y = yForPrecip(prob);
                const h = Math.max(0, PAD_TOP + INNER_H - y);
                return (
                  <rect
                    class={`chart-bar-precip${activeIndex() === idx() ? " active" : ""}`}
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={h}
                    rx="2"
                  />
                );
              }}
            </For>

            {/* Temperature line */}
            <path class="chart-line-temp" d={tempPath()} />

            {/* Interactive focusable points */}
            <For each={points()}>
              {(pt, idx) => {
                const cx = xFor(idx(), points().length);
                const cy = yForTemp(pt.temperatureC);
                const label = `${formatHourLabel(pt.time, props.timeZone)}: ${pt.temperatureC.toFixed(1)}°C, precip probability ${pt.precipitationProbabilityPercent ?? "N/A"}%, wind ${pt.windSpeedKmh.toFixed(1)} km/h, ${pt.weatherLabel}`;
                return (
                  <g>
                    <circle
                      class="chart-dot"
                      cx={cx}
                      cy={cy}
                      r={activeIndex() === idx() ? 6 : 4}
                      fill={activeIndex() === idx() ? "var(--info-strong)" : "var(--accent)"}
                      tabindex={0}
                      role="button"
                      aria-label={label}
                      onMouseEnter={() => setActiveIndex(idx())}
                      onFocus={() => setActiveIndex(idx())}
                      onClick={() => setActiveIndex(idx())}
                    />
                    <Show when={idx() % 3 === 0 || idx() === points().length - 1}>
                      <text
                        class="chart-axis-text"
                        x={cx}
                        y={CHART_HEIGHT - 8}
                        text-anchor="middle"
                      >
                        {formatHourLabel(pt.time, props.timeZone)}
                      </text>
                    </Show>
                  </g>
                );
              }}
            </For>
          </svg>

          <Show when={activePoint()}>
            {(pt) => (
              <div class="chart-readout" aria-live="polite">
                <span>
                  <strong>{formatHourLabel(pt().time, props.timeZone)}</strong> · {pt().weatherLabel}
                </span>
                <span class="mono">
                  {pt().temperatureC.toFixed(1)} °C · Precip{" "}
                  {pt().precipitationProbabilityPercent ?? "—"}% ({pt().precipitationMm.toFixed(1)} mm) · Wind{" "}
                  {pt().windSpeedKmh.toFixed(1)} km/h
                </span>
              </div>
            )}
          </Show>

          <div class="sr-only">
            <table>
              <caption>Open-Meteo 12-hour forecast table</caption>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Temperature (°C)</th>
                  <th>Precip Prob (%)</th>
                  <th>Wind (km/h)</th>
                  <th>Condition</th>
                </tr>
              </thead>
              <tbody>
                <For each={points()}>
                  {(pt) => (
                    <tr>
                      <td>{formatHourLabel(pt.time, props.timeZone)}</td>
                      <td>{pt.temperatureC.toFixed(1)}</td>
                      <td>{pt.precipitationProbabilityPercent ?? "N/A"}</td>
                      <td>{pt.windSpeedKmh.toFixed(1)}</td>
                      <td>{pt.weatherLabel}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </div>
    </article>
  );
};

export interface HistoryTrendChartProps {
  history: readonly HistoryPoint[];
}

export const HistoryTrendChart: Component<HistoryTrendChartProps> = (props) => {
  const [activeIndex, setActiveIndex] = createSignal(0);
  const series = createMemo(() => props.history.slice(-24));

  const xFor = (idx: number, total: number) => {
    if (total <= 1) return PAD_LEFT + HIST_INNER_W / 2;
    return PAD_LEFT + (idx / (total - 1)) * HIST_INNER_W;
  };

  const yForRisk = (risk: number) => {
    const clamped = Math.max(0, Math.min(100, risk));
    return PAD_TOP + INNER_H - (clamped / 100) * INNER_H;
  };

  const yForWait = (wait: number) => {
    const maxWait = Math.max(25, ...series().map((p) => p.wait));
    return PAD_TOP + INNER_H - (Math.max(0, wait) / maxWait) * INNER_H;
  };

  const riskPath = createMemo(() => {
    const pts = series();
    return pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${xFor(idx, pts.length).toFixed(1)} ${yForRisk(p.risk).toFixed(1)}`)
      .join(" ");
  });

  const waitPath = createMemo(() => {
    const pts = series();
    return pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${xFor(idx, pts.length).toFixed(1)} ${yForWait(p.wait).toFixed(1)}`)
      .join(" ");
  });

  const selectedPoint = createMemo(() => {
    const pts = series();
    if (!pts.length) return null;
    const idx = activeIndex() < pts.length ? activeIndex() : pts.length - 1;
    return pts[idx] ?? pts[pts.length - 1] ?? null;
  });

  const maxWaitAxis = createMemo(() => Math.max(25, ...series().map((p) => p.wait)));

  return (
    <article class="panel" aria-label="Simulated operations history trend">
      <div class="panel-header">
        <div class="panel-title-wrap">
          <div class="panel-title-line">
            <h2 class="panel-title">Simulated History Trend</h2>
            <ProvenanceBadge status="historical" label="HISTORICAL · SIMULATED" />
          </div>
          <p class="panel-subtitle">
            Local ring buffer (last {series().length}/24 ticks) of simulated crowd risk and fan wait.
          </p>
        </div>
        <div class="chart-legend" aria-hidden="true">
          <span class="chart-legend-item">
            <i class="legend-line" style="background: var(--bar-high);"></i>
            Risk (/100)
          </span>
          <span class="chart-legend-item">
            <i class="legend-line" style="background: var(--info-strong);"></i>
            Wait (min)
          </span>
        </div>
      </div>

      <div class="panel-body">
        <Show
          when={series().length >= 2}
          fallback={
            <div class="empty-state" role="status">
              <strong>Collecting simulated history</strong>
              <span>
                Click <em>Simulate next 10 min</em> or wait for local ticks to populate the ring buffer trend.
              </span>
            </div>
          }
        >
          <svg
            class="chart-svg"
            viewBox={`0 0 ${HIST_WIDTH} ${HIST_HEIGHT}`}
            role="group"
            aria-label="Simulated crowd risk and fan wait time trend across ticks"
          >
            <For each={[100, 50, 0]}>
              {(val) => (
                <g>
                  <line
                    class="chart-gridline"
                    x1={PAD_LEFT}
                    x2={HIST_WIDTH - PAD_RIGHT}
                    y1={yForRisk(val)}
                    y2={yForRisk(val)}
                  />
                  <text
                    class="chart-axis-text"
                    x={PAD_LEFT - 6}
                    y={yForRisk(val) + 4}
                    text-anchor="end"
                  >
                    {val}
                  </text>
                </g>
              )}
            </For>

            <text class="chart-axis-text" x={HIST_WIDTH - PAD_RIGHT + 6} y={PAD_TOP + 4}>
              {Math.round(maxWaitAxis())}m
            </text>
            <text class="chart-axis-text" x={HIST_WIDTH - PAD_RIGHT + 6} y={PAD_TOP + INNER_H + 4}>
              0m
            </text>

            <path class="chart-line-risk" d={riskPath()} />
            <path class="chart-line-wait" d={waitPath()} />

            <For each={series()}>
              {(pt, idx) => {
                const cx = xFor(idx(), series().length);
                const cy = yForRisk(pt.risk);
                return (
                  <g>
                    <circle
                      class="chart-dot"
                      cx={cx}
                      cy={cy}
                      r={activeIndex() === idx() ? 5.5 : 3.2}
                      fill={activeIndex() === idx() ? "var(--bar-high)" : "var(--surface-1)"}
                      stroke="var(--bar-high)"
                      tabindex={0}
                      role="button"
                      aria-label={`Tick ${pt.tick}: simulated risk ${pt.risk}/100, fan wait ${pt.wait} min, access ${pt.access}%, waste ${pt.waste}%`}
                      onMouseEnter={() => setActiveIndex(idx())}
                      onFocus={() => setActiveIndex(idx())}
                      onClick={() => setActiveIndex(idx())}
                    />
                    <Show when={idx() === 0 || idx() === series().length - 1}>
                      <text class="chart-axis-text" x={cx} y={HIST_HEIGHT - 8} text-anchor="middle">
                        T{pt.tick}
                      </text>
                    </Show>
                  </g>
                );
              }}
            </For>
          </svg>

          <Show when={selectedPoint()}>
            {(pt) => (
              <div class="chart-readout" aria-live="polite">
                <span>
                  <strong>Tick {pt().tick}</strong> · Simulated
                </span>
                <span class="mono">
                  Risk {pt().risk}/100 · Wait {pt().wait}m · Access {pt().access}% · Waste {pt().waste}%
                </span>
              </div>
            )}
          </Show>

          <div class="sr-only">
            <table>
              <caption>Simulated history trend data</caption>
              <thead>
                <tr>
                  <th>Tick</th>
                  <th>Risk (/100)</th>
                  <th>Wait (min)</th>
                  <th>Access (%)</th>
                  <th>Waste (%)</th>
                </tr>
              </thead>
              <tbody>
                <For each={series()}>
                  {(pt) => (
                    <tr>
                      <td>{pt.tick}</td>
                      <td>{pt.risk}</td>
                      <td>{pt.wait}</td>
                      <td>{pt.access}</td>
                      <td>{pt.waste}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </div>
    </article>
  );
};
