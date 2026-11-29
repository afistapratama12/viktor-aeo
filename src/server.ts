#!/usr/bin/env node
/**
 * Local web server: JSON API + static web/. Owner: Full-stack engineer. Spec: docs/WEB.md.
 *   npm run dev          # http://127.0.0.1:4100  (private targets blocked)
 *   npm run dev:local    # same, but localhost/private targets allowed (for fixtures)
 * Env: HOST, PORT, VIKTOR_AEO_ALLOW_LOCAL=1.
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { audit } from "./audit.js";
import { TOOL_NAME, TOOL_SLUG, TOOL_VERSION } from "./constants.js";
import { AuditError } from "./fetch.js";
import { renderHtml } from "./report/render.js";
import type { FetchOptions, Report } from "./types.js";
import { assertAuditableUrl, UrlRejectedError, type Resolver } from "./url-guard.js";

export interface ServerOptions {
  port?: number; // 0 = random; default 4100
  host?: string; // default 127.0.0.1
  allowLocal?: boolean; // allow localhost/private audit targets
  /** Max audits running at once; more → 429. Default 2. */
  maxInFlight?: number;
  /** Whole-audit deadline; longer → 504. Default 30 000 ms. */
  auditTimeoutMs?: number;
  /** Max request body. Default 2048 bytes. */
  maxBodyBytes?: number;
  /** Test seams. */
  auditFn?: (url: string, opts: FetchOptions) => Promise<Report>;
  resolve?: Resolver;
  webDir?: string;
}

export const DEFAULTS = { port: 4100, host: "127.0.0.1", maxInFlight: 2, auditTimeoutMs: 30_000, maxBodyBytes: 2048 } as const;

const DEFAULT_WEB_DIR = path.resolve(import.meta.dirname, "..", "web");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};
export const CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";

const BASE_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
};

type ErrorCode = "invalid_url" | "blocked_url" | "too_large" | "unsupported_media_type" | "busy" | "unreachable" | "timeout" | "internal" | "not_found" | "method_not_allowed";
class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function send(res: http.ServerResponse, status: number, type: string, body: string | Buffer, extra: Record<string, string> = {}) {
  if (res.headersSent) return;
  const headers: Record<string, string> = { ...BASE_HEADERS, "content-type": type, ...extra };
  if (type.startsWith("text/html")) headers["content-security-policy"] = CSP;
  res.writeHead(status, headers).end(body);
}
const json = (res: http.ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) =>
  send(res, status, "application/json; charset=utf-8", JSON.stringify(body), extra);
