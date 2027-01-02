import { decode, encode } from "msgpackr";
import type { TelemetryStatus } from "@/shared/dataTypes";
import { TelemetryFrameSchema } from "@/shared/schemas";
import type { TelemetryFrame } from "@/shared/types";

const DEFAULT_MAX_RETRIES = 5;
const DEFAULT_BASE_RETRY_DELAY_MS = 500;
const DEFAULT_MAX_RETRY_DELAY_MS = 30_000;
const DEFAULT_JITTER_MS = 250;
const DEFAULT_STALE_TIMEOUT_MS = 15_000;

export interface TelemetryServiceOptions {
  maxRetries?: number | undefined;
  baseRetryDelayMs?: number | undefined;
  maxRetryDelayMs?: number | undefined;
  jitterMs?: number | undefined;
  staleTimeoutMs?: number | undefined;
  allowedHosts?: readonly string[] | undefined;
  onSequenceGap?: ((expected: number, received: number) => void) | undefined;
  onInvalidFrame?: ((reason: string) => void) | undefined;
  webSocketFactory?: ((url: string) => WebSocket) | undefined;
  random?: (() => number) | undefined;
}

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  );
}

function isAuthorizedEndpoint(
  endpoint: string,
  allowedHosts?: readonly string[],
): boolean {
  if (!endpoint || endpoint.trim().length === 0) return false;
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "wss:" && parsed.protocol !== "ws:") return false;
    // Allow unencrypted ws:// only for loopback dev/test endpoints.
    if (parsed.protocol === "ws:" && !isLocalHostname(parsed.hostname)) {
      return false;
    }
    if (allowedHosts && allowedHosts.length > 0) {
      return allowedHosts.includes(parsed.host) || allowedHosts.includes(parsed.hostname);
    }
    return true;
  } catch {
    return false;
  }
}

export class TelemetryService {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private staleTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private manuallyClosed = false;
  private lastSequence: number | null = null;
  private sequenceGapCount = 0;
  private currentStatus: TelemetryStatus = "idle";

  private readonly maxRetries: number;
  private readonly baseRetryDelayMs: number;
  private readonly maxRetryDelayMs: number;
  private readonly jitterMs: number;
  private readonly staleTimeoutMs: number;
  private readonly allowedHosts: readonly string[] | undefined;
  private readonly onSequenceGap: ((expected: number, received: number) => void) | undefined;
  private readonly onInvalidFrame: ((reason: string) => void) | undefined;
  private readonly webSocketFactory: (url: string) => WebSocket;
  private readonly random: () => number;

  constructor(
    private readonly endpoint: string,
    private readonly onFrame: (frame: TelemetryFrame) => void,
    private readonly onStatus: (status: TelemetryStatus) => void,
    options: TelemetryServiceOptions = {},
  ) {
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.baseRetryDelayMs =
      options.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS;
    this.maxRetryDelayMs =
      options.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS;
    this.jitterMs = options.jitterMs ?? DEFAULT_JITTER_MS;
    this.staleTimeoutMs = options.staleTimeoutMs ?? DEFAULT_STALE_TIMEOUT_MS;
    this.allowedHosts = options.allowedHosts;
    this.onSequenceGap = options.onSequenceGap;
    this.onInvalidFrame = options.onInvalidFrame;
    this.webSocketFactory =
      options.webSocketFactory ?? ((url) => new WebSocket(url));
    this.random = options.random ?? Math.random;
  }

  getStatus(): TelemetryStatus {
    return this.currentStatus;
  }

  getSequenceGapCount(): number {
    return this.sequenceGapCount;
  }

  getLastSequence(): number | null {
    return this.lastSequence;
  }

