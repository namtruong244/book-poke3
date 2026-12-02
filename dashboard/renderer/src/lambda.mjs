import { fetchWeatherData } from "./weather.mjs";
import { buildDashboardSvg, renderSvgToPng } from "./render.mjs";
import { uploadToR2 } from "./r2.mjs";

export function readEnvOptions() {
  return {
    place: process.env.DASH_PLACE || "Hà Nội, Việt Nam",
    lat: Number(process.env.DASH_LAT || 21.0285),
    lon: Number(process.env.DASH_LON || 105.8542),
    timezone: process.env.DASH_TIMEZONE || "Asia/Ho_Chi_Minh",
    units: process.env.DASH_UNITS || "metric", // "metric" | "imperial"
    locale: process.env.DASH_LOCALE || "en", // "en" | "vi"
    use24h: process.env.DASH_24H === "true",
    rotate: Number(process.env.DASH_ROTATE || 0), // 0 | 90 | 270
  };
}

/**
 * AWS Lambda handler triggered by EventBridge Scheduler (e.g. every 30 min at :28 and :58).
 * Fetches Open-Meteo -> renders 1448x1072 grayscale PNG -> uploads directly to Cloudflare R2.
 */
export async function handler(event) {
  const t0 = Date.now();
  const opts = readEnvOptions();
  const data = await fetchWeatherData(opts);
  const svg = buildDashboardSvg(data, opts);
  const png = await renderSvgToPng(svg);
  const uploaded = await uploadToR2(png);

  const ms = Date.now() - t0;
  console.log(
    JSON.stringify({
      ok: true,
      place: opts.place,
      temp: data.current.temp,
      aqi: data.current.aqi.value,
      rotate: opts.rotate,
      ...uploaded,
      elapsedMs: ms,
    })
  );

  return { statusCode: 200, body: JSON.stringify({ ok: true, ...uploaded, elapsedMs: ms }) };
}