const sendError = (res: http.ServerResponse, e: HttpError, extra: Record<string, string> = {}) =>
  json(res, e.status, { error: e.code, message: e.message, ...e.extra }, extra);

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
function errorPage(e: HttpError): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${TOOL_NAME}: audit failed</title><link rel="stylesheet" href="/styles.css"></head><body><main class="card"><h1>Audit failed</h1><p>${escapeHtml(e.message)}</p>${
    e.status === 429 || e.status === 502 || e.status === 504 ? "<p>Wait a moment, then try again.</p>" : ""
  }<p><a href="/">Back to ${TOOL_NAME}</a></p></main></body></html>`;
}

/** Reads the JSON body with a hard byte limit. */
async function readJsonBody(req: http.IncomingMessage, limit: number): Promise<unknown> {
  const type = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/json" && !/^application\/[\w.+-]+\+json$/.test(type))
    throw new HttpError(415, "unsupported_media_type", "Send the request as JSON (content-type: application/json).");
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, "too_large", `Request body is too large (max ${limit} bytes).`);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).byteLength;
    if (size > limit) throw new HttpError(413, "too_large", `Request body is too large (max ${limit} bytes).`);
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_url", 'Body must be valid JSON: { "url": "https://example.com" }');
  }
}

export function startServer(opts: ServerOptions = {}): Promise<{ origin: string; close: () => Promise<void> }> {
  const cfg = {
    port: opts.port ?? DEFAULTS.port,
    host: opts.host ?? DEFAULTS.host,
    maxInFlight: opts.maxInFlight ?? DEFAULTS.maxInFlight,
    auditTimeoutMs: opts.auditTimeoutMs ?? DEFAULTS.auditTimeoutMs,
    maxBodyBytes: opts.maxBodyBytes ?? DEFAULTS.maxBodyBytes,
  };
  const allowLocal = !!opts.allowLocal;
  const runAudit = opts.auditFn ?? ((url: string, o: FetchOptions) => audit(url, o));
  const webDir = path.resolve(opts.webDir ?? DEFAULT_WEB_DIR);
  let webRoot: string;
  try {
    webRoot = fs.realpathSync(webDir);
  } catch {
    webRoot = webDir;
  }
  let inFlight = 0;

  /** Validates, runs one audit under the concurrency limit and deadline. Throws HttpError. */
  async function auditUrl(target: unknown): Promise<Report> {
    if (typeof target !== "string" || !target.trim()) throw new HttpError(400, "invalid_url", 'Body must be JSON: { "url": "https://example.com" }');
    if (inFlight >= cfg.maxInFlight) throw new HttpError(429, "busy", `The server is already running ${cfg.maxInFlight} audits. Try again in a few seconds.`);
    inFlight++;
    let timer: NodeJS.Timeout | undefined;
    const work = (async () => {
      const u = await assertAuditableUrl(target, { allowPrivate: allowLocal, resolve: opts.resolve });
      return runAudit(u.href, { allowPrivate: allowLocal });
    })();
    // The slot is held until the audit really ends (not just until we answer 504), so ≤ maxInFlight audits ever run.
    work.finally(() => inFlight--).catch(() => undefined);
    try {
      return await Promise.race([
        work,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new HttpError(504, "timeout", `The audit took longer than ${Math.round(cfg.auditTimeoutMs / 1000)} s and was stopped. Try again later.`)), cfg.auditTimeoutMs);
        }),
      ]);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e instanceof UrlRejectedError) throw new HttpError(400, e.code, e.message);
      if (e instanceof AuditError) throw new HttpError(502, "unreachable", e.message, { status: e.status ?? 0 });
      console.error(`[${TOOL_SLUG}] internal error:`, e);
      throw new HttpError(500, "internal", "Unexpected error while auditing.");
    } finally {
      clearTimeout(timer);
    }
  }

  function serveStatic(res: http.ServerResponse, pathname: string): boolean {
    let rel: string;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return false;
    }
    if (rel.includes("\0")) return false;
    if (rel === "/" || rel === "") rel = "/index.html";
    const file = path.resolve(webRoot, "." + path.posix.normalize("/" + rel.replace(/\\/g, "/")));
    if (!file.startsWith(webRoot + path.sep)) return false;
    let real: string;
    try {
      real = fs.realpathSync(file);
      if (!real.startsWith(webRoot + path.sep) || !fs.statSync(real).isFile()) return false;
    } catch {
      return false;
    }
    send(res, 200, TYPES[path.extname(real).toLowerCase()] ?? "application/octet-stream", fs.readFileSync(real));
    return true;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const { pathname } = url;

      if (pathname === "/api/audit") {
        if (req.method !== "POST") return sendError(res, new HttpError(405, "method_not_allowed", "Use POST /api/audit."), { allow: "POST" });
        let body: unknown;
        try {
          body = await readJsonBody(req, cfg.maxBodyBytes);
        } catch (e) {
          if (e instanceof HttpError && (e.status === 413 || e.status === 415)) {
            // Don't read the rest; close after replying.
            sendError(res, e, { connection: "close" });
            req.resume();
            return;
          }
          throw e;
        }
        const target = body && typeof body === "object" && !Array.isArray(body) ? (body as { url?: unknown }).url : undefined;
        const report = await auditUrl(target);
        return json(res, 200, { report, html: renderHtml(report) });
      }

      if (req.method !== "GET" && req.method !== "HEAD") return sendError(res, new HttpError(404, "not_found", "Not found."));

      if (pathname === "/api/health") return json(res, 200, { ok: true, name: TOOL_NAME, version: TOOL_VERSION });

      if (pathname === "/report") {
        try {
          const report = await auditUrl(url.searchParams.get("url") ?? "");
          return send(res, 200, "text/html; charset=utf-8", renderHtml(report));
        } catch (e) {
          const he = e instanceof HttpError ? e : new HttpError(500, "internal", "Unexpected error while auditing.");
          return send(res, he.status, "text/html; charset=utf-8", errorPage(he));
        }
      }

      if (!pathname.startsWith("/api/") && serveStatic(res, pathname)) return;
      return sendError(res, new HttpError(404, "not_found", "Not found."));
    } catch (e) {
      if (e instanceof HttpError) return sendError(res, e);
      console.error(`[${TOOL_SLUG}] internal error:`, e);
      return sendError(res, new HttpError(500, "internal", "Unexpected error."));
    }
  });
  server.requestTimeout = 60_000;
  server.headersTimeout = 15_000;

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(cfg.port, cfg.host, () => {
      const { port } = server.address() as AddressInfo;
      const host = cfg.host.includes(":") ? `[${cfg.host}]` : cfg.host;
      resolve({
        origin: `http://${host}:${port}`,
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