  connect(): void {
    this.manuallyClosed = false;
    this.clearReconnectTimer();

    if (!isAuthorizedEndpoint(this.endpoint, this.allowedHosts)) {
      this.setStatus("unavailable");
      return;
    }

    this.detachSocket();
    this.setStatus(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");

    let socket: WebSocket;
    try {
      socket = this.webSocketFactory(this.endpoint);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.socket = socket;
    socket.binaryType = "arraybuffer";

    socket.onopen = () => {
      if (this.socket !== socket || this.manuallyClosed) return;
      this.reconnectAttempt = 0;
      this.setStatus("connected");
      this.resetStaleWatchdog();
    };

    socket.onmessage = (event) => {
      if (this.socket !== socket || this.manuallyClosed) return;
      this.handleMessage(event.data);
    };

    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.clearStaleTimer();
      this.socket = null;
      if (this.manuallyClosed) {
        this.setStatus("closed");
        return;
      }
      this.scheduleReconnect();
    };

    socket.onerror = () => {
      if (this.socket !== socket || this.manuallyClosed) return;
      this.clearStaleTimer();
      this.detachSocket();
      this.scheduleReconnect();
    };
  }

  requestReplay(fromSequence: number): boolean {
    if (!this.socket || this.currentStatus !== "connected") return false;
    this.socket.send(encode({ type: "replay", fromSequence }));
    return true;
  }

  disconnect(): void {
    this.close();
  }

  close(): void {
    this.manuallyClosed = true;
    this.clearReconnectTimer();
    this.clearStaleTimer();
    this.detachSocket();
    this.setStatus("closed");
  }

  private handleMessage(rawData: unknown): void {
    let payload: unknown;
    try {
      payload =
        rawData instanceof ArrayBuffer
          ? decode(new Uint8Array(rawData))
          : JSON.parse(String(rawData));
    } catch {
      this.onInvalidFrame?.("decode_error");
      return;
    }

    const parsed = TelemetryFrameSchema.safeParse(payload);
    if (!parsed.success) {
      this.onInvalidFrame?.("schema_validation_failed");
      return;
    }

    const frame = parsed.data;
    if (this.lastSequence !== null) {
      if (frame.sequence <= this.lastSequence) {
        this.onInvalidFrame?.("out_of_order_sequence");
        return;
      }
      const expected = this.lastSequence + 1;
      if (frame.sequence > expected) {
        this.sequenceGapCount += frame.sequence - expected;
        this.onSequenceGap?.(expected, frame.sequence);
      }
    }

    this.lastSequence = frame.sequence;
    if (this.currentStatus === "stale") {
      this.setStatus("connected");
    }
    this.resetStaleWatchdog();
    this.onFrame(frame);
  }

  private resetStaleWatchdog(): void {
    this.clearStaleTimer();
    if (this.staleTimeoutMs <= 0) return;
    this.staleTimer = setTimeout(() => {
      if (this.manuallyClosed || !this.socket) return;
      this.setStatus("stale");
    }, this.staleTimeoutMs);
  }

  private scheduleReconnect(): void {
    if (this.manuallyClosed) return;
    if (this.reconnectAttempt >= this.maxRetries) {
      this.setStatus("unavailable");
      return;
    }

    this.setStatus("reconnecting");
    const backoff = Math.min(
      this.maxRetryDelayMs,
      this.baseRetryDelayMs * 2 ** this.reconnectAttempt,
    );
    const jitter = Math.floor(this.random() * this.jitterMs);
    this.reconnectAttempt += 1;

    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manuallyClosed) {
        this.connect();
      }
    }, backoff + jitter);
  }

  private detachSocket(): void {
    const socket = this.socket;
    if (!socket) return;
    this.socket = null;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close(1000, "client shutdown");
    } catch {
      // Ignore errors raised while closing an already closed socket.
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearStaleTimer(): void {
    if (this.staleTimer !== null) {
      clearTimeout(this.staleTimer);
      this.staleTimer = null;
    }
  }

  private setStatus(status: TelemetryStatus): void {
    if (this.currentStatus === status) return;
    this.currentStatus = status;
    this.onStatus(status);
  }
}
