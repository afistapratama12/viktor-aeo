/**
 * Fetch layer. Owner: Full-stack engineer. Spec: docs/CHECKS.md § Fetch.
 *
 * home → (key pages, robots.txt → sitemap, llms.txt) with ≤ 3 requests in flight,
 * ≤ 8 logical requests per audit, no retries, per-request timeout and body cap.
 * Unless `allowPrivate: true`, every request and every redirect hop is checked against
 * private/local addresses (docs/WEB.md § Security; secure default).
 */
import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { Readable } from "node:stream";
import zlib from "node:zlib";
import { KEY_PAGES, MAX_BODY_BYTES, MAX_PAGES, REQUEST_TIMEOUT_MS, USER_AGENT } from "./constants.js";
import { isHtml, parseDocument } from "./parse.js";
import type { FetchedResource, FetchOptions, PageRole, PageSnapshot, SiteSnapshot } from "./types.js";
import { isArchivePath, pathMatches, textMatches } from "./checks/key-pages.js";
import { guardedLookup, isBlockedHostname, isPrivateAddress, systemResolver, type Resolver } from "./url-guard.js";

export type { FetchOptions } from "./types.js";
export { isPrivateAddress } from "./url-guard.js";

export const MAX_REDIRECTS = 5;
export const MAX_CONCURRENCY = 3;
/** home + (MAX_PAGES − 1) key pages + robots + sitemap + llms. */
export const MAX_REQUESTS = MAX_PAGES + 3;

/** Thrown when the site cannot be audited at all (home unreachable, 403/429/5xx). Message is shown to the user as-is. */
export class AuditError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    /** "blocked": the home page (or one of its redirects) points to a local/private address. */
    public readonly code?: "blocked",
    /** Raw underlying error, for logs only — never shown to users or sent in a response. */
    cause?: unknown,
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "AuditError";
  }
}

export function isLocalHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h.endsWith(".localhost") || h === "::1" || h === "0.0.0.0" || /^127\./.test(h);
}

/** Test seams for the SSRF guard (no real DNS in tests). Not part of the public contract. */
export interface FetchInternals {
  resolve?: Resolver;
  isBlockedAddress?: (ip: string) => boolean;
}

/* ------------------------------------------------------------------ */
/* One GET (node:http/https, so the private-address check runs at      */
/* connect time on the address actually used: no DNS-rebinding gap)    */
/* ------------------------------------------------------------------ */

interface GetResult {
  res: FetchedResource;
  truncated: boolean;
}

/** Kind of network failure, derived from the raw Node error. Raw codes never reach user-facing text. */
export type NetFailure = "dns" | "refused" | "timeout" | "certificate" | "tls" | "redirects" | "protocol" | "credentials" | "blocked" | "other";

const DNS_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "EAI_NONAME", "EAI_FAIL", "EAI_NODATA", "EAI_ADDRFAMILY", "ENODATA", "ESERVFAIL", "EREFUSED", "ENONAME", "EBADNAME", "ENOTIMP"]);
const REFUSED_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ECONNABORTED", "EPIPE", "EHOSTDOWN"]);
const TIMEOUT_CODES = new Set(["ETIMEDOUT", "ESOCKETTIMEDOUT", "ERR_HTTP_REQUEST_TIMEOUT", "UND_ERR_CONNECT_TIMEOUT"]);
const CERT_CODE = /^(?:CERT_|DEPTH_ZERO_SELF_SIGNED_CERT$|SELF_SIGNED_CERT_IN_CHAIN$|UNABLE_TO_(?:VERIFY|GET)_|ERR_TLS_CERT_|HOSTNAME_MISMATCH$|INVALID_CA$|INVALID_PURPOSE$)/;

/** Pure: maps a thrown error (or its cause chain) to a NetFailure. */
export function classifyNetworkError(e: unknown, depth = 0): NetFailure {
  if (!(e instanceof Error) || depth > 4) return "other";
  if (e.name === "TimeoutError" || e.name === "AbortError") return "timeout";
  const err = e as NodeJS.ErrnoException & { cause?: unknown };
  const code = String(err.code ?? "");
  if (code === "EBLOCKED") return "blocked";
  if (DNS_CODES.has(code) || err.syscall === "getaddrinfo" || err.syscall?.startsWith("query")) return "dns";
  if (REFUSED_CODES.has(code)) return "refused";
  if (TIMEOUT_CODES.has(code)) return "timeout";
  if (CERT_CODE.test(code) || /certificate/i.test(err.message)) return "certificate";
  if (/^ERR_(?:SSL|TLS)_/.test(code) || (code === "EPROTO" && /ssl|tls/i.test(err.message))) return "tls";
  if (err.cause !== undefined) {
    const inner = classifyNetworkError(err.cause, depth + 1);
    if (inner !== "other") return inner;
  }
  return "other";
}

