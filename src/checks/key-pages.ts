/**
 * Key-page matching shared by fetch (discovery), sitemap and llms-txt. Pure. Owner: Full-stack engineer.
 * Rules (docs/CHECKS.md § Fetch 4):
 *  - path match = first path segment only (optionally after one locale segment), via KEY_PAGES[].path
 *  - text match only for menu-like labels (≤ 30 chars, ≤ 4 words) and the pattern must cover the whole label
 *  - archive paths (ARCHIVE_PATTERN: tag/category/author/date archives) are never key pages
 */
import { ARCHIVE_PATTERN, KEY_PAGES } from "../constants.js";
import type { PageRole } from "../types.js";

export type KeyRole = Exclude<PageRole, "home">;
export const MENU_LABEL_MAX_CHARS = 30;
export const MENU_LABEL_MAX_WORDS = 4;

const byRole = new Map(KEY_PAGES.map((k) => [k.role, k]));

/** Year-first dated paths ARCHIVE_PATTERN misses, e.g. /2025/Mar/17/docs/ (named months, or a year segment alone). */
const DATED_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:19|20)\d{2}(?:\/|$)/i;

/** Year-first dated path (/2025/…, /2025/Mar/…, /en/2024/05/…): blog posts and date archives. */
export const isDatedPath = (pathname: string): boolean => DATED_PATH.test(pathname);

/** Tag/category/author/pagination/date archives and dated posts: never key pages. */
export const isArchivePath = (pathname: string): boolean => ARCHIVE_PATTERN.test(pathname) || DATED_PATH.test(pathname);

/** Trimmed, whitespace-collapsed label without decorative edges ("Pricing →"), or null if it isn't menu-like. */
export function menuLabel(text: string | null | undefined): string | null {
  const t = (text ?? "")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .trim();
  if (!t || t.length > MENU_LABEL_MAX_CHARS || t.split(" ").length > MENU_LABEL_MAX_WORDS) return null;
  return t;
}

export function pathMatches(role: KeyRole, pathname: string): boolean {
  return !isArchivePath(pathname) && !!byRole.get(role)?.path.test(pathname);
}

export function textMatches(role: KeyRole, text: string | null | undefined): boolean {
  const label = menuLabel(text);
  return label !== null && !!byRole.get(role)?.text.test(label);
}

/** First role (KEY_PAGES order) whose path pattern matches, or null. */
export function keyRoleOfPath(pathname: string): KeyRole | null {
  if (isArchivePath(pathname)) return null;
  return KEY_PAGES.find((k) => k.path.test(pathname))?.role ?? null;
}

/* ------------------------------------------------------------------ */
/* Registrable domain (no public-suffix dependency; small built-in list) */
/* ------------------------------------------------------------------ */

/** Two-label public suffixes where the registrable domain has 3 labels. Not exhaustive by design. */
export const MULTI_LABEL_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk",
  "com.au", "net.au", "org.au", "edu.au", "gov.au",
  "co.id", "go.id", "ac.id", "or.id", "web.id", "my.id", "sch.id", "net.id", "biz.id",
  "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp",
  "com.br", "net.br", "org.br", "gov.br",
  "com.sg", "edu.sg", "gov.sg",
  "co.in", "net.in", "org.in", "gov.in", "ac.in",
  "co.nz", "org.nz", "co.za", "co.kr", "or.kr",
  "com.cn", "com.hk", "com.tw", "com.my", "com.ph", "com.vn", "co.th", "in.th",
  "com.mx", "com.ar", "com.tr", "com.sa", "com.eg", "com.ng",
]);

/** "docs.stripe.com" → "stripe.com", "www.bmkg.go.id" → "bmkg.go.id". IPs and single-label hosts are returned as-is. */
export function registrableDomain(hostname: string): string {
  const h = hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (!h.includes(".") || /^\d+(\.\d+){3}$/.test(h) || h.includes(":")) return h;
  const labels = h.split(".");
  if (labels.length <= 2) return h;
  const n = MULTI_LABEL_SUFFIXES.has(labels.slice(-2).join(".")) ? 3 : 2;
  return labels.slice(-n).join(".");
}

/** Same registrable domain (any subdomain or the apex, any scheme). */
export function sameSite(a: string, b: string): boolean {
  try {
    return registrableDomain(new URL(a).hostname) === registrableDomain(new URL(b).hostname);
  } catch {
    return false;
  }
}
