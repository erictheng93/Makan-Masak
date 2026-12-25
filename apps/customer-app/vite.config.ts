import { defineConfig } from "vite";
import type { PluginOption } from "vite";
import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath, URL } from "node:url";
import { visualizer } from "rollup-plugin-visualizer";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { themeBoot } from "../../packages/shared/utils/theme-boot";

// Scripts pulled in by importScripts() are fetched through the HTTP cache
// (updateViaCache defaults to "imports"), and makanmasak.com's zone serves
// them with max-age=14400. A content-versioned URL makes a new worker fetch
// the copy from its own deploy instead of running a stale one for 4h (#403).
const versionedPublicScript = (name: string) =>
  `/${name}?v=${createHash("sha256")
    .update(
      readFileSync(fileURLToPath(new URL(`./public/${name}`, import.meta.url))),
    )
    .digest("hex")
    .slice(0, 12)}`;

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    themeBoot(),
    // Bundle analyzer for production builds
    ...(process.env.ANALYZE === "true"
      ? [
          visualizer({
            filename: "./dist/stats.html",
            open: true,
            gzipSize: true,
            brotliSize: true,
          }) as PluginOption,
        ]
      : []),
    VitePWA({
      registerType: "autoUpdate",
      // The app registers the worker itself so it can reload as soon as an
      // updated worker takes control of this client.
      injectRegister: false,
      workbox: {
        importScripts: [
          versionedPublicScript("sw-push.js"),
          versionedPublicScript("sw-cache-cleanup.js"),
        ],
        skipWaiting: true,
        clientsClaim: true,
        // Offline shell only: index.html, favicons, the entry and the shared
        // chunks index.html modulepreloads. Install/share/notification images
        // and the importScripts() files are not needed from the cache.
        // Route chunks and lazy libraries (maplibre, zxing, pmtiles...) are
        // cached on first use by the /assets/ rule below. A new eager
        // chunk must be added here, otherwise it is only runtime-cached.
        globPatterns: [
          "{index.html,favicon.ico,favicon.svg}",
          "assets/{index,theme-boot,rolldown-runtime,helpers,src,api,i18n,vendor,vue-core,vue-router,vue-i18n,intlify,pinia,tanstack-query,heroicons,zod,axios}-*.{js,css}",
        ],
        runtimeCaching: [
          // Hashed, immutable build output. Only 200s are stored: the Pages
          // Function answers a missing asset with 404 (no-store), and a
          // failed chunk load must stay retryable.
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.startsWith("/assets/"),
            handler: "CacheFirst",
            options: {
              cacheName: "assets-cache",
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 150,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
              },
            },
          },
          // The API has a server-side public cache. Do not duplicate it in
          // Cache Storage: menu and restaurant reads may carry credentials,
          // while orders and tracking must always stay live.
          {
            urlPattern: /^https:\/\/images\.makanmasak\.com\//,
            handler: "CacheFirst",
            options: {
              cacheName: "image-cache",
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 7, // 7 days
              },
            },
          },
        ],
      },
      includeManifestIcons: false,
      manifest: {
        name: "MakanMasak - 點餐系統",
        short_name: "MakanMasak",
        description: "便捷的餐廳點餐系統，掃描 QR Code 即可開始點餐",
        theme_color: "#F2F2F7",
        background_color: "#F2F2F7",
        display: "standalone",
        scope: "/",
        start_url: "/",
        icons: [
          {
            src: "/pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ],
        categories: ["food", "business", "utilities"],
        shortcuts: [
          {
            name: "掃描 QR Code",
            short_name: "掃描",
            description: "掃描桌上的 QR Code 開始點餐",
            url: "/scan",
            icons: [{ src: "/pwa-192x192.png", sizes: "192x192" }],
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@makanmasak/shared": fileURLToPath(
        new URL("../../packages/shared", import.meta.url),
      ),
      "@makanmasak/shared-types": fileURLToPath(
        new URL("../../packages/shared-types/src", import.meta.url),
      ),
      // @makanmasak/i18n publishes its exports from dist/, which nothing builds
      // before `vite dev` or a bare `vitest run`. Resolving it from source is
      // what keeps a fresh worktree working without a prior workspace build
      // (#361). The subpath entries come first on purpose: a string alias also
      // matches `<find>/...`, so a leading bare entry would swallow them.
      "@makanmasak/i18n/locale-manager": fileURLToPath(
        new URL(
          "../../packages/shared/src/i18n/src/locale-manager.ts",
          import.meta.url,
        ),
      ),
      "@makanmasak/i18n/static-messages": fileURLToPath(
        new URL(
          "../../packages/shared/src/i18n/src/static-messages.ts",
          import.meta.url,
        ),
      ),
      "@makanmasak/i18n/types": fileURLToPath(
        new URL("../../packages/shared/src/i18n/src/types.ts", import.meta.url),
      ),
      "@makanmasak/i18n": fileURLToPath(
        new URL("../../packages/shared/src/i18n/src", import.meta.url),
      ),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(
      process.env.APP_VERSION || `dev-${new Date().toISOString().slice(0, 10)}`,
    ),
    __VUE_PROD_DEVTOOLS__: false,
    // Vue I18n v9 otherwise compiles string messages with new Function, which
    // is blocked by the production CSP because unsafe-eval is intentionally off.
    __INTLIFY_JIT_COMPILATION__: true,
    __INTLIFY_DROP_MESSAGE_COMPILER__: false,
  },
  build: {
    // Browser floor from docs/requirements.md 5.5. "esnext" lets the bundler emit
    // static class blocks and `@media (width >= 768px)`, which Safari before
    // 16.4 cannot parse.
    target: ["chrome90", "edge90", "firefox88", "safari14"],
    outDir: "dist",
    sourcemap: process.env.NODE_ENV !== "production", // SECURITY FIX: Disable sourcemaps in production
    rolldownOptions: {
      treeshake: {
        // console.error/console.warn survive production builds on purpose.
        // Dropping every console call is what let #60 present as a blank page
        // with a clean console for four days: router.onError's only diagnostic
        // was minified away.
        manualPureFunctions:
          process.env.NODE_ENV === "production"
            ? ["console.log", "console.info", "console.debug"]
            : [],
      },
      output: {
        comments: { legal: false },
        codeSplitting: {
          groups: [
            // Higher priority, or the first group that imports one of these
            // absorbs it and every page then loads that library eagerly.
            {
              name: "helpers",
              test: /@oxc-project[\\/+]runtime|vite[\\/]preload-helper/,
              priority: 1,
            },
            {
              name: "vue-core",
              test: /node_modules[\\/](@?vue)[\\/]/,
              priority: 1,
            },
            {
              name: (id) => {
                if (id.includes("node_modules/vue-router/")) {
                  return "vue-router";
                }
                if (id.includes("node_modules/pinia/")) {
                  return "pinia";
                }

                // UI libraries - split into separate chunks
                if (id.includes("node_modules/@headlessui/vue")) {
                  return "headlessui";
                }
                if (id.includes("node_modules/@heroicons/vue")) {
                  return "heroicons";
                }

                // Utils - keep commonly used together
                if (
                  id.includes("node_modules/qrcode") ||
                  id.includes("node_modules/@chenfengyuan/vue-qrcode")
                ) {
                  return "qrcode";
                }
                if (id.includes("node_modules/axios/")) {
                  return "axios";
                }

                // QR code libraries - lazy load these large libraries
                if (id.includes("node_modules/@zxing/library")) {
                  return "zxing-qr";
                }

                // PWA-specific chunks
                if (id.includes("node_modules/workbox-")) {
                  return "workbox";
                }
                if (id.includes("node_modules/idb")) {
                  return "idb";
                }

                // VueUse composables
                if (id.includes("node_modules/@vueuse/core")) {
                  return "vueuse";
                }

                // TanStack Query
                if (id.includes("node_modules/@tanstack/vue-query")) {
                  return "tanstack-query";
                }

                // Other node_modules
                if (id.includes("node_modules/")) {
                  if (id.includes("node_modules/maplibre-gl/")) {
                    return "maplibre";
                  }
                  if (id.includes("node_modules/pmtiles/")) {
                    return "pmtiles";
                  }
                  if (id.includes("node_modules/vue-i18n/")) {
                    return "vue-i18n";
                  }
                  if (id.includes("node_modules/@intlify/")) {
                    return "intlify";
                  }
                  if (id.includes("node_modules/@vueuse/")) {
                    return "vueuse";
                  }
                  if (id.includes("node_modules/zod/")) {
                    return "zod";
                  }
                  return "vendor";
                }
              },
            },
          ],
        },
      },
    },
    cssMinify: true,
    // MapLibre is isolated behind MarketLocationMap's async component. The
    // higher limit keeps the production build warning focused on unexpected
    // initial-bundle regressions instead of the known lazy map vendor chunk.
    chunkSizeWarningLimit: 1100,
    reportCompressedSize: true,
  },
  server: {
    host: "localhost", // SECURITY FIX: Restrict to localhost only in development
    port: 3000,
    proxy: {
      "/api": {
        target: "http://localhost:8787",
        changeOrigin: true,
        secure: false,
      },
      // useFeatureAvailability derives /info from the relative /api/v1 base.
      // Unproxied, it gets the SPA's index.html, fails to parse, and fails
      // open — so dev and the customer-real E2E saw every unlaunched feature
      // as enabled. Exact match: a regex key keeps it off any /info* route.
      "^/info$": {
        target: "http://localhost:8787",
        changeOrigin: true,
        secure: false,
      },
      "/ws": {
        target: process.env.VITE_WS_BASE_URL || "ws://localhost:8787",
        ws: true,
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: "localhost", // SECURITY FIX: Restrict preview to localhost
    port: 3000,
  },
  optimizeDeps: {
    include: [
      "vue",
      "vue-router",
      "pinia",
      "@vueuse/core",
      "axios",
      "@tanstack/vue-query",
    ],
    exclude: ["@zxing/library"],
  },
  dev: {
    sourcemap: { js: true, css: process.env.NODE_ENV !== "production" }, // SECURITY FIX: Disable CSS sourcemaps in production
  },
  // 環境變量配置
  envPrefix: "VITE_",
});
