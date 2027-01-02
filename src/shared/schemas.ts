import { z } from "zod";

export const VenueIdSchema = z.enum([
  "ny-nj",
  "toronto",
  "boston",
  "philadelphia",
  "miami",
  "dallas",
  "kansas",
  "houston",
  "atlanta",
  "monterrey",
  "mexico-city",
  "vancouver",
  "seattle",
  "sf-bay",
  "los-angeles",
  "guadalajara",
]);

export const ScenarioIdSchema = z.enum([
  "gateSurge",
  "accessReroute",
  "stormDelay",
  "transitCrush",
  "sustainability",
  "volunteerGap",
]);

export const ZoneIdSchema = z.enum([
  "north",
  "south",
  "west",
  "east",
  "transit",
  "fan",
  "bowl",
]);

export const DensityBandSchema = z.enum([
  "low",
  "watch",
  "high",
  "critical",
  "fallback",
]);

export const PrioritySchema = z.enum(["low", "medium", "high", "critical"]);

export const DispatchChannelSchema = z.enum([
  "app",
  "led",
  "radio",
  "volunteer-tablet",
  "transit-partner",
  "facilities",
  "sustainability-team",
]);

export const DataStatusSchema = z.enum([
  "live",
  "simulated",
  "historical",
  "stale",
  "unavailable",
]);

export const DataQualitySchema = z.enum([
  "verified",
  "degraded",
  "unavailable",
  "synthetic",
]);

export const CountryCodeSchema = z.enum(["US", "CA", "MX"]);
export const VenueRoofTypeSchema = z.enum(["open", "retractable", "fixed"]);

export const SafeTextSchema = z
  .string()
  .min(1)
  .max(1200)
  .refine(
    (value) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value),
    "control characters are not allowed",
  )
  .refine((value) => !/<\s*script/i.test(value), "script tags are not allowed")
  .refine(
    (value) => !/javascript\s*:/i.test(value),
    "javascript URLs are not allowed",
  );

const OptionalSafeTextSchema = z
  .string()
  .max(1200)
  .refine(
    (value) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value),
    "control characters are not allowed",
  )
  .refine((value) => !/<\s*script/i.test(value), "script tags are not allowed")
  .refine(
    (value) => !/javascript\s*:/i.test(value),
    "javascript URLs are not allowed",
  );

const SafeHttpsUrlSchema = z
  .string()
  .url()
  .max(500)
  .refine(
    (value) => value.startsWith("https://"),
    "only https URLs are allowed",
  );

export const IsoDateTimeOffsetSchema = z.iso.datetime({ offset: true });

export const DataProvenanceSchema = z.object({
  status: DataStatusSchema,
  quality: DataQualitySchema,
  source: SafeTextSchema,
  sourceUrl: SafeHttpsUrlSchema,
  fetchedAt: IsoDateTimeOffsetSchema,
  sourceTimestamp: IsoDateTimeOffsetSchema.nullable(),
  ttlMs: z.number().int().nonnegative(),
  freshnessMs: z.number().int().nonnegative().nullable(),
  unit: z.string().min(1).max(64),
  note: OptionalSafeTextSchema.optional(),
});

export function createFeedEnvelopeSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    data: dataSchema.nullable(),
    provenance: DataProvenanceSchema,
    error: OptionalSafeTextSchema.optional(),
  });
}

export const WeatherForecastPointSchema = z.object({
  time: IsoDateTimeOffsetSchema,
  temperatureC: z.number().finite().min(-80).max(65),
  precipitationProbabilityPercent: z.number().finite().min(0).max(100).nullable(),
  precipitationMm: z.number().finite().min(0).max(500),
  windSpeedKmh: z.number().finite().min(0).max(400),
  weatherCode: z.number().int().min(0).max(99),
  weatherLabel: SafeTextSchema,
});

export const WeatherSnapshotSchema = z.object({
  venueId: VenueIdSchema,
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  timezone: z.string().min(1).max(64),
  observedAt: IsoDateTimeOffsetSchema,
  temperatureC: z.number().finite().min(-80).max(65),
  apparentTemperatureC: z.number().finite().min(-95).max(75),
  relativeHumidityPercent: z.number().finite().min(0).max(100),
  precipitationMm: z.number().finite().min(0).max(500),
  windSpeedKmh: z.number().finite().min(0).max(400),
  windGustsKmh: z.number().finite().min(0).max(500),
  weatherCode: z.number().int().min(0).max(99),
  weatherLabel: SafeTextSchema,
  units: z.object({
    temperature: z.literal("°C"),
    humidity: z.literal("%"),
    precipitation: z.literal("mm"),
    windSpeed: z.literal("km/h"),
    precipitationProbability: z.literal("%"),
  }),
  hourly: z.array(WeatherForecastPointSchema).max(24),
});

