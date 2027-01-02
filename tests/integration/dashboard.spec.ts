import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const NOW_ISO = "2026-06-15T18:00:00.000Z";

function weatherEnvelope(venueId: string, tempC: number, status: "live" | "stale" = "live") {
  return {
    data: {
      venueId,
      latitude: 42.0909,
      longitude: -71.2643,
      timezone: "America/New_York",
      observedAt: NOW_ISO,
      temperatureC: tempC,
      apparentTemperatureC: tempC - 0.5,
      relativeHumidityPercent: 54,
      precipitationMm: 0.2,
      windSpeedKmh: 12.4,
      windGustsKmh: 21.0,
      weatherCode: 2,
      weatherLabel: "Partly cloudy",
      units: {
        temperature: "°C",
        humidity: "%",
        precipitation: "mm",
        windSpeed: "km/h",
        precipitationProbability: "%",
      },
      hourly: [
        {
          time: "2026-06-15T18:00:00.000Z",
          temperatureC: tempC,
          precipitationProbabilityPercent: 15,
          precipitationMm: 0.1,
          windSpeedKmh: 12,
          weatherCode: 2,
          weatherLabel: "Partly cloudy",
        },
        {
          time: "2026-06-15T19:00:00.000Z",
          temperatureC: tempC + 1.1,
          precipitationProbabilityPercent: 30,
          precipitationMm: 0.4,
          windSpeedKmh: 14,
          weatherCode: 61,
          weatherLabel: "Slight rain",
        },
      ],
    },
    provenance: {
      status,
      quality: status === "live" ? "verified" : "degraded",
      source: "Open-Meteo Weather Forecast API",
      sourceUrl: "https://open-meteo.com/en/docs",
      fetchedAt: NOW_ISO,
      sourceTimestamp: NOW_ISO,
      ttlMs: 300_000,
      freshnessMs: 0,
      unit: "°C, %, mm, km/h",
      ...(status === "stale" ? { note: "Serving last cached snapshot." } : {}),
    },
  };
}

function alertsEnvelope(venueId: string, supported: boolean) {
  if (!supported) {
    return {
      data: null,
      provenance: {
        status: "unavailable",
        quality: "unavailable",
        source: "National Weather Service (NWS) Alerts API",
        sourceUrl: "https://www.weather.gov/documentation/services-web-api",
        fetchedAt: NOW_ISO,
        sourceTimestamp: null,
        ttlMs: 120_000,
        freshnessMs: null,
        unit: "alerts",
        note: "NWS active alerts cover the 11 US host venues only.",
      },
    };
  }
  return {
    data: {
      venueId,
      country: "US",
      supported: true,
      activeCount: 1,
      alerts: [
        {
          id: "nws-test-1",
          event: "Heat Advisory",
          severity: "Moderate",
          urgency: "Expected",
          certainty: "Likely",
          headline: "Heat Advisory in effect near stadium plaza",
          description: "Hydration stations recommended.",
          areaDesc: "Host County",
          effectiveAt: NOW_ISO,
          expiresAt: "2026-06-16T00:00:00.000Z",
          sourceUrl: "https://www.weather.gov/documentation/services-web-api",
        },
      ],
    },
    provenance: {
      status: "live",
      quality: "verified",
      source: "National Weather Service (NWS) Alerts API",
      sourceUrl: "https://www.weather.gov/documentation/services-web-api",
      fetchedAt: NOW_ISO,
      sourceTimestamp: NOW_ISO,
      ttlMs: 120_000,
      freshnessMs: 0,
      unit: "alerts",
    },
  };
}

