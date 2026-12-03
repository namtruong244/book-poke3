import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getWeather } from "./weather-source.mjs";
import { buildDashboardSvg, renderSvgToPng } from "./render.mjs";
import { uploadToR2 } from "./r2.mjs";
import { loadConfig } from "./lambda.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, "..");

const shouldUpload = process.argv.includes("--upload");
const hasR2Creds = Boolean(
  process.env.R2_ACCOUNT_ID &&
  process.env.R2_ACCESS_KEY_ID &&
  process.env.R2_SECRET_ACCESS_KEY
);
const useR2 = shouldUpload && hasR2Creds;
const cfg = await loadConfig();

const t0 = Date.now();
console.log(`Fetching weather for ${cfg.location.place} (${cfg.location.lat}, ${cfg.location.lon})...`);
const { data, source } = await getWeather(cfg, { useR2 });

const t1 = Date.now();
const svg = buildDashboardSvg(data, cfg);
const png = await renderSvgToPng(svg);
const t2 = Date.now();

const svgPath = join(outDir, "preview.svg");
const pngPath = join(outDir, "preview.png");
writeFileSync(svgPath, svg, "utf8");
writeFileSync(pngPath, png);

console.log(
  `Rendered preview.png (${(png.length / 1024).toFixed(1)} KB) — fetch: ${t1 - t0}ms, render: ${t2 - t1}ms, source: ${source}${data.provider ? ` (${data.provider})` : ""}`
);

if (shouldUpload) {
  const res = await uploadToR2(png);
  console.log(`Uploaded to R2 bucket=${res.bucket} key=${res.key} (${res.bytes} bytes)`);
}
