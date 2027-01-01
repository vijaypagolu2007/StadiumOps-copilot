import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ActionCommandSchema,
  CacheFingerprintSchema,
  DecisionEnvelopeSchema,
  TelemetryFrameSchema,
} from "@/shared/schemas";

const VALID_TIMESTAMP = "2026-06-15T18:00:00.000Z";
const MAX_EDGE_ALERT_IDS = 30;
const MAX_ACTIONS = 20;

function makeValidTelemetryFrame() {
  return {
    venueId: "ny-nj" as const,
    timestamp: VALID_TIMESTAMP,
    sequence: 1,
    zones: {
      north: 60,
      south: 40,
      west: 50,
      east: 92,
      transit: 72,
      fan: 30,
      bowl: 40,
    },
    waitMinutes: 12,
    accessibleRouteCoverage: 95,
    wasteDiversion: 70,
    source: "simulation" as const,
    quality: "clean" as const,
  };
}

function makeValidFingerprint() {
  return {
    schemaVersion: "stadiumops.cache-key.v2" as const,
    venueId: "ny-nj" as const,
    scenarioId: "gateSurge" as const,
    language: "en",
    mode: "balanced" as const,
    telemetryQuality: "clean" as const,
    densityBands: {
      north: "watch" as const,
      east: "critical" as const,
    },
    metricBands: {
      risk: "high" as const,
      wait: "watch" as const,
      access: "low" as const,
      waste: "watch" as const,
    },
    verification: {
      status: "awaiting" as const,
      complianceBand: "low" as const,
    },
    edgeAlertIds: ["density-east"],
  };
}

function makeValidDecisionEnvelope() {
  return {
    id: "decision-gateSurge-1",
    venueId: "ny-nj" as const,
    venueName: "New York New Jersey Stadium",
    scenarioId: "gateSurge" as const,
    language: "en",
    fanMessage: "Please use South Gate for faster entry.",
    metrics: { risk: 78, wait: 15, access: 95, waste: 72 },
    multilingualMessages: [
      {
        language: "en",
        label: "English",
        channels: ["app", "led"] as ["app", "led"],
        appText: "Use South Gate.",
        ledText: "Use South Gate.",
        dir: "ltr" as const,
      },
      {
        language: "ar",
        label: "Arabic",
        channels: ["app", "led"] as ["app", "led"],
        appText: "Use South Gate.",
        ledText: "Use South Gate.",
        dir: "rtl" as const,
      },
    ],
    verification: {
      targetPercent: 12,
      observedPercent: 5,
      complianceRate: 42,
      status: "below_target" as const,
      evidence: "5% redirect observed.",
      nextAction: "Increase LED cadence.",
      lastChecked: "2026-06-15T18:05:00.000Z",
    },
    spatialChecks: {
      accessibleAssistanceSafe: true,
      recommendation: "South Gate to West Concourse step-free route is clear.",
      routes: [
        {
          id: "south-west-stepfree",
          label: "South Gate to West Concourse step-free route",
          status: "clear" as const,
          zones: ["south", "west"] as Array<"south" | "west">,
          blockers: [],
        },
      ],
    },
    edgeAlerts: [
      {
        id: "density-east",
        priority: "critical" as const,
        title: "East density above 90%",
        summary: "Edge rule triggered.",
        zoneId: "east" as const,
      },
    ],
    grounding: [
      {
        id: "topo-east-gates",
        version: "1.0.0",
        tags: ["gateSurge", "east"],
        text: "East Gate connects to temporary lanes E4-E7.",
        sourceUri: "kb://venues/ny-nj/gates",
        score: 4,
      },
    ],
    guardrails: {
      blocked: false,
      passed: true,
      score: 0,
      issues: [],
      canaryLeaked: false,
      rateLimited: false,
    },
    actions: [
      {
        id: "gateSurge-1",
        priority: "critical" as const,
        title: "Open overflow lanes at East Gate",
        dispatch: "Route 18 staff to temporary lanes E4-E7.",
        channel: "radio" as const,
        requiresApproval: true,
        physicalBackup: false,
        mapOverlay: {
          kind: "lane" as const,
          label: "East Gate E4-E7",
          zoneId: "east" as const,
        },
      },
    ],
    dispatchLock: {
      status: "unlocked" as const,
      requiresSignature: true,
      keyId: "ed25519-test",
      signature: "deadbeef",
      signedAt: VALID_TIMESTAMP,
    },
    runtime: {
      schemaVersion: "stadiumops.action.v1" as const,
      generationMode: "llm-tool-call" as const,
      fallbackState: "not-needed" as const,
      fingerprint: makeValidFingerprint(),
      traceId: "trace-1",
      generatedAt: VALID_TIMESTAMP,
    },
  };
}