export const OfficialAlertSchema = z.object({
  id: z.string().min(1).max(200),
  event: SafeTextSchema,
  severity: z.enum(["Extreme", "Severe", "Moderate", "Minor", "Unknown"]),
  urgency: z.enum(["Immediate", "Expected", "Future", "Past", "Unknown"]),
  certainty: z.string().min(1).max(64),
  headline: SafeTextSchema,
  description: OptionalSafeTextSchema,
  areaDesc: OptionalSafeTextSchema,
  effectiveAt: IsoDateTimeOffsetSchema.nullable(),
  expiresAt: IsoDateTimeOffsetSchema.nullable(),
  sourceUrl: SafeHttpsUrlSchema,
});

export const AlertsSnapshotSchema = z.object({
  venueId: VenueIdSchema,
  country: CountryCodeSchema,
  supported: z.boolean(),
  activeCount: z.number().int().nonnegative(),
  alerts: z.array(OfficialAlertSchema).max(25),
});

export const TransitAlertSchema = z.object({
  id: z.string().min(1).max(200),
  effect: z.string().min(1).max(80),
  cause: z.string().min(1).max(80),
  severity: z.string().min(1).max(40),
  header: SafeTextSchema,
  description: OptionalSafeTextSchema,
  routes: z.array(z.string().min(1).max(64)).max(30),
  activeFrom: IsoDateTimeOffsetSchema.nullable(),
  activeUntil: IsoDateTimeOffsetSchema.nullable(),
});

export const TransitRouteSummarySchema = z.object({
  routeId: z.string().min(1).max(64),
  label: SafeTextSchema,
  activeVehicles: z.number().int().nonnegative(),
  activeAlerts: z.number().int().nonnegative(),
  relevantToVenue: z.boolean(),
});

export const TransitSnapshotSchema = z.object({
  venueId: VenueIdSchema,
  provider: z.string().min(1).max(64),
  supported: z.boolean(),
  feedTimestamp: IsoDateTimeOffsetSchema.nullable(),
  activeVehicleCount: z.number().int().nonnegative(),
  relevantVehicleCount: z.number().int().nonnegative(),
  activeAlertCount: z.number().int().nonnegative(),
  relevantAlertCount: z.number().int().nonnegative(),
  railSummary: z.array(TransitRouteSummarySchema).max(20),
  alerts: z.array(TransitAlertSchema).max(20),
  note: OptionalSafeTextSchema.optional(),
});

export const VenueMetadataSchema = z.object({
  id: VenueIdSchema,
  officialName: SafeTextSchema,
  commercialName: SafeTextSchema,
  city: SafeTextSchema,
  hostArea: SafeTextSchema,
  country: CountryCodeSchema,
  region: z.enum(["East", "Central", "West"]),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  timezone: z.string().min(1).max(64),
  capacity: z.number().int().positive(),
  standardCapacity: z.number().int().positive(),
  roofType: VenueRoofTypeSchema,
  transitHub: SafeTextSchema,
  transitProfile: SafeTextSchema,
  baseRisk: z.number().finite().min(0).max(100),
  baseWait: z.number().finite().min(0).max(120),
  access: z.number().finite().min(0).max(100),
  waste: z.number().finite().min(0).max(100),
  supportsNws: z.boolean(),
  supportsGtfsRt: z.boolean(),
  gtfsRtProvider: z.string().min(1).max(64).nullable(),
  sources: z.object({
    venueInfoUrl: SafeHttpsUrlSchema,
    weatherUrl: SafeHttpsUrlSchema,
    alertsUrl: SafeHttpsUrlSchema.nullable(),
    transitUrl: SafeHttpsUrlSchema.nullable(),
  }),
});

export const WeatherFeedEnvelopeSchema =
  createFeedEnvelopeSchema(WeatherSnapshotSchema);
export const AlertsFeedEnvelopeSchema =
  createFeedEnvelopeSchema(AlertsSnapshotSchema);
export const TransitFeedEnvelopeSchema =
  createFeedEnvelopeSchema(TransitSnapshotSchema);
export const VenueResponseSchema = z.object({
  venue: VenueMetadataSchema,
});
export const VenuesResponseSchema = z.object({
  venues: z.array(VenueMetadataSchema).length(16),
});

export const TelemetryFrameSchema = z.object({
  venueId: VenueIdSchema,
  timestamp: z.iso.datetime(),
  sequence: z.number().int().nonnegative(),
  zones: z.partialRecord(ZoneIdSchema, z.number().min(0).max(100).nullable()),
  waitMinutes: z.number().min(0).max(120),
  accessibleRouteCoverage: z.number().min(0).max(100),
  wasteDiversion: z.number().min(0).max(100),
  source: z.enum(["edge-gateway", "replay", "simulation"]),
  quality: z.enum(["clean", "degraded", "corrupt"]),
});

