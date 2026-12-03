import assert from "node:assert/strict";
import { DEFAULT_CONFIG, SECTION_IDS, mergeConfig } from "./config.mjs";
import { SAMPLE_DATA } from "./sample-data.mjs";
import { buildDashboardSvg } from "./svg.mjs";
import { renderSvgToPng } from "./render.mjs";
import { isCacheUsable } from "./weather-source.mjs";
import { metSymbolToWmo, parseMetNoResponse } from "./weather.mjs";
import { handler as lambdaHandler } from "./lambda.mjs";

function assertValidSvg(svg, label) {
  assert.ok(typeof svg === "string" && svg.startsWith("<svg"), `${label}: must start with <svg`);
  assert.ok(!svg.includes("NaN"), `${label}: must not contain NaN`);
  assert.ok(!svg.includes("undefined"), `${label}: must not contain undefined`);
}

// 1. SVG rendering test matrix
const cases = [
  ["default", {}],
  ["only-header", { sections: [{ id: "header", enabled: true }, { id: "hero", enabled: false }, { id: "chart", enabled: false }, { id: "forecast", enabled: false }] }],
  ["only-hero", { sections: [{ id: "header", enabled: false }, { id: "hero", enabled: true }, { id: "chart", enabled: false }, { id: "forecast", enabled: false }] }],
  ["only-chart", { sections: [{ id: "header", enabled: false }, { id: "hero", enabled: false }, { id: "chart", enabled: true }, { id: "forecast", enabled: false }] }],
  ["only-forecast", { sections: [{ id: "header", enabled: false }, { id: "hero", enabled: false }, { id: "chart", enabled: false }, { id: "forecast", enabled: true }] }],
  ["reversed-sections", { sections: [...SECTION_IDS].reverse().map((id) => ({ id, enabled: true })) }],
  ["no-sections", { sections: SECTION_IDS.map((id) => ({ id, enabled: false })) }],
  ["rotate-90", { display: { rotate: 90 } }],
  ["rotate-270", { display: { rotate: 270 } }],
  ["locale-vi", { display: { locale: "vi", use24h: true } }],
  ["imperial", { display: { units: "imperial" } }],
  ["days-3", { forecast: { days: 3 } }],
  ["hours-12", { chart: { hours: 12 } }],
  ["no-rain", { chart: { showRain: false } }],
  ["all-metrics-disabled", { metrics: DEFAULT_CONFIG.metrics.map((m) => ({ ...m, enabled: false })) }],
  ["no-metrics-no-icon", { hero: { showIcon: false, showMetrics: false, showFeelsLike: false } }],
  [
    "huge-fonts",
    {
      fontSizes: {
        place: 96,
        temp: 220,
        tempUnit: 72,
        dayName: 48,
      },
    },
  ],
  [
    "escaped-labels",
    {
      location: { place: 'Test <City> & "Quote"' },
      labels: {
        sunrise: '<&">',
        feelsLike: 'Feel <&">',
      },
    },
  ],
];

for (const [name, partial] of cases) {
  const cfg = mergeConfig(partial);
  const svg = buildDashboardSvg(SAMPLE_DATA, cfg);
  assertValidSvg(svg, name);
  if (name === "escaped-labels") {
    assert.ok(svg.includes("&lt;&amp;&quot;&gt;"), "escaped-labels: must escape <&\">");
    assert.ok(svg.includes("Test &lt;City&gt; &amp; &quot;Quote&quot;"), "escaped-labels: must escape place");
  }
}

// 2. mergeConfig sanitization tests
{
  const c1 = mergeConfig({ theme: { primary: "not-a-color", background: "#12345" } });
  assert.equal(c1.theme.primary, DEFAULT_CONFIG.theme.primary);
  assert.equal(c1.theme.background, DEFAULT_CONFIG.theme.background);

  const c2 = mergeConfig({ forecast: { days: 99 } });
  assert.equal(c2.forecast.days, 7);

  const c3 = mergeConfig({
    sections: [
      { id: "bogus", enabled: true },
      { id: "forecast", enabled: true },
      { id: "forecast", enabled: false },
      { id: "header", enabled: false },
    ],
  });
  assert.deepEqual(
    c3.sections.map((s) => s.id),
    ["forecast", "header", "hero", "chart"]
  );
  assert.equal(c3.sections[0].enabled, true);
  assert.equal(c3.sections[1].enabled, false);

  const c4 = mergeConfig({ chart: { hours: 13 } });
  assert.equal(c4.chart.hours, 24);
}

// 2b. isCacheUsable tests
{
  const now = Date.parse("2026-12-03T06:00:00Z");
  const reqParams = { lat: 21.0285, lon: 105.8542, units: "metric", timezone: "Asia/Ho_Chi_Minh" };
  const validCache = {
    savedAt: "2026-12-03T05:00:00Z",
    params: { ...reqParams },
    data: SAMPLE_DATA,
  };
  assert.equal(isCacheUsable(validCache, reqParams, now), true);
  assert.equal(
    isCacheUsable({ ...validCache, savedAt: "2026-12-02T23:00:00Z" }, reqParams, now),
    false,
    "7h old cache should be rejected"
  );
  assert.equal(
    isCacheUsable({ ...validCache, params: { ...reqParams, lat: 16.0678 } }, reqParams, now),
    false,
    "different lat should be rejected"
  );
  assert.equal(
    isCacheUsable({ ...validCache, params: { ...reqParams, units: "imperial" } }, reqParams, now),
    false,
    "different units should be rejected"
  );
  assert.equal(isCacheUsable(null, reqParams, now), false);
}

