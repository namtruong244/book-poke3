import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchWeatherData } from "./weather.mjs";
import { buildDashboardSvg, renderSvgToPng } from "./render.mjs";
import { uploadToR2 } from "./r2.mjs";
import { readEnvOptions } from "./lambda.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, "..");

const shouldUpload = process.argv.includes("--upload");
const opts = readEnvOptions();

const t0 = Date.now();
console.log(`Fetching Open-Meteo for ${opts.place} (${opts.lat}, ${opts.lon})...`);
const data = await fetchWeatherData(opts);

const t1 = Date.now();
const svg = buildDashboardSvg(data, opts);
const png = await renderSvgToPng(svg);
const t2 = Date.now();

const svgPath = join(outDir, "preview.svg");
const pngPath = join(outDir, "preview.png");
writeFileSync(svgPath, svg, "utf8");
writeFileSync(pngPath, png);

console.log(
  `Rendered preview.png (${(png.length / 1024).toFixed(1)} KB) — fetch: ${t1 - t0}ms, render: ${t2 - t1}ms`
);

if (shouldUpload) {
  const res = await uploadToR2(png);
  console.log(`Uploaded to R2 bucket=${res.bucket} key=${res.key} (${res.bytes} bytes)`);
}
