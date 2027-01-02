import { Readable } from "node:stream";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BinaryWriter, WireType } from "@protobuf-ts/runtime";
import type { TransitSnapshot } from "@/shared/dataTypes";

interface GtfsRtModule {
  MAX_GTFS_RT_BYTES: number;
  decodeGtfsRtFeedMessage: (buffer: Uint8Array | ArrayBuffer) => {
    header: { version: string; timestamp: string | null };
    entities: Array<{
      id: string;
      isDeleted: boolean;
      alert: {
        cause: string;
        effect: string;
        severity: string;
        header: string;
        description: string;
        routes: string[];
        activeFrom: string | null;
        activeUntil: string | null;
      } | null;
      vehicle: { routeId: string | null; timestamp: string | null } | null;
    }>;
  };
}

interface FeedClientModule {
  clearFeedCache: () => void;
}

type ApiHandler = (
  req: Readable & { method: string; url: string; headers: Record<string, string> },
  res: {
    statusCode: number;
    setHeader: (name: string, value: string) => void;
    end: (chunk?: string) => void;
  },
) => Promise<void> | void;

async function loadApiModule<T>(fileName: string): Promise<T> {
  const absolutePath = path.resolve(process.cwd(), "api", fileName);
  return (await import(pathToFileURL(absolutePath).href)) as T;
}

function encodeTranslatedString(text: string, lang = "en"): Uint8Array {
  const translation = new BinaryWriter()
    .tag(1, WireType.LengthDelimited)
    .string(text)
    .tag(2, WireType.LengthDelimited)
    .string(lang)
    .finish();
  return new BinaryWriter()
    .tag(1, WireType.LengthDelimited)
    .bytes(translation)
    .finish();
}

function encodeHeader(version: string, timestampSec: number): Uint8Array {
  return new BinaryWriter()
    .tag(1, WireType.LengthDelimited)
    .string(version)
    .tag(3, WireType.Varint)
    .uint64(timestampSec)
    .finish();
}

function encodeAlertEntity(
  id: string,
  routeId: string,
  headerText: string,
  descriptionText: string,
  startSec: number,
  endSec: number,
): Uint8Array {
  const period = new BinaryWriter()
    .tag(1, WireType.Varint)
    .uint64(startSec)
    .tag(2, WireType.Varint)
    .uint64(endSec)
    .finish();
  const selector = new BinaryWriter()
    .tag(2, WireType.LengthDelimited)
    .string(routeId)
    .finish();
  const alert = new BinaryWriter()
    .tag(1, WireType.LengthDelimited)
    .bytes(period)
    .tag(5, WireType.LengthDelimited)
    .bytes(selector)
    .tag(6, WireType.Varint)
    .int32(8) // WEATHER
    .tag(7, WireType.Varint)
    .int32(3) // SIGNIFICANT_DELAYS
    .tag(10, WireType.LengthDelimited)
    .bytes(encodeTranslatedString(headerText))
    .tag(11, WireType.LengthDelimited)
    .bytes(encodeTranslatedString(descriptionText))
    .tag(14, WireType.Varint)
    .int32(3) // WARNING
    .finish();

  return new BinaryWriter()
    .tag(1, WireType.LengthDelimited)
    .string(id)
    .tag(5, WireType.LengthDelimited)
    .bytes(alert)
    .finish();
}

function encodeVehicleEntity(
  id: string,
  routeId: string,
  timestampSec: number,
  isDeleted = false,
): Uint8Array {
  const trip = new BinaryWriter()
    .tag(1, WireType.LengthDelimited)
    .string(`trip-${id}`)
    .tag(5, WireType.LengthDelimited)
    .string(routeId)
    .finish();
  const vehicle = new BinaryWriter()
    .tag(1, WireType.LengthDelimited)
    .bytes(trip)
    .tag(5, WireType.Varint)
    .uint64(timestampSec)
    .finish();
  const writer = new BinaryWriter()
    .tag(1, WireType.LengthDelimited)
    .string(id);
  if (isDeleted) {
    writer.tag(2, WireType.Varint).bool(true);
  }
  return writer.tag(4, WireType.LengthDelimited).bytes(vehicle).finish();
}

function encodeFeedMessage(header: Uint8Array, entities: Uint8Array[]): Uint8Array {
  const writer = new BinaryWriter()
    .tag(1, WireType.LengthDelimited)
    .bytes(header);
  for (const entity of entities) {
    writer.tag(2, WireType.LengthDelimited).bytes(entity);
  }
  return writer.finish();
}