const seconds = (ms: number) => {
  const n = +(ms / 1000).toFixed(2);
  return `${n} second${n === 1 ? "" : "s"}`;
};

/** Short plain phrase stored in FetchedResource.error (shown in warnings/evidence). No raw codes. */
function failurePhrase(kind: NetFailure, timeoutMs: number): string {
  switch (kind) {
    case "dns":
      return "the domain name could not be found";
    case "refused":
      return "the server refused or dropped the connection";
    case "timeout":
      return `no response within ${seconds(timeoutMs)}`;
    case "certificate":
      return "invalid HTTPS certificate";
    case "tls":
      return "the secure HTTPS connection failed";
    default:
      return "could not connect";
  }
}

/** Full sentence for an AuditError when the home page can't be fetched (docs/CHECKS.md § Fetch 2). */
export function homeFailureMessage(kind: NetFailure, host: string, timeoutMs: number): string {
  switch (kind) {
    case "dns":
      return `We couldn't find the site ${host}. Check the spelling of the address.`;
    case "refused":
      return `${host} refused the connection. The site may be down.`;
    case "timeout":
      return `${host} didn't respond within ${seconds(timeoutMs)}.`;
    case "certificate":
      return `${host} has an invalid HTTPS certificate, so it can't be audited safely.`;
    case "tls":
      return `${host} couldn't set up a secure HTTPS connection, so it can't be audited safely.`;
    case "redirects":
      return `${host} redirected too many times (more than ${MAX_REDIRECTS}), so it can't be audited.`;
    default:
      return `We couldn't reach ${host}. Check the address and try again.`;
  }
}

/** Failure details kept beside a status-0 resource (raw cause for logs/debugging only). */
const failures = new WeakMap<FetchedResource, { kind: NetFailure; cause?: unknown; timeoutMs: number }>();
export const failureOf = (r: FetchedResource) => failures.get(r);

async function readCapped(stream: Readable, cap: number): Promise<{ text: string; bytes: number; truncated: boolean }> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let truncated = false;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    const room = cap - bytes;
    if (buf.byteLength > room) {
      chunks.push(buf.subarray(0, room));
      bytes += room;
      truncated = true;
      break;
    }
    chunks.push(buf);
    bytes += buf.byteLength;
  }
  if (truncated) stream.destroy();
  return { text: new TextDecoder("utf-8").decode(Buffer.concat(chunks)), bytes, truncated };
}

function decoded(res: http.IncomingMessage): Readable {
  const enc = String(res.headers["content-encoding"] ?? "").trim().toLowerCase();
  const z = enc === "gzip" || enc === "x-gzip" ? zlib.createGunzip() : enc === "deflate" ? zlib.createInflate() : enc === "br" ? zlib.createBrotliDecompress() : null;
  if (!z) return res;
  res.on("error", (e) => z.destroy(e));
  return res.pipe(z);
}

function request(u: URL, opts: FetchOptions, signal: AbortSignal, lookup: net.LookupFunction | undefined): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(
      u,
      {
        method: "GET",
        agent: false, // fresh connection per request: each one goes through the guarded lookup
        signal,
        lookup,
        headers: {
          "user-agent": opts.userAgent ?? USER_AGENT,
          accept: "text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.8",
          "accept-encoding": "gzip, deflate, br",
        },
      },
      resolve,
    );
    req.on("error", reject);
    req.end();
  });
}

