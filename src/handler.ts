/**
 * Transport-agnostic web API: Web-standard Request → Response. Owner: Full-stack engineer. Spec: docs/WEB.md.
 * Used by src/server.ts (local Node http) and src/vercel.ts (Vercel Functions), so both behave identically.
 *
 *   POST /api/audit           { url } → { report, html }
 *   GET  /api/health          { ok, name, version }
 *   GET  /report?url=…        rendered report HTML (no-JS path), or an HTML error page
 *        (/api/report is accepted too, for platforms that rewrite /report to a function path)
 *
 * State (in-flight count, per-IP rate-limit windows) lives in the handler instance, so on Vercel it is
 * per function instance, not global.
 */
import { audit } from "./audit.js";
import { TOOL_NAME, TOOL_SLUG, TOOL_VERSION } from "./constants.js";
import { AuditError } from "./fetch.js";
import { renderHtml } from "./report/render.js";
import type { FetchOptions, Report } from "./types.js";
import { assertAuditableUrl, UrlRejectedError, type Resolver } from "./url-guard.js";

export interface RateLimit {
  /** Audits allowed per client IP per window. */
  max: number;
  windowMs: number;
}

export interface HandlerOptions {
  /** Allow localhost/private audit targets. Never true on Vercel. */
  allowLocal?: boolean;
  /** Max audits running at once in this instance; more → 429 busy. Default 2. */
  maxInFlight?: number;
  /** Whole-audit deadline; longer → 504. Default 30 000 ms. */
  auditTimeoutMs?: number;
  /** Max request body. Default 2048 bytes. */
  maxBodyBytes?: number;
  /** Per-client-IP fixed window; null/undefined = off. More → 429 rate_limited + Retry-After. */
  rateLimit?: RateLimit | null;
  /** Test seams. */
  auditFn?: (url: string, opts: FetchOptions) => Promise<Report>;
  resolve?: Resolver;
  now?: () => number;
}

export interface RequestInfo {
  /** Client IP as determined by the transport (socket address locally, proxy header on Vercel). */
  clientIp?: string;
}

export type Handle = (request: Request, info?: RequestInfo) => Promise<Response>;

export const HANDLER_DEFAULTS = { maxInFlight: 2, auditTimeoutMs: 30_000, maxBodyBytes: 2048 } as const;
/** Limit used on Vercel (public). */
export const PUBLIC_RATE_LIMIT: RateLimit = { max: 10, windowMs: 60_000 };
/** Bound on tracked IPs per instance, so the limiter's memory can't grow without limit. */
export const MAX_TRACKED_CLIENTS = 10_000;

export const CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
};

/** Security headers for a response of the given content type (CSP only on HTML). */
export function headersFor(type: string, extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = { ...SECURITY_HEADERS, "content-type": type, ...extra };
  if (type.startsWith("text/html")) h["content-security-policy"] = CSP;
  return h;
}

type ErrorCode =
  | "invalid_url"
  | "blocked_url"
  | "too_large"
  | "unsupported_media_type"
  | "busy"
  | "rate_limited"
  | "unreachable"
  | "timeout"
  | "internal"
  | "not_found"
  | "method_not_allowed";

class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly extra: Record<string, unknown> = {},
    public readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

const INTERNAL_MESSAGE = "Unexpected error while auditing.";