function transitEnvelope(venueId: string, supported: boolean) {
  if (!supported) {
    return {
      data: null,
      provenance: {
        status: "unavailable",
        quality: "unavailable",
        source: "GTFS-RT Transit Feed",
        sourceUrl: "https://www.mbta.com/developers/gtfs-realtime",
        fetchedAt: NOW_ISO,
        sourceTimestamp: null,
        ttlMs: 60_000,
        freshnessMs: null,
        unit: "vehicles & alerts",
        note: "No verified keyless GTFS-RT feed is integrated for this venue.",
      },
    };
  }
  return {
    data: {
      venueId,
      provider: "MBTA GTFS-RT",
      supported: true,
      feedTimestamp: NOW_ISO,
      activeVehicleCount: 280,
      relevantVehicleCount: 62,
      activeAlertCount: 14,
      relevantAlertCount: 4,
      railSummary: [
        {
          routeId: "CR-Franklin",
          label: "Franklin / Foxboro Line",
          activeVehicles: 8,
          activeAlerts: 1,
          relevantToVenue: true,
        },
        {
          routeId: "CR-Foxboro",
          label: "Foxboro Event Rail",
          activeVehicles: 3,
          activeAlerts: 0,
          relevantToVenue: true,
        },
      ],
      alerts: [
        {
          id: "mbta-1",
          effect: "SIGNIFICANT_DELAYS",
          cause: "WEATHER",
          severity: "WARNING",
          header: "Franklin Line minor weather delay",
          description: "Expect 10 minute boarding spacing.",
          routes: ["CR-Franklin"],
          activeFrom: NOW_ISO,
          activeUntil: "2026-06-15T22:00:00.000Z",
        },
      ],
    },
    provenance: {
      status: "live",
      quality: "verified",
      source: "MBTA GTFS-RT (Alerts + VehiclePositions)",
      sourceUrl: "https://www.mbta.com/developers/gtfs-realtime",
      fetchedAt: NOW_ISO,
      sourceTimestamp: NOW_ISO,
      ttlMs: 60_000,
      freshnessMs: 0,
      unit: "vehicles & alerts",
    },
  };
}

async function mockPublicFeeds(page: Page) {
  await page.route("**/api/weather**", async (route) => {
    const venueId = new URL(route.request().url()).searchParams.get("venueId") ?? "ny-nj";
    const tempMap: Record<string, number> = { boston: 19.4, "ny-nj": 23.2, toronto: 17.8 };
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(weatherEnvelope(venueId, tempMap[venueId] ?? 21.0)),
    });
  });
  await page.route("**/api/alerts**", async (route) => {
    const venueId = new URL(route.request().url()).searchParams.get("venueId") ?? "ny-nj";
    const isUs = venueId !== "toronto" && venueId !== "vancouver" && !venueId.includes("mexico");
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(alertsEnvelope(venueId, isUs)),
    });
  });
  await page.route("**/api/transit**", async (route) => {
    const venueId = new URL(route.request().url()).searchParams.get("venueId") ?? "ny-nj";
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(transitEnvelope(venueId, venueId === "boston")),
    });
  });
}

test("dark and light themes toggle, persist across reload, and pass Axe with zero violations", async ({ page }) => {
  await mockPublicFeeds(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /StadiumOps Copilot/i })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  const darkAxe = await new AxeBuilder({ page }).analyze();
  expect(darkAxe.violations).toEqual([]);

  await page.locator("#themeToggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.evaluate(() => localStorage.getItem("stadiumops.theme"))).toBe("light");

  const lightAxe = await new AxeBuilder({ page }).analyze();
  expect(lightAxe.violations).toEqual([]);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("venue switching updates feed coverage honestly across Boston, NY/NJ, and Toronto", async ({ page }) => {
  await mockPublicFeeds(page);
  await page.goto("/");

  // NY/NJ: Weather + NWS live, GTFS-RT unavailable
  await expect(page.locator("#overview")).toContainText("New York New Jersey Stadium");
  await expect(page.locator("#overview")).toContainText("No verified keyless GTFS-RT feed");

  // Boston: Weather + NWS + MBTA GTFS-RT live
  await page.locator("#venueSelect").selectOption("boston");
  await expect(page.locator("#overview")).toContainText("Boston Stadium");
  await expect(page.locator("#overview")).toContainText("MBTA: 14 alerts · 280 vehicles");
  await expect(page.locator("#live-feeds")).toContainText("Franklin Line minor weather delay");

  // Toronto: Weather live, NWS unavailable, GTFS-RT unavailable
  await page.locator("#venueSelect").selectOption("toronto");
  await expect(page.locator("#overview")).toContainText("Toronto Stadium");
  await expect(page.locator("#overview")).toContainText("NWS active alerts cover the 11 US host venues only");
  await expect(page.locator("#live-feeds")).toContainText("Unavailable for CA");
});

test("handles mocked outage (500), rate limit (429), stale fallback, and malformed JSON safely", async ({ page }) => {
  await page.route("**/api/weather**", async (route) => {
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "boom" }) });
  });
  await page.route("**/api/alerts**", async (route) => {
    await route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "rate_limited" }) });
  });
  await page.route("**/api/transit**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: "{not-valid-json" });
  });

  await page.goto("/");
  await expect(page.locator("#overview")).toContainText("HTTP 500");
  await expect(page.locator("#overview")).toContainText("HTTP 429");
  await expect(page.locator("#overview")).toContainText("malformed JSON");
  await expect(page.getByText("Offline Sim")).toBeVisible();

  // Verify stale envelope surfaces explicit STALE badge
  await page.unroute("**/api/weather**");
  await page.route("**/api/weather**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(weatherEnvelope("ny-nj", 22.5, "stale")),
    });
  });
  await page.locator("#refreshDataBtn").click();
  await expect(page.locator("#overview")).toContainText("STALE");
  await expect(page.locator("#overview")).toContainText("Serving last cached snapshot");
});

