import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The renderer is a normal web page; Electron loads it from dist/ in production
// and from the dev server while developing. Everything that touches the disk or
// the asset engine goes through the preload bridge, never through the page.
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    target: "chrome130",
  },
  server: {
    port: 5273,
    strictPort: true,
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
