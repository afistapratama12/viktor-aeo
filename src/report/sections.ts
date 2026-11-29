/**
 * Section builders for the HTML report. Every report string goes through esc() or safeHref().
 * Owner: Frontend engineer.
 */
import { TOOL_NAME } from "../constants.js";
import type { CategoryScore, CheckResult, PageSummary, Report, ResourceSummary } from "../types.js";
import { esc, safeHref } from "./escape.js";
import { clampPct, fmtBytes, fmtNum, httpStatusText, SEVERITY_LABEL, statusBadge } from "./format.js";

/** How many fixes the "Top fixes" list shows. */
export const TOP_FIXES_LIMIT = 5;

/** Stable DOM id for a check, used by the fixes list links. */
export function anchorFor(checkId: string): string {
  return `check-${checkId.replace(/[^a-z0-9-]/gi, "-")}`;
}

const NAV: Array<[id: string, label: string]> = [
  ["score", "Score"],
  ["categories", "Categories"],
  ["fixes", "Top fixes"],
  ["findings", "Findings"],
  ["pages", "Pages"],
  ["resources", "Resources"],
  ["warnings", "Warnings"],
  ["scoring", "Scoring"],
  ["limits", "Limits"],
];

const linkOrText = (url: string): string => {
  const href = safeHref(url);
  return href ? `<a href="${href}" rel="noopener noreferrer">${esc(url)}</a>` : esc(url);
};

export function headerSection(report: Report): string {
  const generated = esc(report.generatedAt);
  const local = report.meta.isLocal
    ? `<p class="notice">Local target: HTTPS checks do not apply to this audit.</p>`
    : "";
  const toc = NAV.map(([id, label]) => `<li><a href="#${id}">${esc(label)}</a></li>`).join("");
  return `<header class="site-header">
  <h1>${esc(TOOL_NAME)} report</h1>
  <dl class="meta">
    <dt>Audited URL</dt><dd>${linkOrText(report.url)}</dd>
    <dt>Final URL</dt><dd>${linkOrText(report.finalUrl)}</dd>
    <dt>Generated</dt><dd><time datetime="${generated}">${generated}</time></dd>
    <dt>Tool</dt><dd>${esc(TOOL_NAME)} v${esc(report.toolVersion)}</dd>
  </dl>
  ${local}
  <nav aria-label="Report sections"><ul class="toc">${toc}</ul></nav>
</header>`;
}

export function scoreSection(report: Report): string {
  return `<section id="score" class="card" aria-labelledby="score-title">
  <h2 id="score-title">Score</h2>
  <div class="score-row">
    <p class="score"><span class="score-value">${esc(report.score)}</span><span class="score-max">/100</span></p>
    <p class="grade">Grade <span class="grade-letter">${esc(report.grade)}</span></p>
  </div>
  <div class="bar bar-lg" aria-hidden="true"><span style="width:${clampPct(report.score)}%"></span></div>
</section>`;
}

export function categoriesSection(categories: CategoryScore[]): string {
  const items = categories
    .map((c) => {
      if (c.percent === null) {
        return `<li class="cat">
    <div class="cat-head"><span class="cat-name">${esc(c.label)}</span><span class="cat-score">N/A</span></div>
    <p class="muted">Every check in this category is not applicable to this site.</p>
  </li>`;
      }
      return `<li class="cat">
    <div class="cat-head"><span class="cat-name">${esc(c.label)}</span><span class="cat-score">${clampPct(c.percent)}% (${fmtNum(c.earned)} / ${fmtNum(c.possible)} pts)</span></div>
    <div class="bar" aria-hidden="true"><span style="width:${clampPct(c.percent)}%"></span></div>
  </li>`;
    })
    .join("");
  return `<section id="categories" class="card" aria-labelledby="categories-title">
  <h2 id="categories-title">Categories</h2>
  <p class="muted">Points count only checks that apply to this site. N/A checks are left out.</p>
  <ul class="cat-list">${items}</ul>
</section>`;
}

/** Checks that lost points, largest loss first. Ties keep the fixed check order. */
export function topFixes(checks: CheckResult[], limit = TOP_FIXES_LIMIT) {
  return checks
    .map((check, index) => ({ check, index, lost: check.weight - check.earned }))
    .filter(({ check, lost }) => check.status !== "na" && check.status !== "pass" && lost > 0)
    .sort((a, b) => b.lost - a.lost || a.index - b.index)
    .slice(0, limit);
}

export function topFixesSection(checks: CheckResult[]): string {
  const picked = topFixes(checks);
  const body =
    picked.length === 0
      ? `<p>No fixes needed: every applicable check passes.</p>`
      : `<ol class="fixes">${picked
          .map(
            ({ check, lost }) => `<li>
      <p class="fix-title"><a href="#${anchorFor(check.id)}">${esc(check.title)}</a> <span class="pts">${fmtNum(lost)} pts lost</span></p>
      ${check.fix.trim() ? `<p class="fix">${esc(check.fix)}</p>` : ""}
    </li>`,
          )
          .join("")}</ol>`;
  return `<section id="fixes" class="card" aria-labelledby="fixes-title">
  <h2 id="fixes-title">Top fixes</h2>
  <p class="muted">Ordered by points lost. Each title links to its finding.</p>
  ${body}
</section>`;
}

