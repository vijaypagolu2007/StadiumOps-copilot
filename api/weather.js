import { fetchFeedEnvelope } from "./_feedClient.js";
import {
  getQueryParam,
  json,
  normalizeIsoTimestamp,
  requireMethod,
} from "./_shared.js";
import { OPEN_METEO_DOCS_URL, getVenueById } from "./_venues.js";

const WEATHER_TTL_MS = 5 * 60 * 1000;
const FORECAST_HOURS = 12;

const WMO_WEATHER_LABELS = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Slight snowfall",
  73: "Moderate snowfall",
  75: "Heavy snowfall",
  77: "Snow grains",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  85: "Slight snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail",
};

function weatherLabelForCode(code) {
  return WMO_WEATHER_LABELS[code] || `Weather code ${code}`;
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function transformOpenMeteoPayload(venue, payload) {
  if (!payload || typeof payload !== "object") return null;
  const current = payload.current;
  const hourly = payload.hourly;
  if (!current || typeof current !== "object" || !hourly || typeof hourly !== "object") {
    return null;
  }

  const observedAt = normalizeIsoTimestamp(current.time);
  if (
    !observedAt ||
    !isFiniteNumber(current.temperature_2m) ||
    !isFiniteNumber(current.apparent_temperature) ||
    !isFiniteNumber(current.relative_humidity_2m) ||
    !isFiniteNumber(current.precipitation) ||
    !isFiniteNumber(current.wind_speed_10m) ||
    !isFiniteNumber(current.wind_gusts_10m) ||
    !isFiniteNumber(current.weather_code)
  ) {
    return null;
  }

  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const temps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
  const precipProbs = Array.isArray(hourly.precipitation_probability)
    ? hourly.precipitation_probability
    : [];
  const precips = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
  const winds = Array.isArray(hourly.wind_speed_10m) ? hourly.wind_speed_10m : [];
  const codes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];

  const hourlyPoints = [];
  const count = Math.min(times.length, FORECAST_HOURS);
  for (let i = 0; i < count; i += 1) {
    const time = normalizeIsoTimestamp(times[i]);
    const temperatureC = temps[i];
    const precipitationMm = precips[i];
    const windSpeedKmh = winds[i];
    const weatherCode = Math.round(Number(codes[i]));
    if (
      !time ||
      !isFiniteNumber(temperatureC) ||
      !isFiniteNumber(precipitationMm) ||
      !isFiniteNumber(windSpeedKmh) ||
      !Number.isInteger(weatherCode) ||
      weatherCode < 0 ||
      weatherCode > 99
    ) {
      continue;
    }
    const rawProb = precipProbs[i];
    const precipitationProbabilityPercent = isFiniteNumber(rawProb)
      ? Math.max(0, Math.min(100, rawProb))
      : null;
    hourlyPoints.push({
      time,
      temperatureC,
      precipitationProbabilityPercent,
      precipitationMm: Math.max(0, precipitationMm),
      windSpeedKmh: Math.max(0, windSpeedKmh),
      weatherCode,
      weatherLabel: weatherLabelForCode(weatherCode),
    });
  }

  const currentCode = Math.round(current.weather_code);
  if (currentCode < 0 || currentCode > 99) return null;

  return {
    sourceTimestamp: observedAt,
    quality: hourlyPoints.length > 0 ? "verified" : "degraded",
    data: {
      venueId: venue.id,
      latitude: venue.latitude,
      longitude: venue.longitude,
      timezone: venue.timezone,
      observedAt,
      temperatureC: current.temperature_2m,
      apparentTemperatureC: current.apparent_temperature,
      relativeHumidityPercent: Math.max(0, Math.min(100, current.relative_humidity_2m)),
      precipitationMm: Math.max(0, current.precipitation),
      windSpeedKmh: Math.max(0, current.wind_speed_10m),
      windGustsKmh: Math.max(0, current.wind_gusts_10m),
      weatherCode: currentCode,
      weatherLabel: weatherLabelForCode(currentCode),
      units: {
        temperature: "°C",
        humidity: "%",
        precipitation: "mm",
        windSpeed: "km/h",
        precipitationProbability: "%",
      },
      hourly: hourlyPoints,
    },
  };
}

export default async function handler(req, res) {
  if (!requireMethod(req, res, "GET")) return;
  const venueId = getQueryParam(req, "venueId");
  const venue = getVenueById(venueId);
  if (!venue) {
    json(res, 400, { error: "invalid_venue_id" });
    return;
  }

  const params = new URLSearchParams({
    latitude: String(venue.latitude),
    longitude: String(venue.longitude),
    current:
      "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_gusts_10m",
    hourly:
      "temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m",
    forecast_hours: String(FORECAST_HOURS),
    timezone: "GMT",
  });
  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;

  const { envelope, cacheState } = await fetchFeedEnvelope({
    cacheKey: `weather:${venue.id}`,
    url,
    publicSourceUrl: OPEN_METEO_DOCS_URL,
    source: "Open-Meteo Weather Forecast API",
    unit: "°C, %, mm, km/h",
    ttlMs: WEATHER_TTL_MS,
    headers: { Accept: "application/json" },
    transform: (payload) => transformOpenMeteoPayload(venue, payload),
  });

  res.setHeader("X-Feed-Cache", cacheState);
  json(res, 200, envelope);
}
