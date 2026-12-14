/// <reference types="vitest/config" />
import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // The SPA calls /api on its own origin; in dev Vite proxies it to the backend, so the
  // refresh + CSRF cookies are first-party (DECISIONS F-003).
  const apiTarget = env.DEV_API_PROXY_TARGET || "http://localhost:8000";
  const realtimeTarget = env.DEV_WS_PROXY_TARGET || "ws://localhost:8001";
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        "/api": { target: apiTarget, changeOrigin: false, ws: true },
        "/health": { target: apiTarget },
        "/ws": { target: realtimeTarget, ws: true },
      },
    },
    build: {
      target: "es2022",
      // The viewer route is lazy-loaded, so PDF.js lands in its own chunk.
      sourcemap: true,
      // react-dom + react-router dominate the shell (~180 KB gzip); see DECISIONS F-008.
      chunkSizeWarningLimit: 700,
    },
    test: {
      globals: true,
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}"],
      css: false,
      coverage: {
        provider: "v8",
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/types/**", "src/main.tsx", "src/**/*.test.{ts,tsx}", "src/test/**"],
        // Coordinate math and the data paths the viewer depends on must stay tested.
        thresholds: {
          "src/lib/pdfCoords.ts": { lines: 100, functions: 100 },
          "src/features/viewer/{layout,search,rangeSource}.ts": { lines: 90 },
          "src/lib/{api,lru,problem}.ts": { lines: 85 },
          "src/features/annotations/{geometry,history,mentions}.ts": { lines: 95, functions: 90 },
          "src/lib/realtime.ts": { lines: 90, functions: 85 },
          "src/features/realtime/presence.ts": { lines: 95 },
        },
      },
    },
  };
});
