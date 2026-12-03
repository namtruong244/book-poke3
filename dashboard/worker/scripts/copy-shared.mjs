import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const workerDir = join(__dirname, "..");
const rendererDir = join(workerDir, "..", "renderer");
const libDest = join(workerDir, "public", "lib");
const fontsDest = join(workerDir, "public", "fonts");

mkdirSync(libDest, { recursive: true });
mkdirSync(fontsDest, { recursive: true });

for (const file of ["config.mjs", "svg.mjs", "icons.mjs", "weather.mjs", "sample-data.mjs"]) {
  copyFileSync(join(rendererDir, "src", file), join(libDest, file));
}

for (const font of ["Inter-Regular.ttf", "Inter-SemiBold.ttf", "Inter-Bold.ttf"]) {
  copyFileSync(join(rendererDir, "fonts", font), join(fontsDest, font));
}

console.log("Copied shared renderer modules and Inter fonts into public/");
