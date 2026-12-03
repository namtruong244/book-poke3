export const SECTION_IDS = ["header", "hero", "chart", "forecast"];

export const METRIC_IDS = [
  "sunrise",
  "sunset",
  "wind",
  "humidity",
  "pressure",
  "uv",
  "visibility",
  "aqi",
];

export const LABEL_IDS = ["feelsLike", ...METRIC_IDS];

export const DEFAULT_LABELS = {
  en: {
    feelsLike: "Feels Like",
    sunrise: "Sunrise",
    sunset: "Sunset",
    wind: "Wind",
    humidity: "Humidity",
    pressure: "Pressure",
    uv: "UV Index",
    visibility: "Visibility",
    aqi: "Air Quality",
  },
  vi: {
    feelsLike: "Cảm giác như",
    sunrise: "Bình minh",
    sunset: "Hoàng hôn",
    wind: "Gió",
    humidity: "Độ ẩm",
    pressure: "Áp suất",
    uv: "Chỉ số UV",
    visibility: "Tầm nhìn",
    aqi: "Không khí",
  },
};

export const DEFAULT_CONFIG = {
  version: 1,
  location: {
    place: "Hà Nội, Việt Nam",
    lat: 21.0285,
    lon: 105.8542,
    timezone: "Asia/Ho_Chi_Minh",
  },
  display: {
    units: "metric",
    locale: "en",
    use24h: false,
    rotate: 0,
    showUpdatedTime: true,
  },
  sections: SECTION_IDS.map((id) => ({ id, enabled: true })),
  hero: {
    showIcon: true,
    showFeelsLike: true,
    showMetrics: true,
  },
  metrics: METRIC_IDS.map((id) => ({ id, enabled: true })),
  chart: {
    hours: 24,
    showRain: true,
  },
  forecast: {
    days: 7,
  },
  labels: {},
  fontSizes: {
    updated: 20,
    place: 56,
    date: 31,
    temp: 146,
    tempUnit: 48,
    feelsLike: 30,
    metricLabel: 22,
    metricValue: 34,
    metricUnit: 21,
    axis: 22,
    tick: 20,
    dayName: 30,
    dayTemp: 27,
  },
  theme: {
    background: "#FFFFFF",
    primary: "#000000",
    secondary: "#444444",
    tertiary: "#666666",
    muted: "#777777",
    border: "#222222",
    divider: "#E0E0E0",
    cardFill: "#FFFFFF",
  },
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function deepMerge(target, source) {
  if (!isPlainObject(source)) return target;
  for (const key of Object.keys(source)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    const val = source[key];
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      target[key] = JSON.parse(JSON.stringify(val));
    } else if (isPlainObject(val) && isPlainObject(target[key])) {
      deepMerge(target[key], val);
    } else if (isPlainObject(val)) {
      target[key] = deepMerge({}, val);
    } else {
      target[key] = val;
    }
  }
  return target;
}

function toBool(v, fallback = false) {
  if (typeof v === "boolean") return v;
  if (v === "true") return true;
  if (v === "false") return false;
  return fallback;
}

function sanitizeNumber(v, def, min, max, round = false) {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") {
    return def;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  const clamped = Math.min(max, Math.max(min, n));
  return round ? Math.round(clamped) : clamped;
}

function sanitizeString(v, fallback) {
  if (typeof v !== "string") return fallback;
  const trimmed = v.trim().slice(0, 80);
  return trimmed.length > 0 ? trimmed : fallback;
}

function sanitizeColor(v, fallback) {
  if (typeof v !== "string") return fallback;
  const s = v.trim();
  return HEX_COLOR_RE.test(s) ? s.toUpperCase() : fallback;
}

