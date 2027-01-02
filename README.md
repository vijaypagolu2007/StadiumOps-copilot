# StadiumOps Copilot v2.0

A World Cup 2026 venue operations command center pairing **verified live public data** (weather, US official alerts, Boston MBTA GTFS-RT protobuf transit) with an explicitly labeled **local scenario simulator**, **Zod v4 contracts**, **safety abstention**, and **local Ed25519 human-in-the-loop approval signing**.

![StadiumOps Copilot v2.0 animated walkthrough](docs/screenshots/dashboard-demo.gif)

## What v2.0 Ships

- **Verified public feeds with provenance (`LIVE` / `STALE` / `UNAVAILABLE` / `SIMULATED` / `HISTORICAL`)**
  - Open-Meteo current conditions + 12-hour forecast for all 16 host venues (`GET /api/weather?venueId=`).
  - National Weather Service active alerts for the 11 US host venues (`GET /api/alerts?venueId=`); the 5 CA/MX venues honestly return HTTP 200 `status: "unavailable"`.
  - Real MBTA GTFS-RT protobuf decoding (`Alerts.pb` + `VehiclePositions.pb`) via `@protobuf-ts/runtime` `BinaryReader` for Boston (`GET /api/transit?venueId=boston`); the other 15 venues return HTTP 200 `status: "unavailable"`.
  - Hardened `api/_feedClient.js`: bounded TTL cache (64 entries), in-flight dedup, 6s timeout, max 2 retries on 429/5xx (honoring `Retry-After` up to 2s), and stale-while-error fallback preserving original `sourceTimestamp`.
- **Race-free state & hardened telemetry**
  - `PublicDataClient` + `useOpsStore` cancel superseded venue fetches with `AbortController` and a monotonic `venueRequestId` so slow responses never overwrite newer venue selections.
  - `TelemetryService` connects only to authorized `wss://` (or loopback `ws://`) URLs, validates frames with Zod v4, tracks sequence gaps, retries with bounded backoff + jitter, and runs a stale watchdog. Defaults to `unavailable` (simulation active).
- **Accessible dual-theme command center (zero chart/UI dependencies)**
  - Dark slate (default) and daylight Light themes persisted in `localStorage` (`stadiumops.theme`), `tabular-nums`, skip link, responsive layout down to `390x844` (zero horizontal overflow), and zero Axe violations across Dark, Light, and Mobile viewports.
  - Pure-SVG 12-hour weather chart, 24-point historical simulated tick sparkline, and keyboard-focusable architectural Digital Twin (`tabindex="0"`, Enter/Space).
- **Human-in-the-loop safety controls**
  - Untrusted external NWS/GTFS-RT text is stripped of control characters, validated by Zod v4 `SafeTextSchema`, and scanned by `AdversarialScanner`.
  - Explicit **abstention** (`abstained: true`, `actions: []`, `Approve & sign` disabled) on evacuation, fire, or medical requests—or missing/corrupt telemetry without verified live context.
  - Real WebCrypto **Ed25519** `AuditChain` signing with SHA-256 hash chaining (fails closed when unsupported), clearly labeled `local signed approval record — no automated dispatch`.
  - Wired `SemanticCache` (caches validated non-fallback, non-abstained plans only), deterministic `simulateTick()` ring buffer, fan message copy feedback, and a 10-check in-browser regression suite.

## Architecture

```mermaid
flowchart LR
  Operator["Venue Operator"] --> UI["Solid.js Command Center"]
  UI -->|"HTTPS /api/*"| Proxy["Node.js API Proxy (api/*.js / Vercel)"]
  Proxy --> OpenMeteo["Open-Meteo (16 venues)"]
  Proxy --> NWS["NWS Alerts (11 US venues)"]
  Proxy --> MBTA["MBTA GTFS-RT (Boston only)"]
  Proxy -.->|"Optional server-side key"| OpenAI["OpenAI Responses API"]
  UI -.->|"Optional authorized wss://"| WS["Edge Telemetry WS"]
  UI -->|"Default when WS unset"| Sim["Local Simulator (SIMULATED)"]
```

Detailed documentation:
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system context, store/component flow, design decisions
- [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) — endpoints, caching, protobuf bounds, full provenance schema
- [docs/SECURITY.md](docs/SECURITY.md) — threat model, CSP headers, Ed25519 vs HMAC notes, limits
- [docs/OPERATIONS.md](docs/OPERATIONS.md) — incident, abstention, outage, and crypto runbooks
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — environment variables, local dev/preview parity, release checklist

## Quick Start

Requires Node.js `24.x` and `pnpm@11.7.0`.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

`vite.config.ts` mounts all `api/*.js` handlers locally in both `pnpm dev` and `pnpm preview --configLoader runner`, so live weather, alerts, transit, and plan fallback routes work out of the box without API keys. Optional environment variables (`OPENAI_API_KEY`, `OPENAI_MODEL`, `NWS_USER_AGENT`, `MBTA_API_KEY`, `AUDIT_SIGNING_PRIVATE_KEY`, `VITE_TELEMETRY_WS_URL`) are documented in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Verification Commands

```bash
.\node_modules\.bin\tsc.cmd --noEmit   # Windows PowerShell (or npx tsc --noEmit)
pnpm lint                              # eslint . --max-warnings=0
pnpm build                             # production bundle to dist/
pnpm test                              # Vitest unit tests + v8 coverage
pnpm test:integration --project=chromium  # Playwright + Axe WCAG scans
pnpm audit --audit-level=moderate
```

