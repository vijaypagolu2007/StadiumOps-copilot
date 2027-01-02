import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import solid from "vite-plugin-solid";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(rootDir, "./api");
const SAFE_HANDLER_NAME = /^[a-z0-9-]+$/i;
const nodeRequire = createRequire(import.meta.url);

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'; connect-src 'self' wss://*.stadiumops.fifa2026.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

const PREVIEW_SECURITY_HEADERS = {
  ...SECURITY_HEADERS,
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self' wss://*.stadiumops.fifa2026.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;",
};

type NodeApiHandler = (
  req: IncomingMessage,
  res: ServerResponse,
) => Promise<void> | void;

function loadLocalApiHandlers(): Map<string, NodeApiHandler> {
  const handlers = new Map<string, NodeApiHandler>();
  const entries = fs.readdirSync(apiDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".js") || entry.name.startsWith("_")) {
      continue;
    }
    const endpoint = entry.name.slice(0, -3);
    if (!SAFE_HANDLER_NAME.test(endpoint)) continue;
    const filePath = path.resolve(apiDir, entry.name);
    if (!filePath.startsWith(apiDir + path.sep)) continue;
    // Use Node's createRequire so Vite's --configLoader runner never rewrites handler loads.
    const mod = nodeRequire(filePath) as { default?: NodeApiHandler };
    if (typeof mod.default === "function") {
      handlers.set(endpoint, mod.default);
    }
  }
  return handlers;
}

function createApiMiddleware(handlers: Map<string, NodeApiHandler>) {
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ): Promise<void> => {
    const rawUrl = req.url ?? "/";
    if (!rawUrl.startsWith("/api/")) {
      next();
      return;
    }

    let pathname: string;
    try {
      pathname = new URL(rawUrl, "http://127.0.0.1").pathname;
    } catch {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "invalid_request_url" }));
      return;
    }

    const endpoint = pathname.slice("/api/".length).replace(/\.js$/, "");
    const handler =
      SAFE_HANDLER_NAME.test(endpoint) && !endpoint.startsWith("_")
        ? handlers.get(endpoint)
        : undefined;
    if (!handler) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "not_found" }));
      return;
    }

    try {
      await handler(req, res);
    } catch (error) {
      console.error("[stadiumops-local-api]", endpoint, error);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "internal_api_error" }));
      } else {
        res.end();
      }
    }
  };
}

function localApiPlugin(): Plugin {
  const middleware = createApiMiddleware(loadLocalApiHandlers());
  return {
    name: "stadiumops-local-api",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "./src"),
    },
  },
  plugins: [solid(), localApiPlugin()],
  build: {
    target: "es2022",
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          "ops-core": ["zod", "zustand", "idb"],
          "solid-runtime": ["solid-js"],
        },
      },
    },
  },
  worker: {
    format: "es",
  },
  server: {
    headers: SECURITY_HEADERS,
  },
  preview: {
    headers: PREVIEW_SECURITY_HEADERS,
  },
});