function sanitizeItemList(list, allowedIds) {
  const allowed = new Set(allowedIds);
  const seen = new Set();
  const out = [];
  if (Array.isArray(list)) {
    for (const item of list) {
      if (!isPlainObject(item) || typeof item.id !== "string") continue;
      if (!allowed.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push({
        id: item.id,
        enabled: item.enabled === undefined ? true : toBool(item.enabled, false),
      });
    }
  }
  for (const id of allowedIds) {
    if (!seen.has(id)) {
      out.push({ id, enabled: true });
    }
  }
  return out;
}

/**
 * Deep-merges partial configs over DEFAULT_CONFIG and sanitizes all fields.
 */
export function mergeConfig(...partials) {
  const cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  for (const part of partials) {
    if (isPlainObject(part)) {
      deepMerge(cfg, part);
    }
  }

  cfg.version = 1;

  cfg.location = {
    place: sanitizeString(cfg.location?.place, DEFAULT_CONFIG.location.place),
    lat: sanitizeNumber(cfg.location?.lat, DEFAULT_CONFIG.location.lat, -90, 90, false),
    lon: sanitizeNumber(cfg.location?.lon, DEFAULT_CONFIG.location.lon, -180, 180, false),
    timezone: sanitizeString(cfg.location?.timezone, DEFAULT_CONFIG.location.timezone),
  };

  const rawRotate = Number(cfg.display?.rotate);
  cfg.display = {
    units: cfg.display?.units === "imperial" ? "imperial" : "metric",
    locale: cfg.display?.locale === "vi" ? "vi" : "en",
    use24h: toBool(cfg.display?.use24h, DEFAULT_CONFIG.display.use24h),
    rotate: rawRotate === 90 || rawRotate === 270 ? rawRotate : 0,
    showUpdatedTime: toBool(cfg.display?.showUpdatedTime, DEFAULT_CONFIG.display.showUpdatedTime),
  };

  cfg.sections = sanitizeItemList(cfg.sections, SECTION_IDS);

  cfg.hero = {
    showIcon: toBool(cfg.hero?.showIcon, DEFAULT_CONFIG.hero.showIcon),
    showFeelsLike: toBool(cfg.hero?.showFeelsLike, DEFAULT_CONFIG.hero.showFeelsLike),
    showMetrics: toBool(cfg.hero?.showMetrics, DEFAULT_CONFIG.hero.showMetrics),
  };

  cfg.metrics = sanitizeItemList(cfg.metrics, METRIC_IDS);

  cfg.chart = {
    hours: Number(cfg.chart?.hours) === 12 ? 12 : 24,
    showRain: toBool(cfg.chart?.showRain, DEFAULT_CONFIG.chart.showRain),
  };

  cfg.forecast = {
    days: sanitizeNumber(cfg.forecast?.days, DEFAULT_CONFIG.forecast.days, 1, 7, true),
  };

  const cleanLabels = {};
  if (isPlainObject(cfg.labels)) {
    for (const key of LABEL_IDS) {
      const val = cfg.labels[key];
      if (typeof val === "string") {
        const trimmed = val.trim().slice(0, 80);
        if (trimmed.length > 0) {
          cleanLabels[key] = trimmed;
        }
      }
    }
  }
  cfg.labels = cleanLabels;

  const cleanFontSizes = {};
  for (const [key, defVal] of Object.entries(DEFAULT_CONFIG.fontSizes)) {
    cleanFontSizes[key] = sanitizeNumber(cfg.fontSizes?.[key], defVal, 8, 300, true);
  }
  cfg.fontSizes = cleanFontSizes;

  const cleanTheme = {};
  for (const [key, defVal] of Object.entries(DEFAULT_CONFIG.theme)) {
    cleanTheme[key] = sanitizeColor(cfg.theme?.[key], defVal);
  }
  cfg.theme = cleanTheme;

  return cfg;
}

/**
 * Builds a partial config object from environment variables (Node callers pass process.env).
 */
export function configFromEnv(env = {}) {
  const part = {};
  const location = {};
  if (env.DASH_PLACE) location.place = env.DASH_PLACE;
  if (env.DASH_LAT != null && env.DASH_LAT !== "") location.lat = Number(env.DASH_LAT);
  if (env.DASH_LON != null && env.DASH_LON !== "") location.lon = Number(env.DASH_LON);
  if (env.DASH_TIMEZONE) location.timezone = env.DASH_TIMEZONE;
  if (Object.keys(location).length > 0) part.location = location;

  const display = {};
  if (env.DASH_UNITS) display.units = env.DASH_UNITS;
  if (env.DASH_LOCALE) display.locale = env.DASH_LOCALE;
  if (env.DASH_24H != null && env.DASH_24H !== "") display.use24h = env.DASH_24H === "true";
  if (env.DASH_ROTATE != null && env.DASH_ROTATE !== "") display.rotate = Number(env.DASH_ROTATE);
  if (Object.keys(display).length > 0) part.display = display;

  return part;
}

/**
 * Returns the localized label for a metric or feelsLike, honoring user overrides.
 */
export function labelFor(cfg, key) {
  const locale = cfg?.display?.locale === "vi" ? "vi" : "en";
  return (cfg?.labels && cfg.labels[key]) || DEFAULT_LABELS[locale]?.[key] || DEFAULT_LABELS.en[key] || key;
}