describe("Zod v4 schemas", () => {
  it("rejects malformed tool-call text", () => {
    const result = ActionCommandSchema.safeParse({
      id: "bad-action",
      priority: "high",
      title: "<script>alert(1)</script>",
      dispatch: "Send staff",
      channel: "radio",
      requiresApproval: true,
      physicalBackup: false,
    });
    expect(result.success).toBe(false);
  });

  it("rejects javascript URLs and control characters in SafeTextSchema", () => {
    const jsProtoResult = ActionCommandSchema.safeParse({
      id: "bad-proto",
      priority: "medium",
      title: "javascript:alert(1)",
      dispatch: "Send staff",
      channel: "app",
      requiresApproval: false,
      physicalBackup: false,
    });
    const controlCharResult = ActionCommandSchema.safeParse({
      id: "bad-ctrl",
      priority: "medium",
      title: "Open\u0000Gate",
      dispatch: "Send staff",
      channel: "app",
      requiresApproval: false,
      physicalBackup: false,
    });
    expect(jsProtoResult.success).toBe(false);
    expect(controlCharResult.success).toBe(false);
  });

  it("validates full and partial zone telemetry frames via partialRecord", () => {
    const full = TelemetryFrameSchema.safeParse(makeValidTelemetryFrame());
    const partial = TelemetryFrameSchema.safeParse({
      ...makeValidTelemetryFrame(),
      zones: { east: 92, transit: null },
      quality: "degraded",
    });
    const unknownZone = TelemetryFrameSchema.safeParse({
      ...makeValidTelemetryFrame(),
      zones: { bogus: 50 },
    });
    const badTimestamp = TelemetryFrameSchema.safeParse({
      ...makeValidTelemetryFrame(),
      timestamp: "not-an-iso-timestamp",
    });

    expect(full.success).toBe(true);
    expect(partial.success).toBe(true);
    expect(unknownZone.success).toBe(false);
    expect(badTimestamp.success).toBe(false);
  });

  it("enforces constrained collection bounds on CacheFingerprintSchema and DecisionEnvelopeSchema", () => {
    const validFingerprint = CacheFingerprintSchema.safeParse(
      makeValidFingerprint(),
    );
    const oversizedAlerts = CacheFingerprintSchema.safeParse({
      ...makeValidFingerprint(),
      edgeAlertIds: Array.from(
        { length: MAX_EDGE_ALERT_IDS + 1 },
        (_, i) => `alert-${i}`,
      ),
    });

    const baseEnvelope = makeValidDecisionEnvelope();
    const validEnvelope = DecisionEnvelopeSchema.safeParse(baseEnvelope);
    const oversizedActions = DecisionEnvelopeSchema.safeParse({
      ...baseEnvelope,
      actions: Array.from({ length: MAX_ACTIONS + 1 }, (_, i) => ({
        ...baseEnvelope.actions[0]!,
        id: `action-${i}`,
      })),
    });
    const nonFiniteScore = DecisionEnvelopeSchema.safeParse({
      ...baseEnvelope,
      grounding: [{ ...baseEnvelope.grounding[0]!, score: Infinity }],
    });

    expect(validFingerprint.success).toBe(true);
    expect(oversizedAlerts.success).toBe(false);
    expect(validEnvelope.success).toBe(true);
    expect(oversizedActions.success).toBe(false);
    expect(nonFiniteScore.success).toBe(false);
  });

  it("produces expected fieldErrors via z.flattenError", () => {
    const invalid = TelemetryFrameSchema.safeParse({
      ...makeValidTelemetryFrame(),
      venueId: "unknown-venue",
      waitMinutes: 999,
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      const flattened = z.flattenError(invalid.error);
      expect(flattened.fieldErrors.venueId).toBeDefined();
      expect(flattened.fieldErrors.waitMinutes).toBeDefined();
    }
  });
});
