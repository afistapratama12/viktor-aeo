/** Builds an AuditContext from inline strings for check unit tests. */
import { parsePage } from "../../src/parse.js";
import type { AuditContext, FetchedResource, PageRole, PageSnapshot } from "../../src/types.js";

export const ORIGIN = "https://example.com";
export const NOW = new Date("2026-11-29T00:00:00Z");

export function res(path: string, body: string, init: Partial<FetchedResource> = {}): FetchedResource {
  const status = init.status ?? 200;
  const url = path.startsWith("http") ? path : ORIGIN + path;
  return {
    url,
    finalUrl: url,
    status,
    ok: status >= 200 && status < 300,
    headers: {},
    contentType: path.endsWith(".txt") ? "text/plain" : path.endsWith(".xml") ? "application/xml" : "text/html; charset=utf-8",
    body,
    bytes: Buffer.byteLength(body),
    ms: 1,
    redirected: false,
    ...init,
  };
}

export interface PageInput {
  role: PageRole;
  path: string;
  html: string;
  status?: number;
  headers?: Record<string, string>;
}

export function ctx(opts: {
  pages: PageInput[];
  robots?: FetchedResource | null;
  sitemap?: FetchedResource | null;
  llms?: FetchedResource | null;
  origin?: string;
  isLocal?: boolean;
  now?: Date;
}): AuditContext {
  const origin = opts.origin ?? ORIGIN;
  const snaps: PageSnapshot[] = opts.pages.map((p) => ({
    ...res(p.path.startsWith("http") ? p.path : origin + p.path, p.html, { status: p.status ?? 200, headers: p.headers ?? {}, contentType: "text/html; charset=utf-8" }),
    role: p.role,
  }));
  const pages = snaps.map(parsePage);
  const notFound = (path: string) => res(origin + path, "<!doctype html><title>Not found</title><h1>404</h1>", { status: 404, contentType: "text/html" });
  return {
    site: {
      inputUrl: origin + "/",
      origin,
      isLocal: opts.isLocal ?? false,
      pages: snaps,
      robots: opts.robots === undefined ? notFound("/robots.txt") : opts.robots,
      sitemap: opts.sitemap === undefined ? notFound("/sitemap.xml") : opts.sitemap,
      llms: opts.llms === undefined ? notFound("/llms.txt") : opts.llms,
      warnings: [],
    },
    pages,
    home: pages[0]!,
    now: opts.now ?? NOW,
  };
}

/** Minimal well-formed page; pass head/body fragments. */
export function html(body: string, head = ""): string {
  return `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
}

export const LONG = "Acme builds invoicing software for small agencies. ".repeat(10);
export const GOOD_BODY = `<header><nav><a href="/pricing">Pricing</a></nav></header><main><h1>Acme</h1><p>${LONG}</p></main>`;
