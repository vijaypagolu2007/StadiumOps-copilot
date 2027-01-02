import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encode } from "msgpackr";
import { TelemetryService } from "@/domains/telemetry/TelemetryService";
import type { TelemetryStatus } from "@/shared/dataTypes";
import type { TelemetryFrame } from "@/shared/types";

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  binaryType: "blob" | "arraybuffer" = "blob";
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  sent: unknown[] = [];
  closed = false;
  closeCalls = 0;

  constructor(public readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  send(data: unknown) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
    this.closeCalls += 1;
  }

  triggerOpen() {
    this.onopen?.(new Event("open"));
  }

  triggerMessage(data: unknown) {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  triggerClose() {
    this.onclose?.(new Event("close"));
  }

  triggerError() {
    this.onerror?.(new Event("error"));
  }
}

function makeFrame(sequence: number, overrides: Partial<TelemetryFrame> = {}): TelemetryFrame {
  return {
    venueId: "boston",
    timestamp: "2026-06-15T18:00:00.000Z",
    sequence,
    zones: { north: 62, east: 81 },
    waitMinutes: 14,
    accessibleRouteCoverage: 95,
    wasteDiversion: 72,
    source: "edge-gateway",
    quality: "clean",
    ...overrides,
  };
}

describe("TelemetryService hardening", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reports unavailable when unconfigured, non-TLS remote ws://, or disallowed host", () => {
    const statuses: TelemetryStatus[] = [];
    const onFrame = vi.fn();
    const factory = vi.fn((url: string) => new FakeWebSocket(url) as unknown as WebSocket);

    const empty = new TelemetryService("", onFrame, (s) => statuses.push(s), {
      webSocketFactory: factory,
    });
    empty.connect();
    expect(empty.getStatus()).toBe("unavailable");
    expect(factory).not.toHaveBeenCalled();

    const insecure = new TelemetryService(
      "ws://remote.example.com/stream",
      onFrame,
      (s) => statuses.push(s),
      { webSocketFactory: factory },
    );
    insecure.connect();
    expect(insecure.getStatus()).toBe("unavailable");
    expect(factory).not.toHaveBeenCalled();

    const disallowed = new TelemetryService(
      "wss://unlisted.example.com/stream",
      onFrame,
      (s) => statuses.push(s),
      { allowedHosts: ["telemetry.stadiumops.example"], webSocketFactory: factory },
    );
    disallowed.connect();
    expect(disallowed.getStatus()).toBe("unavailable");
    expect(factory).not.toHaveBeenCalled();
  });

  it("validates msgpack & JSON frames with Zod v4, tracks sequence gaps, and drops out-of-order frames", () => {
    const statuses: TelemetryStatus[] = [];
    const received: TelemetryFrame[] = [];
    const gaps: Array<[number, number]> = [];
    const invalidReasons: string[] = [];

    const service = new TelemetryService(
      "wss://telemetry.stadiumops.example/live",
      (frame) => received.push(frame),
      (status) => statuses.push(status),
      {
        allowedHosts: ["telemetry.stadiumops.example"],
        staleTimeoutMs: 5_000,
        onSequenceGap: (expected, actual) => gaps.push([expected, actual]),
        onInvalidFrame: (reason) => invalidReasons.push(reason),
        webSocketFactory: (url) => new FakeWebSocket(url) as unknown as WebSocket,
      },
    );

    service.connect();
    expect(service.getStatus()).toBe("connecting");
    const socket = FakeWebSocket.instances[0]!;
    socket.triggerOpen();
    expect(service.getStatus()).toBe("connected");

    // Valid msgpack frame copied into a standalone ArrayBuffer in the test realm
    const encoded = encode(makeFrame(1));
    const msgpackBuffer = new ArrayBuffer(encoded.byteLength);
    new Uint8Array(msgpackBuffer).set(encoded);
    socket.triggerMessage(msgpackBuffer);
    expect(received).toHaveLength(1);
    expect(service.getLastSequence()).toBe(1);

    // Valid JSON frame with a sequence gap (2 and 3 skipped)
    socket.triggerMessage(JSON.stringify(makeFrame(4)));
    expect(received).toHaveLength(2);
    expect(gaps).toEqual([[2, 4]]);
    expect(service.getSequenceGapCount()).toBe(2);

    // Out-of-order / duplicate sequence ignored
    socket.triggerMessage(JSON.stringify(makeFrame(3)));
    expect(received).toHaveLength(2);

    // Schema invalid frame (density > 100) rejected
    socket.triggerMessage(JSON.stringify(makeFrame(5, { waitMinutes: 999 })));
    // Malformed JSON rejected
    socket.triggerMessage("{bad-json");

    expect(invalidReasons).toEqual([
      "out_of_order_sequence",
      "schema_validation_failed",
      "decode_error",
    ]);

    expect(service.requestReplay(2)).toBe(true);
    expect(socket.sent).toHaveLength(1);

    service.close();
  });

  it("triggers stale watchdog when silent and recovers to connected on next valid frame", () => {
    const statuses: TelemetryStatus[] = [];
    const service = new TelemetryService(
      "ws://127.0.0.1:8080/stream",
      () => undefined,
      (status) => statuses.push(status),
      {
        staleTimeoutMs: 1_000,
        webSocketFactory: (url) => new FakeWebSocket(url) as unknown as WebSocket,
      },
    );

    service.connect();
    const socket = FakeWebSocket.instances[0]!;
    socket.triggerOpen();
    expect(service.getStatus()).toBe("connected");

    vi.advanceTimersByTime(1_050);
    expect(service.getStatus()).toBe("stale");

    socket.triggerMessage(JSON.stringify(makeFrame(1)));
    expect(service.getStatus()).toBe("connected");

    service.disconnect();
    expect(service.getStatus()).toBe("closed");
    expect(socket.closeCalls).toBe(1);
    expect(service.requestReplay(1)).toBe(false);
  });

  it("applies bounded exponential backoff retries and stops as unavailable after maxRetries", () => {
    const statuses: TelemetryStatus[] = [];
    const service = new TelemetryService(
      "wss://telemetry.stadiumops.example/live",
      () => undefined,
      (status) => statuses.push(status),
      {
        maxRetries: 2,
        baseRetryDelayMs: 100,
        maxRetryDelayMs: 400,
        jitterMs: 10,
        random: () => 0,
        webSocketFactory: (url) => new FakeWebSocket(url) as unknown as WebSocket,
      },
    );

    service.connect();
    expect(FakeWebSocket.instances).toHaveLength(1);
    FakeWebSocket.instances[0]!.triggerClose();
    expect(service.getStatus()).toBe("reconnecting");

    vi.advanceTimersByTime(99);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);

    FakeWebSocket.instances[1]!.triggerError();
    vi.advanceTimersByTime(199);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);

    FakeWebSocket.instances[2]!.triggerClose();
    expect(service.getStatus()).toBe("unavailable");

    // Verify no further reconnects fire after exhaustion
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it("cleans up timers and ignores late socket events after close()", () => {
    const onFrame = vi.fn();
    const service = new TelemetryService(
      "wss://telemetry.stadiumops.example/live",
      onFrame,
      () => undefined,
      {
        maxRetries: 3,
        baseRetryDelayMs: 100,
        staleTimeoutMs: 500,
        webSocketFactory: (url) => new FakeWebSocket(url) as unknown as WebSocket,
      },
    );

    service.connect();
    const socket = FakeWebSocket.instances[0]!;
    socket.triggerOpen();
    service.close();

    socket.triggerMessage(JSON.stringify(makeFrame(1)));
    socket.triggerClose();
    vi.advanceTimersByTime(10_000);

    expect(onFrame).not.toHaveBeenCalled();
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(service.getStatus()).toBe("closed");
  });
});
