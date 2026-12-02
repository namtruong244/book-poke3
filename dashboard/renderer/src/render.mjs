import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { metricIcon, weatherIcon } from "./icons.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = join(__dirname, "..", "fonts");

let wasmInitialized = false;
let cachedFonts = null;

async function ensureResvgReady() {
  if (!wasmInitialized) {
    const wasmPath = join(__dirname, "..", "node_modules", "@resvg", "resvg-wasm", "index_bg.wasm");
    await initWasm(readFileSync(wasmPath));
    wasmInitialized = true;
  }
  if (!cachedFonts) {
    cachedFonts = [
      readFileSync(join(FONTS_DIR, "Inter-Regular.ttf")),
      readFileSync(join(FONTS_DIR, "Inter-SemiBold.ttf")),
      readFileSync(join(FONTS_DIR, "Inter-Bold.ttf")),
    ];
  }
}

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
  const ampm = hh >= 12 ? "PM" : "AM";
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

/**
 * Builds the full 1448x1072 landscape SVG weather dashboard (grayscale e-ink optimized).
 */
export function buildDashboardSvg(data, opts = {}) {
  const {
    place = "Hà Nội, Việt Nam",
    locale = "en",
    use24h = false,
    rotate = 0, // 0 = landscape 1448x1072, 90 or 270 = pre-rotated portrait 1072x1448
  } = opts;

  const W = 1448;
  const H = 1072;
  const { current, hourly, daily } = data;
  const isImperial = data.units === "imperial";

  // Metric labels
  const L =
    locale === "vi"
      ? {
          feelsLike: "Cảm giác như",
          sunrise: "Bình minh",
          sunset: "Hoàng hôn",
          wind: "Gió",
          humidity: "Độ ẩm",
          pressure: "Áp suất",
          uv: "Chỉ số UV",
          visibility: "Tầm nhìn",
          aqi: "Không khí",
        }
      : {
          feelsLike: "Feels Like",
          sunrise: "Sunrise",
          sunset: "Sunset",
          wind: "Wind",
          humidity: "Humidity",
          pressure: "Pressure",
          uv: "UV Index",
          visibility: "Visibility",
          aqi: "Air Quality",
        };

  const vis = formatVisibility(current.visibilityM, isImperial);
  const metrics = [
    {
      icon: "sunrise",
      label: L.sunrise,
      val: formatTime(current.sunrise, use24h),
      unit: timeSuffix(current.sunrise, use24h),
    },
    {
      icon: "sunset",
      label: L.sunset,
      val: formatTime(current.sunset, use24h),
      unit: timeSuffix(current.sunset, use24h),
    },
    {
      icon: "wind",
      label: L.wind,
      val: current.wind != null ? current.wind.toFixed(1) : "—",
      unit: current.windUnit,
    },
    {
      icon: "humidity",
      label: L.humidity,
      val: current.humidity != null ? String(Math.round(current.humidity)) : "—",
      unit: "%",
    },
    {
      icon: "pressure",
      label: L.pressure,
      val: current.pressure != null ? String(Math.round(current.pressure)) : "—",
      unit: "hPa",
    },
    {
      icon: "uv",
      label: L.uv,
      val: current.uv != null ? current.uv.toFixed(1) : "—",
      unit: "",
    },
    {
      icon: "visibility",
      label: L.visibility,
      val: vis.val,
      unit: vis.unit,
    },
    {
      icon: "aqi",
      iconOpts: { ratio: current.aqi.ratio },
      label: L.aqi,
      val: current.aqi.value,
      unit: current.aqi.label,
    },
  ];

  // Render 2x4 metrics grid (right side of middle block)
  const gridLeftX = 736;
  const colW = 330;
  const rowStartY = 208;
  const rowH = 82;
  const metricsSvg = metrics
    .map((m, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = gridLeftX + col * colW;
      const y = rowStartY + row * rowH;
      const textCx = 160;
      const unitSep = m.unit === "%" ? "" : " ";
      return `
        <g transform="translate(${x}, ${y})">
          <g transform="translate(0, 6) scale(1.12)">
            ${metricIcon(m.icon, m.iconOpts)}
          </g>
          <text x="${textCx}" y="22" text-anchor="middle" font-family="Inter" font-weight="400" font-size="22" fill="#444">${esc(m.label)}</text>
          <text x="${textCx}" y="58" text-anchor="middle" font-family="Inter" fill="#000">
            <tspan font-weight="700" font-size="34">${esc(m.val)}</tspan>${
              m.unit ? `<tspan font-weight="400" font-size="21" fill="#333">${unitSep}${esc(m.unit)}</tspan>` : ""
            }
          </text>
        </g>
      `;
    })
    .join("");

  // ---------------- Hourly 24h Chart ----------------
  const chartX0 = 128;
  const chartX1 = 1310;
  const chartY0 = 568;
  const chartY1 = 724;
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

  const tempPts = hourly.map((h, i) => ({
    x: chartX0 + i * stepX,
    y: chartY1 - ((h.temp - tMin) / tSpan) * chartH,
  }));
  const tempLineD = smoothLinePath(tempPts);
  const tempAreaD =
    tempPts.length >= 2
      ? `${tempLineD} L ${tempPts[tempPts.length - 1].x.toFixed(1)} ${chartY1} L ${tempPts[0].x.toFixed(1)} ${chartY1} Z`
      : "";

  // Stepped precipitation probability area (0..100%)
  let rainStepAreaD = "";
  let rainStepLineD = "";
  if (hourly.length >= 2) {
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

  // X-axis labels every 2 hours (including start & end of 24h window)
  const xTicksSvg = hourly
    .map((h, i) => {
      if (i % 2 !== 0) return "";
      const x = chartX0 + i * stepX;
      return `
        <line x1="${x.toFixed(1)}" y1="${chartY1}" x2="${x.toFixed(1)}" y2="${chartY1 + 6}" stroke="#555" stroke-width="1.5"/>
        <text x="${x.toFixed(1)}" y="${chartY1 + 28}" text-anchor="middle" font-family="Inter" font-weight="400" font-size="20" fill="#333">${esc(formatHourTick(h.hour, use24h))}</text>
      `;
    })
    .join("");

  // ---------------- 7-Day Forecast Cards ----------------
  const cardMarginX = 62;
  const cardGap = 16;
  const cardsCount = Math.min(7, daily.length);
  const cardW = (W - cardMarginX * 2 - cardGap * (cardsCount - 1)) / Math.max(1, cardsCount);
  const cardY = 786;
  const cardH = 228;

  const cardsSvg = daily
    .slice(0, 7)
    .map((d, i) => {
      const x = cardMarginX + i * (cardW + cardGap);
      const cx = x + cardW / 2;
      const hi = Math.round(d.max);
      const lo = Math.round(d.min);
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${cardY}" width="${cardW.toFixed(1)}" height="${cardH}" rx="16" fill="#FFFFFF" stroke="#222" stroke-width="2.2"/>
          <text x="${cx.toFixed(1)}" y="${cardY + 42}" text-anchor="middle" font-family="Inter" font-weight="600" font-size="30" fill="#111">${esc(formatDayShort(d.date, locale))}</text>
          <g transform="translate(${(cx - 50).toFixed(1)}, ${cardY + 60}) scale(0.84)">
            ${weatherIcon(d.code, true)}
          </g>
          <text x="${cx.toFixed(1)}" y="${cardY + 198}" text-anchor="middle" font-family="Inter" font-size="27">
            <tspan font-weight="700" fill="#000">${hi}°</tspan><tspan font-weight="400" fill="#666"> / ${lo}°</tspan>
          </text>
        </g>
      `;
    })
    .join("");

  const tempStr = current.temp != null ? String(Math.round(current.temp)) : "--";
  const feelsStr = current.feelsLike != null ? `${Math.round(current.feelsLike)}°` : "--";
  const updatedStr = `${formatTime(current.time, true)}`;

  const innerContent = `
    <rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>

    <!-- Subtle updated time top-right -->
    <text x="${W - 62}" y="52" text-anchor="end" font-family="Inter" font-weight="400" font-size="20" fill="#777">${esc(updatedStr)}</text>

    <!-- Header: City + Date -->
    <text x="${W / 2}" y="106" text-anchor="middle" font-family="Inter" font-weight="700" font-size="56" fill="#000">${esc(place)}</text>
    <text x="${W / 2}" y="152" text-anchor="middle" font-family="Inter" font-weight="400" font-size="31" fill="#444">${esc(formatDateHeader(current.time, locale))}</text>

    <!-- Middle Left: Big Weather Icon + Current Temp -->
    <g transform="translate(88, 240) scale(2.15)">
      ${weatherIcon(current.code, current.isDay)}
    </g>

    <g transform="translate(508, 396)">
      <text x="0" y="0" text-anchor="middle" font-family="Inter" font-weight="400" font-size="146" fill="#000">${esc(tempStr)}</text>
      <text x="${tempStr.length === 1 ? 48 : tempStr.length >= 3 ? 124 : 86}" y="-66" text-anchor="start" font-family="Inter" font-weight="400" font-size="48" fill="#111">${esc(current.tempUnit)}</text>
      <text x="16" y="48" text-anchor="middle" font-family="Inter" font-weight="400" font-size="30" fill="#444">${esc(L.feelsLike)} ${esc(feelsStr)}</text>
    </g>

    <!-- Subtle vertical divider between Left Hero & Right Metrics -->
    <line x1="694" y1="214" x2="694" y2="520" stroke="#E0E0E0" stroke-width="2"/>

    <!-- Middle Right: 2x4 Metrics Grid -->
    ${metricsSvg}

    <!-- Hourly 24h Chart -->
    <g>
      <!-- Subtle horizontal reference lines -->
      <line x1="${chartX0}" y1="${chartY0}" x2="${chartX1}" y2="${chartY0}" stroke="#E4E4E4" stroke-width="1.5" stroke-dasharray="5,5"/>
      <line x1="${chartX0}" y1="${((chartY0 + chartY1) / 2).toFixed(1)}" x2="${chartX1}" y2="${((chartY0 + chartY1) / 2).toFixed(1)}" stroke="#E4E4E4" stroke-width="1.5" stroke-dasharray="5,5"/>

      <!-- Precipitation stepped area (diagonal hatch pattern so it reads distinctly on grayscale e-ink) -->
      ${rainStepAreaD ? `<path d="${rainStepAreaD}" fill="url(#rainHatch)"/>` : ""}
      ${rainStepLineD ? `<path d="${rainStepLineD}" fill="none" stroke="#666" stroke-width="2"/>` : ""}

      <!-- Temperature shaded area + bold smooth curve -->
      ${tempAreaD ? `<path d="${tempAreaD}" fill="url(#tempGrad)"/>` : ""}
      ${tempLineD ? `<path d="${tempLineD}" fill="none" stroke="#000" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>` : ""}

      <!-- Chart baseline -->
      <line x1="${chartX0}" y1="${chartY1}" x2="${chartX1}" y2="${chartY1}" stroke="#222" stroke-width="2"/>

      <!-- Left Y-axis (Temp) -->
      <text x="${chartX0 - 16}" y="${chartY0 + 8}" text-anchor="end" font-family="Inter" font-weight="600" font-size="22" fill="#111">${tMax}°</text>
      <text x="${chartX0 - 16}" y="${chartY1 + 6}" text-anchor="end" font-family="Inter" font-weight="600" font-size="22" fill="#111">${tMin}°</text>

      <!-- Right Y-axis (Rain %) -->
      <text x="${chartX1 + 16}" y="${chartY0 + 8}" text-anchor="start" font-family="Inter" font-weight="400" font-size="22" fill="#555">100%</text>
      <text x="${chartX1 + 16}" y="${chartY1 + 6}" text-anchor="start" font-family="Inter" font-weight="400" font-size="22" fill="#555">0%</text>

      <!-- X-axis hour ticks -->
      ${xTicksSvg}
    </g>

    <!-- Bottom: 7-Day Forecast Cards -->
    ${cardsSvg}
  `;

  const defs = `
    <defs>
      <linearGradient id="tempGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#888888" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.02"/>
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

/**
 * Renders SVG string to PNG Buffer using @resvg/resvg-wasm and bundled Inter TTF fonts.
 */
export async function renderSvgToPng(svg) {
  await ensureResvgReady();
  const resvg = new Resvg(svg, {
    font: {
      fontBuffers: cachedFonts,
      loadSystemFonts: false,
      defaultFontFamily: "Inter",
    },
  });
  const rendered = resvg.render();
  return Buffer.from(rendered.asPng());
}
