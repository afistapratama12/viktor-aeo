#!/usr/bin/env node
/**
 * Local web server: static web/ + the shared API handler (src/handler.ts). Owner: Full-stack engineer. Spec: docs/WEB.md.
 *   npm run dev          # http://127.0.0.1:4100  (private targets blocked)
 *   npm run dev:local    # same, but localhost/private targets allowed (for fixtures)
 * Env: HOST, PORT, VIKTOR_AEO_ALLOW_LOCAL=1 (local server only; never read on Vercel).
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { TOOL_NAME } from "./constants.js";
import { createHandler, HANDLER_DEFAULTS, headersFor, type HandlerOptions } from "./handler.js";

export { CSP } from "./handler.js";

export interface ServerOptions extends Omit<HandlerOptions, "now"> {
  port?: number; // 0 = random; default 4100
  host?: string; // default 127.0.0.1
  webDir?: string;
}

/** Local server defaults. The per-IP rate limit is off by default here (single-user tool on 127.0.0.1). */
export const DEFAULTS = { port: 4100, host: "127.0.0.1", ...HANDLER_DEFAULTS } as const;

const DEFAULT_WEB_DIR = path.resolve(import.meta.dirname, "..", "web");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

/** Resolves a URL path to a file inside webRoot, or null (path-traversal and symlink safe). */
export function staticFile(webRoot: string, pathname: string): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (rel.includes("\0")) return null;
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = path.resolve(webRoot, "." + path.posix.normalize("/" + rel.replace(/\\/g, "/")));
  if (!file.startsWith(webRoot + path.sep)) return null;
  try {
    const real = fs.realpathSync(file);
    if (!real.startsWith(webRoot + path.sep) || !fs.statSync(real).isFile()) return null;
    return real;
  } catch {
    return null;
  }
}

/** Node IncomingMessage → Web Request. The body stream never destroys the socket on cancel (it drains instead). */
function toRequest(req: http.IncomingMessage): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) headers.append(k, one);
  }
  const method = (req.method ?? "GET").toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const body = hasBody
    ? (() => {
        let done = false;
        return new ReadableStream<Uint8Array>({
          start(c) {
            req.on("data", (chunk: Buffer) => !done && c.enqueue(new Uint8Array(chunk)));
            req.on("end", () => !done && ((done = true), c.close()));
            req.on("error", (e) => !done && ((done = true), c.error(e)));
          },
          cancel() {
            done = true;
            req.resume();
          },
        });
      })()
    : null;
  return new Request(new URL(req.url ?? "/", "http://localhost"), { method, headers, body, duplex: "half" } as RequestInit & { duplex: "half" });
}

async function writeResponse(res: http.ServerResponse, response: Response, method: string) {
  const headers: Record<string, string> = {};
  response.headers.forEach((v, k) => (headers[k] = v));
  const body = method === "HEAD" ? undefined : Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, headers).end(body);
}

export function startServer(opts: ServerOptions = {}): Promise<{ origin: string; close: () => Promise<void> }> {
  const port = opts.port ?? DEFAULTS.port;
  const host = opts.host ?? DEFAULTS.host;
  const handle = createHandler(opts);
  const webDir = path.resolve(opts.webDir ?? DEFAULT_WEB_DIR);
  let webRoot: string;
  try {
    webRoot = fs.realpathSync(webDir);
  } catch {
    webRoot = webDir;
  }

  const server = http.createServer(async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    try {
      const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
      if ((method === "GET" || method === "HEAD") && !pathname.startsWith("/api/") && pathname !== "/report") {
        const file = staticFile(webRoot, pathname);
        if (file) {
          res.writeHead(200, headersFor(TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream")).end(method === "HEAD" ? undefined : fs.readFileSync(file));
          return;
        }
      }
      const response = await handle(toRequest(req), { clientIp: req.socket.remoteAddress ?? undefined });
      await writeResponse(res, response, method);
    } catch (e) {
      console.error(`[server] internal error:`, e);
      if (!res.headersSent)
        res.writeHead(500, headersFor("application/json; charset=utf-8")).end(JSON.stringify({ error: "internal", message: "Unexpected error." }));
    } finally {
      req.resume(); // drain anything the handler didn't read (413/415)
    }
  });
  server.requestTimeout = 60_000;
  server.headersTimeout = 15_000;

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const { port: p } = server.address() as AddressInfo;
      const h = host.includes(":") ? `[${host}]` : host;
      resolve({
        origin: `http://${h}:${p}`,
        close: () =>
          new Promise((r) => {
            server.close(() => r());
            server.closeAllConnections();
          }),
      });
    });
  });
}

if (process.argv[1] && /server\.(ts|js)$/.test(process.argv[1])) {
  const allowLocal = process.argv.includes("--allow-local") || process.env.VIKTOR_AEO_ALLOW_LOCAL === "1";
  const { origin } = await startServer({ port: Number(process.env.PORT ?? DEFAULTS.port), host: process.env.HOST || DEFAULTS.host, allowLocal });
  console.log(`${TOOL_NAME} web: ${origin}${allowLocal ? "  (⚠ --allow-local: localhost/private targets allowed)" : ""}`);
}
