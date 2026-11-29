/**
 * Report contract — the single source of truth shared by fetch, checks, scoring and the renderer.
 * Owner: Lead engineer. Changes go through the Lead (other agents: ask, don't edit).
 */

export type Category = "discoverability" | "structure" | "actionability" | "trust";
export type Status = "pass" | "partial" | "fail" | "na";
export type Severity = "critical" | "warn" | "info";
export type Grade = "A" | "B" | "C" | "D" | "F";

export type CheckId =
  | "llms-txt"
  | "robots-ai"
  | "sitemap"
  | "landmarks"
  | "json-ld"
  | "meta-og"
  | "no-js-content"
  | "pricing-next-step"
  | "docs-faq"
  | "contact"
  | "https-canonical"
  | "freshness-author";

/** Kind of page discovered from the home page (see KEY_PAGES in constants.ts). */
export type PageRole = "home" | "pricing" | "docs" | "faq" | "contact" | "about";

/* ------------------------------------------------------------------ */
/* Fetch layer (src/fetch.ts)                                          */
/* ------------------------------------------------------------------ */

export interface FetchOptions {
  timeoutMs?: number;
  maxPages?: number;
  userAgent?: string;
  /**
   * Allow localhost / private / link-local targets (incl. after redirects and DNS resolution).
   * Secure default: only `true` allows; `undefined`/`false` block. CLI passes true (local tool);
   * the web server passes its --allow-local flag. See docs/WEB.md § Security.
   */
  allowPrivate?: boolean;
}

/* ------------------------------------------------------------------ */
/* Fetch layer output                                                  */
/* ------------------------------------------------------------------ */

/** One HTTP fetch. `body` is capped (MAX_BODY_BYTES); `error` is set on network/timeout failure (status 0). */
export interface FetchedResource {
  url: string;
  finalUrl: string;
  status: number; // 0 = network error / timeout
  ok: boolean; // 200–299
  headers: Record<string, string>; // lower-cased names
  contentType: string | null;
  body: string;
  bytes: number;
  ms: number;
  redirected: boolean;
  error?: string;
}

export interface PageSnapshot extends FetchedResource {
  role: PageRole;
}

/** Everything fetched for one audit. No parsing here. */
export interface SiteSnapshot {
  inputUrl: string;
  origin: string; // origin of the final home URL
  isLocal: boolean; // localhost / 127.x / ::1 / *.localhost
  pages: PageSnapshot[]; // [0] is always home; max MAX_PAGES
  robots: FetchedResource | null; // null only if not requested
  sitemap: FetchedResource | null;
  llms: FetchedResource | null;
  warnings: string[]; // human-readable, e.g. "pricing page returned 404"
}

/* ------------------------------------------------------------------ */
/* Check layer (src/checks/*)                                          */
/* ------------------------------------------------------------------ */

export interface ParsedPage extends PageSnapshot {
  document: Document; // linkedom document (parsed once by src/parse.ts)
}

export interface AuditContext {
  site: SiteSnapshot;
  pages: ParsedPage[]; // same order as site.pages; pages with non-HTML/failed bodies still present (empty document)
  home: ParsedPage;
  now: Date; // injected for deterministic freshness checks
}

/** What a check returns. Scoring adds weight/earned/severity. */
export interface CheckOutcome {
  status: Status;
  /** Short, factual, one line each, ≤ 5 lines. Quote URLs/values found. e.g. "robots.txt: GPTBot → Disallow: /" */
  evidence: string[];
  /** Concrete, actionable fix in plain English. Empty string when status is pass/na. */
  fix: string;
}

export interface CheckDef {
  id: CheckId;
  run(ctx: AuditContext): CheckOutcome;
}

/* ------------------------------------------------------------------ */
/* Report (report.json) — consumed by src/report/render.ts             */
/* ------------------------------------------------------------------ */

export interface CheckResult {
  id: CheckId;
  category: Category;
  title: string;
  status: Status;
  weight: number; // points this check is worth (0 counted when na)
  earned: number; // weight × (1 | 0.5 | 0)
  evidence: string[];
  fix: string;
  severity: Severity; // derived, see scoring.ts
}

export interface CategoryScore {
  category: Category;
  label: string; // "Discoverability"
  earned: number;
  possible: number; // excludes na checks
  max: number; // nominal points (25/30/30/15)
  percent: number | null; // null when possible = 0
}

export interface PageSummary {
  role: PageRole;
  url: string;
  finalUrl: string;
  status: number;
  ms: number;
  bytes: number;
  title: string | null;
}

export interface ResourceSummary {
  url: string;
  status: number;
  bytes: number;
}

export interface Report {
  url: string; // input URL
  finalUrl: string; // home after redirects
  generatedAt: string; // ISO
  toolVersion: string;
  score: number; // 0–100 integer
  grade: Grade;
  categories: CategoryScore[]; // fixed order: discoverability, structure, actionability, trust
  checks: CheckResult[]; // fixed order, see CHECKS in constants.ts
  pages: PageSummary[];
  meta: {
    durationMs: number;
    userAgent: string;
    isLocal: boolean;
    resources: { robots: ResourceSummary | null; sitemap: ResourceSummary | null; llms: ResourceSummary | null };
    warnings: string[];
    scoring: string; // human-readable rule summary
  };
}
