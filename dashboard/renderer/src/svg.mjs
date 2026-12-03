import { metricIcon, weatherIcon } from "./icons.mjs";
import { labelFor, mergeConfig } from "./config.mjs";

const SECTION_HEIGHTS = {
  header: 170,
  hero: 370,
  chart: 220,
  forecast: 312,
};

function esc(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDateHeader(isoLocal, locale = "en") {
  // isoLocal = "YYYY-MM-DDTHH:MM"
  const [y, m, d] = isoLocal.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (locale === "vi") {
    const days = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
    return `${days[dt.getUTCDay()]}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
  }
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  return `${days[dt.getUTCDay()]}, ${months[dt.getUTCMonth()]} ${String(d).padStart(2, "0")}`;
}

function formatDayShort(isoDate, locale = "en") {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (locale === "vi") {
    const days = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
    return days[dt.getUTCDay()];
  }
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return days[dt.getUTCDay()];
}

function formatTime(isoLocal, use24h = false) {
  if (!isoLocal) return "—";
  const hh = Number(isoLocal.slice(11, 13));
  const mm = isoLocal.slice(14, 16);
  if (use24h) return `${String(hh).padStart(2, "0")}:${mm}`;
  const h12 = hh % 12 || 12;
  return `${h12}:${mm}`;
}

function timeSuffix(isoLocal, use24h = false) {
  if (!isoLocal || use24h) return "";
  const hh = Number(isoLocal.slice(11, 13));
  return hh >= 12 ? "PM" : "AM";
}

function formatHourTick(hour, use24h = false) {
  if (use24h) return `${String(hour).padStart(2, "0")}:00`;
  const ampm = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 || 12;
  return `${h12} ${ampm}`;
}

function formatVisibility(meters, isImperial) {
  if (meters == null || Number.isNaN(meters)) return { val: "—", unit: "" };
  if (isImperial) {
    const mi = meters / 1609.344;
    return mi >= 10 ? { val: ">10.0", unit: "mi" } : { val: mi.toFixed(1), unit: "mi" };
  }
  const km = meters / 1000;
  return km >= 10 ? { val: ">10.0", unit: "km" } : { val: km.toFixed(1), unit: "km" };
}

/**
 * Generates a smooth monotone SVG cubic Bezier path through (x, y) points.
 */
function smoothLinePath(pts) {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildHeaderSection(data, cfg, W) {
  const { current } = data;
  const { place } = cfg.location;
  const { locale, showUpdatedTime } = cfg.display;
  const fs = cfg.fontSizes;
  const theme = cfg.theme;
  const updatedStr = formatTime(current.time, true);

  return `
    ${
      showUpdatedTime
        ? `<text x="${W - 62}" y="52" text-anchor="end" font-family="Inter" font-weight="400" font-size="${fs.updated}" fill="${esc(theme.muted)}">${esc(updatedStr)}</text>`
        : ""
    }
    <text x="${W / 2}" y="106" text-anchor="middle" font-family="Inter" font-weight="700" font-size="${fs.place}" fill="${esc(theme.primary)}">${esc(place)}</text>
    <text x="${W / 2}" y="152" text-anchor="middle" font-family="Inter" font-weight="400" font-size="${fs.date}" fill="${esc(theme.secondary)}">${esc(formatDateHeader(current.time, locale))}</text>
  `;
}

function buildMetricValue(id, current, use24h, isImperial) {
  const vis = formatVisibility(current.visibilityM, isImperial);
  switch (id) {
    case "sunrise":
      return {
        icon: "sunrise",
        val: formatTime(current.sunrise, use24h),
        unit: timeSuffix(current.sunrise, use24h),
      };
    case "sunset":
      return {
        icon: "sunset",
        val: formatTime(current.sunset, use24h),
        unit: timeSuffix(current.sunset, use24h),
      };
    case "wind":
      return {
        icon: "wind",
        val: current.wind != null ? current.wind.toFixed(1) : "—",
        unit: current.windUnit || "",
      };
    case "humidity":
      return {
        icon: "humidity",
        val: current.humidity != null ? String(Math.round(current.humidity)) : "—",
        unit: "%",
      };
    case "pressure":
      return {
        icon: "pressure",
        val: current.pressure != null ? String(Math.round(current.pressure)) : "—",
        unit: "hPa",
      };
    case "uv":
      return {
        icon: "uv",
        val: current.uv != null ? current.uv.toFixed(1) : "—",
        unit: "",
      };
    case "visibility":
      return {
        icon: "visibility",
        val: vis.val,
        unit: vis.unit,
      };
    case "aqi":
      return {
        icon: "aqi",
        iconOpts: { ratio: current.aqi?.ratio ?? 0.1 },
        val: current.aqi?.value ?? "—",
        unit: current.aqi?.label ?? "N/A",
      };
    default:
      return { icon: id, val: "—", unit: "" };
  }
}

function buildHeroSection(data, cfg) {
  const { current } = data;
  const { use24h } = cfg.display;
  const isImperial = data.units === "imperial";
  const fs = cfg.fontSizes;
  const theme = cfg.theme;

  const tempStr = current.temp != null ? String(Math.round(current.temp)) : "--";
  const feelsStr = current.feelsLike != null ? `${Math.round(current.feelsLike)}°` : "--";
  const tempScale = fs.temp / 146;
  const baseUnitX = tempStr.length === 1 ? 48 : tempStr.length >= 3 ? 124 : 86;
  const unitX = (baseUnitX * tempScale).toFixed(1);
  const unitY = (-66 * tempScale).toFixed(1);

  const leftHeroInner = `
    ${
      cfg.hero.showIcon
        ? `<g transform="translate(88, 70) scale(2.15)">
            ${weatherIcon(current.code, current.isDay)}
          </g>`
        : ""
    }
    <g transform="translate(508, 226)">
      <text x="0" y="0" text-anchor="middle" font-family="Inter" font-weight="400" font-size="${fs.temp}" fill="${esc(theme.primary)}">${esc(tempStr)}</text>
      <text x="${unitX}" y="${unitY}" text-anchor="start" font-family="Inter" font-weight="400" font-size="${fs.tempUnit}" fill="${esc(theme.primary)}">${esc(current.tempUnit || "°C")}</text>
      ${
        cfg.hero.showFeelsLike
          ? `<text x="16" y="48" text-anchor="middle" font-family="Inter" font-weight="400" font-size="${fs.feelsLike}" fill="${esc(theme.secondary)}">${esc(labelFor(cfg, "feelsLike"))} ${esc(feelsStr)}</text>`
          : ""
      }
    </g>
  `;

  if (!cfg.hero.showMetrics) {
    return `<g transform="translate(377, 0)">${leftHeroInner}</g>`;
  }

  const enabledMetrics = cfg.metrics.filter((m) => m.enabled);
  const gridLeftX = 736;
  const colW = 330;
  const rowStartY = 38;
  const rowH = 82;

  const metricsSvg = enabledMetrics
    .map((m, idx) => {
      const info = buildMetricValue(m.id, current, use24h, isImperial);
      const label = labelFor(cfg, m.id);
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = gridLeftX + col * colW;
      const y = rowStartY + row * rowH;
      const textCx = 160;
      const unitSep = info.unit === "%" ? "" : " ";
      return `
        <g transform="translate(${x}, ${y})">
          <g transform="translate(0, 6) scale(1.12)">
            ${metricIcon(info.icon, info.iconOpts)}
          </g>
          <text x="${textCx}" y="22" text-anchor="middle" font-family="Inter" font-weight="400" font-size="${fs.metricLabel}" fill="${esc(theme.secondary)}">${esc(label)}</text>
          <text x="${textCx}" y="58" text-anchor="middle" font-family="Inter" fill="${esc(theme.primary)}">
            <tspan font-weight="700" font-size="${fs.metricValue}">${esc(info.val)}</tspan>${
              info.unit ? `<tspan font-weight="400" font-size="${fs.metricUnit}" fill="${esc(theme.secondary)}">${unitSep}${esc(info.unit)}</tspan>` : ""
            }
          </text>
        </g>
      `;
    })
    .join("");

  return `
    ${leftHeroInner}
    <line x1="694" y1="44" x2="694" y2="350" stroke="${esc(theme.divider)}" stroke-width="2"/>
    ${metricsSvg}
  `;
}

function buildChartSection(data, cfg) {
  const { use24h } = cfg.display;
  const fs = cfg.fontSizes;
  const theme = cfg.theme;

  const hourly = (data.hourly || []).slice(0, cfg.chart.hours + 1);
  const chartX0 = 128;
  const chartX1 = 1310;
  const chartY0 = 28;
  const chartY1 = 184;
  const chartW = chartX1 - chartX0;
  const chartH = chartY1 - chartY0;

  const temps = hourly.map((h) => h.temp).filter((v) => v != null && !Number.isNaN(v));
  const rawMin = temps.length ? Math.min(...temps) : 20;
  const rawMax = temps.length ? Math.max(...temps) : 30;
  const tMin = Math.floor(rawMin - 1);
  const tMax = Math.ceil(rawMax + 1);
  const tSpan = Math.max(2, tMax - tMin);

  const nPts = Math.max(2, hourly.length);
  const stepX = chartW / (nPts - 1);

  const tempPts = hourly.map((h, i) => {
    const val = h.temp != null && !Number.isNaN(h.temp) ? h.temp : rawMin;
    return {
      x: chartX0 + i * stepX,
      y: chartY1 - ((val - tMin) / tSpan) * chartH,
    };
  });
  const tempLineD = smoothLinePath(tempPts);
  const tempAreaD =
    tempPts.length >= 2
      ? `${tempLineD} L ${tempPts[tempPts.length - 1].x.toFixed(1)} ${chartY1} L ${tempPts[0].x.toFixed(1)} ${chartY1} Z`
      : "";

  let rainStepAreaD = "";
  let rainStepLineD = "";
  if (cfg.chart.showRain && hourly.length >= 2) {
    const segs = [];
    for (let i = 0; i < hourly.length - 1; i++) {
      const xA = chartX0 + i * stepX;
      const xB = chartX0 + (i + 1) * stepX;
      const pct = Math.max(0, Math.min(100, hourly[i].rainPct || 0));
      const yR = chartY1 - (pct / 100) * chartH;
      segs.push({ xA, xB, yR, pct });
    }
    rainStepLineD = segs
      .map((s, idx) => `${idx === 0 ? "M" : "L"} ${s.xA.toFixed(1)} ${s.yR.toFixed(1)} L ${s.xB.toFixed(1)} ${s.yR.toFixed(1)}`)
      .join(" ");
    rainStepAreaD = `M ${chartX0} ${chartY1} ${segs
      .map((s) => `L ${s.xA.toFixed(1)} ${s.yR.toFixed(1)} L ${s.xB.toFixed(1)} ${s.yR.toFixed(1)}`)
      .join(" ")} L ${chartX1} ${chartY1} Z`;
  }

  const tickStep = cfg.chart.hours === 12 ? 1 : 2;
  const xTicksSvg = hourly
    .map((h, i) => {
      if (i % tickStep !== 0) return "";
      const x = chartX0 + i * stepX;
      return `
        <line x1="${x.toFixed(1)}" y1="${chartY1}" x2="${x.toFixed(1)}" y2="${chartY1 + 6}" stroke="${esc(theme.tertiary)}" stroke-width="1.5"/>
        <text x="${x.toFixed(1)}" y="${chartY1 + 28}" text-anchor="middle" font-family="Inter" font-weight="400" font-size="${fs.tick}" fill="${esc(theme.secondary)}">${esc(formatHourTick(h.hour, use24h))}</text>
      `;
    })
    .join("");

  return `
    <g>
      <line x1="${chartX0}" y1="${chartY0}" x2="${chartX1}" y2="${chartY0}" stroke="${esc(theme.divider)}" stroke-width="1.5" stroke-dasharray="5,5"/>
      <line x1="${chartX0}" y1="${((chartY0 + chartY1) / 2).toFixed(1)}" x2="${chartX1}" y2="${((chartY0 + chartY1) / 2).toFixed(1)}" stroke="${esc(theme.divider)}" stroke-width="1.5" stroke-dasharray="5,5"/>

      ${cfg.chart.showRain && rainStepAreaD ? `<path d="${rainStepAreaD}" fill="url(#rainHatch)"/>` : ""}
      ${cfg.chart.showRain && rainStepLineD ? `<path d="${rainStepLineD}" fill="none" stroke="${esc(theme.tertiary)}" stroke-width="2"/>` : ""}

      ${tempAreaD ? `<path d="${tempAreaD}" fill="url(#tempGrad)"/>` : ""}
      ${tempLineD ? `<path d="${tempLineD}" fill="none" stroke="${esc(theme.primary)}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>` : ""}

      <line x1="${chartX0}" y1="${chartY1}" x2="${chartX1}" y2="${chartY1}" stroke="${esc(theme.border)}" stroke-width="2"/>

      <text x="${chartX0 - 16}" y="${chartY0 + 8}" text-anchor="end" font-family="Inter" font-weight="600" font-size="${fs.axis}" fill="${esc(theme.primary)}">${tMax}°</text>
      <text x="${chartX0 - 16}" y="${chartY1 + 6}" text-anchor="end" font-family="Inter" font-weight="600" font-size="${fs.axis}" fill="${esc(theme.primary)}">${tMin}°</text>

      ${
        cfg.chart.showRain
          ? `
            <text x="${chartX1 + 16}" y="${chartY0 + 8}" text-anchor="start" font-family="Inter" font-weight="400" font-size="${fs.axis}" fill="${esc(theme.tertiary)}">100%</text>
            <text x="${chartX1 + 16}" y="${chartY1 + 6}" text-anchor="start" font-family="Inter" font-weight="400" font-size="${fs.axis}" fill="${esc(theme.tertiary)}">0%</text>
          `
          : ""
      }

      ${xTicksSvg}
    </g>
  `;
}

function buildForecastSection(data, cfg, W) {
  const { locale } = cfg.display;
  const fs = cfg.fontSizes;
  const theme = cfg.theme;

  const dailySlice = (data.daily || []).slice(0, cfg.forecast.days);
  const cardsCount = dailySlice.length;
  if (cardsCount === 0) return "";

  const cardMarginX = 62;
  const cardGap = 16;
  const cardW = (W - cardMarginX * 2 - cardGap * Math.max(0, cardsCount - 1)) / Math.max(1, cardsCount);
  const cardY = 26;
  const cardH = 228;

  return dailySlice
    .map((d, i) => {
      const x = cardMarginX + i * (cardW + cardGap);
      const cx = x + cardW / 2;
      const hi = Math.round(d.max);
      const lo = Math.round(d.min);
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${cardY}" width="${cardW.toFixed(1)}" height="${cardH}" rx="16" fill="${esc(theme.cardFill)}" stroke="${esc(theme.border)}" stroke-width="2.2"/>
          <text x="${cx.toFixed(1)}" y="${cardY + 42}" text-anchor="middle" font-family="Inter" font-weight="600" font-size="${fs.dayName}" fill="${esc(theme.primary)}">${esc(formatDayShort(d.date, locale))}</text>
          <g transform="translate(${(cx - 50).toFixed(1)}, ${cardY + 60}) scale(0.84)">
            ${weatherIcon(d.code, true)}
          </g>
          <text x="${cx.toFixed(1)}" y="${cardY + 198}" text-anchor="middle" font-family="Inter" font-size="${fs.dayTemp}">
            <tspan font-weight="700" fill="${esc(theme.primary)}">${hi}°</tspan><tspan font-weight="400" fill="${esc(theme.tertiary)}"> / ${lo}°</tspan>
          </text>
        </g>
      `;
    })
    .join("");
}

