import { BinaryReader, WireType } from "@protobuf-ts/runtime";
import { sanitizeExternalText } from "./_shared.js";

export const MAX_GTFS_RT_BYTES = 8 * 1024 * 1024;
const MAX_ENTITIES = 25_000;
const MAX_SUB_ITEMS = 256;

const ALERT_CAUSE_NAMES = {
  1: "UNKNOWN_CAUSE",
  2: "OTHER_CAUSE",
  3: "TECHNICAL_PROBLEM",
  4: "STRIKE",
  5: "DEMONSTRATION",
  6: "ACCIDENT",
  7: "HOLIDAY",
  8: "WEATHER",
  9: "MAINTENANCE",
  10: "CONSTRUCTION",
  11: "POLICE_ACTIVITY",
  12: "MEDICAL_EMERGENCY",
};

const ALERT_EFFECT_NAMES = {
  1: "NO_SERVICE",
  2: "REDUCED_SERVICE",
  3: "SIGNIFICANT_DELAYS",
  4: "DETOUR",
  5: "ADDITIONAL_SERVICE",
  6: "MODIFIED_SERVICE",
  7: "OTHER_EFFECT",
  8: "UNKNOWN_EFFECT",
  9: "STOP_MOVED",
  10: "NO_EFFECT",
  11: "ACCESSIBILITY_ISSUE",
};

const ALERT_SEVERITY_NAMES = {
  1: "UNKNOWN",
  2: "INFO",
  3: "WARNING",
  4: "SEVERE",
};

function assertWireType(wireType, expected, fieldName) {
  if (wireType !== expected) {
    throw new Error(`gtfs_rt_invalid_wire_type_${fieldName}`);
  }
}

function ulongToSafeNumber(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === "bigint") {
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) && asNumber >= 0 ? asNumber : null;
  }
  if (value && typeof value.toString === "function") {
    const parsed = Number(value.toString());
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function unixSecondsToIso(seconds) {
  if (typeof seconds !== "number" || seconds <= 0) return null;
  const date = new Date(seconds * 1000);
  if (!Number.isFinite(date.getTime())) return null;
  // Reject implausible far-future/ancient timestamps indicating corrupt wire data.
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2100) return null;
  return date.toISOString();
}

function readTranslation(bytes) {
  const reader = new BinaryReader(bytes);
  let text = "";
  let language = "";
  while (reader.pos < reader.len) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 1) {
      assertWireType(wireType, WireType.LengthDelimited, "translation_text");
      text = reader.string();
    } else if (fieldNo === 2) {
      assertWireType(wireType, WireType.LengthDelimited, "translation_lang");
      language = reader.string();
    } else {
      reader.skip(wireType);
    }
  }
  return { text, language };
}

function readTranslatedString(bytes, maxLength) {
  const reader = new BinaryReader(bytes);
  const translations = [];
  while (reader.pos < reader.len && translations.length < MAX_SUB_ITEMS) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 1) {
      assertWireType(wireType, WireType.LengthDelimited, "translation");
      translations.push(readTranslation(reader.bytes()));
    } else {
      reader.skip(wireType);
    }
  }
  const preferred =
    translations.find((item) => item.language.toLowerCase().startsWith("en")) ||
    translations.find((item) => item.text.trim().length > 0);
  return preferred ? sanitizeExternalText(preferred.text, maxLength) : "";
}

function readTimeRange(bytes) {
  const reader = new BinaryReader(bytes);
  let start = null;
  let end = null;
  while (reader.pos < reader.len) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 1) {
      assertWireType(wireType, WireType.Varint, "time_range_start");
      start = ulongToSafeNumber(reader.uint64());
    } else if (fieldNo === 2) {
      assertWireType(wireType, WireType.Varint, "time_range_end");
      end = ulongToSafeNumber(reader.uint64());
    } else {
      reader.skip(wireType);
    }
  }
  return {
    start: unixSecondsToIso(start),
    end: unixSecondsToIso(end),
  };
}

function readTripDescriptor(bytes) {
  const reader = new BinaryReader(bytes);
  let tripId = null;
  let routeId = null;
  while (reader.pos < reader.len) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 1) {
      assertWireType(wireType, WireType.LengthDelimited, "trip_id");
      tripId = sanitizeExternalText(reader.string(), 96) || null;
    } else if (fieldNo === 5) {
      assertWireType(wireType, WireType.LengthDelimited, "route_id");
      routeId = sanitizeExternalText(reader.string(), 64) || null;
    } else {
      reader.skip(wireType);
    }
  }
  return { tripId, routeId };
}

function readEntitySelector(bytes) {
  const reader = new BinaryReader(bytes);
  let routeId = null;
  let stopId = null;
  while (reader.pos < reader.len) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 2) {
      assertWireType(wireType, WireType.LengthDelimited, "selector_route_id");
      routeId = sanitizeExternalText(reader.string(), 64) || null;
    } else if (fieldNo === 4) {
      assertWireType(wireType, WireType.LengthDelimited, "selector_trip");
      const trip = readTripDescriptor(reader.bytes());
      if (!routeId && trip.routeId) routeId = trip.routeId;
    } else if (fieldNo === 5) {
      assertWireType(wireType, WireType.LengthDelimited, "selector_stop_id");
      stopId = sanitizeExternalText(reader.string(), 64) || null;
    } else {
      reader.skip(wireType);
    }
  }
  return { routeId, stopId };
}

