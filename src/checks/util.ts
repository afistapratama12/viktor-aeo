/** Shared helpers for checks. Pure; no network. Owner: Full-stack engineer. */
import { isHtml } from "../parse.js";
import type { AuditContext, CheckOutcome, FetchedResource, PageRole, ParsedPage } from "../types.js";

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG"]);
const textCache = new WeakMap<object, string>();

function collect(node: Node, out: string[]): void {
  for (const child of Array.from(node.childNodes ?? [])) {
    if (child.nodeType === 3) out.push((child as Text).data ?? child.textContent ?? "");
    else if (child.nodeType === 1) {
      if (SKIP_TAGS.has(((child as Element).tagName ?? "").toUpperCase())) continue;
      collect(child, out);
    }
  }
}

/** body text without script/style/noscript/template/svg, whitespace collapsed. Never mutates the document. */
export function visibleText(doc: Document): string {
  // linkedom: `doc.body` throws when there is no documentElement (e.g. a non-HTML body); fragments have no <body>.
  const body = doc.querySelector("body") ?? doc.documentElement;
  if (!body) return "";
  const cached = textCache.get(body);
  if (cached !== undefined) return cached;
  const parts: string[] = [];
  collect(body, parts);
  const text = parts.join(" ").replace(/\s+/g, " ").trim();
  textCache.set(body, text);
  return text;
}

/** Fetched OK and HTML — pages that can be judged on their markup. */
export function htmlPages(ctx: AuditContext): ParsedPage[] {
  return ctx.pages.filter((p) => p.ok && isHtml(p));
}

export function pageByRole(ctx: AuditContext, role: PageRole): ParsedPage | undefined {
  return ctx.pages.find((p) => p.role === role);
}

export const isOkHtml = (p: ParsedPage | undefined): p is ParsedPage & { ok: true } => !!p && p.ok && isHtml(p);

/** Short label for evidence lines: path of the final URL, or the role. */
export function label(p: ParsedPage): string {
  try {
    const u = new URL(p.finalUrl || p.url);
    return `${p.role} (${u.pathname}${u.search})`;
  } catch {
    return p.role;
  }
}

export function pathOf(url: string, base?: string): string | null {
  try {
    return new URL(url, base).pathname;
  } catch {
    return null;
  }
}

export function sameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url, origin).origin === origin;
  } catch {
    return false;
  }
}

export function attr(el: Element | null | undefined, name: string): string {
  return (el?.getAttribute(name) ?? "").trim();
}

export function metaContent(doc: Document, selector: string): string {
  return attr(doc.querySelector(selector), "content");
}

/** content of the first <meta> whose `key` attribute (name/property) equals `value`, case-insensitive. */
export function meta(doc: Document, key: "name" | "property", value: string): string {
  const v = value.toLowerCase();
  for (const m of Array.from(doc.querySelectorAll("meta"))) {
    if (attr(m, key).toLowerCase() === v) {
      const c = attr(m, "content");
      if (c) return c;
    }
  }
  return "";
}

/** <a> elements whose href starts with one of the schemes (case-insensitive). */
export function linksWithScheme(doc: Document, ...schemes: string[]): Element[] {
  return Array.from(doc.querySelectorAll("a[href]")).filter((a) => {
    const h = attr(a, "href").toLowerCase();
    return schemes.some((s) => h.startsWith(s));
  });
}

/** "HTTP 404", "timeout …" — what came back for a resource. */
export function describe(r: FetchedResource | null | undefined): string {
  if (!r) return "not requested";
  if (r.status === 0) return `unreachable (${r.error ?? "network error"})`;
  return `HTTP ${r.status}`;
}

export function looksLikeHtml(r: FetchedResource): boolean {
  return /text\/html|application\/xhtml/i.test(r.contentType ?? "") || r.body.trimStart().startsWith("<");
}

export const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

/* ------------------------------------------------------------------ */
/* JSON-LD                                                              */
/* ------------------------------------------------------------------ */

export interface LdBlock {
  page: ParsedPage;
  raw: string;
  ok: boolean;
  data: unknown;
  hasSchemaContext: boolean;
  /** @type values of top-level entities and @graph items. */
  types: string[];
}

function typesOf(node: unknown, out: string[]): void {
  if (Array.isArray(node)) {
    for (const n of node) typesOf(n, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  const t = o["@type"];
  if (typeof t === "string") out.push(t);
  else if (Array.isArray(t)) for (const x of t) if (typeof x === "string") out.push(x);
  if (o["@graph"]) typesOf(o["@graph"], out);
}

function contextOf(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(contextOf);
  if (!node || typeof node !== "object") return false;
  const ctx = (node as Record<string, unknown>)["@context"];
  return ctx !== undefined && /schema\.org/i.test(JSON.stringify(ctx));
}

const ldCache = new WeakMap<object, LdBlock[]>();

export function ldBlocks(page: ParsedPage): LdBlock[] {
  const cached = ldCache.get(page.document);
  if (cached) return cached;
  const blocks: LdBlock[] = [];
  for (const s of Array.from(page.document.querySelectorAll("script"))) {
    if (attr(s, "type").toLowerCase().split(";")[0]!.trim() !== "application/ld+json") continue;
    const raw = (s.textContent ?? "").trim();
    let data: unknown;
    let ok = false;
    try {
      data = JSON.parse(raw);
      ok = data !== null && typeof data === "object";
    } catch {
      ok = false;
    }
    const types: string[] = [];
    if (ok) typesOf(data, types);
    blocks.push({ page, raw, ok, data, hasSchemaContext: ok && contextOf(data), types });
  }
  ldCache.set(page.document, blocks);
  return blocks;
}

export function allLdBlocks(ctx: AuditContext): LdBlock[] {
  return htmlPages(ctx).flatMap(ldBlocks);
}

/** Depth-first walk over every object in parsed JSON. */
export function walkJson(node: unknown, visit: (o: Record<string, unknown>) => void, depth = 0): void {
  if (depth > 32 || !node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) walkJson(n, visit, depth + 1);
    return;
  }
  const o = node as Record<string, unknown>;
  visit(o);
  for (const v of Object.values(o)) walkJson(v, visit, depth + 1);
}

/* ------------------------------------------------------------------ */
/* Outcome builders                                                     */
/* ------------------------------------------------------------------ */

const clip = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function outcome(status: CheckOutcome["status"], evidence: string[], fix = ""): CheckOutcome {
  const ev = evidence.filter(Boolean).map((e) => clip(e));
  return { status, evidence: (ev.length ? ev : ["No details."]).slice(0, 5), fix: status === "pass" || status === "na" ? "" : fix };
}
