/**
 * High-contrast monochrome SVG icons designed specifically for 16-level grayscale E Ink Carta.
 * Weather icons use a 120x100 viewBox; metric icons use a 48x48 viewBox.
 */

function sunShape(cx, cy, r, rayInner, rayOuter, sw = 4) {
  const rays = [];
  for (let i = 0; i < 8; i++) {
    const rad = (i * Math.PI) / 4;
    const x1 = (cx + Math.cos(rad) * rayInner).toFixed(1);
    const y1 = (cy + Math.sin(rad) * rayInner).toFixed(1);
    const x2 = (cx + Math.cos(rad) * rayOuter).toFixed(1);
    const y2 = (cy + Math.sin(rad) * rayOuter).toFixed(1);
    rays.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#111" stroke-width="${sw}" stroke-linecap="round"/>`);
  }
  return `
    ${rays.join("")}
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#D8D8D8" stroke="#111" stroke-width="${sw}"/>
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.62).toFixed(1)}" fill="#F2F2F2"/>
  `;
}

function moonShape(cx, cy, r) {
  return `
    <path d="M ${cx + 6} ${cy - r} A ${r} ${r} 0 1 0 ${cx + r} ${cy + 10} A ${r * 0.78} ${r * 0.78} 0 1 1 ${cx + 6} ${cy - r} Z"
      fill="#C8C8C8" stroke="#111" stroke-width="3.5" stroke-linejoin="round"/>
    <circle cx="${cx + r * 0.55}" cy="${cy - r * 0.45}" r="2.8" fill="#111"/>
    <circle cx="${cx + r * 0.9}" cy="${cy - r * 0.05}" r="2.2" fill="#444"/>
  `;
}

function cloudPath(fill = "#D0D0D0", stroke = "#111", sw = 3.5, tx = 0, ty = 0, scale = 1) {
  return `
    <g transform="translate(${tx},${ty}) scale(${scale})">
      <path d="M 32 72 H 86 C 98 72 106 64 106 53 C 106 43 99 35 89 34 C 86 18 72 8 56 10 C 42 12 31 22 29 36 C 19 37 12 45 12 54 C 12 64 20 72 32 72 Z"
        fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>
    </g>
  `;
}

function raindrops(positions, heavy = false) {
  const len = heavy ? 16 : 12;
  const sw = heavy ? 4.2 : 3.4;
  return positions
    .map(
      ([x, y]) =>
        `<line x1="${x}" y1="${y}" x2="${x - 4}" y2="${y + len}" stroke="#111" stroke-width="${sw}" stroke-linecap="round"/>`
    )
    .join("");
}

function snowflakes(positions) {
  return positions
    .map(
      ([x, y]) => `
      <g transform="translate(${x},${y})" stroke="#111" stroke-width="2.6" stroke-linecap="round">
        <line x1="-6" y1="0" x2="6" y2="0"/>
        <line x1="-3" y1="-5.2" x2="3" y2="5.2"/>
        <line x1="-3" y1="5.2" x2="3" y2="-5.2"/>
      </g>`
    )
    .join("");
}

/**
 * Maps WMO weather code to a crisp monochrome e-ink SVG icon (viewBox 0 0 120 100).
 */