Latest verified run (Windows / Node v24.14.1 / Chromium):
- Typecheck: `0` errors · ESLint: `0` errors, `0` warnings
- Unit tests: `12/12` files, `164/164` tests passed (`91.01%` stmts, `83.01%` branch, `96.22%` funcs, `91.84%` lines)
- Playwright Chromium: `6/6` passed (`19.4s`), `0` Axe violations (Dark, Light, Mobile `390x844`)
- Security: `pnpm audit --audit-level=moderate` (`0` vulnerabilities), Trivy v0.70.0 `fs . --severity HIGH,CRITICAL --ignore-unfixed` (`0` vulnerabilities prod & `--include-dev-deps`)

## 16-Venue Data Coverage

| Region / Group | Venues | Weather (Open-Meteo) | Alerts (NWS) | Transit (GTFS-RT) |
| --- | --- | --- | --- | --- |
| US · Full Public Trio | `boston` (Gillette Stadium) | Live (5m TTL) | Live (2m TTL) | Live MBTA (60s TTL) |
| US · Weather + Alerts | `ny-nj`, `philadelphia`, `miami`, `dallas`, `kansas`, `houston`, `atlanta`, `seattle`, `sf-bay`, `los-angeles` | Live (5m TTL) | Live (2m TTL) | Unavailable |
| CA / MX · Weather Only | `toronto`, `vancouver`, `monterrey`, `mexico-city`, `guadalajara` | Live (5m TTL) | Unavailable | Unavailable |

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) for the complete per-venue metadata table (official FIFA names, commercial names, host areas, tournament net vs standard capacities, roof types, and attribution URLs).

## Benchmarks (Measured)

**Production bundle (excluding `.map` files, decimal kB = 1,000 B):**

| Build | Total Raw | Total Gzip | Breakdown |
| --- | --- | --- | --- |
| Before (v1.0 baseline) | `87.05 kB` | `30.65 kB` | Baseline single-theme prototype |
| After (v2.0) | `348.59 kB` | `105.96 kB` | `index-IL1IeUVg.js` `212.10 kB` (`68.41 kB` gz), `ops-core-CzR4oNe_.js` `95.79 kB` (`27.24 kB` gz), `index-DKsoTeTm.css` `32.14 kB` (`6.66 kB` gz), `solid-runtime-DwRs5NwI.js` `7.60 kB` (`3.13 kB` gz), `index.html` `0.97 kB` (`0.52 kB` gz) |

*Note: Bundle growth reflects bundling Zod v4 runtime validation, dual-theme CSS, pure-SVG charts, verified 16-venue metadata, and hardened client logic with zero external CDN fonts or chart libraries.*

**Live API proxy latency (measured via `vite preview --configLoader runner`):**

| Endpoint | Cold (`X-Feed-Cache`) | Cached (`X-Feed-Cache`) |
| --- | --- | --- |
| `GET /api/weather?venueId=boston` | `719.1 ms` (`miss`) | `1.5 ms` (`hit`) |
| `GET /api/alerts?venueId=boston` | `477.2 ms` (`miss`) | `2.5 ms` (`hit`) |
| `GET /api/transit?venueId=boston` | `720.1 ms` (`miss`) | `2.0 ms` (`hit`) |
| `GET /api/alerts?venueId=toronto` | `1.2 ms` (`unsupported`) | `1.0 ms` (`unsupported`) |
| `GET /api/transit?venueId=ny-nj` | `1.0 ms` (`unsupported`) | `0.7 ms` (`unsupported`) |

## Before / After Screenshots

| Before (Desktop Fold) | After (Desktop Dark · NY/NJ) |
| --- | --- |
| ![Before desktop fold](docs/screenshots/before-desktop-fold.png) | ![After desktop dark NY/NJ](docs/screenshots/after-desktop-dark.png) |

| After (Desktop Dark · Boston MBTA GTFS-RT) | After (Desktop Light · Boston) |
| --- | --- |
| ![After desktop Boston GTFS-RT](docs/screenshots/after-desktop-boston-gtfs.png) | ![After desktop light](docs/screenshots/after-desktop-light.png) |

| Before (Mobile) | After (Mobile Dark · 390×844) |
| --- | --- |
| ![Before mobile](docs/screenshots/before-mobile.png) | ![After mobile dark](docs/screenshots/after-mobile-dark.png) |

## Honest Limitations

- **Internal crowd telemetry is simulated by default**: Zone densities, queue waits, accessible route coverage, waste diversion, and sustainability pulse are synthetic unless `VITE_TELEMETRY_WS_URL` points to an authorized live WebSocket gateway.
- **Partial external feed coverage**: NWS alerts cover the 11 US venues only; keyless GTFS-RT transit is currently integrated only for Boston (MBTA).
- **Local approval ledger only**: Browser Ed25519 keys are ephemeral (24h TTL) and stored locally with no server-side KMS, SSO/RBAC, or immutable cloud audit archive.
- **In-memory API cache**: `api/_feedClient.js` cache resets on serverless cold starts.
- **CSP hardening backlog**: `vercel.json` still allows `'unsafe-inline'` for `script-src` and `style-src`; nonce/hash CSP is recommended for multi-tenant production.
- **No live AI call tested without key**: `OPENAI_API_KEY` is intentionally unset in this workspace, so `/api/plan` runs in `safety-fallback` (and `abstention`) mode unless configured.
