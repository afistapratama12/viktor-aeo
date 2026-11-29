/** Orchestration: fetch → parse → checks → score → Report. Owner: Lead engineer. */
import { CHECKS, TOOL_VERSION, USER_AGENT } from "./constants.js";
import { fetchSite } from "./fetch.js";
import { checks as checkDefs } from "./checks/index.js";
import { parsePage } from "./parse.js";
import { SCORING_RULES, scoreChecks, toCheckResult } from "./scoring.js";
import type { AuditContext, CheckResult, FetchedResource, FetchOptions, Report, ResourceSummary, SiteSnapshot } from "./types.js";

export interface AuditOptions extends FetchOptions {
  now?: Date;
}

const summary = (r: FetchedResource | null): ResourceSummary | null => (r ? { url: r.finalUrl || r.url, status: r.status, bytes: r.bytes } : null);

export function buildContext(site: SiteSnapshot, now = new Date()): AuditContext {
  const pages = site.pages.map(parsePage);
  const home = pages[0];
  if (!home) throw new Error("SiteSnapshot has no home page");
  return { site, pages, home, now };
}

export function runChecks(ctx: AuditContext): CheckResult[] {
  return CHECKS.map(({ id }) => {
    const def = checkDefs.find((c) => c.id === id);
    if (!def) return toCheckResult(id, { status: "na", evidence: ["Check not implemented yet."], fix: "" });
    try {
      return toCheckResult(id, def.run(ctx));
    } catch (e) {
      return toCheckResult(id, { status: "na", evidence: [`Check crashed: ${e instanceof Error ? e.message : String(e)}`], fix: "" });
    }
  });
}

export function buildReport(site: SiteSnapshot, opts: { now?: Date; startedAt?: number; userAgent?: string } = {}): Report {
  const now = opts.now ?? new Date();
  const ctx = buildContext(site, now);
  const checks = runChecks(ctx);
  const { score, grade, categories } = scoreChecks(checks);
  return {
    url: site.inputUrl,
    finalUrl: ctx.home.finalUrl,
    generatedAt: now.toISOString(),
    toolVersion: TOOL_VERSION,
    score,
    grade,
    categories,
    checks,
    pages: ctx.pages.map((p) => ({
      role: p.role,
      url: p.url,
      finalUrl: p.finalUrl,
      status: p.status,
      ms: p.ms,
      bytes: p.bytes,
      title: p.document.querySelector("title")?.textContent?.trim() || null,
    })),
    meta: {
      durationMs: opts.startedAt ? Date.now() - opts.startedAt : 0,
      userAgent: opts.userAgent ?? USER_AGENT, // the UA actually sent
      isLocal: site.isLocal,
      resources: { robots: summary(site.robots), sitemap: summary(site.sitemap), llms: summary(site.llms) },
      warnings: site.warnings,
      scoring: SCORING_RULES,
    },
  };
}

export async function audit(url: string, opts: AuditOptions = {}): Promise<Report> {
  const startedAt = Date.now();
  const site = await fetchSite(url, opts);
  return buildReport(site, { now: opts.now, startedAt, userAgent: opts.userAgent ?? USER_AGENT });
}
