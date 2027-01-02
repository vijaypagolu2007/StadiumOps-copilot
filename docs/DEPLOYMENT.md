# Deployment

StadiumOps Copilot v2.0 is configured for Vercel: Vite builds static assets into `dist/`, and `api/` deploys as Node.js serverless functions.

## Environment Variables

Configure secrets in your hosting provider (Preview / Production). **Never** expose secrets with a `VITE_` prefix or commit `.env` files.

| Variable | Scope | Required | Purpose |
| --- | --- | --- | --- |
| `OPENAI_API_KEY` | Server (`api/plan.js`) | Optional | Enables OpenAI Responses API structured plan generation. When unset, `/api/plan` returns an explicitly labeled `safety-fallback` plan. |
| `OPENAI_MODEL` | Server (`api/plan.js`) | Optional | Overrides the default `gpt-5.4` model. |
| `NWS_USER_AGENT` | Server (`api/alerts.js`) | Recommended | Descriptive contact `User-Agent` sent to `api.weather.gov` (defaults to `StadiumOpsCopilot/2.0 (...)`). |
| `MBTA_API_KEY` | Server (`api/transit.js`) | Optional | Adds `x-api-key` header for higher MBTA GTFS-RT rate limits if needed. |
| `AUDIT_SIGNING_PRIVATE_KEY` | Server (`api/audit.js`) | Required to enable `/api/audit` | HMAC-SHA256 verification secret. `/api/audit` fails closed with HTTP 503 when unset. |
| `VITE_TELEMETRY_WS_URL` | Client (`useOpsStore.ts`) | Optional | Authorized `wss://` (or loopback `ws://`) telemetry stream URL. When unset, telemetry reports `unavailable` and local simulation remains active. |

## Local Development & Preview

Vite mounts all non-underscore handlers in `api/*.js` via Node 24's `createRequire` inside `vite.config.ts`, so both `pnpm dev` and `pnpm preview` serve live `/api/weather`, `/api/alerts`, `/api/transit`, `/api/venue`, `/api/plan`, and `/api/health` endpoints locally.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

To run against the production bundle locally:

```bash
pnpm build
pnpm preview --host 127.0.0.1 --port 4173 --configLoader runner
```

## Release Checklist

1. Run `.\node_modules\.bin\tsc.cmd --noEmit` (or `npx tsc --noEmit`).
2. Run `pnpm lint` (`--max-warnings=0`).
3. Run `pnpm test` (Vitest unit suite + coverage thresholds).
4. Run `pnpm build`.
5. Run `pnpm test:integration --project=chromium` (Playwright + Axe WCAG scans across dark, light, and mobile viewports).
6. Run `pnpm audit --audit-level=moderate` and Trivy filesystem scan (`HIGH,CRITICAL --ignore-unfixed`).
7. Verify on Preview deployment:
   - `boston` shows Weather + NWS + MBTA GTFS-RT; `ny-nj` shows Weather + NWS + GTFS-RT unavailable; `toronto` shows Weather + NWS/GTFS-RT unavailable.
   - Evacuation prompt triggers the abstention banner and disables `Approve & sign`.
   - Local Ed25519 signing works (or fails closed clearly on unsupported browsers).
   - Fallback labeling is explicit when `OPENAI_API_KEY` is unset.