// 2c. MET Norway parser tests
{
  assert.equal(metSymbolToWmo("clearsky_day"), 0);
  assert.equal(metSymbolToWmo("partlycloudy_night"), 2);
  assert.equal(metSymbolToWmo("heavyrainshowers_day"), 65);
  assert.equal(metSymbolToWmo("rainandthunder"), 95);
  assert.equal(metSymbolToWmo("lightsnow"), 71);
  assert.equal(metSymbolToWmo("fog"), 45);

  const baseMs = Date.UTC(2026, 11, 3, 6, 0, 0);
  const timeseries = [];
  for (let i = 0; i < 26; i++) {
    timeseries.push({
      time: new Date(baseMs + i * 3600 * 1000).toISOString(),
      data: {
        instant: {
          details: {
            air_temperature: 26 + (i % 5),
            apparent_air_temperature: 28 + (i % 5),
            relative_humidity: 75,
            air_pressure_at_sea_level: 1015,
            wind_speed: 4.5,
            ultraviolet_index_clear_sky: 5.2,
          },
        },
        next_1_hours: {
          summary: { symbol_code: i % 3 === 0 ? "lightrain_day" : "partlycloudy_day" },
          details: { precipitation_amount: i % 3 === 0 ? 0.6 : 0 },
        },
        next_6_hours: {
          summary: { symbol_code: "partlycloudy_day" },
          details: { air_temperature_max: 30, air_temperature_min: 22, precipitation_amount: 0.6 },
        },
      },
    });
  }
  for (let h = 30; h <= 186; h += 6) {
    timeseries.push({
      time: new Date(baseMs + h * 3600 * 1000).toISOString(),
      data: {
        instant: {
          details: {
            air_temperature: 24 + (h % 4),
            relative_humidity: 78,
            air_pressure_at_sea_level: 1014,
            wind_speed: 3.2,
          },
        },
        next_6_hours: {
          summary: { symbol_code: h % 12 === 0 ? "fair_day" : "rain_day" },
          details: { air_temperature_max: 29, air_temperature_min: 21, precipitation_amount: 1.2 },
        },
      },
    });
  }

  const metFixture = { properties: { timeseries } };
  const sunFixture = {
    properties: {
      sunrise: { time: "2026-12-03T05:59+07:00" },
      sunset: { time: "2026-12-03T17:13+07:00" },
    },
  };
  const aqiFixture = { current: { us_aqi: 42 } };
  const now = new Date("2026-12-03T06:15:00Z");

  const metMetric = parseMetNoResponse(metFixture, {
    timezone: "Asia/Ho_Chi_Minh",
    units: "metric",
    aqiJson: aqiFixture,
    sunJson: sunFixture,
    now,
  });
  assert.equal(metMetric.provider, "met-no");
  assert.equal(metMetric.hourly.length, 25);
  assert.equal(metMetric.daily.length, 7);
  assert.equal(metMetric.current.sunrise, "2026-12-03T05:59");
  assert.equal(metMetric.current.sunset, "2026-12-03T17:13");
  assert.equal(metMetric.current.aqi.value, "42");
  assertValidSvg(buildDashboardSvg(metMetric, DEFAULT_CONFIG), "met-no-metric");

  const metImperial = parseMetNoResponse(metFixture, {
    timezone: "Asia/Ho_Chi_Minh",
    units: "imperial",
    aqiJson: aqiFixture,
    sunJson: sunFixture,
    now,
  });
  assert.equal(metImperial.units, "imperial");
  assert.equal(metImperial.current.tempUnit, "°F");
  assert.equal(metImperial.current.windUnit, "mph");
  assertValidSvg(
    buildDashboardSvg(metImperial, mergeConfig({ display: { units: "imperial" } })),
    "met-no-imperial"
  );
}

// 2d. Lambda HTTP Function URL auth tests
{
  const prevToken = process.env.RENDER_TOKEN;
  try {
    const getRes = await lambdaHandler({ requestContext: { http: { method: "GET" } } });
    assert.equal(getRes.statusCode, 405);

    process.env.RENDER_TOKEN = "";
    const noCfgRes = await lambdaHandler({ requestContext: { http: { method: "POST" } }, headers: {} });
    assert.equal(noCfgRes.statusCode, 503);

    process.env.RENDER_TOKEN = "test-secret";
    const missingAuthRes = await lambdaHandler({
      requestContext: { http: { method: "POST" } },
      headers: {},
    });
    assert.equal(missingAuthRes.statusCode, 401);

    const badAuthRes = await lambdaHandler({
      requestContext: { http: { method: "POST" } },
      headers: { Authorization: "Bearer wrong-secret" },
    });
    assert.equal(badAuthRes.statusCode, 401);
  } finally {
    if (prevToken === undefined) {
      delete process.env.RENDER_TOKEN;
    } else {
      process.env.RENDER_TOKEN = prevToken;
    }
  }
}

// 3. Render PNG with resvg-wasm
{
  const defaultSvg = buildDashboardSvg(SAMPLE_DATA, DEFAULT_CONFIG);
  const png = await renderSvgToPng(defaultSvg);
  assert.ok(Buffer.isBuffer(png) && png.length > 10000, `PNG size too small: ${png?.length}`);
  console.log(`selftest passed (${cases.length} SVG variants + mergeConfig + isCacheUsable + metNo + lambdaAuth + PNG ${png.length} bytes)`);
}
