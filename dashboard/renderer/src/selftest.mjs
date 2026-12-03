import assert from "node:assert/strict";
import { DEFAULT_CONFIG, SECTION_IDS, mergeConfig } from "./config.mjs";
import { SAMPLE_DATA } from "./sample-data.mjs";
import { buildDashboardSvg } from "./svg.mjs";
import { renderSvgToPng } from "./render.mjs";
import { isCacheUsable } from "./weather-source.mjs";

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

// 3. Render PNG with resvg-wasm
{
  const defaultSvg = buildDashboardSvg(SAMPLE_DATA, DEFAULT_CONFIG);
  const png = await renderSvgToPng(defaultSvg);
  assert.ok(Buffer.isBuffer(png) && png.length > 10000, `PNG size too small: ${png?.length}`);
  console.log(`selftest passed (${cases.length} SVG variants + mergeConfig + isCacheUsable + PNG ${png.length} bytes)`);
}
