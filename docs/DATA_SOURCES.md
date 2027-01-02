# Data Sources & Venue Coverage

StadiumOps Copilot v2.0 separates **verified external public feeds** from **simulated internal stadium operations**. No mock weather, fake alert, or fabricated transit count is presented as live data.

## Provenance Model

Every external feed response conforms to `FeedEnvelope<T>` ([src/shared/dataTypes.ts](../src/shared/dataTypes.ts)):

- `status`: `"live" | "simulated" | "historical" | "stale" | "unavailable"`
- `quality`: `"verified" | "degraded" | "unavailable" | "synthetic"`
- `source`, `sourceUrl`, `fetchedAt`, `sourceTimestamp`, `ttlMs`, `freshnessMs`, `unit`, `note?`

Client-side `applyClientFreshness()` downgrades cached or delayed snapshots whose `freshnessMs > ttlMs` from `live` to `stale` (`quality: "degraded"`).

## External Public Feed Endpoints

| Feed | Proxy Route | Upstream Source | Auth | Server TTL | Retries / Timeout | Coverage |
| --- | --- | --- | --- | --- | --- | --- |
| Weather (current + 12h hourly) | `GET /api/weather?venueId=` | Open-Meteo Forecast API (`api.open-meteo.com/v1/forecast`) | None | 5 min | Max 2 retries (429/5xx, `Retry-After` cap 2s), 6s timeout | All 16 venues |
| Official Weather Alerts | `GET /api/alerts?venueId=` | National Weather Service (`api.weather.gov/alerts/active`) | Descriptive `User-Agent` server-side | 2 min | Max 2 retries (429/5xx, `Retry-After` cap 2s), 6s timeout | 11 US venues only; 5 CA/MX return HTTP 200 `status: "unavailable"` |
| Transit (GTFS-RT protobuf) | `GET /api/transit?venueId=` | MBTA `Alerts.pb` + `VehiclePositions.pb` (`cdn.mbta.com/realtime/`) | Optional `MBTA_API_KEY` server-side | 60 s | 0 retries (bundled fetch), 6s timeout each | Boston (`boston`) only; other 15 return HTTP 200 `status: "unavailable"` |
| Venue Metadata | `GET /api/venue[?venueId=]` | Verified FIFA tournament net capacities + coordinates (`api/_venues.js` & `src/shared/venueMetadata.ts`) | None | Static | N/A | All 16 venues |

## Server-Side Hardening (`api/_feedClient.js` & `api/_gtfsRt.js`)

- Bounded in-memory TTL cache (max 64 entries) with concurrent in-flight request deduplication.
- Stale-while-error fallback: preserves original `sourceTimestamp`, flips `status: "stale"` and `quality: "degraded"`, and attaches an error code.
- GTFS-RT decoding uses `@protobuf-ts/runtime` `BinaryReader` directly (no extra dependencies), enforcing an 8 MB payload cap, entity/sub-item caps, timestamp plausibility checks (years 2000–2100), required `FeedHeader`, and strict wire-type verification.
- All external alert/transit text is treated as **untrusted data**, stripped of control characters, validated by Zod v4 `SafeTextSchema`, and scanned by `AdversarialScanner`.

## Simulated Internal Operations

Without an authorized `VITE_TELEMETRY_WS_URL` WebSocket endpoint, the following remain explicitly badged `SIMULATED` (`quality: "synthetic"`) or `HISTORICAL`:

- Zone crowd density percentages (7 zones per venue)
- Crowd risk score, fan wait time, accessible route coverage, waste diversion
- Sustainability pulse (bottles avoided, power headroom, refill wait)
- Edge threshold alerts and 24-point historical tick ring buffer

## 16-Venue Coverage Matrix

Capacities show FIFA tournament net seating (`capacity`) alongside standard club/league capacity (`standardCapacity`). All coordinates are WGS84.

| `venueId` | Official FIFA Name | Commercial Name | Host Area | Country | Net / Standard Cap. | Roof | Open-Meteo | NWS Alerts | GTFS-RT |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `boston` | Boston Stadium | Gillette Stadium | Foxborough, MA | US | 64,146 / 64,628 | Open | Live | Live | Live (MBTA) |
| `ny-nj` | New York New Jersey Stadium | MetLife Stadium | East Rutherford, NJ | US | 80,663 / 82,500 | Open | Live | Live | Unavailable |
| `philadelphia` | Philadelphia Stadium | Lincoln Financial Field | Philadelphia, PA | US | 68,324 / 67,594 | Open | Live | Live | Unavailable |
| `miami` | Miami Stadium | Hard Rock Stadium | Miami Gardens, FL | US | 64,478 / 64,767 | Open | Live | Live | Unavailable |
| `dallas` | Dallas Stadium | AT&T Stadium | Arlington, TX | US | 70,649 / 80,000 | Retractable | Live | Live | Unavailable |
| `kansas` | Kansas City Stadium | Arrowhead Stadium | Kansas City, MO | US | 69,045 / 76,416 | Open | Live | Live | Unavailable |
| `houston` | Houston Stadium | NRG Stadium | Houston, TX | US | 68,777 / 72,220 | Retractable | Live | Live | Unavailable |
| `atlanta` | Atlanta Stadium | Mercedes-Benz Stadium | Atlanta, GA | US | 68,239 / 71,000 | Retractable | Live | Live | Unavailable |
| `seattle` | Seattle Stadium | Lumen Field | Seattle, WA | US | 66,925 / 68,740 | Open | Live | Live | Unavailable |
| `sf-bay` | San Francisco Bay Area Stadium | Levi's Stadium | Santa Clara, CA | US | 68,827 / 68,500 | Open | Live | Live | Unavailable |
| `los-angeles` | Los Angeles Stadium | SoFi Stadium | Inglewood, CA | US | 70,492 / 70,240 | Fixed | Live | Live | Unavailable |
| `toronto` | Toronto Stadium | BMO Field | Toronto, ON | CA | 43,036 / 30,000 | Open | Live | Unavailable | Unavailable |
| `vancouver` | BC Place Vancouver | BC Place | Vancouver, BC | CA | 52,497 / 54,000 | Retractable | Live | Unavailable | Unavailable |
| `monterrey` | Estadio Monterrey | Estadio BBVA | Guadalupe, NL | MX | 51,243 / 53,500 | Open | Live | Unavailable | Unavailable |
| `mexico-city` | Mexico City Stadium | Estadio Azteca | Coyoacán, CDMX | MX | 80,824 / 87,523 | Open | Live | Unavailable | Unavailable |
| `guadalajara` | Estadio Guadalajara | Estadio Akron | Zapopan, JAL | MX | 45,664 / 49,813 | Open | Live | Unavailable | Unavailable |

Primary attribution links:
- [FIFA World Cup 2026 Host Cities](https://www.fifa.com/en/tournaments/mens/worldcup/canadamexicousa2026/host-cities)
- [Open-Meteo API Documentation](https://open-meteo.com/en/docs)
- [NWS Web API Documentation](https://www.weather.gov/documentation/services-web-api)
- [MBTA GTFS-Realtime Feeds](https://www.mbta.com/developers/gtfs-realtime)
