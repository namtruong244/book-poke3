import { readFileSync } from "node:fs";
import { configFromEnv, mergeConfig } from "./config.mjs";
import { fetchWeatherData } from "./weather.mjs";
import { buildDashboardSvg, renderSvgToPng } from "./render.mjs";
import { downloadJsonFromR2, uploadToR2 } from "./r2.mjs";

export async function loadConfig() {
  const envPart = configFromEnv(process.env);

  let fileCfg = null;
  const configFile = process.env.DASH_CONFIG_FILE;
  if (configFile) {
    try {
      fileCfg = JSON.parse(readFileSync(configFile, "utf8"));
    } catch (err) {
      console.warn(`Failed to read DASH_CONFIG_FILE (${configFile}): ${err?.message || err}`);
    }
  }

  let r2Cfg = null;
  if (
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY
  ) {
    try {
      r2Cfg = await downloadJsonFromR2(process.env.R2_CONFIG_KEY || "config.json");
    } catch (err) {
      console.warn(`Failed to load config from R2: ${err?.message || err}`);
    }
  }

  return mergeConfig(envPart, fileCfg, r2Cfg);
}

/**
 * AWS Lambda handler triggered by EventBridge Scheduler (e.g. every 30 min at :28 and :58).
 * Fetches Open-Meteo -> renders 1448x1072 grayscale PNG -> uploads directly to Cloudflare R2.
 */
export async function handler(_event) {
  const t0 = Date.now();
  const cfg = await loadConfig();
  const data = await fetchWeatherData({
    lat: cfg.location.lat,
    lon: cfg.location.lon,
    timezone: cfg.location.timezone,
    units: cfg.display.units,
  });
  const svg = buildDashboardSvg(data, cfg);
  const png = await renderSvgToPng(svg);
  const uploaded = await uploadToR2(png);

  const ms = Date.now() - t0;
  console.log(
    JSON.stringify({
      ok: true,
      place: cfg.location.place,
      temp: data.current.temp,
      aqi: data.current.aqi.value,
      rotate: cfg.display.rotate,
      ...uploaded,
      elapsedMs: ms,
    })
  );

  return { statusCode: 200, body: JSON.stringify({ ok: true, ...uploaded, elapsedMs: ms }) };
}
