import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

const rawPort = process.env.PORT;
const port = rawPort ? Number(rawPort) : 5173;

if (rawPort && (Number.isNaN(port) || port <= 0)) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? "/";

const isReplit = process.env.REPL_ID !== undefined;

function apkMimePlugin() {
  return {
    name: "apk-mime",
    configureServer(server: any) {
      server.middlewares.use((req: any, res: any, next: any) => {
        if (req.url && /\.apk(\?|$)/i.test(req.url)) {
          res.setHeader("Content-Type", "application/vnd.android.package-archive");
        }
        next();
      });
    },
    configurePreviewServer(server: any) {
      server.middlewares.use((req: any, res: any, next: any) => {
        if (req.url && /\.apk(\?|$)/i.test(req.url)) {
          res.setHeader("Content-Type", "application/vnd.android.package-archive");
        }
        next();
      });
    },
  };
}

const apiPort = process.env.API_PORT ?? "3001";

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    apkMimePlugin(),
    ...(isReplit
      ? [
          await import("@replit/vite-plugin-runtime-error-modal").then((m) =>
            m.default(),
          ),
          ...(process.env.NODE_ENV !== "production"
            ? [
                await import("@replit/vite-plugin-cartographer").then((m) =>
                  m.cartographer({
                    root: path.resolve(import.meta.dirname, ".."),
                  }),
                ),
                await import("@replit/vite-plugin-dev-banner").then((m) =>
                  m.devBanner(),
                ),
              ]
            : []),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Stable vendor chunks so browsers can cache them across deployments
          if (id.includes("/node_modules/react/") || id.includes("/node_modules/react-dom/") || id.includes("/node_modules/scheduler/")) return "vendor-react";
          if (id.includes("/node_modules/@tanstack/")) return "vendor-query";
          if (id.includes("/node_modules/framer-motion/")) return "vendor-motion";
          if (id.includes("/node_modules/date-fns/")) return "vendor-date";
          if (id.includes("/node_modules/lucide-react/")) return "vendor-icons";
          // PDF + OCR libs are lazy-loaded (only used on Generate page)
          if (id.includes("/node_modules/pdfjs-dist/") || id.includes("/node_modules/tesseract.js/")) return "vendor-pdf-ocr";
        },
      },
    },
  },
  server: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: isReplit
      ? undefined
      : {
          "/api": {
            target: `http://localhost:${apiPort}`,
            changeOrigin: true,
          },
        },
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
    watch: {
      ignored: [
        "**/android/**",
        "**/dist/**",
        "**/node_modules/**",
      ],
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
