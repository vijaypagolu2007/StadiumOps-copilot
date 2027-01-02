import type { CacheFingerprint, DecisionEnvelope } from "@/shared/types";

export interface CacheHitMeta {
  value: DecisionEnvelope;
  ageSeconds: number;
  cachedAt: number;
}

interface CacheEntry {
  value: DecisionEnvelope;
  cachedAt: number;
  expiresAt: number;
  touchedAt: number;
}

export class SemanticCache {
  #entries = new Map<string, CacheEntry>();

  constructor(
    private readonly maxEntries = 500,
    private readonly ttlMs = 300_000,
  ) {}

  get(fingerprint: CacheFingerprint): DecisionEnvelope | null {
    return this.getWithMeta(fingerprint)?.value ?? null;
  }

  getWithMeta(fingerprint: CacheFingerprint): CacheHitMeta | null {
    const now = Date.now();
    const key = this.key(fingerprint);
    const entry = this.#entries.get(key);
    if (!entry) return null;
    if (now > entry.expiresAt) {
      this.#entries.delete(key);
      return null;
    }
    entry.touchedAt = now;
    return {
      value: entry.value,
      ageSeconds: Math.max(0, Math.round((now - entry.cachedAt) / 1000)),
      cachedAt: entry.cachedAt,
    };
  }

  set(fingerprint: CacheFingerprint, value: DecisionEnvelope): void {
    const now = Date.now();
    this.#entries.set(this.key(fingerprint), {
      value,
      cachedAt: now,
      expiresAt: now + this.ttlMs,
      touchedAt: now,
    });
    this.evict(now);
  }

  clear(): void {
    this.#entries.clear();
  }

  size(): number {
    this.evict(Date.now());
    return this.#entries.size;
  }

  private key(fingerprint: CacheFingerprint): string {
    return JSON.stringify({
      schemaVersion: fingerprint.schemaVersion,
      venueId: fingerprint.venueId,
      scenarioId: fingerprint.scenarioId,
      language: fingerprint.language,
      mode: fingerprint.mode,
      telemetryQuality: fingerprint.telemetryQuality,
      densityBands: fingerprint.densityBands,
      metricBands: fingerprint.metricBands,
      verification: fingerprint.verification,
      edgeAlertIds: [...fingerprint.edgeAlertIds].sort(),
    });
  }

  private evict(now: number): void {
    for (const [key, entry] of this.#entries) {
      if (now > entry.expiresAt) this.#entries.delete(key);
    }
    while (this.#entries.size > this.maxEntries) {
      const oldest = [...this.#entries.entries()].sort(
        (left, right) => left[1].touchedAt - right[1].touchedAt,
      )[0]?.[0];
      if (!oldest) return;
      this.#entries.delete(oldest);
    }
  }
}