export const CacheFingerprintSchema = z.object({
  schemaVersion: z.literal("stadiumops.cache-key.v2"),
  venueId: VenueIdSchema,
  scenarioId: ScenarioIdSchema,
  language: z.string().min(2).max(12),
  mode: z.enum(["balanced", "safety", "fan", "sustainability"]),
  telemetryQuality: z.enum(["clean", "fallback"]),
  densityBands: z.partialRecord(ZoneIdSchema, DensityBandSchema),
  metricBands: z.object({
    risk: DensityBandSchema,
    wait: DensityBandSchema,
    access: DensityBandSchema,
    waste: DensityBandSchema,
  }),
  verification: z.object({
    status: z.enum(["awaiting", "verified", "below_target", "negative"]),
    complianceBand: z.union([DensityBandSchema, z.literal("negative")]),
  }),
  edgeAlertIds: z.array(z.string().regex(/^[a-z0-9-]+$/i)).max(30),
});

export const ActionCommandSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/i),
  priority: PrioritySchema,
  title: SafeTextSchema,
  dispatch: SafeTextSchema,
  channel: DispatchChannelSchema,
  requiresApproval: z.boolean(),
  physicalBackup: z.boolean(),
  mapOverlay: z
    .object({
      kind: z.enum(["lane", "route", "marker", "zone"]),
      label: SafeTextSchema,
      from: ZoneIdSchema.optional(),
      to: ZoneIdSchema.optional(),
      zoneId: ZoneIdSchema.optional(),
    })
    .optional(),
});

export const DecisionEnvelopeSchema = z
  .object({
    id: z.string().regex(/^decision-[a-z0-9-]+$/i),
    venueId: VenueIdSchema,
    venueName: z.string(),
    scenarioId: ScenarioIdSchema,
    language: z.string().min(2).max(12),
    fanMessage: SafeTextSchema,
    abstained: z.boolean().optional(),
    abstentionReason: SafeTextSchema.optional(),
    metrics: z.object({
      risk: z.number(),
      wait: z.number(),
      access: z.number(),
      waste: z.number(),
    }),
    multilingualMessages: z.array(
      z.object({
        language: z.string().min(2).max(12),
        label: SafeTextSchema,
        channels: z.tuple([z.literal("app"), z.literal("led")]),
        appText: SafeTextSchema,
        ledText: SafeTextSchema,
        dir: z.enum(["ltr", "rtl"]),
      }),
    ),
    verification: z.object({
      targetPercent: z.number().min(0).max(100),
      observedPercent: z.number().min(-100).max(100),
      complianceRate: z.number().min(-100).max(200),
      status: z.enum(["awaiting", "verified", "below_target", "negative"]),
      evidence: SafeTextSchema,
      nextAction: SafeTextSchema,
      lastChecked: SafeTextSchema,
    }),
    spatialChecks: z.object({
      accessibleAssistanceSafe: z.boolean(),
      recommendation: SafeTextSchema,
      routes: z.array(
        z.object({
          id: z.string().regex(/^[a-z0-9-]+$/i),
          label: SafeTextSchema,
          status: z.enum(["clear", "blocked", "uncertain"]),
          zones: z.array(ZoneIdSchema),
          blockers: z.array(
            z.object({
              zoneId: ZoneIdSchema,
              band: DensityBandSchema,
              value: z.number().min(0).max(100).nullable(),
            }),
          ),
        }),
      ),
    }),
    edgeAlerts: z.array(
      z.object({
        id: z.string().regex(/^[a-z0-9-]+$/i),
        priority: PrioritySchema,
        title: SafeTextSchema,
        summary: SafeTextSchema,
        zoneId: ZoneIdSchema.optional(),
      }),
    ),
    grounding: z.array(
      z.object({
        id: z.string(),
        version: z.string(),
        tags: z.array(z.string()),
        text: SafeTextSchema,
        sourceUri: z.string(),
        score: z.number().finite(),
      }),
    ),
    guardrails: z.object({
      blocked: z.boolean(),
      passed: z.boolean(),
      score: z.number().min(0).max(100),
      issues: z.array(SafeTextSchema),
      canaryLeaked: z.boolean(),
      rateLimited: z.boolean(),
    }),
    actions: z.array(ActionCommandSchema).max(20),
    dispatchLock: z.object({
      status: z.enum(["locked", "unlocked", "rejected"]),
      requiresSignature: z.boolean(),
      keyId: z.string().optional(),
      signature: z.string().optional(),
      signedAt: z.iso.datetime().optional(),
    }),
    runtime: z.object({
      schemaVersion: z.literal("stadiumops.action.v1"),
      generationMode: z.enum([
        "llm-tool-call",
        "local-rule-state-machine",
        "abstained-insufficient-evidence",
      ]),
      fallbackState: z.enum(["not-needed", "local-rulebook", "abstained"]),
      fingerprint: CacheFingerprintSchema,
      traceId: z.string(),
      generatedAt: z.iso.datetime(),
    }),
  })
  .superRefine((envelope, ctx) => {
    if (envelope.abstained === true) {
      if (envelope.actions.length > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["actions"],
          message: "abstained decisions must not include dispatch actions",
        });
      }
      return;
    }
    if (envelope.actions.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["actions"],
        message: "non-abstained decisions must include at least one action",
      });
    }
  });

export type DecisionEnvelopeDto = z.infer<typeof DecisionEnvelopeSchema>;