describe("api/_gtfsRt.js GTFS-RT protobuf decoder", () => {
  let gtfs: GtfsRtModule;

  beforeEach(async () => {
    gtfs = await loadApiModule<GtfsRtModule>("_gtfsRt.js");
  });

  it("decodes a valid FeedMessage with Header, Alerts, and VehiclePositions and skips deleted entities", () => {
    const ts = 1_781_546_400; // 2026-06-15T18:00:00Z
    const payload = encodeFeedMessage(encodeHeader("2.0", ts), [
      encodeAlertEntity(
        "alert-1",
        "CR-Foxboro",
        "Foxboro event rail delay\u0000 10 min",
        "Weather holding at South Station",
        ts,
        ts + 3600,
      ),
      encodeVehicleEntity("veh-1", "CR-Franklin", ts),
      encodeVehicleEntity("veh-deleted", "Red", ts, true),
    ]);

    const decoded = gtfs.decodeGtfsRtFeedMessage(payload);
    expect(decoded.header.version).toBe("2.0");
    expect(decoded.header.timestamp).toBe(new Date(ts * 1000).toISOString());
    expect(decoded.entities).toHaveLength(2);
    expect(decoded.entities[0]?.alert?.routes).toEqual(["CR-Foxboro"]);
    expect(decoded.entities[0]?.alert?.cause).toBe("WEATHER");
    expect(decoded.entities[0]?.alert?.effect).toBe("SIGNIFICANT_DELAYS");
    expect(decoded.entities[0]?.alert?.severity).toBe("WARNING");
    expect(decoded.entities[0]?.alert?.header).not.toContain("\u0000");
    expect(decoded.entities[1]?.vehicle?.routeId).toBe("CR-Franklin");
  });

  it("safely rejects empty, malformed, missing-header, wrong-wire-type, and oversized bytes", () => {
    expect(() => gtfs.decodeGtfsRtFeedMessage(new Uint8Array(0))).toThrow(
      "gtfs_rt_empty_payload",
    );
    expect(() =>
      gtfs.decodeGtfsRtFeedMessage(new Uint8Array([0xff, 0xff, 0xff])),
    ).toThrow();
    // FeedEntity without FeedHeader
    const noHeader = new BinaryWriter()
      .tag(2, WireType.LengthDelimited)
      .bytes(encodeVehicleEntity("v1", "Red", 1_781_546_400))
      .finish();
    expect(() => gtfs.decodeGtfsRtFeedMessage(noHeader)).toThrow(
      "gtfs_rt_missing_header",
    );
    // FeedHeader using Varint instead of LengthDelimited
    const badWireType = new BinaryWriter()
      .tag(1, WireType.Varint)
      .uint32(123)
      .finish();
    expect(() => gtfs.decodeGtfsRtFeedMessage(badWireType)).toThrow(
      "gtfs_rt_invalid_wire_type_feed_header",
    );
    const oversized = new Uint8Array(gtfs.MAX_GTFS_RT_BYTES + 1);
    expect(() => gtfs.decodeGtfsRtFeedMessage(oversized)).toThrow(
      "gtfs_rt_payload_too_large",
    );
  });
});

describe("api/transit.js Boston GTFS-RT vs non-Boston unavailable", () => {
  beforeEach(async () => {
    const feedClient = await loadApiModule<FeedClientModule>("_feedClient.js");
    feedClient.clearFeedCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function invokeTransit(venueId: string) {
    const mod = await loadApiModule<{ default: ApiHandler }>("transit.js");
    const req = Readable.from([]) as Readable & {
      method: string;
      url: string;
      headers: Record<string, string>;
    };
    req.method = "GET";
    req.url = `/api/transit?venueId=${encodeURIComponent(venueId)}`;
    req.headers = { host: "127.0.0.1:4173" };

    const headers: Record<string, string> = {};
    let raw = "";
    const res = {
      statusCode: 200,
      setHeader(name: string, value: string) {
        headers[name.toLowerCase()] = value;
      },
      end(chunk = "") {
        raw += chunk;
      },
    };
    await mod.default(req, res);
    return {
      statusCode: res.statusCode,
      headers,
      body: JSON.parse(raw) as Record<string, unknown>,
    };
  }

  it("decodes live MBTA protobuf feeds for Boston and returns unavailable for other venues", async () => {
    const ts = 1_781_546_400;
    const alertsBytes = encodeFeedMessage(encodeHeader("2.0", ts), [
      encodeAlertEntity(
        "a-1",
        "CR-Foxboro",
        "Foxboro Event Train ready",
        "Boarding Track 12",
        ts,
        ts + 1800,
      ),
      encodeAlertEntity(
        "a-2",
        "Bus-999",
        "Unrelated bus detour",
        "Detour on Main St",
        ts,
        ts + 1800,
      ),
    ]);
    const vehiclesBytes = encodeFeedMessage(encodeHeader("2.0", ts + 10), [
      encodeVehicleEntity("v-1", "CR-Franklin", ts + 10),
      encodeVehicleEntity("v-2", "Red", ts + 10),
      encodeVehicleEntity("v-3", "Bus-999", ts + 10),
    ]);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input: Parameters<typeof fetch>[0]) => {
        const url = String(input);
        const body = url.includes("Alerts.pb") ? alertsBytes : vehiclesBytes;
        return Promise.resolve(
          new Response(new Uint8Array(body), {
            status: 200,
            headers: { "content-type": "application/x-protobuf" },
          }),
        );
      });

    const boston = await invokeTransit("boston");
    expect(boston.statusCode).toBe(200);
    expect(boston.headers["x-feed-cache"]).toBe("miss");
    const data = boston.body["data"] as TransitSnapshot;
    expect(data.provider).toBe("MBTA GTFS-RT");
    expect(data.activeVehicleCount).toBe(3);
    expect(data.relevantVehicleCount).toBe(2);
    expect(data.activeAlertCount).toBe(2);
    expect(data.relevantAlertCount).toBe(1);
    expect(data.alerts[0]?.id).toBe("a-1");

    const ny = await invokeTransit("ny-nj");
    expect(ny.statusCode).toBe(200);
    expect(ny.headers["x-feed-cache"]).toBe("unsupported");
    expect(ny.body["data"]).toBeNull();
    expect((ny.body["provenance"] as Record<string, unknown>)["status"]).toBe(
      "unavailable",
    );
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
