# Security

## Threat Model & Controls

| Threat | Risk | Implemented Mitigation |
| --- | --- | --- |
| Prompt injection via operator notes | Unsafe guidance or override | `AdversarialScanner` (25+ patterns, canary leak check, rate limiting, semantic scoring) + server-side filter in `api/plan.js` (HTTP 422) |
| Indirect prompt injection via external feeds | Untrusted NWS/GTFS-RT text hijacking copilot | Control-char stripping (`sanitizeExternalText`), Zod v4 `SafeTextSchema`, `AdversarialScanner` redaction in `useOpsStore.ts`, untrusted-data framing in `api/plan.js` system instructions |
| Automated emergency / life-safety directives | Dangerous evacuation/medical instructions | Explicit abstention in both `api/plan.js` and `buildDecision()` (`abstained: true`, `actions: []`, `#approveBtn` disabled) |
| Forged local approval records | Loss of approval accountability | WebCrypto Ed25519 keypair + SHA-256 hash-linked `AuditChain` + `DispatchApi` keyId verification; fails closed if `crypto.subtle` or Ed25519 is unavailable (no simulated-signature bypass) |
| Spoofed / corrupt telemetry | Bad crowd decisions | `TelemetryService` accepts only authorized `wss://` (or loopback `ws://`) URLs, validates frames with Zod v4 `TelemetryFrameSchema`, tracks sequence gaps, and drops out-of-order frames |
| Malformed / oversized GTFS-RT protobuf | Parser crash or DoS | `api/_gtfsRt.js` enforces 8 MB limit, 25k entity cap, 256 sub-item cap, required `FeedHeader`, timestamp bounds (2000–2100), and strict wire-type checks |
| Credential leakage to browser | Exposed API keys | `OPENAI_API_KEY`, `MBTA_API_KEY`, `NWS_USER_AGENT`, and `AUDIT_SIGNING_PRIVATE_KEY` stay strictly server-side in `api/` (never `VITE_*`) |
| XSS via generated/external text | Dashboard compromise | Solid.js text escaping, `SafeTextSchema` (blocks control chars, `<script`, `javascript:`), `safeHttpsUrl()`, and CSP headers in `vercel.json` / `vite.config.ts` |
| Cross-origin API abuse | CSRF against `/api/*` | `requireSameOrigin()` enforced on `POST` endpoints (`api/plan.js`, `api/guardrail.js`, `api/audit.js`, etc.) |
| Supply-chain regressions | Vulnerable dependencies | Exact pinned versions in `package.json`, `pnpm-lock.yaml`, `pnpm audit --audit-level=moderate`, and Trivy filesystem scans |

## Security Headers (`vercel.json`)

Production responses set:

```text
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self' wss://*.stadiumops.fifa2026.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
Permissions-Policy: camera=(), microphone=(), geolocation=(), browsing-topics=()
```

No external font CDNs or client-side analytics trackers are loaded.

## Cryptography Honesty Note

- **Client-side approvals (`AuditChain`)**: Uses browser WebCrypto **Ed25519** signatures with a hash-linked ledger labeled `"local signed approval record — no automated dispatch"`. Keys are generated per browser session (24h TTL) and are not backed by an external KMS or server archive.
- **Server endpoint (`/api/audit`)**: Verifies HMAC-SHA256 using `AUDIT_SIGNING_PRIVATE_KEY` and fails closed with HTTP 503 if unconfigured.

## Honest Limitations

- No SSO / RBAC authentication layer is implemented yet.
- The local in-memory cache (`api/_feedClient.js`) resets per serverless cold start.
- Browser Ed25519 keys are ephemeral and strictly local; production deployment requires HSM/KMS-backed operator identities and immutable server-side audit storage.
- `vercel.json` still includes `'unsafe-inline'` in `script-src` and `style-src`; tightening to nonce/hash CSP is recommended before multi-tenant production use.
