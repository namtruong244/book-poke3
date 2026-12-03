import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { configFromEnv, mergeConfig } from "./config.mjs";
import { getWeather } from "./weather-source.mjs";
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

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.byteLength !== bb.byteLength) return false;
  return timingSafeEqual(ba, bb);
}

function jsonHttp(statusCode, payload) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(payload),
  };
}

/**
 * AWS Lambda handler triggered by EventBridge Scheduler (e.g. every 30 min at :28 and :58)
 * or on-demand via Lambda Function URL (authenticated with Bearer RENDER_TOKEN).
 * Fetches weather -> renders 1448x1072 grayscale PNG -> uploads directly to Cloudflare R2.
 */
export async function handler(event) {
  const httpMethod = event?.requestContext?.http?.method;
  if (httpMethod) {
    if (httpMethod !== "POST") {
      return jsonHttp(405, { ok: false, error: "Method Not Allowed" });
    }
    const expected = process.env.RENDER_TOKEN || "";
    if (!expected) {
      return jsonHttp(503, { ok: false, error: "RENDER_TOKEN is not configured" });
    }
    const headers = event.headers || {};
    const authKey = Object.keys(headers).find((k) => k.toLowerCase() === "authorization");
    const authHeader = authKey ? String(headers[authKey] || "") : "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const provided = match ? match[1] : "";
    if (!safeEqual(provided, expected)) {
      return jsonHttp(401, { ok: false, error: "Unauthorized" });
    }
  }

  const t0 = Date.now();
  try {
    const cfg = await loadConfig();
    const { data, source } = await getWeather(cfg, { useR2: true });
    const svg = buildDashboardSvg(data, cfg);
    const png = await renderSvgToPng(svg);
    const uploaded = await uploadToR2(png);

    const ms = Date.now() - t0;
    const summary = {
      ok: true,
      place: cfg.location.place,
      temp: data.current.temp,
      aqi: data.current.aqi.value,
      rotate: cfg.display.rotate,
      source,
      provider: data.provider || "unknown",
      ...uploaded,
      elapsedMs: ms,
    };
    console.log(JSON.stringify(summary));

    return jsonHttp(200, summary);
  } catch (err) {
    console.error(err);
    if (httpMethod) {
      return jsonHttp(500, { ok: false, error: err?.message || String(err) });
    }
    throw err;
  }
}
