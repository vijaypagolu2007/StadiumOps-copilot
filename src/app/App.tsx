import { createSignal, onCleanup, onMount } from "solid-js";
import { opsStore, type StoreState } from "@/store/useOpsStore";
import type { VenueId } from "@/shared/types";
import { resolveInitialTheme, toggleTheme, type ThemeMode } from "./theme";
import { Header } from "./components/Header";
import { DataHealthStrip } from "./components/DataHealthStrip";
import { KPIBar } from "./components/KPIBar";
import { HistoryTrendChart, WeatherForecastChart } from "./components/ForecastChart";
import { DigitalTwinPanel } from "./components/DigitalTwinPanel";
import { CopilotPanel } from "./components/CopilotPanel";
import { LiveSignalsPanel } from "./components/LiveSignalsPanel";
import { DecisionBoardPanel } from "./components/DecisionBoardPanel";

export function App() {
  const [state, setState] = createSignal(opsStore.getState());
  const [theme, setTheme] = createSignal<ThemeMode>(resolveInitialTheme());

  const unsubscribe = opsStore.subscribe(setState);

  onMount(() => {
    void opsStore.getState().refreshPublicData();
    opsStore.getState().connectTelemetry();
    onCleanup(() => {
      opsStore.getState().disconnectTelemetry();
      unsubscribe();
    });
  });

  const handleToggleTheme = () => {
    setTheme((prev) => toggleTheme(prev));
  };

  const currentMetrics = () =>
    state().currentMetrics ?? { risk: 62, wait: 11, access: 96, waste: 71 };

  return (
    <div class="app-shell">
      <a class="skip-link" href="#main-content">
        Skip to main content
      </a>

      <Header
        venueId={state().venueId}
        language={state().language}
        theme={theme()}
        refreshing={state().publicFeeds.loading}
        lastRefreshAt={state().publicFeeds.lastRefreshAt}
        hasLiveFeed={state().publicFeeds.feedHealth.liveCount > 0}
        onVenueChange={(id) => {
          void opsStore.getState().setVenue(id as VenueId);
        }}
        onLanguageChange={(lang) => opsStore.getState().setField("language", lang)}
        onToggleTheme={handleToggleTheme}
        onRefresh={() => {
          void opsStore.getState().refreshPublicData();
        }}
      />

      <main id="main-content" class="app-main">
        <DataHealthStrip
          venue={state().venueMetadata}
          weather={state().publicFeeds.weather}
          alerts={state().publicFeeds.alerts}
          transit={state().publicFeeds.transit}
          telemetryStatus={state().telemetryStatus}
          loading={state().publicFeeds.loading}
        />

        <KPIBar
          venue={state().venueMetadata}
          weather={state().publicFeeds.weather}
          alerts={state().publicFeeds.alerts}
          transit={state().publicFeeds.transit}
          telemetryConnected={state().telemetryStatus === "connected"}
          riskScore={currentMetrics().risk}
          riskNote={
            currentMetrics().risk > 75
              ? "Escalate priority (simulated)"
              : "Balanced ingress model."
          }
          waitScore={currentMetrics().wait}
          waitNote={
            currentMetrics().wait > 14
              ? "Queue threshold exceeded."
              : "Blended ingress/concession model."
          }
          accessScore={currentMetrics().access}
          accessNote={
            currentMetrics().access < 90
              ? "Physical backup required."
              : "Step-free path coverage."
          }
          wasteScore={currentMetrics().waste}
          wasteNote={
            currentMetrics().waste < 68
              ? "Diversion below target."
              : "Recycling/compost stream model."
          }
        />

        <LiveSignalsPanel state={state()} />

        <section class="charts-grid" aria-label="Forecast and historical trend charts">
          <WeatherForecastChart
            hourly={state().publicFeeds.weather.data?.hourly ?? []}
            timeZone={state().venueMetadata.timezone}
            provenance={state().publicFeeds.weather.provenance}
            error={state().publicFeeds.weather.error}
          />
          <HistoryTrendChart history={state().history} />
        </section>

        <section class="primary-grid" aria-label="Digital twin and operations copilot">
          <DigitalTwinPanel state={state()} />

          <CopilotPanel
            decision={state().decision}
            mode={state().mode}
            onModeChange={(m) =>
              opsStore.getState().setField("mode", m as StoreState["mode"])
            }
            scenarioId={state().scenarioId}
            onScenarioChange={(s) => opsStore.getState().setField("scenarioId", s)}
            prompt={state().prompt}
            onPromptChange={(p) => opsStore.getState().setField("prompt", p)}
            operatorOverride={state().operatorOverride}
            onOperatorOverrideChange={(o) => opsStore.getState().setField("operatorOverride", o)}
            toggles={{
              corruption: state().corruption,
              cache: state().semanticCacheEnabled,
              apiDegraded: state().apiDegraded,
              lowCompliance: state().lowCompliance,
            }}
            onToggleChange={(key, val) => {
              if (key === "cache") opsStore.getState().setField("semanticCacheEnabled", val);
              else if (key === "corruption") opsStore.getState().setField("corruption", val);
              else if (key === "apiDegraded") opsStore.getState().setField("apiDegraded", val);
              else opsStore.getState().setField("lowCompliance", val);
            }}
            cacheStats={state().cacheStats}
            isGenerating={state().isGenerating}
            llmLatencyMs={state().llmLatencyMs}
            planError={state().planError}
            approvalError={state().approvalError}
            approvalLabel={state().approvalLabel}
            ed25519Supported={state().ed25519Supported}
            externalFlaggedCount={state().externalFeedSecurity.flaggedCount}
            onGenerate={(e) => {
              e.preventDefault();
              void opsStore.getState().generateDecision();
            }}
            onSimulate={() => {
              opsStore.getState().simulateTick();
            }}
            onApprove={() => {
              void opsStore.getState().approveDecision();
            }}
            onRegression={() => {
              opsStore.getState().runRegressionSuite();
            }}
          />
        </section>

        <DecisionBoardPanel state={state()} />
      </main>

      <footer class="footer-note">
        <strong>Provenance &amp; Safety Notice:</strong> Public weather (Open-Meteo), official US alerts (NWS), and Boston transit (MBTA GTFS-RT) are fetched via server-side proxies with TTL caching and explicit freshness metadata. Crowd density, wait times, accessible coverage, waste diversion, and historical sparklines are labeled local simulations unless an authorized WebSocket telemetry stream is configured. Ed25519 approvals create a local signed audit record only and never automatically dispatch personnel or emergency instructions.
      </footer>
    </div>
  );
}
