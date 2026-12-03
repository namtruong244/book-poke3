/**
 * Open-Meteo Forecast + Air Quality client (free, no API key required).
 */

export function aqiSummary(usAqi) {
  if (usAqi == null || Number.isNaN(usAqi)) {
    return { value: "—", label: "N/A", ratio: 0.1 };
  }
  const v = Math.round(usAqi);
  if (v <= 50) return { value: String(v), label: "Good", ratio: Math.max(0.08, (v / 50) * 0.2) };
  if (v <= 100) return { value: String(v), label: "Moderate", ratio: 0.2 + ((v - 50) / 50) * 0.25 };
  if (v <= 150) return { value: String(v), label: "Sensitive", ratio: 0.45 + ((v - 100) / 50) * 0.2 };
  if (v <= 200) return { value: String(v), label: "Unhealthy", ratio: 0.65 + ((v - 150) / 50) * 0.2 };
  return { value: String(v), label: "Very Poor", ratio: Math.min(0.98, 0.85 + ((v - 200) / 100) * 0.13) };
}

async function httpGetTextNode(url, headers, timeoutMs) {
  const { default: https } = await import("node:https");
  return new Promise((resolve, reject) => {
    let settled = false;
    let totalTimer;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(totalTimer);
      reject(err);
    };
    const succeed = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(totalTimer);
      resolve(val);
    };

    const req = https.get(url, { headers, family: 4, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        succeed({
          status: res.statusCode ?? 0,
          text: Buffer.concat(chunks).toString("utf8"),
        });
      });
      res.on("error", fail);
    });

    totalTimer = setTimeout(() => {
      const err = new Error("ETIMEDOUT_TOTAL");
      err.code = "ETIMEDOUT_TOTAL";
      req.destroy(err);
      fail(err);
    }, timeoutMs);

    req.on("timeout", () => {
      const err = new Error("ETIMEDOUT");
      err.code = "ETIMEDOUT";
      req.destroy(err);
      fail(err);
    });
    req.on("error", fail);
  });
}

/**
 * Fetches JSON with per-attempt total timeout (including body read) and exponential backoff.
 */
export async function fetchJsonWithRetry(
  url,
  { headers = {} } = {},
  { attempts = 4, timeoutMs = 25000, label = "Open-Meteo" } = {}
) {
  const isNode = typeof window === "undefined";
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      let status;
      let text;
      if (isNode) {
        ({ status, text } = await httpGetTextNode(url, headers, timeoutMs));
      } else {
        const res = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        });
        status = res.status;
        text = await res.text();
      }

      if (status >= 400 && status < 500 && status !== 429) {
        const err = new Error(`${label} HTTP ${status}`);
        err.noRetry = true;
        throw err;
      }
      if (status < 200 || status >= 300) {
        throw new Error(`HTTP ${status}`);
      }
      return JSON.parse(text);
    } catch (err) {
      lastErr = err;
      if (err?.noRetry || i === attempts - 1) {
        throw lastErr;
      }
      const reason = err?.cause?.code || err?.code || err?.message || String(err);
      console.warn(`${label} retry ${i + 1}/${attempts - 1}: ${reason}`);
    }
    await new Promise((r) => setTimeout(r, 1500 * 2 ** i + Math.random() * 1000));
  }
  throw lastErr;
}

const MET_USER_AGENT = "PokeFrame-Dashboard/1.0 (https://github.com/namtruong244/book-poke3)";
const WMO_SEVERITY_ORDER = [95, 65, 75, 63, 71, 61, 45, 3, 2, 1, 0];

function formatLocalParts(date, timezone = "UTC") {
  let dtf;
  try {
    dtf = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    dtf = new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  }
  const parts = {};
  for (const p of dtf.formatToParts(date)) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  const hh = parts.hour === "24" ? "00" : parts.hour;
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(hh),
    minute: Number(parts.minute),
    date: dateStr,
    isoLocal: `${dateStr}T${hh}:${parts.minute}`,
  };
}

function timezoneOffsetString(date, timezone = "UTC") {
  const lp = formatLocalParts(date, timezone);
  const localAsUtcMs = Date.UTC(lp.year, lp.month - 1, lp.day, lp.hour, lp.minute);
  const utcFloorMs = Math.floor(date.getTime() / 60000) * 60000;
  const diffMin = Math.round((localAsUtcMs - utcFloorMs) / 60000);
  const sign = diffMin >= 0 ? "+" : "-";
  const absMin = Math.abs(diffMin);
  const hh = String(Math.floor(absMin / 60)).padStart(2, "0");
  const mm = String(absMin % 60).padStart(2, "0");
  return `${sign}${hh}:${mm}`;
}

/**
 * Maps a MET Norway symbol_code string to a WMO weather code compatible with icons.mjs.
 */
