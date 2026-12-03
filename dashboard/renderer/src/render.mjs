import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { initWasm, Resvg } from "@resvg/resvg-wasm";

export { buildDashboardSvg } from "./svg.mjs";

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