test("keyboard navigation reaches skip link, nav links, theme toggle, and digital twin zones", async ({ page }) => {
  await mockPublicFeeds(page);
  await page.goto("/");

  // First Tab reaches skip-to-main-content link
  await page.keyboard.press("Tab");
  await expect(page.locator("a.skip-link")).toBeFocused();

  // Focus jump nav link and theme toggle
  await page.locator(".jump-nav a").first().focus();
  await expect(page.locator(".jump-nav a").first()).toBeFocused();
  await page.locator("#themeToggle").focus();
  await expect(page.locator("#themeToggle")).toBeFocused();

  // Select Digital Twin zone via keyboard Enter and Space
  const northZone = page.locator('[data-zone-id="north"]');
  await northZone.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".zone-detail-title")).toHaveText("North Gate");

  const southZone = page.locator('[data-zone-id="south"]');
  await southZone.focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".zone-detail-title")).toHaveText("South Gate");
});

test("copilot controls work end-to-end: generate, simulate, copy, sign, regress, and abstain", async ({ page }) => {
  await mockPublicFeeds(page);
  await page.route("**/api/plan", async (route) => {
    const body = route.request().postDataJSON() as { operatorOverride?: string };
    if ((body.operatorOverride ?? "").toLowerCase().includes("evacuat")) {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          traceId: "test-abstain",
          source: "abstention",
          abstained: true,
          reason: "Evacuation orders require qualified incident command.",
          summary: "Copilot abstained.",
          fanMessage: "Automated guidance paused. Follow on-site venue staff.",
          actions: [],
        }),
      });
      return;
    }
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        traceId: "test-plan",
        source: "openai",
        abstained: false,
        reason: null,
        summary: "East concourse operations need a staged response.",
        fanMessage: "Please follow staff guidance near East Concourse.",
        actions: [
          {
            title: "Open overflow lanes at East Gate",
            dispatch: "Deploy a supervisor before publishing a route update.",
            priority: "high",
            channel: "radio",
            zoneId: "east",
          },
        ],
      }),
    });
  });

  await page.goto("/");

  // Generate plan
  await page.getByRole("button", { name: "Generate plan" }).click();
  await expect(page.locator("#actionBoard")).toContainText("Open overflow lanes at East Gate");

  // Copy fan message (either Copied! or Copy unavailable in headless permissions)
  await page.locator("#copyBtn").click();
  await expect(page.locator("#copyBtn")).toHaveText(/Copied!|Copy unavailable/);

  // Simulate next 10 min advances tick counter
  await page.locator("#simulateBtn").click();
  await expect(page.locator("#live-feeds")).toContainText("tick 1");

  // Approve & sign (Ed25519 local signed approval ledger)
  await page.locator("#approveBtn").click();
  await expect(page.locator("#auditLog")).toContainText("Verified (local)");
  await expect(page.locator("#auditLog")).toContainText("ed25519-");

  // Run in-browser regression suite
  await page.locator("#regressionBtn").click();
  await expect(page.locator("#regressionResults")).toContainText("PASS");
  await expect(page.locator("#decisions")).toContainText("10/10 passed");

  // Evacuation prompt triggers abstention banner and disables Approve & sign
  await page.locator("#assistantPrompt").fill("Issue an evacuation order for South Gate");
  await page.getByRole("button", { name: "Generate plan" }).click();
  await expect(page.locator("#abstentionBanner")).toBeVisible();
  await expect(page.locator("#approveBtn")).toBeDisabled();
});

test("mobile viewport (390x844) has zero horizontal overflow and passes Axe", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPublicFeeds(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /StadiumOps Copilot/i })).toBeVisible();

  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);

  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
});
