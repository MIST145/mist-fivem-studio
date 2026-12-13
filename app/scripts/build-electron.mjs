// Bundles the main process and the preload script with esbuild: two small files
// Electron loads directly, with no node_modules beside them.
import { build } from "esbuild";
import { rmSync } from "node:fs";

rmSync("dist-electron", { recursive: true, force: true });

const shared = {
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  sourcemap: false,
  logLevel: "info",
  external: ["electron"],
};

await build({ ...shared, entryPoints: ["electron/main.ts"], outfile: "dist-electron/main.js" });
await build({ ...shared, entryPoints: ["electron/preload.ts"], outfile: "dist-electron/preload.js" });
