import fs from "fs";
import path from "path";

import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import svgrPlugin from "vite-plugin-svgr";
import { ViteEjsPlugin } from "vite-plugin-ejs";
import { VitePWA } from "vite-plugin-pwa";
import checker from "vite-plugin-checker";
import { createHtmlPlugin } from "vite-plugin-html";
import Sitemap from "vite-plugin-sitemap";

import { hoverOnlyWithMouse } from "../scripts/hoverOnlyWithMouse";
import { woff2BrowserPlugin } from "../scripts/woff2/woff2-vite-plugins";

import type { Plugin } from "vite";

/** Of what's in `public`, the Mac app only needs the pictures on its screens. */
const desktopPublicFiles = (): Plugin => ({
  name: "desktop-public-files",
  apply: "build",
  generateBundle() {
    const publicDir = path.resolve(__dirname, "../public");
    const files = [
      ...fs
        .readdirSync(publicDir)
        .filter((file) => /^(logo|mascot)/.test(file)),
      ...fs.readdirSync(`${publicDir}/licenses`).map((it) => `licenses/${it}`),
    ];
    for (const fileName of files) {
      this.emitFile({
        type: "asset",
        fileName,
        source: fs.readFileSync(path.join(publicDir, fileName)),
      });
    }
  },
});

export default defineConfig(({ mode }) => {
  // To load .env variables
  const envVars = loadEnv(mode, `../`);
  // the native Mac app, see desktop/
  const isDesktop = envVars.VITE_APP_DESKTOP === "true";
  // https://vitejs.dev/config/
  return {
    server: {
      port: Number(envVars.VITE_APP_PORT || 3000),
      // open the browser
      open: !isDesktop,
    },
    define: {
      // always there, so that neither build has anything of the other
      "import.meta.env.VITE_APP_DESKTOP": JSON.stringify(String(isDesktop)),
    },
    // We need to specify the envDir since now there are no
    //more located in parallel with the vite.config.ts file but in parent dir
    envDir: "../",
    envPrefix: ["VITE_", "NEXT_PUBLIC_"],
    css: { postcss: { plugins: [hoverOnlyWithMouse()] } },
    resolve: {
      alias: [
        {
          find: /^@excalidraw\/common$/,
          replacement: path.resolve(
            __dirname,
            "../packages/common/src/index.ts",
          ),
        },
        {
          find: /^@excalidraw\/common\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/common/src/$1"),
        },
        {
          find: /^@excalidraw\/element$/,
          replacement: path.resolve(
            __dirname,
            "../packages/element/src/index.ts",
          ),
        },
        {
          find: /^@excalidraw\/element\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/element/src/$1"),
        },
        {
          find: /^@excalidraw\/excalidraw$/,
          replacement: path.resolve(
            __dirname,
            "../packages/excalidraw/index.tsx",
          ),
        },
        {
          find: /^@excalidraw\/excalidraw\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/excalidraw/$1"),
        },
        {
          find: /^@excalidraw\/math$/,
          replacement: path.resolve(__dirname, "../packages/math/src/index.ts"),
        },
        {
          find: /^@excalidraw\/math\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/math/src/$1"),
        },
        {
          find: /^@excalidraw\/utils$/,
          replacement: path.resolve(
            __dirname,
            "../packages/utils/src/index.ts",
          ),
        },
        {
          find: /^@excalidraw\/utils\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/utils/src/$1"),
        },
      ],
    },
    build: {
      outDir: isDesktop ? "../desktop/dist" : "build",
      ...(isDesktop && {
        emptyOutDir: true,
        copyPublicDir: false,
        reportCompressedSize: false,
        // what macOS 13 comes with
        target: "safari16",
        cssTarget: "safari16",
        modulePreload: { polyfill: false },
      }),
      rollupOptions: {
        output: {
          // Libraries that only a few features need are named so that the
          // service worker doesn't download them in advance (see `workbox`)
          chunkFileNames({ moduleIds }) {
            const isOccasional =
              // Firebase is a third of everything, and only needed online
              moduleIds.some((id) =>
                /mermaid|cytoscape|katex|@firebase/.test(id),
              ) ||
              (moduleIds.length > 0 &&
                moduleIds.every(
                  (id) =>
                    id.includes("node_modules") &&
                    !/pica|image-blob-reduce|multimath|browser-fs-access/.test(
                      id,
                    ),
                ));
            return isOccasional
              ? "assets/[name].chunk-[hash].js"
              : "assets/[name]-[hash].js";
          },
          assetFileNames(chunkInfo) {
            if (chunkInfo?.name?.endsWith(".woff2")) {
              const family = chunkInfo.name.split("-")[0];
              return `fonts/${family}/[name][extname]`;
            }

            return "assets/[name]-[hash][extname]";
          },
          // Creating separate chunk for locales except for en and percentages.json so they
          // can be cached at runtime and not merged with
          // app precache. en.json and percentages.json are needed for first load
          // or fallback hence not clubbing with locales so first load followed by offline mode works fine. This is how CRA used to work too.
          manualChunks(id) {
            if (
              id.includes("packages/excalidraw/locales") &&
              id.match(/en.json|percentages.json/) === null
            ) {
              const index = id.indexOf("locales/");
              // Taking the substring after "locales/"
              return `locales/${id.substring(index + 8)}`;
            }
          },
        },
      },
      sourcemap: !isDesktop,
      // don't auto-inline small assets (i.e. fonts hosted on CDN)
      assetsInlineLimit: 0,
    },
    plugins: [
      isDesktop
        ? desktopPublicFiles()
        : [
            Sitemap({
              hostname: "https://dyldraw.com",
              outDir: "build",
              changefreq: "monthly",
              // its static in public folder
              generateRobotsTxt: false,
            }),
            woff2BrowserPlugin(),
          ],
      react(),
      checker({
        typescript: true,
        eslint:
          envVars.VITE_APP_ENABLE_ESLINT === "false"
            ? undefined
            : { lintCommand: 'eslint "./**/*.{js,ts,tsx}"' },
        overlay: {
          initialIsOpen: envVars.VITE_APP_COLLAPSE_OVERLAY === "false",
          badgeStyle: "margin-bottom: 4rem; margin-left: 1rem",
        },
      }),
      svgrPlugin(),
      ViteEjsPlugin(),
      VitePWA({
        disable: isDesktop,
        registerType: "autoUpdate",
        // the pictures on the screens that also show up without a connection
        includeAssets: ["logo.webp", "mascot*.webp"],
        devOptions: {
          /* set this flag to true to enable in Development mode */
          enabled: envVars.VITE_APP_ENABLE_PWA === "true",
        },

        workbox: {
          globPatterns: [
            "**/*.{js,css,html}",
            // the font of the interface, also without a connection
            "fonts/CabinetGrotesk/*.woff2",
          ],
          // don't precache other fonts, locales and separate chunks
          globIgnores: [
            "fonts.css",
            "**/locales/**",
            "service-worker.js",
            // the system has its own copies of these
            "android-chrome-*.png",
            "apple-touch-icon.png",
            "**/*.chunk-*.js",
          ],
          runtimeCaching: [
            {
              urlPattern: new RegExp(".+.woff2"),
              handler: "CacheFirst",
              options: {
                cacheName: "fonts",
                expiration: {
                  maxEntries: 1000,
                  maxAgeSeconds: 60 * 60 * 24 * 90, // 90 days
                },
                cacheableResponse: {
                  // 0 to cache "opaque" responses from cross-origin requests (i.e. CDN)
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: new RegExp("fonts.css"),
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: "fonts",
                expiration: {
                  maxEntries: 50,
                },
              },
            },
            {
              urlPattern: new RegExp("locales/[^/]+.js"),
              handler: "CacheFirst",
              options: {
                cacheName: "locales",
                expiration: {
                  maxEntries: 50,
                  maxAgeSeconds: 60 * 60 * 24 * 30, // <== 30 days
                },
              },
            },
            {
              urlPattern: new RegExp(".chunk-.+.js"),
              handler: "CacheFirst",
              options: {
                cacheName: "chunk",
                expiration: {
                  maxEntries: 150,
                  maxAgeSeconds: 60 * 60 * 24 * 90, // <== 90 days
                },
              },
            },
          ],
          maximumFileSizeToCacheInBytes: 2.3 * 1024 ** 2, // 2.3MB
        },
        manifest: {
          short_name: "Dyldraw",
          name: "Dyldraw",
          description:
            "A whiteboard that shows every stroke on your other devices while you draw it. Flowcharts, sticky notes and sketches, alone or live with others. No account needed.",
          icons: [
            {
              src: "android-chrome-192x192.png",
              sizes: "192x192",
              type: "image/png",
            },
            {
              src: "apple-touch-icon.png",
              type: "image/png",
              sizes: "180x180",
            },
            {
              src: "favicon-32x32.png",
              sizes: "32x32",
              type: "image/png",
            },
            {
              src: "favicon-16x16.png",
              sizes: "16x16",
              type: "image/png",
            },
          ],
          start_url: "/",
          id: "dyldraw",
          shortcuts: [{ name: "New board", url: "/?new" }],
          display: "standalone",
          theme_color: "#ffffff",
          background_color: "#ffffff",
          file_handlers: [
            {
              action: "/",
              accept: {
                "application/vnd.excalidraw+json": [".excalidraw"],
              },
            },
          ],
          share_target: {
            action: "/web-share-target",
            method: "POST",
            enctype: "multipart/form-data",
            params: {
              files: [
                {
                  name: "file",
                  accept: [
                    "application/vnd.excalidraw+json",
                    "application/json",
                    ".excalidraw",
                  ],
                },
              ],
            },
          },
          screenshots: [
            {
              src: "/screenshots/virtual-whiteboard.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/wireframe.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/illustration.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/shapes.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/collaboration.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/export.png",
              type: "image/png",
              sizes: "462x945",
            },
          ],
        },
      }),
      createHtmlPlugin({
        minify: true,
      }),
    ],
    publicDir: "../public",
  };
});
