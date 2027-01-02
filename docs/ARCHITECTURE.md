# Architecture

StadiumOps Copilot v2.0 is a hybrid operational command center for FIFA World Cup 2026 venues. It combines **live verified public feeds** (weather, US official alerts, Boston MBTA GTFS-RT transit) with an explicitly labeled **local scenario simulation**, strict **Zod v4 contracts**, **Copilot abstention**, and **local Ed25519 human-in-the-loop approval signing**.

## System Context

```mermaid
flowchart LR
  Operator["Venue Operator"] --> UI["Solid.js Command Center"]
  UI -->|"HTTPS /api/*"| Proxy["Node.js API Proxy (api/*.js / Vercel)"]
  Proxy -->|"GET forecast"| OpenMeteo["Open-Meteo API (16 venues)"]
  Proxy -->|"GET active alerts"| NWS["NWS Alerts API (11 US venues)"]
  Proxy -->|"GET Alerts.pb & VehiclePositions.pb"| MBTA["MBTA GTFS-RT (Boston only)"]
  Proxy -->|"POST Responses API (optional)"| OpenAI["OpenAI API (server-side key)"]
  UI -.->|"Authorized wss:// (optional)"| WS["Venue Edge Telemetry WS"]
  UI -->|"No WS configured"| Sim["Local Scenario Simulator (SIMULATED)"]
```

## Frontend & Core Store Architecture

```mermaid
flowchart TD
  App["App.tsx + Theme (Dark/Light)"] --> Header["Header (grouped 16 venues, theme, refresh)"]
  App --> Health["DataHealthStrip (venue metadata + 4 feed pills)"]
  App --> KPI["KPIBar (Live Context vs SIMULATED Ops)"]
  App --> Charts["ForecastChart (pure-SVG 12h weather + 24pt history)"]
  App --> Twin["DigitalTwinPanel + DigitalTwin SVG"]
  App --> Signals["LiveSignalsPanel (Public Feeds vs Simulated Ops)"]
  App --> Copilot["CopilotPanel (controls, abstention banner, cache)"]
  App --> Board["DecisionBoardPanel (actions, Ed25519 audit, regression)"]

  Store["opsStore (Zustand vanilla)"] --> App
  Store --> PublicClient["PublicDataClient (AbortController + Zod v4)"]
  Store --> PlanClient["PlanClient (/api/plan + fallback)"]
  Store --> Cache["SemanticCache (density-band TTL cache)"]
  Store --> Decision["buildDecision() + Abstention checks"]
  Store --> Scanner["AdversarialScanner + sanitizeExternalText"]
  Store --> Audit["AuditChain (WebCrypto Ed25519) + DispatchApi"]
  Store --> Telemetry["TelemetryService (hardened WSS client)"]
```

## Key Design Decisions

1. **Zero bloated UI/chart dependencies**: All charts (12-hour forecast + 24-point historical trend) and the interactive stadium digital twin are pure SVG components with keyboard navigation (`tabindex="0"`, Enter/Space) and `sr-only` accessible tables.
2. **Strict provenance separation**: Every data point carries `status` (`live`, `simulated`, `historical`, `stale`, `unavailable`) and `quality` (`verified`, `degraded`, `unavailable`, `synthetic`). Unsupported feeds (e.g., NWS for CA/MX, GTFS-RT for 15 non-Boston venues) return explicit HTTP 200 `status: "unavailable"` envelopes instead of fabricated empty results.
3. **Race-free async state**: Both `PublicDataClient.fetchVenuePublicContext()` and `opsStore.setVenue()` pair `AbortController` cancellation with a monotonic `venueRequestId` so slow responses from an earlier venue can never overwrite a newer venue.
4. **Hardened GTFS-RT decoding with zero new deps**: `api/_gtfsRt.js` decodes real protobuf `FeedMessage` payloads using `@protobuf-ts/runtime`'s `BinaryReader` (already a dependency) with size, entity, timestamp, and wire-type bounds.
5. **Defensive LLM & Abstention**:
   - External feed text is treated as untrusted data (sanitized, Zod-validated, scanned by `AdversarialScanner`).
   - Life-safety, evacuation, or medical requests—or missing/corrupt telemetry without verified live context—trigger explicit abstention (`abstained: true`, `actions: []`, `Approve & sign` disabled).
   - `SemanticCache` caches only validated non-fallback, non-abstained responses.
6. **Non-fakeable local approvals**: `AuditChain` uses real browser WebCrypto Ed25519 keys with SHA-256 hash chaining and fails closed if unsupported; the UI explicitly labels records `"local signed approval record — no automated dispatch"`.
7. **Dual-theme accessible design system**: Dark slate (default) and high-contrast daylight Light mode persisted under `stadiumops.theme`, with `tabular-nums`, reduced-motion support, skip-to-content navigation, and responsive breakpoints down to 390px.

## Local Dev/Preview API Parity

`vite.config.ts` mounts all non-underscore `api/*.js` handlers using Node 24's `createRequire(import.meta.url)` inside both `configureServer` and `configurePreviewServer`, keeping Vite 6 `--configLoader runner` warning-free while matching Vercel serverless routes locally.
