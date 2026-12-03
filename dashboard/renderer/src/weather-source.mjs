import { downloadJsonFromR2, uploadJsonToR2 } from "./r2.mjs";
import { fetchWeatherData } from "./weather.mjs";

export const WEATHER_CACHE_KEY = process.env.R2_WEATHER_CACHE_KEY || "weather-cache.json";
export const MAX_CACHE_AGE_MS = 6 * 3600 * 1000;

/**
 * Checks whether a cached weather payload matches the requested parameters and is within MAX_CACHE_AGE_MS.
 */
export function isCacheUsable(cache, { lat, lon, units, timezone }, now = Date.now()) {
  if (!cache || typeof cache !== "object" || !cache.data || !cache.params) {
    return false;
  }
  const cLat = Number(cache.params.lat);
  const cLon = Number(cache.params.lon);
  const rLat = Number(lat);
  const rLon = Number(lon);
  if (!Number.isFinite(cLat) || !Number.isFinite(cLon) || !Number.isFinite(rLat) || !Number.isFinite(rLon)) {
    return false;
  }
  if (Math.abs(cLat - rLat) >= 1e-4 || Math.abs(cLon - rLon) >= 1e-4) {
    return false;
  }
  if (cache.params.units !== units || cache.params.timezone !== timezone) {
    return false;
  }
  const savedMs = Date.parse(cache.savedAt);
  if (!Number.isFinite(savedMs)) {
    return false;
  }
  return now - savedMs <= MAX_CACHE_AGE_MS;
}

/**
 * Fetches live weather data from Open-Meteo, persisting a copy to R2 when enabled,
 * and falls back to the latest valid R2 cache if Open-Meteo fails.
 */
export async function getWeather(cfg, { useR2 = false } = {}) {
  const params = {
    lat: cfg.location.lat,
    lon: cfg.location.lon,
    timezone: cfg.location.timezone,
    units: cfg.display.units,
  };

  try {
    const data = await fetchWeatherData(params);
    if (useR2) {
      try {
        await uploadJsonToR2(WEATHER_CACHE_KEY, {
          savedAt: new Date().toISOString(),
          params,
          data,
        });
      } catch (err) {
        console.warn(`Failed to save weather cache to R2: ${err?.message || err}`);
      }
    }
    return { data, source: "live" };
  } catch (liveErr) {
    const errMsg = liveErr?.message || String(liveErr);
    console.warn(`Open-Meteo fetch failed: ${errMsg}`);

    if (useR2) {
      const cache = await downloadJsonFromR2(WEATHER_CACHE_KEY).catch((err) => {
        console.warn(`Failed to load weather cache from R2: ${err?.message || err}`);
        return null;
      });
      if (isCacheUsable(cache, params)) {
        console.log(`::warning::Open-Meteo lỗi (${errMsg}), dùng dữ liệu cache lúc ${cache.savedAt}`);
        return { data: cache.data, source: "cache" };
      }
    }

    throw liveErr;
  }
}