export function weatherIcon(code, isDay = true) {
  // 0: Clear sky
  if (code === 0) {
    return isDay ? sunShape(60, 50, 22, 29, 39, 4) : moonShape(58, 50, 26);
  }
  // 1: Mainly clear, 2: Partly cloudy
  if (code === 1 || code === 2) {
    const backdrop = isDay ? sunShape(78, 34, 16, 22, 29, 3.2) : moonShape(78, 34, 18);
    return `
      ${backdrop}
      ${cloudPath("#E2E2E2", "#111", 3.5, -2, 16, 0.94)}
    `;
  }
  // 3: Overcast (layered double cloud like the reference image)
  if (code === 3) {
    return `
      ${cloudPath("#8C8C8C", "#222", 3.2, -1, 4, 0.86)}
      ${cloudPath("#DCDCDC", "#111", 3.6, 12, 18, 0.90)}
    `;
  }
  // 45, 48: Fog
  if (code === 45 || code === 48) {
    return `
      ${cloudPath("#D8D8D8", "#111", 3.4, 2, -2, 0.9)}
      <line x1="18" y1="74" x2="102" y2="74" stroke="#222" stroke-width="4" stroke-linecap="round"/>
      <line x1="26" y1="84" x2="94" y2="84" stroke="#555" stroke-width="4" stroke-linecap="round"/>
      <line x1="36" y1="94" x2="84" y2="94" stroke="#777" stroke-width="4" stroke-linecap="round"/>
    `;
  }
  // 51-57: Drizzle
  if (code >= 51 && code <= 57) {
    return `
      ${cloudPath("#D4D4D4", "#111", 3.4, 2, -2, 0.9)}
      ${raindrops([[38, 74], [58, 76], [78, 74]], false)}
    `;
  }
  // 61, 63, 66, 80, 81: Rain / Showers
  if ([61, 63, 66, 80, 81].includes(code)) {
    return `
      ${cloudPath("#C2C2C2", "#111", 3.5, 2, -4, 0.9)}
      ${raindrops([[32, 72], [50, 76], [68, 72], [86, 76]], false)}
    `;
  }
  // 65, 67, 82: Heavy rain
  if ([65, 67, 82].includes(code)) {
    return `
      ${cloudPath("#9A9A9A", "#111", 3.6, 2, -4, 0.9)}
      ${raindrops([[28, 70], [44, 74], [60, 70], [76, 74], [90, 70]], true)}
    `;
  }
  // 71-77, 85-86: Snow
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return `
      ${cloudPath("#DCDCDC", "#111", 3.4, 2, -4, 0.9)}
      ${snowflakes([[36, 79], [60, 84], [84, 79]])}
    `;
  }
  // 95, 96, 99: Thunderstorm
  if (code >= 95) {
    return `
      ${cloudPath("#989898", "#111", 3.6, 2, -6, 0.9)}
      <polygon points="62,62 46,82 58,82 52,98 76,75 63,75 70,62" fill="#111" stroke="#FFF" stroke-width="1.5" stroke-linejoin="round"/>
      ${raindrops([[32, 72], [86, 72]], false)}
    `;
  }
  return cloudPath("#D8D8D8", "#111", 3.5, 4, 12, 0.92);
}

/**
 * Small crisp monochrome metric icons (viewBox 0 0 48 48).
 */