/**
 * Builds the full 1448x1072 landscape SVG weather dashboard (grayscale e-ink optimized).
 */
export function buildDashboardSvg(data, cfgInput = {}) {
  const cfg = mergeConfig(cfgInput || {});
  const W = 1448;
  const H = 1072;
  const { theme } = cfg;
  const { rotate } = cfg.display;

  const enabledSections = cfg.sections.filter((s) => s.enabled);
  const n = enabledSections.length;
  let sectionsSvg = "";

  if (n > 0) {
    const totalH = enabledSections.reduce((sum, s) => sum + (SECTION_HEIGHTS[s.id] || 0), 0);
    const extra = H - totalH;
    const gap = extra / (n + 1);
    let curY = 0;

    sectionsSvg = enabledSections
      .map((s) => {
        curY += gap;
        let body = "";
        if (s.id === "header") body = buildHeaderSection(data, cfg, W);
        else if (s.id === "hero") body = buildHeroSection(data, cfg);
        else if (s.id === "chart") body = buildChartSection(data, cfg);
        else if (s.id === "forecast") body = buildForecastSection(data, cfg, W);

        const yStr = Math.abs(curY) < 0.05 ? "0" : curY.toFixed(1);
        curY += SECTION_HEIGHTS[s.id] || 0;
        return `<g transform="translate(0, ${yStr})">${body}</g>`;
      })
      .join("");
  }

  const innerContent = `
    <rect x="0" y="0" width="${W}" height="${H}" fill="${esc(theme.background)}"/>
    ${sectionsSvg}
  `;

  const defs = `
    <defs>
      <linearGradient id="tempGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#888888" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="${esc(theme.background)}" stop-opacity="0.02"/>
      </linearGradient>
      <pattern id="rainHatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="10" height="10" fill="#DEDEDE" fill-opacity="0.55"/>
        <line x1="0" y1="0" x2="0" y2="10" stroke="#7A7A7A" stroke-width="2.4"/>
      </pattern>
    </defs>
  `;

  if (rotate === 90) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${H}" height="${W}" viewBox="0 0 ${H} ${W}">${defs}<g transform="translate(${H}, 0) rotate(90)">${innerContent}</g></svg>`;
  }
  if (rotate === 270) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${H}" height="${W}" viewBox="0 0 ${H} ${W}">${defs}<g transform="translate(0, ${W}) rotate(270)">${innerContent}</g></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs}${innerContent}</svg>`;
}