function readAlert(bytes) {
  const reader = new BinaryReader(bytes);
  const activePeriods = [];
  const routes = new Set();
  let cause = "UNKNOWN_CAUSE";
  let effect = "UNKNOWN_EFFECT";
  let severity = "UNKNOWN";
  let header = "";
  let description = "";

  while (reader.pos < reader.len) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 1 && activePeriods.length < MAX_SUB_ITEMS) {
      assertWireType(wireType, WireType.LengthDelimited, "active_period");
      activePeriods.push(readTimeRange(reader.bytes()));
    } else if (fieldNo === 5 && routes.size < MAX_SUB_ITEMS) {
      assertWireType(wireType, WireType.LengthDelimited, "informed_entity");
      const selector = readEntitySelector(reader.bytes());
      if (selector.routeId) routes.add(selector.routeId);
    } else if (fieldNo === 6) {
      assertWireType(wireType, WireType.Varint, "alert_cause");
      cause = ALERT_CAUSE_NAMES[reader.int32()] || "OTHER_CAUSE";
    } else if (fieldNo === 7) {
      assertWireType(wireType, WireType.Varint, "alert_effect");
      effect = ALERT_EFFECT_NAMES[reader.int32()] || "OTHER_EFFECT";
    } else if (fieldNo === 10) {
      assertWireType(wireType, WireType.LengthDelimited, "header_text");
      header = readTranslatedString(reader.bytes(), 240);
    } else if (fieldNo === 11) {
      assertWireType(wireType, WireType.LengthDelimited, "description_text");
      description = readTranslatedString(reader.bytes(), 500);
    } else if (fieldNo === 14) {
      assertWireType(wireType, WireType.Varint, "severity_level");
      severity = ALERT_SEVERITY_NAMES[reader.int32()] || "UNKNOWN";
    } else {
      reader.skip(wireType);
    }
  }

  return {
    cause,
    effect,
    severity,
    header,
    description,
    routes: Array.from(routes).slice(0, 30),
    activeFrom: activePeriods[0]?.start || null,
    activeUntil: activePeriods[0]?.end || null,
  };
}

function readVehiclePosition(bytes) {
  const reader = new BinaryReader(bytes);
  let routeId = null;
  let timestamp = null;
  while (reader.pos < reader.len) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 1) {
      assertWireType(wireType, WireType.LengthDelimited, "vehicle_trip");
      const trip = readTripDescriptor(reader.bytes());
      routeId = trip.routeId;
    } else if (fieldNo === 5) {
      assertWireType(wireType, WireType.Varint, "vehicle_timestamp");
      timestamp = unixSecondsToIso(ulongToSafeNumber(reader.uint64()));
    } else {
      reader.skip(wireType);
    }
  }
  return { routeId, timestamp };
}

function readFeedHeader(bytes) {
  const reader = new BinaryReader(bytes);
  let version = "";
  let timestamp = null;
  while (reader.pos < reader.len) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 1) {
      assertWireType(wireType, WireType.LengthDelimited, "header_version");
      version = sanitizeExternalText(reader.string(), 16);
    } else if (fieldNo === 3) {
      assertWireType(wireType, WireType.Varint, "header_timestamp");
      timestamp = unixSecondsToIso(ulongToSafeNumber(reader.uint64()));
    } else {
      reader.skip(wireType);
    }
  }
  return { version, timestamp };
}

function readFeedEntity(bytes) {
  const reader = new BinaryReader(bytes);
  let id = "";
  let isDeleted = false;
  let alert = null;
  let vehicle = null;
  while (reader.pos < reader.len) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 1) {
      assertWireType(wireType, WireType.LengthDelimited, "entity_id");
      id = sanitizeExternalText(reader.string(), 160);
    } else if (fieldNo === 2) {
      assertWireType(wireType, WireType.Varint, "is_deleted");
      isDeleted = reader.bool();
    } else if (fieldNo === 4) {
      assertWireType(wireType, WireType.LengthDelimited, "vehicle");
      vehicle = readVehiclePosition(reader.bytes());
    } else if (fieldNo === 5) {
      assertWireType(wireType, WireType.LengthDelimited, "alert");
      alert = readAlert(reader.bytes());
    } else {
      reader.skip(wireType);
    }
  }
  return { id, isDeleted, alert, vehicle };
}

/**
 * Decodes a GTFS-Realtime protobuf FeedMessage using @protobuf-ts/runtime BinaryReader.
 * Validates presence of a FeedHeader and guards against malformed or oversized payloads.
 */
export function decodeGtfsRtFeedMessage(buffer) {
  const bytes =
    buffer instanceof Uint8Array
      ? buffer
      : buffer instanceof ArrayBuffer
        ? new Uint8Array(buffer)
        : null;

  if (!bytes || bytes.byteLength === 0) {
    throw new Error("gtfs_rt_empty_payload");
  }
  if (bytes.byteLength > MAX_GTFS_RT_BYTES) {
    throw new Error("gtfs_rt_payload_too_large");
  }

  const reader = new BinaryReader(bytes);
  let header = null;
  const entities = [];

  while (reader.pos < reader.len) {
    const [fieldNo, wireType] = reader.tag();
    if (fieldNo === 1) {
      assertWireType(wireType, WireType.LengthDelimited, "feed_header");
      header = readFeedHeader(reader.bytes());
    } else if (fieldNo === 2) {
      assertWireType(wireType, WireType.LengthDelimited, "feed_entity");
      if (entities.length >= MAX_ENTITIES) {
        throw new Error("gtfs_rt_entity_limit_exceeded");
      }
      const entity = readFeedEntity(reader.bytes());
      if (!entity.isDeleted) {
        entities.push(entity);
      }
    } else {
      reader.skip(wireType);
    }
  }

  if (!header || header.version.length === 0) {
    throw new Error("gtfs_rt_missing_header");
  }

  return { header, entities };
}