export function metSymbolToWmo(symbolCode) {
  const base = String(symbolCode || "").replace(/_(day|night|polartwilight)$/, "");
  if (base === "clearsky") return 0;
  if (base === "fair") return 1;
  if (base === "partlycloudy") return 2;
  if (base === "cloudy") return 3;
  if (base === "fog") return 45;
  if (base.includes("thunder")) return 95;
  if (base.includes("snow") || base.includes("sleet")) {
    return base.includes("heavy") ? 75 : 71;
  }
  if (base.includes("heavyrain")) return 65;
  if (base.includes("lightrain")) return 61;
  if (base.includes("rain")) return 63;
  return 3;
}

function convertTemp(celsius, isImperial) {
  if (celsius == null || Number.isNaN(celsius)) return null;
  const val = isImperial ? (celsius * 9) / 5 + 32 : celsius;
  return Math.round(val * 10) / 10;
}

function convertWindMs(ms, isImperial) {
  if (ms == null || Number.isNaN(ms)) return null;
  const val = isImperial ? ms * 2.236936 : ms * 3.6;
  return Math.round(val * 10) / 10;
}

function estimateRainPct(entry) {
  const p1 = entry.data?.next_1_hours?.details?.probability_of_precipitation;
  if (p1 != null && !Number.isNaN(p1)) return Math.round(p1);
  const p6 = entry.data?.next_6_hours?.details?.probability_of_precipitation;
  if (p6 != null && !Number.isNaN(p6)) return Math.round(p6);

  const mm1 = entry.data?.next_1_hours?.details?.precipitation_amount;
  const mm6 = entry.data?.next_6_hours?.details?.precipitation_amount;
  const mm = mm1 != null ? mm1 : (mm6 != null ? mm6 / 6 : 0);
  if (!mm || mm <= 0) return 0;
  return Math.min(95, Math.round(25 + 60 * (1 - Math.exp(-mm * 1.6))));
}

function pickMostSevereCode(codes) {
  if (!codes.length) return 3;
  let best = codes[0];
  let bestRank = WMO_SEVERITY_ORDER.indexOf(best);
  if (bestRank < 0) bestRank = WMO_SEVERITY_ORDER.length;
  for (const code of codes) {
    let rank = WMO_SEVERITY_ORDER.indexOf(code);
    if (rank < 0) rank = WMO_SEVERITY_ORDER.length;
    if (rank < bestRank) {
      best = code;
      bestRank = rank;
    }
  }
  return best;
}

/**
 * Normalizes MET Norway Locationforecast 2.0 + Sunrise 3.0 + Open-Meteo AQI into the dashboard schema.
 */
