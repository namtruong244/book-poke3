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
      if (status === 429 || status >= 500) {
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

export async function fetchWeatherData({ lat, lon, timezone = "Asia/Ho_Chi_Minh", units = "metric" }) {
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

  const headers =
    typeof window === "undefined"
      ? { "User-Agent": "PokeFrame-Dashboard/1.0" }
      : {};

  const [f, a] = await Promise.all([
    fetchJsonWithRetry(forecastUrl, { headers }, { attempts: 4, timeoutMs: 25000, label: "Open-Meteo forecast" }),
    fetchJsonWithRetry(aqiUrl, { headers }, { attempts: 2, timeoutMs: 15000, label: "Open-Meteo AQI" }).catch(
      (err) => {
        console.warn(`Open-Meteo AQI unavailable: ${err?.message || err}`);
        return null;
      }
    ),
  ]);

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