export function metricIcon(type, opts = {}) {
  switch (type) {
    case "sunrise":
      return `
        <path d="M 14 31 A 10 10 0 0 1 34 31" fill="#D4D4D4" stroke="#111" stroke-width="2.6"/>
        <line x1="6" y1="31" x2="42" y2="31" stroke="#111" stroke-width="2.8" stroke-linecap="round"/>
        <line x1="12" y1="37" x2="36" y2="37" stroke="#555" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="24" y1="16" x2="24" y2="7" stroke="#111" stroke-width="2.6" stroke-linecap="round"/>
        <polyline points="19,12 24,7 29,12" fill="none" stroke="#111" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="11" y1="21" x2="8" y2="18" stroke="#333" stroke-width="2.4" stroke-linecap="round"/>
        <line x1="37" y1="21" x2="40" y2="18" stroke="#333" stroke-width="2.4" stroke-linecap="round"/>
      `;
    case "sunset":
      return `
        <path d="M 14 31 A 10 10 0 0 1 34 31" fill="#B8B8B8" stroke="#111" stroke-width="2.6"/>
        <line x1="6" y1="31" x2="42" y2="31" stroke="#111" stroke-width="2.8" stroke-linecap="round"/>
        <line x1="12" y1="37" x2="36" y2="37" stroke="#555" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="24" y1="7" x2="24" y2="16" stroke="#111" stroke-width="2.6" stroke-linecap="round"/>
        <polyline points="19,12 24,17 29,12" fill="none" stroke="#111" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="11" y1="21" x2="8" y2="18" stroke="#333" stroke-width="2.4" stroke-linecap="round"/>
        <line x1="37" y1="21" x2="40" y2="18" stroke="#333" stroke-width="2.4" stroke-linecap="round"/>
      `;
    case "wind":
      return `
        <path d="M 7 18 H 30 C 34 18 36 15 36 12 C 36 9 33 7 30 7 C 27 7 25 9 25 11" fill="none" stroke="#111" stroke-width="2.8" stroke-linecap="round"/>
        <path d="M 7 25 H 37 C 40 25 42 27 42 30 C 42 33 40 35 37 35 C 34 35 32 33 32 31" fill="none" stroke="#111" stroke-width="2.8" stroke-linecap="round"/>
        <path d="M 10 32 H 23 C 25 32 27 34 27 36.5 C 27 39 25 41 22.5 41 C 20.5 41 19 39.5 19 38" fill="none" stroke="#444" stroke-width="2.6" stroke-linecap="round"/>
      `;
    case "humidity":
      return `
        <path d="M 24 6 C 24 6 10 21 10 30 A 14 14 0 0 0 38 30 C 38 21 24 6 24 6 Z" fill="#D4D4D4" stroke="#111" stroke-width="2.8" stroke-linejoin="round"/>
        <circle cx="19.5" cy="26.5" r="2.3" fill="none" stroke="#111" stroke-width="2"/>
        <circle cx="28.5" cy="34.5" r="2.3" fill="none" stroke="#111" stroke-width="2"/>
        <line x1="29" y1="25" x2="19" y2="36" stroke="#111" stroke-width="2.2" stroke-linecap="round"/>
      `;
    case "pressure":
      return `
        <circle cx="24" cy="24" r="17" fill="#E8E8E8" stroke="#111" stroke-width="2.8"/>
        <circle cx="24" cy="24" r="13" fill="#FFF" stroke="#888" stroke-width="1.2"/>
        <line x1="24" y1="11" x2="24" y2="14.5" stroke="#111" stroke-width="2.2"/>
        <line x1="37" y1="24" x2="33.5" y2="24" stroke="#111" stroke-width="2.2"/>
        <line x1="11" y1="24" x2="14.5" y2="24" stroke="#111" stroke-width="2.2"/>
        <line x1="24" y1="24" x2="31.5" y2="17" stroke="#111" stroke-width="2.8" stroke-linecap="round"/>
        <circle cx="24" cy="24" r="2.8" fill="#111"/>
      `;
    case "uv": {
      const spikes = [];
      for (let i = 0; i < 8; i++) {
        const rad = (i * Math.PI) / 4;
        const x1 = (24 + Math.cos(rad) * 14).toFixed(1);
        const y1 = (24 + Math.sin(rad) * 14).toFixed(1);
        const x2 = (24 + Math.cos(rad) * 19.5).toFixed(1);
        const y2 = (24 + Math.sin(rad) * 19.5).toFixed(1);
        spikes.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#111" stroke-width="2.6" stroke-linecap="round"/>`);
      }
      return `
        ${spikes.join("")}
        <circle cx="24" cy="24" r="12" fill="#D8D8D8" stroke="#111" stroke-width="2.5"/>
        <text x="24" y="28" text-anchor="middle" font-family="Inter" font-weight="700" font-size="11" fill="#111">UV</text>
      `;
    }
    case "visibility":
      return `
        <path d="M 6 24 C 11 15 17 12 24 12 C 31 12 37 15 42 24 C 37 33 31 36 24 36 C 17 36 11 33 6 24 Z" fill="#F0F0F0" stroke="#111" stroke-width="2.8" stroke-linejoin="round"/>
        <circle cx="24" cy="24" r="7" fill="#C4C4C4" stroke="#111" stroke-width="2.5"/>
        <circle cx="24" cy="24" r="3" fill="#111"/>
      `;
    case "aqi": {
      // Half-gauge meter with dynamic needle based on ratio (0..1)
      const ratio = Math.max(0.05, Math.min(0.95, opts.ratio ?? 0.3));
      const angle = Math.PI + ratio * Math.PI; // 180deg (left) -> 360deg (right)
      const nx = (24 + Math.cos(angle) * 12.5).toFixed(1);
      const ny = (33 + Math.sin(angle) * 12.5).toFixed(1);
      return `
        <path d="M 8 33 A 16 16 0 0 1 18.5 18" fill="none" stroke="#CCCCCC" stroke-width="6" stroke-linecap="butt"/>
        <path d="M 19 17.8 A 16 16 0 0 1 29 17.8" fill="none" stroke="#888888" stroke-width="6" stroke-linecap="butt"/>
        <path d="M 29.5 18 A 16 16 0 0 1 40 33" fill="none" stroke="#222222" stroke-width="6" stroke-linecap="butt"/>
        <path d="M 6 33 A 18 18 0 0 1 42 33" fill="none" stroke="#111" stroke-width="1.6"/>
        <line x1="24" y1="33" x2="${nx}" y2="${ny}" stroke="#111" stroke-width="3" stroke-linecap="round"/>
        <circle cx="24" cy="33" r="3.4" fill="#111"/>
      `;
    }
    default:
      return "";
  }
}