export function parseMetNoResponse(
  metJson,
  { timezone = "Asia/Ho_Chi_Minh", units = "metric", aqiJson = null, sunJson = null, now = new Date() } = {}
) {
  const series = metJson?.properties?.timeseries;
  if (!Array.isArray(series) || series.length === 0) {
    throw new Error("MET Norway empty timeseries");
  }

  const isImperial = units === "imperial";
  const nowMs = now.getTime();
  let curIdx = 0;
  for (let i = 0; i < series.length; i++) {
    const tMs = Date.parse(series[i].time);
    if (Number.isFinite(tMs) && tMs <= nowMs) {
      curIdx = i;
    }
  }

  const nowLocal = formatLocalParts(now, timezone);
  const sunrise = sunJson?.properties?.sunrise?.time?.slice(0, 16) ?? null;
  const sunset = sunJson?.properties?.sunset?.time?.slice(0, 16) ?? null;

  const cur = series[curIdx];
  const inst = cur.data?.instant?.details || {};
  const curSymbol =
    cur.data?.next_1_hours?.summary?.symbol_code ||
    cur.data?.next_6_hours?.summary?.symbol_code ||
    cur.data?.next_12_hours?.summary?.symbol_code ||
    "cloudy";

  let isDay;
  if (curSymbol.endsWith("_night")) {
    isDay = false;
  } else if (curSymbol.endsWith("_day")) {
    isDay = true;
  } else if (sunrise && sunset) {
    isDay = nowLocal.isoLocal >= sunrise && nowLocal.isoLocal < sunset;
  } else {
    isDay = nowLocal.hour >= 6 && nowLocal.hour < 18;
  }

  const hourly = [];
  for (let i = curIdx; i < Math.min(curIdx + 25, series.length); i++) {
    const item = series[i];
    const tMs = Date.parse(item.time);
    if (!Number.isFinite(tMs)) continue;
    const p = formatLocalParts(new Date(tMs), timezone);
    const d = item.data?.instant?.details || {};
    hourly.push({
      time: p.isoLocal,
      hour: p.hour,
      temp: convertTemp(d.air_temperature, isImperial),
      rainPct: estimateRainPct(item),
    });
  }

  const byDate = new Map();
  for (const item of series) {
    const tMs = Date.parse(item.time);
    if (!Number.isFinite(tMs)) continue;
    const p = formatLocalParts(new Date(tMs), timezone);
    if (p.date <= nowLocal.date) continue;

    let bucket = byDate.get(p.date);
    if (!bucket) {
      bucket = { temps: [], daytimeCodes: [], allCodes: [] };
      byDate.set(p.date, bucket);
    }

    const instTemp = item.data?.instant?.details?.air_temperature;
    if (instTemp != null && !Number.isNaN(instTemp)) {
      bucket.temps.push(instTemp);
    }
    if (p.hour <= 18) {
      const n6d = item.data?.next_6_hours?.details;
      if (n6d?.air_temperature_max != null && !Number.isNaN(n6d.air_temperature_max)) {
        bucket.temps.push(n6d.air_temperature_max);
      }
      if (n6d?.air_temperature_min != null && !Number.isNaN(n6d.air_temperature_min)) {
        bucket.temps.push(n6d.air_temperature_min);
      }
    }

    const sym =
      item.data?.next_6_hours?.summary?.symbol_code ||
      item.data?.next_1_hours?.summary?.symbol_code ||
      item.data?.next_12_hours?.summary?.symbol_code;
    if (sym) {
      const wmo = metSymbolToWmo(sym);
      bucket.allCodes.push(wmo);
      if (p.hour >= 9 && p.hour <= 15) {
        bucket.daytimeCodes.push(wmo);
      }
    }
  }

  const daily = [];
  const futureDates = [...byDate.keys()].sort().slice(0, 7);
  for (const date of futureDates) {
    const bucket = byDate.get(date);
    if (!bucket.temps.length) continue;
    daily.push({
      date,
      code: pickMostSevereCode(bucket.daytimeCodes.length ? bucket.daytimeCodes : bucket.allCodes),
      max: convertTemp(Math.max(...bucket.temps), isImperial),
      min: convertTemp(Math.min(...bucket.temps), isImperial),
    });
  }

  const tempC = inst.air_temperature ?? null;
  const feelsLikeC = inst.apparent_air_temperature ?? tempC;

  return {
    fetchedAt: now.toISOString(),
    provider: "met-no",
    timezone,
    units: isImperial ? "imperial" : "metric",
    current: {
      time: nowLocal.isoLocal,
      temp: convertTemp(tempC, isImperial),
      feelsLike: convertTemp(feelsLikeC, isImperial),
      code: metSymbolToWmo(curSymbol),
      isDay,
      humidity: inst.relative_humidity ?? null,
      wind: convertWindMs(inst.wind_speed, isImperial),
      windUnit: isImperial ? "mph" : "km/h",
      tempUnit: isImperial ? "°F" : "°C",
      pressure: inst.air_pressure_at_sea_level ?? null,
      visibilityM: null,
      uv: inst.ultraviolet_index_clear_sky ?? null,
      sunrise,
      sunset,
      aqi: aqiSummary(aqiJson?.current?.us_aqi),
    },
    hourly,
    daily,
  };
}

function parseOpenMeteoResponse(f, a, { timezone, units }) {
  const isImperial = units === "imperial";
  const cur = f.current;
  const currentTimeStr = cur.time; // "YYYY-MM-DDTHH:MM" in local timezone
  const currentHourPrefix = currentTimeStr.slice(0, 13); // "YYYY-MM-DDTHH"

  const hourlyTimes = f.hourly.time;
  let startIdx = hourlyTimes.findIndex((t) => t.startsWith(currentHourPrefix));
  if (startIdx < 0) startIdx = 0;

  const currentVisibilityM = f.hourly.visibility?.[startIdx] ?? null;
  const currentUv = f.hourly.uv_index?.[startIdx] ?? f.daily.uv_index_max?.[0] ?? null;

  // Next 25 points (24 hours span)
  const hourly = [];
  for (let i = startIdx; i < Math.min(startIdx + 25, hourlyTimes.length); i++) {
    hourly.push({
      time: hourlyTimes[i],
      hour: Number(hourlyTimes[i].slice(11, 13)),
      temp: f.hourly.temperature_2m[i],
      rainPct: f.hourly.precipitation_probability[i] ?? 0,
    });
  }

  // Next 7 days starting from tomorrow (index 1..7), matching InkyPi Weather layout
  const daily = [];
  const dailyCount = Math.min(f.daily.time.length, 8);
  for (let i = 1; i < dailyCount; i++) {
    daily.push({
      date: f.daily.time[i],
      code: f.daily.weather_code[i],
      max: f.daily.temperature_2m_max[i],
      min: f.daily.temperature_2m_min[i],
    });
  }

  return {
    fetchedAt: new Date().toISOString(),
    provider: "open-meteo",
    timezone: f.timezone || timezone,
    units: isImperial ? "imperial" : "metric",
    current: {
      time: currentTimeStr,
      temp: cur.temperature_2m,
      feelsLike: cur.apparent_temperature,
      code: cur.weather_code,
      isDay: cur.is_day === 1,
      humidity: cur.relative_humidity_2m,
      wind: cur.wind_speed_10m,
      windUnit: isImperial ? "mph" : "km/h",
      tempUnit: isImperial ? "°F" : "°C",
      pressure: cur.surface_pressure,
      visibilityM: currentVisibilityM,
      uv: currentUv,
      sunrise: f.daily.sunrise?.[0] ?? null,
      sunset: f.daily.sunset?.[0] ?? null,
      aqi: aqiSummary(a?.current?.us_aqi),
    },
    hourly,
    daily,
  };
}