async function get(url: string, opts: FetchOptions, internals: FetchInternals = {}): Promise<GetResult> {
  const t0 = Date.now();
  const timeoutMs = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const signal = AbortSignal.timeout(timeoutMs);
  const guard = opts.allowPrivate !== true; // secure default: only an explicit `true` reaches local/private targets
  const isBlocked = internals.isBlockedAddress ?? isPrivateAddress;
  const lookup = guard ? guardedLookup(internals.resolve ?? systemResolver, isBlocked) : undefined;
  const fail = (finalUrl: string, error: string, redirected: boolean, kind: NetFailure = "other", cause?: unknown): GetResult => {
    const res: FetchedResource = { url, finalUrl, status: 0, ok: false, headers: {}, contentType: null, body: "", bytes: 0, ms: Date.now() - t0, redirected, error };
    failures.set(res, { kind, cause, timeoutMs });
    return { res, truncated: false };
  };
  let current = url;
  let hops = 0;
  try {
    for (;;) {
      const u = new URL(current);
      if (u.protocol !== "http:" && u.protocol !== "https:") return fail(current, `redirected to an unsupported address (${u.protocol})`, hops > 0, "protocol");
      if (u.username || u.password) return fail(current, "URLs with credentials are not fetched", hops > 0, "credentials");
      if (guard) {
        const host = u.hostname.replace(/^\[|\]$/g, "");
        const literalBlocked = net.isIP(host) ? isBlocked(host) : isBlockedHostname(host);
        if (literalBlocked) return fail(current, `blocked: ${host} is a local or private address`, hops > 0, "blocked");
      }
      const res = await request(u, opts, signal, lookup);
      const location = res.headers.location;
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && location) {
        res.resume();
        if (hops >= MAX_REDIRECTS) return fail(current, `too many redirects (more than ${MAX_REDIRECTS})`, true, "redirects");
        current = new URL(location, current).href;
        hops++;
        continue;
      }
      const { text, bytes, truncated } = await readCapped(decoded(res), MAX_BODY_BYTES);
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : v;
      return {
        res: { url, finalUrl: current, status, ok: status >= 200 && status < 300, headers, contentType: headers["content-type"] ?? null, body: text, bytes, ms: Date.now() - t0, redirected: hops > 0 },
        truncated,
      };
    }
  } catch (e) {
    const kind = classifyNetworkError(e);
    // A guard refusal keeps its own message ("blocked: … resolves to private address …"): no raw codes in it.
    const phrase = kind === "blocked" && e instanceof Error ? e.message : failurePhrase(kind, timeoutMs);
    return fail(current, phrase, hops > 0, kind, e);
  }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

/** Runs at most `n` tasks at once. */
function limiter(n: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => queue.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}

const stripHash = (u: URL): string => {
  const c = new URL(u.href);
  c.hash = "";
  return c.href;
};

/**
 * Picks key pages from the home page's links (docs/CHECKS.md § Fetch 4).
 * Returns at most `limit` pages in KEY_PAGES order.
 */
export function discoverKeyPages(homeHtml: string, homeUrl: string, limit = MAX_PAGES - 1): { role: Exclude<PageRole, "home">; url: string }[] {
  if (limit <= 0) return [];
  const doc = parseDocument(homeHtml);
  const base = new URL(homeUrl);
  const homeKey = stripHash(base);
  const links: { url: URL; text: string }[] = [];
  for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
    const href = (a.getAttribute("href") ?? "").trim();
    if (!href || href.startsWith("#")) continue;
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      continue;
    }
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.origin !== base.origin) continue;
    if (isArchivePath(u.pathname)) continue; // tag/category/author/date archives are never key pages
    const text = (a.textContent ?? "").replace(/\s+/g, " ").trim() || (a.getAttribute("aria-label") ?? "").trim();
    links.push({ url: u, text });
  }
  const chosen: { role: Exclude<PageRole, "home">; url: string }[] = [];
  const taken = new Set<string>([homeKey]);
  for (const kp of KEY_PAGES) {
    if (chosen.length >= limit) break;
    // Prefer a path match over a (menu-like, whole-label) text match; document order within each.
    const free = links.filter((l) => !taken.has(stripHash(l.url)));
    const hit = free.find((l) => pathMatches(kp.role, l.url.pathname)) ?? free.find((l) => textMatches(kp.role, l.text));
    if (!hit) continue;
    const key = stripHash(hit.url);
    taken.add(key);
    chosen.push({ role: kp.role, url: key });
  }
  return chosen;
}

/** First same-origin `Sitemap:` URL in robots.txt, or null. */
export function sitemapFromRobots(robotsBody: string, origin: string): string | null {
  for (const line of robotsBody.split(/\r?\n/)) {
    const m = /^\s*sitemap\s*:\s*(\S+)/i.exec(line);
    if (!m) continue;
    try {
      const u = new URL(m[1]!, origin);
      if (u.origin === origin) return u.href;
    } catch {
      /* ignore bad line */
    }
  }
  return null;
}