function findingItem(check: CheckResult): string {
  const evidence =
    check.evidence.length > 0
      ? `<ul class="evidence">${check.evidence.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>`
      : `<p class="muted">No evidence recorded.</p>`;
  const fix = check.fix.trim() ? `<p class="label">Fix</p><p class="fix">${esc(check.fix)}</p>` : "";
  const points =
    check.status === "na"
      ? `<span class="pts">Not counted</span>`
      : `<span class="pts">${fmtNum(check.earned)} / ${fmtNum(check.weight)} pts</span>`;
  return `<li class="finding" id="${anchorFor(check.id)}">
    <h4>${esc(check.title)}</h4>
    <p class="finding-meta">${statusBadge(check.status)} <span class="badge sev">Severity: ${esc(SEVERITY_LABEL[check.severity])}</span> ${points}</p>
    <p class="label">Evidence</p>
    ${evidence}
    ${fix}
  </li>`;
}

export function findingsSection(report: Report): string {
  const groups = report.categories
    .map((cat) => {
      const checks = report.checks.filter((c) => c.category === cat.category);
      if (checks.length === 0) return "";
      const headingId = `findings-${anchorFor(cat.category)}`;
      return `<section class="group" aria-labelledby="${headingId}">
    <h3 id="${headingId}">${esc(cat.label)}</h3>
    <ol class="findings">${checks.map(findingItem).join("")}</ol>
  </section>`;
    })
    .join("");
  return `<section id="findings" class="card" aria-labelledby="findings-title">
  <h2 id="findings-title">Findings</h2>
  ${groups}
</section>`;
}

export function pagesSection(pages: PageSummary[]): string {
  if (pages.length === 0) {
    return `<section id="pages" class="card" aria-labelledby="pages-title"><h2 id="pages-title">Pages fetched</h2><p>No pages were fetched.</p></section>`;
  }
  const rows = pages
    .map((p) => {
      const redirected =
        p.url !== p.finalUrl ? `<br><span class="muted">redirected from ${esc(p.url)}</span>` : "";
      return `<tr>
        <td data-label="Role">${esc(p.role)}</td>
        <td data-label="Page">${linkOrText(p.finalUrl)}${redirected}</td>
        <td data-label="Status">${esc(httpStatusText(p.status))}</td>
        <td data-label="Time">${esc(p.ms)} ms</td>
      </tr>`;
    })
    .join("");
  return `<section id="pages" class="card" aria-labelledby="pages-title">
  <h2 id="pages-title">Pages fetched</h2>
  <table>
    <thead><tr><th scope="col">Role</th><th scope="col">Page</th><th scope="col">Status</th><th scope="col">Time</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</section>`;
}

export function resourcesSection(resources: Report["meta"]["resources"]): string {
  const entries: Array<[string, ResourceSummary | null]> = [
    ["robots.txt", resources.robots],
    ["sitemap.xml", resources.sitemap],
    ["llms.txt", resources.llms],
  ];
  const rows = entries
    .map(([name, res]) =>
      res === null
        ? `<tr><td data-label="File">${esc(name)}</td><td data-label="URL" class="muted">Not requested</td><td data-label="Status">–</td><td data-label="Size">–</td></tr>`
        : `<tr>
        <td data-label="File">${esc(name)}</td>
        <td data-label="URL">${linkOrText(res.url)}</td>
        <td data-label="Status">${esc(httpStatusText(res.status))}</td>
        <td data-label="Size">${esc(fmtBytes(res.bytes))}</td>
      </tr>`,
    )
    .join("");
  return `<section id="resources" class="card" aria-labelledby="resources-title">
  <h2 id="resources-title">Resources</h2>
  <table>
    <thead><tr><th scope="col">File</th><th scope="col">URL</th><th scope="col">Status</th><th scope="col">Size</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</section>`;
}

export function warningsSection(warnings: string[]): string {
  const body =
    warnings.length === 0
      ? `<p>No warnings.</p>`
      : `<ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>`;
  return `<section id="warnings" class="card" aria-labelledby="warnings-title">
  <h2 id="warnings-title">Warnings</h2>
  ${body}
</section>`;
}

export function scoringSection(meta: Report["meta"]): string {
  return `<section id="scoring" class="card" aria-labelledby="scoring-title">
  <h2 id="scoring-title">Scoring rules</h2>
  <p>${esc(meta.scoring)}</p>
  <dl class="meta">
    <dt>Audit time</dt><dd>${esc(meta.durationMs)} ms</dd>
    <dt>User agent</dt><dd>${esc(meta.userAgent)}</dd>
  </dl>
</section>`;
}

export function limitsSection(): string {
  return `<section id="limits" class="card" aria-labelledby="limits-title">
  <h2 id="limits-title">Limits of v1</h2>
  <ul>
    <li>Static HTML only: pages are read as served. No JavaScript is run, so content added by scripts is not seen.</li>
    <li>Up to 5 pages per audit, including the home page.</li>
    <li>The score is a proxy for how ready the site is for AI agents, not a guarantee of how any agent will behave on the site.</li>
  </ul>
</section>`;
}