async function fetchMetNoWeather({ lat, lon, timezone, units, aqiPromise }) {
  const lat4 = Number(lat).toFixed(4);
  const lon4 = Number(lon).toFixed(4);
  const now = new Date();
  const nowLocal = formatLocalParts(now, timezone);
  const offset = timezoneOffsetString(now, timezone);

  const forecastUrl = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat4}&lon=${lon4}`;
  const sunUrl =
    `https://api.met.no/weatherapi/sunrise/3.0/sun` +
    `?lat=${lat4}&lon=${lon4}&date=${nowLocal.date}&offset=${encodeURIComponent(offset)}`;

  const headers = { "User-Agent": MET_USER_AGENT };
  const [metJson, sunJson, aqiJson] = await Promise.all([
    fetchJsonWithRetry(forecastUrl, { headers }, { attempts: 3, timeoutMs: 15000, label: "MET Norway forecast" }),
    fetchJsonWithRetry(sunUrl, { headers }, { attempts: 2, timeoutMs: 10000, label: "MET Norway sunrise" }).catch(
      (err) => {
        console.warn(`MET Norway sunrise unavailable: ${err?.message || err}`);
        return null;
      }
    ),
    aqiPromise,
  ]);

  return parseMetNoResponse(metJson, { timezone, units, aqiJson, sunJson, now });
}

export async function fetchWeatherData({
  lat,
  lon,
  timezone = "Asia/Ho_Chi_Minh",
  units = "metric",
  provider,
}) {
  const isNode = typeof window === "undefined";
  const envProvider = isNode && typeof process !== "undefined" ? process.env?.WEATHER_PROVIDER : null;
  const resolvedProvider = provider || envProvider || (isNode ? "auto" : "open-meteo");

  const isImperial = units === "imperial";
  const tempUnit = isImperial ? "fahrenheit" : "celsius";
  const windUnit = isImperial ? "mph" : "kmh";

  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
    `&timezone=${encodeURIComponent(timezone)}` +
    `&temperature_unit=${tempUnit}&wind_speed_unit=${windUnit}` +
    `&forecast_days=8` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,surface_pressure,wind_speed_10m` +
    `&hourly=temperature_2m,precipitation_probability,visibility,uv_index` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max`;

  const aqiUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality` +
    `?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
    `&timezone=${encodeURIComponent(timezone)}` +
    `&current=us_aqi,european_aqi`;

  const headers = isNode ? { "User-Agent": MET_USER_AGENT } : {};

  const aqiPromise = fetchJsonWithRetry(
    aqiUrl,
    { headers },
    { attempts: 2, timeoutMs: 10000, label: "Open-Meteo AQI" }
  ).catch((err) => {
    console.warn(`Open-Meteo AQI unavailable: ${err?.message || err}`);
    return null;
  });

  if (resolvedProvider === "met-no") {
    return fetchMetNoWeather({ lat, lon, timezone, units, aqiPromise });
  }

  if (!isNode || resolvedProvider === "open-meteo") {
    const [f, a] = await Promise.all([
      fetchJsonWithRetry(
        forecastUrl,
        { headers },
        { attempts: isNode ? 4 : 2, timeoutMs: 20000, label: "Open-Meteo forecast" }
      ),
      aqiPromise,
    ]);
    return parseOpenMeteoResponse(f, a, { timezone, units });
  }

  try {
    const f = await fetchJsonWithRetry(
      forecastUrl,
      { headers },
      { attempts: 2, timeoutMs: 7000, label: "Open-Meteo forecast" }
    );
    const a = await aqiPromise;
    return parseOpenMeteoResponse(f, a, { timezone, units });
  } catch (err) {
    const reason = err?.cause?.code || err?.code || err?.message || String(err);
    console.warn(`Open-Meteo forecast failed (${reason}), falling back to MET Norway...`);
    return fetchMetNoWeather({ lat, lon, timezone, units, aqiPromise });
  }
}