function homeError(url: string, r: FetchedResource): AuditError {
  const s = r.status;
  const text = http.STATUS_CODES[s] ?? "";
  if (s === 0) {
    const f = failureOf(r);
    // Private-address refusals keep their wording and the blocked_url mapping.
    if (f?.kind === "blocked" || r.error?.startsWith("blocked:")) return new AuditError(`Could not reach ${url}: ${r.error}`, 0, "blocked");
    let host = url;
    try {
      host = new URL(r.finalUrl || url).host;
    } catch {
      /* keep url */
    }
    return new AuditError(homeFailureMessage(f?.kind ?? "other", host, f?.timeoutMs ?? REQUEST_TIMEOUT_MS), 0, undefined, f?.cause);
  }
  if (s === 403) return new AuditError(`${url} returned 403 Forbidden — the site blocks automated requests. Nothing to audit.`, s);
  if (s === 429) return new AuditError(`${url} returned 429 Too Many Requests — rate limited. Try again later (Retry-After: ${r.headers["retry-after"] ?? "not given"}).`, s);
  if (s >= 500) return new AuditError(`${url} returned ${s} ${text} — the server failed to respond. Try again later.`.replace("  ", " "), s);
  if (s === 404) return new AuditError(`${url} returned 404 Not Found — check the URL.`, s);
  if (s < 200 || s > 299) return new AuditError(`${url} returned ${s} ${text} — expected 200 with an HTML page.`.replace("  ", " "), s);
  return new AuditError(`${url} returned ${s} but it is not an HTML page (content-type: ${r.contentType ?? "none"}). Nothing to audit.`, s);
}

/* ------------------------------------------------------------------ */
/* fetchSite                                                            */
/* ------------------------------------------------------------------ */

export async function fetchSite(inputUrl: string, opts: FetchOptions = {}, internals: FetchInternals = {}): Promise<SiteSnapshot> {
  let start: URL;
  try {
    start = new URL(inputUrl);
  } catch {
    throw new AuditError(`${inputUrl} is not a valid web address. Check it and try again.`, 0);
  }
  const warnings: string[] = [];
  let requests = 0;
  const run = limiter(MAX_CONCURRENCY);
  const request = (url: string) =>
    run(async () => {
      if (++requests > MAX_REQUESTS) throw new Error(`request budget exceeded (${MAX_REQUESTS})`);
      const { res, truncated } = await get(url, opts, internals);
      if (truncated) warnings.push(`${url}: body truncated at ${MAX_BODY_BYTES} bytes`);
      return res;
    });

  const home = await request(start.href);
  if (!home.ok || !isHtml(home)) throw homeError(inputUrl, home);
  const finalHome = new URL(home.finalUrl);
  const origin = finalHome.origin;
  if (origin !== start.origin) warnings.push(`home redirected to another origin: ${origin}`);

  const maxPages = Math.max(1, Math.min(opts.maxPages ?? MAX_PAGES, MAX_PAGES));
  const targets = discoverKeyPages(home.body, home.finalUrl, maxPages - 1);

  const pagesP = Promise.all(
    targets.map(async ({ role, url }): Promise<PageSnapshot> => {
      const r = await request(url);
      if (r.status === 0) warnings.push(`${role} page ${url} failed: ${r.error}`);
      else if (!r.ok) warnings.push(`${role} page ${url} returned ${r.status}`);
      else if (!isHtml(r)) warnings.push(`${role} page ${url} is not HTML (${r.contentType ?? "no content-type"})`);
      return { ...r, role };
    }),
  );
  const robotsAndSitemapP = (async () => {
    const robots = await request(`${origin}/robots.txt`);
    const fromRobots = robots.ok ? sitemapFromRobots(robots.body, origin) : null;
    const sitemap = await request(fromRobots ?? `${origin}/sitemap.xml`);
    return { robots, sitemap };
  })();
  const llmsP = request(`${origin}/llms.txt`);

  const [keyPages, { robots, sitemap }, llms] = await Promise.all([pagesP, robotsAndSitemapP, llmsP]);

  return {
    inputUrl,
    origin,
    isLocal: isLocalHost(finalHome.hostname),
    pages: [{ ...home, role: "home" }, ...keyPages],
    robots,
    sitemap,
    llms,
    warnings,
  };
}
