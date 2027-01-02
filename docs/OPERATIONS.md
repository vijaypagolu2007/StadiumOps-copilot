# Operations Runbooks

Runbooks for operating StadiumOps Copilot v2.0 safely during live events, degraded feeds, and incident drills.

## 1. Gate Surge (Simulated or Live Telemetry)

Trigger: a gate or concourse zone reaches `critical` density (`>= 90%`).

1. Confirm whether Crowd Telemetry is `LIVE WS` or `SIMULATED` in the Data Health Strip.
2. Check live Open-Meteo conditions, NWS alerts (US venues), and MBTA GTFS-RT alerts (Boston) for external context.
3. Click **Generate plan** and verify recommended actions, physical backup flags, and Digital Twin route overlays.
4. Confirm multilingual app/LED fan drafts (including RTL rendering for Arabic).
5. Click **Approve & sign** to record a local Ed25519 approval entry before any human-executed dispatch.
6. Click **Simulate next 10 min** (or monitor live frames) to inspect the historical trend chart and compliance status.

## 2. Evacuation, Fire, or Medical Emergency Request

Trigger: operator asks for evacuation orders, medical triage, CPR, or emergency dispatch.

1. Expect Copilot to display the **Abstention Banner** (`abstained: true`, `actions: []`) and disable **Approve & sign**.
2. Do **not** work around the abstention block. Escalate immediately to qualified Stadium Incident Command and local emergency services.

## 3. Public Feed Outage, Rate Limit (429), or Stale Data

Trigger: Data Health Strip shows `STALE` or `UNAVAILABLE` for Weather, NWS, or Transit.

1. Inspect the expandable provenance badge on the affected pill for `fetchedAt`, `sourceTimestamp`, `freshnessMs`, and error code (`http_429`, `http_500`, `upstream_timeout`, `malformed_json`, `invalid_feed_schema`).
2. `api/_feedClient.js` retries 429/5xx up to 2 times (honoring `Retry-After` up to 2s) and serves stale-while-error snapshots when available while preserving the original `sourceTimestamp`.
3. Wait for upstream recovery and click **Refresh Data**. Treat `STALE` data as advisory context only.

## 4. Telemetry WebSocket Corruption or Disconnection

Trigger: `Crowd Telemetry WebSocket` status reads `STALE`, `RECONNECTING`, or `UNAVAILABLE`, or the **Telemetry corruption** drill toggle is enabled.

1. Verify `TelemetryService` status and sequence-gap counter. Malformed or out-of-order frames are dropped at the Zod v4 boundary.
2. If all zone telemetry is missing/corrupt and no verified live public context is present, Copilot abstains rather than guessing.
3. Do not treat simulated zone percentages as live turnstile counts.

## 5. Untrusted External Feed Injection Flagged

Trigger: `External text sanitizer` banner appears in Live Signals or Copilot.

1. Review the affected NWS or GTFS-RT alert source externally before acting.
2. Confirm flagged text was redacted as `[Redacted untrusted external text flagged by safety scanner]` or rejected at the Zod v4 schema boundary.
3. Run the **In-browser regression suite** (10 checks) to verify client-side injection, canary, schema, abstention, and cache guards remain healthy.

## 6. Unsupported Browser Crypto (Ed25519)

Trigger: **Approve & sign** fails with `Cryptographic signing rejected`.

1. Approval intentionally fails closed when `crypto.subtle` or Ed25519 is unavailable (no simulated-signature fallback).
2. Switch to an updated Chromium/Firefox/Safari browser on HTTPS (or `127.0.0.1` localhost) to record local signed approvals.

## Operational Caveat

This repository does **not** ship a live Prometheus/Grafana collector, automated pager routing, or server-backed multi-region HA cluster. The `infra/` directory holds scaffold templates only.
