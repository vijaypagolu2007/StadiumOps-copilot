import type { PublicContextSummaryInput } from "@/shared/dataTypes";
import type {
  ActionCommand,
  DispatchChannel,
  Priority,
  ScenarioId,
  TelemetryFrame,
  VenueId,
  ZoneId,
} from "@/shared/types";
import { sanitizeExternalText } from "@/domains/guardrails/AdversarialScanner";
import {
  DispatchChannelSchema,
  PrioritySchema,
  ZoneIdSchema,
} from "@/shared/schemas";

const DEFAULT_PLAN_TIMEOUT_MS = 6_000;
const MAX_OPERATOR_OVERRIDE_LENGTH = 600;
const MAX_HEADLINES_PER_FEED = 5;
const MAX_HEADLINE_LENGTH = 180;
const ALL_ZONES: readonly ZoneId[] = [
  "north",
  "south",
  "west",
  "east",
  "transit",
  "fan",
  "bowl",
];

export interface PlanRequest {
  venueId: VenueId;
  scenarioId: ScenarioId;
  language: string;
  operatorOverride: string;
  frame: TelemetryFrame;
  publicContext?: PublicContextSummaryInput | undefined;
}

export interface PlanRequestOptions {
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  apiDegraded?: boolean | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export interface GeneratedPlanAction {
  title: string;
  dispatch: string;
  priority: Priority;
  channel: DispatchChannel;
  zoneId: ZoneId;
}

export interface GeneratedPlan {
  traceId: string;
  source: "openai" | "safety-fallback" | "abstention" | "local-rulebook";
  abstained?: boolean | undefined;
  reason: string | null;
  summary: string;
  fanMessage: string;
  blockedByServer?: boolean | undefined;
  actions: GeneratedPlanAction[];
}

export function isPlanAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

function sanitizePublicContext(
  context: PublicContextSummaryInput | undefined,
): PublicContextSummaryInput | undefined {
  if (!context) return undefined;
  const result: PublicContextSummaryInput = {};
  if (context.weather) {
    result.weather = {
      status: context.weather.status,
      ...(typeof context.weather.temperatureC === "number" &&
      Number.isFinite(context.weather.temperatureC)
        ? { temperatureC: context.weather.temperatureC }
        : {}),
      ...(context.weather.weatherLabel
        ? {
            weatherLabel: sanitizeExternalText(
              context.weather.weatherLabel,
              80,
            ).text,
          }
        : {}),
      ...(typeof context.weather.windGustsKmh === "number" &&
      Number.isFinite(context.weather.windGustsKmh)
        ? { windGustsKmh: context.weather.windGustsKmh }
        : {}),
      ...(typeof context.weather.precipitationMm === "number" &&
      Number.isFinite(context.weather.precipitationMm)
        ? { precipitationMm: context.weather.precipitationMm }
        : {}),
      ...(context.weather.sourceTimestamp !== undefined
        ? { sourceTimestamp: context.weather.sourceTimestamp }
        : {}),
    };
  }
  if (context.alerts) {
    const headlines = (context.alerts.headlines ?? [])
      .slice(0, MAX_HEADLINES_PER_FEED)
      .map((item) => sanitizeExternalText(item, MAX_HEADLINE_LENGTH))
      .filter((item) => item.text.length > 0 && !item.flagged)
      .map((item) => item.text);
    result.alerts = {
      status: context.alerts.status,
      ...(typeof context.alerts.activeCount === "number"
        ? { activeCount: context.alerts.activeCount }
        : {}),
      headlines,
      ...(context.alerts.sourceTimestamp !== undefined
        ? { sourceTimestamp: context.alerts.sourceTimestamp }
        : {}),
    };
  }
  if (context.transit) {
    const headlines = (context.transit.headlines ?? [])
      .slice(0, MAX_HEADLINES_PER_FEED)
      .map((item) => sanitizeExternalText(item, MAX_HEADLINE_LENGTH))
      .filter((item) => item.text.length > 0 && !item.flagged)
      .map((item) => item.text);
    result.transit = {
      status: context.transit.status,
      ...(context.transit.provider
        ? {
            provider: sanitizeExternalText(context.transit.provider, 64).text,
          }
        : {}),
      ...(typeof context.transit.activeAlertCount === "number"
        ? { activeAlertCount: context.transit.activeAlertCount }
        : {}),
      ...(typeof context.transit.relevantAlertCount === "number"
        ? { relevantAlertCount: context.transit.relevantAlertCount }
        : {}),
      ...(typeof context.transit.activeVehicleCount === "number"
        ? { activeVehicleCount: context.transit.activeVehicleCount }
        : {}),
      headlines,
      ...(context.transit.sourceTimestamp !== undefined
        ? { sourceTimestamp: context.transit.sourceTimestamp }
        : {}),
    };
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeFrameForApi(frame: TelemetryFrame): TelemetryFrame {
  const zones: Partial<Record<ZoneId, number | null>> = {};
  for (const zoneId of ALL_ZONES) {
    const value = frame.zones[zoneId];
    zones[zoneId] =
      typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
        ? value
        : null;
  }
  return {
    ...frame,
    zones,
  };
}

export function buildLocalRulebookPlan(
  input: PlanRequest,
  reason: string,
  blockedByServer = false,
): GeneratedPlan {
  const validZones = ALL_ZONES.map((zoneId) => ({
    zoneId,
    value: input.frame.zones[zoneId],
  })).filter(
    (entry): entry is { zoneId: ZoneId; value: number } =>
      typeof entry.value === "number" && Number.isFinite(entry.value),
  );
  const peak = validZones.sort((left, right) => right.value - left.value)[0];
  const zoneId: ZoneId = peak?.zoneId ?? "transit";
  const priority: Priority =
    (peak?.value ?? 0) >= 90
      ? "critical"
      : (peak?.value ?? 0) >= 76
        ? "high"
        : "medium";
  return {
    traceId: `local-${Date.now()}`,
    source: "local-rulebook",
    abstained: false,
    reason,
    blockedByServer,
    summary: `Deterministic local rulebook active (${reason}). Review supervisor guidance for ${zoneId}.`,
    fanMessage: `Please follow staff guidance near ${zoneId}. Check venue signage for your route.`,
    actions: [
      {
        title: `Execute local check at ${zoneId}`,
        dispatch: `Stage a supervisor and accessible-assistance lead at ${zoneId}; confirm physical conditions before broadcasting.`,
        priority,
        channel: "radio",
        zoneId,
      },
    ],
  };
}

function parseServerPlan(payload: unknown): GeneratedPlan | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const raw = payload as Record<string, unknown>;
  const source = raw["source"];
  if (
    source !== "openai" &&
    source !== "safety-fallback" &&
    source !== "abstention"
  ) {
    return null;
  }
  const summary = sanitizeExternalText(raw["summary"], 480).text;
  const fanMessage = sanitizeExternalText(raw["fanMessage"], 280).text;
  const traceId = sanitizeExternalText(raw["traceId"] ?? `trace-${Date.now()}`, 80).text;
  const reason =
    typeof raw["reason"] === "string" && raw["reason"].trim().length > 0
      ? sanitizeExternalText(raw["reason"], 300).text
      : null;
  const abstained = raw["abstained"] === true || source === "abstention";

  if (!summary || !fanMessage) return null;

  if (abstained) {
    return {
      traceId,
      source: "abstention",
      abstained: true,
      reason: reason ?? "Plan API abstained due to insufficient evidence or safety policy.",
      summary,
      fanMessage,
      actions: [],
    };
  }

  if (!Array.isArray(raw["actions"]) || raw["actions"].length === 0) {
    return null;
  }

  const actions: GeneratedPlanAction[] = [];
  for (const item of raw["actions"].slice(0, 4)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const entry = item as Record<string, unknown>;
    const priority = PrioritySchema.safeParse(entry["priority"]);
    const channel = DispatchChannelSchema.safeParse(entry["channel"]);
    const zoneId = ZoneIdSchema.safeParse(entry["zoneId"]);
    const title = sanitizeExternalText(entry["title"], 120).text;
    const dispatch = sanitizeExternalText(entry["dispatch"], 500).text;
    if (!priority.success || !channel.success || !zoneId.success || !title || !dispatch) {
      return null;
    }
    actions.push({
      title,
      dispatch,
      priority: priority.data,
      channel: channel.data,
      zoneId: zoneId.data,
    });
  }

  return {
    traceId,
    source,
    abstained: false,
    reason,
    summary,
    fanMessage,
    actions,
  };
}

function linkPlanAbort(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
  };
}

export async function requestPlan(
  input: PlanRequest,
  options: PlanRequestOptions = {},
): Promise<GeneratedPlan> {
  if (options.apiDegraded) {
    return buildLocalRulebookPlan(input, "manual-api-degraded-toggle");
  }

  if (options.signal?.aborted) {
    const error = new Error("Plan request aborted");
    error.name = "AbortError";
    throw error;
  }

  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const sanitizedInput: PlanRequest = {
    venueId: input.venueId,
    scenarioId: input.scenarioId,
    language: input.language,
    operatorOverride: input.operatorOverride
      .trim()
      .slice(0, MAX_OPERATOR_OVERRIDE_LENGTH),
    frame: normalizeFrameForApi(input.frame),
    ...(input.publicContext
      ? { publicContext: sanitizePublicContext(input.publicContext) }
      : {}),
  };

  const { signal, cleanup } = linkPlanAbort(
    options.signal,
    options.timeoutMs ?? DEFAULT_PLAN_TIMEOUT_MS,
  );

  try {
    const response = await fetchImpl("/api/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sanitizedInput),
      signal,
    });

    if (response.status === 422) {
      return buildLocalRulebookPlan(
        input,
        "operator-note-blocked-by-server",
        true,
      );
    }

    if (!response.ok) {
      return buildLocalRulebookPlan(input, `http-${response.status}`);
    }

    const raw = await response.json().catch(() => null);
    const parsed = parseServerPlan(raw);
    if (!parsed) {
      return buildLocalRulebookPlan(input, "invalid-plan-response");
    }
    return parsed;
  } catch (error) {
    if (options.signal?.aborted) {
      throw error;
    }
    const reason = isPlanAbortError(error)
      ? "plan-request-timeout"
      : "plan-network-unavailable";
    return buildLocalRulebookPlan(input, reason);
  } finally {
    cleanup();
  }
}

export function planActions(plan: GeneratedPlan): ActionCommand[] {
  return plan.actions.map((action, index) => ({
    id: `generated-${index + 1}`,
    title: action.title,
    dispatch: action.dispatch,
    priority: action.priority,
    channel: action.channel,
    requiresApproval: true,
    physicalBackup: action.zoneId === "transit" || action.zoneId === "west",
    mapOverlay: { kind: "zone", label: action.title, zoneId: action.zoneId },
  }));
}
