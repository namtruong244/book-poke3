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

async function fetchWithRetry(url, opts = {}, { attempts = 4, timeoutMs = 20000 } = {}) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        ...opts,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status !== 429 && res.status < 500) {
        return res;
      }
      if (i === attempts - 1) {
        return res;
      }
      console.warn(`Open-Meteo retry ${i + 1}/${attempts - 1}: HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
      if (i === attempts - 1) {
        throw lastErr;
      }
      const reason = err?.cause?.code || err?.code || err?.message || String(err);
      console.warn(`Open-Meteo retry ${i + 1}/${attempts - 1}: ${reason}`);
    }
    await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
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

  const fetchOpts =
    typeof window === "undefined"
      ? { headers: { "User-Agent": "PokeFrame-Dashboard/1.0" } }
      : {};

  const [fRes, aRes] = await Promise.all([
    fetchWithRetry(forecastUrl, fetchOpts),
    fetchWithRetry(aqiUrl, fetchOpts, { attempts: 2, timeoutMs: 15000 }).catch(() => null),
  ]);

  if (!fRes.ok) {
    throw new Error(`Open-Meteo forecast HTTP ${fRes.status}`);
  }
  const f = await fRes.json();
  const a = aRes && aRes.ok ? await aRes.json() : null;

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