const respond = (status: number, type: string, body: string, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: headersFor(type, extra) });
const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  respond(status, "application/json; charset=utf-8", JSON.stringify(body), extra);
const jsonError = (e: HttpError, extra: Record<string, string> = {}) =>
  json(e.status, { error: e.code, message: e.message, ...e.extra }, { ...e.headers, ...extra });

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
function errorPage(e: HttpError): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${TOOL_NAME}: audit failed</title><link rel="stylesheet" href="/styles.css"></head><body><main class="card"><h1>Audit failed</h1><p>${escapeHtml(e.message)}</p>${
    e.status === 429 || e.status === 502 || e.status === 504 ? "<p>Wait a moment, then try again.</p>" : ""
  }<p><a href="/">Back to ${TOOL_NAME}</a></p></main></body></html>`;
}

/** Logs server-side only; responses never carry error details. */
function logInternal(e: unknown) {
  console.error(`[${TOOL_SLUG}] internal error:`, e);
}

/** Reads a JSON body with a hard byte limit (declared and actual). */
async function readJsonBody(request: Request, limit: number): Promise<unknown> {
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/json" && !/^application\/[\w.+-]+\+json$/.test(type))
    throw new HttpError(415, "unsupported_media_type", "Send the request as JSON (content-type: application/json).");
  const tooLarge = () => new HttpError(413, "too_large", `Request body is too large (max ${limit} bytes).`);
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      chunks.push(value);
    }
  }
  try {
    return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, "invalid_url", 'Body must be valid JSON: { "url": "https://example.com" }');
  }
}

/** Fixed-window counter per key, bounded in size. */
function fixedWindow(limit: RateLimit, now: () => number) {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    /** Counts one hit; returns seconds to wait when over the limit, else 0. */
    hit(key: string): number {
      const t = now();
      let w = windows.get(key);
      if (!w || t - w.start >= limit.windowMs) {
        if (!w && windows.size >= MAX_TRACKED_CLIENTS) {
          for (const [k, v] of windows) if (t - v.start >= limit.windowMs) windows.delete(k);
          if (windows.size >= MAX_TRACKED_CLIENTS) windows.delete(windows.keys().next().value!);
        }
        w = { start: t, count: 0 };
        windows.set(key, w);
      }
      if (w.count >= limit.max) return Math.max(1, Math.ceil((w.start + limit.windowMs - t) / 1000));
      w.count++;
      return 0;
    },
    get size() {
      return windows.size;
    },
  };
}

/** Builds one handler instance (its own in-flight count and rate-limit state). */
export function createHandler(opts: HandlerOptions = {}): Handle {
  const cfg = {
    maxInFlight: opts.maxInFlight ?? HANDLER_DEFAULTS.maxInFlight,
    auditTimeoutMs: opts.auditTimeoutMs ?? HANDLER_DEFAULTS.auditTimeoutMs,
    maxBodyBytes: opts.maxBodyBytes ?? HANDLER_DEFAULTS.maxBodyBytes,
  };
  const allowLocal = opts.allowLocal === true;
  const runAudit = opts.auditFn ?? ((url: string, o: FetchOptions) => audit(url, o));
  const limiter = opts.rateLimit ? fixedWindow(opts.rateLimit, opts.now ?? Date.now) : null;
  let inFlight = 0;

  /** Validates, rate-limits and runs one audit under the concurrency limit and deadline. Throws HttpError. */
  async function auditUrl(target: unknown, clientIp: string): Promise<Report> {
    if (typeof target !== "string" || !target.trim()) throw new HttpError(400, "invalid_url", 'Body must be JSON: { "url": "https://example.com" }');
    if (limiter) {
      const wait = limiter.hit(clientIp);
      if (wait > 0)
        throw new HttpError(429, "rate_limited", `Too many audits from your address. Try again in ${wait} s.`, { retryAfter: wait }, { "retry-after": String(wait) });
    }
    if (inFlight >= cfg.maxInFlight)
      throw new HttpError(429, "busy", `The server is already running ${cfg.maxInFlight} audits. Try again in a few seconds.`, {}, { "retry-after": "5" });
    inFlight++;
    let timer: ReturnType<typeof setTimeout> | undefined;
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
          timer = setTimeout(
            () => reject(new HttpError(504, "timeout", `The audit took longer than ${Math.round(cfg.auditTimeoutMs / 1000)} s and was stopped. Try again later.`)),
            cfg.auditTimeoutMs,
          );
        }),
      ]);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e instanceof UrlRejectedError) throw new HttpError(400, e.code, e.message);
      if (e instanceof AuditError) {
        // A public URL that redirects to a private/local address is a blocked target, not an unreachable site.
        if (e.code === "blocked") throw new HttpError(400, "blocked_url", e.message);
        throw new HttpError(502, "unreachable", e.message, { status: e.status ?? 0 });
      }
      logInternal(e);
      throw new HttpError(500, "internal", INTERNAL_MESSAGE);
    } finally {
      clearTimeout(timer);
    }
  }

  return async function handle(request: Request, info: RequestInfo = {}): Promise<Response> {
    const clientIp = info.clientIp || "unknown";
    try {
      const url = new URL(request.url, "http://localhost");
      const pathname = url.pathname.replace(/\/+$/, "") || "/";
      const method = request.method.toUpperCase();

      if (pathname === "/api/audit") {
        if (method !== "POST") return jsonError(new HttpError(405, "method_not_allowed", "Use POST /api/audit."), { allow: "POST" });
        let body: unknown;
        try {
          body = await readJsonBody(request, cfg.maxBodyBytes);
        } catch (e) {
          // Don't read the rest; ask the client to close after the reply.
          if (e instanceof HttpError && (e.status === 413 || e.status === 415)) return jsonError(e, { connection: "close" });
          throw e;
        }
        const target = body && typeof body === "object" && !Array.isArray(body) ? (body as { url?: unknown }).url : undefined;
        const report = await auditUrl(target, clientIp);
        return json(200, { report, html: renderHtml(report) });
      }

      if (method !== "GET" && method !== "HEAD") return jsonError(new HttpError(404, "not_found", "Not found."));

      if (pathname === "/api/health") return json(200, { ok: true, name: TOOL_NAME, version: TOOL_VERSION });

      if (pathname === "/report" || pathname === "/api/report") {
        try {
          const report = await auditUrl(url.searchParams.get("url") ?? "", clientIp);
          return respond(200, "text/html; charset=utf-8", renderHtml(report));
        } catch (e) {
          if (!(e instanceof HttpError)) logInternal(e);
          const he = e instanceof HttpError ? e : new HttpError(500, "internal", INTERNAL_MESSAGE);
          return respond(he.status, "text/html; charset=utf-8", errorPage(he), he.headers);
        }
      }

      return jsonError(new HttpError(404, "not_found", "Not found."));
    } catch (e) {
      if (e instanceof HttpError) return jsonError(e);
      logInternal(e);
      return jsonError(new HttpError(500, "internal", "Unexpected error."));
    }
  };
}
