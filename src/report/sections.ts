/**
 * Section builders for the HTML report ("inspection sheet").
 * Every report string goes through esc() or safeHref(). Owner: Frontend engineer.
 */
import { TOOL_NAME } from "../constants.js";
import type { CategoryScore, CheckResult, Report, ResourceSummary } from "../types.js";
import { esc, safeHref } from "./escape.js";
import {
  bandFor,
  clampPct,
  fmtBytes,
  fmtDate,
  fmtNum,
  GRADE_BANDS,
  GRADE_VERDICT,
  gradeKey,
  hostOf,
  pad2,
  SEVERITY_LABEL,
  STATUS_META,
  statusBadge,
} from "./format.js";

/** Stable DOM id for a check. */
export function anchorFor(checkId: string): string {
  return `check-${checkId.replace(/[^a-z0-9-]/gi, "-")}`;
}

const linkOrText = (url: string): string => {
  const href = safeHref(url);
  return href ? `<a href="${href}" rel="noopener noreferrer">${esc(url)}</a>` : esc(url);
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ */
/* Masthead                                                            */
/* ------------------------------------------------------------------ */

export function headerSection(report: Report): string {
  const local = report.meta.isLocal
    ? `<p class="notice"><span aria-hidden="true">ⓘ</span> Local target: HTTPS checks do not apply to this audit.</p>`
    : "";
  return `<header class="masthead">
  <h1><span class="kicker">${esc(TOOL_NAME)} report</span> <span class="target">${esc(hostOf(report.finalUrl))}</span></h1>
  <dl class="meta">
    <div><dt>Audited URL</dt><dd>${linkOrText(report.url)}</dd></div>
    <div><dt>Final URL</dt><dd>${linkOrText(report.finalUrl)}</dd></div>
    <div><dt>Generated</dt><dd><time datetime="${esc(report.generatedAt)}">${esc(fmtDate(report.generatedAt))}</time></dd></div>
    <div><dt>Tool</dt><dd>${esc(TOOL_NAME)} v${esc(report.toolVersion)}</dd></div>
  </dl>
  ${local}
</header>`;
}

/* ------------------------------------------------------------------ */
/* Score hero: readout + grade stamp + gauge + tally                   */
/* ------------------------------------------------------------------ */

function tally(checks: CheckResult[]): Record<CheckResult["status"], number> {
  const t = { pass: 0, partial: 0, fail: 0, na: 0 };
  for (const c of checks) t[c.status] += 1;
  return t;
}

function gauge(score: number, grade: string): string {
  const bands = GRADE_BANDS.map(
    (b) =>
      `<span class="band band-${b.grade}${b.grade === grade ? " is-current" : ""}" style="width:${b.to - b.from}%">${b.grade}</span>`,
  ).join("");
  const ticks = [0, 20, 40, 60, 80, 100].map((t) => `<span style="left:${t}%">${t}</span>`).join("");
  return `<div class="gauge" aria-hidden="true">
    <div class="bands">${bands}</div>
    <span class="needle" style="left:${clampPct(score)}%"></span>
    <div class="ticks">${ticks}</div>
  </div>`;
}

export function scoreSection(report: Report): string {
  const g = gradeKey(report.grade);
  const verdict = g === "x" ? "" : GRADE_VERDICT[report.grade];
  const t = tally(report.checks);
  const warn = report.meta.warnings.length
    ? `<p class="alert"><span aria-hidden="true">⚠</span> ${plural(report.meta.warnings.length, "crawl warning")}: see <a href="#crawl">Crawl log</a>.</p>`
    : "";
  const items = (["fail", "partial", "pass", "na"] as const)
    .map((s) => `<li class="${STATUS_META[s].cls}"><span class="glyph" aria-hidden="true">${STATUS_META[s].icon}</span><b>${t[s]}</b> ${STATUS_META[s].label.toLowerCase()}</li>`)
    .join("");
  return `<section id="score" class="hero" aria-labelledby="score-title">
  <h2 id="score-title" class="label">Score</h2>
  <div class="readout">
    <p class="score"><span class="score-value">${esc(report.score)}</span><span class="score-max">/100</span></p>
    <p class="stamp grade-${g}"><span class="stamp-label">Grade</span><span class="grade-letter">${esc(report.grade)}</span></p>
    <div class="verdict">
      <p class="verdict-line">${esc(verdict)}</p>
      <ul class="tally" aria-label="Checks by status">${items}</ul>
    </div>
  </div>
  ${gauge(report.score, g)}
  ${warn}
</section>`;
}

/* ------------------------------------------------------------------ */
/* Category scorecard                                                  */
/* ------------------------------------------------------------------ */

export function categoriesSection(categories: CategoryScore[], checks: CheckResult[] = []): string {
  const cells = categories
    .map((c) => {
      const own = checks.filter((k) => k.category === c.category);
      const strip = own.length
        ? `<p class="strip" aria-label="${esc(own.map((k) => `${k.title}: ${STATUS_META[k.status].label}`).join("; "))}">${own
            .map((k) => `<span class="glyph ${STATUS_META[k.status].cls}" aria-hidden="true">${STATUS_META[k.status].icon}</span>`)
            .join("")}</p>`
        : "";
      if (c.percent === null) {
        return `<li class="cat is-na">
      <p class="cat-name">${esc(c.label)}</p>
      <p class="cat-pct"><span class="num">N/A</span></p>
      <p class="cat-pts">Every check in this category is not applicable to this site.</p>
      <div class="meter meter-na" aria-hidden="true"></div>
      ${strip}
    </li>`;
      }
      const pct = clampPct(c.percent);
      return `<li class="cat">
      <p class="cat-name">${esc(c.label)}</p>
      <p class="cat-pct"><span class="num">${pct}</span><span class="unit">%</span></p>
      <p class="cat-pts">${fmtNum(c.earned)} / ${fmtNum(c.possible)} pts</p>
      <div class="meter" aria-hidden="true"><span class="fill band-${bandFor(pct)}" style="width:${pct}%"></span></div>
      ${strip}
    </li>`;
    })
    .join("");
  return `<section id="categories" class="scorecard" aria-labelledby="categories-title">
  <h2 id="categories-title" class="label">Categories</h2>
  <ol class="cats">${cells}</ol>
  <p class="note">Percent of the points that apply to this site. N/A checks are left out.</p>
</section>`;
}

/* ------------------------------------------------------------------ */
/* Problems first                                                      */
/* ------------------------------------------------------------------ */

/** Checks that lost points: largest loss first, fail before partial, then the fixed check order. */
export function topFixes(checks: CheckResult[]) {
  const rank = { fail: 0, partial: 1, pass: 2, na: 3 } as const;
  return checks
    .map((check, index) => ({ check, index, lost: check.weight - check.earned }))
    .filter(({ check, lost }) => (check.status === "fail" || check.status === "partial") && lost > 0)
    .sort((a, b) => b.lost - a.lost || rank[a.check.status] - rank[b.check.status] || a.index - b.index);
}

function evidenceList(lines: string[]): string {
  return lines.length
    ? `<ul class="evidence">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`
    : `<p class="evidence evidence-empty">No evidence recorded.</p>`;
}

function categoryLabel(report: Report, check: CheckResult): string {
  return report.categories.find((c) => c.category === check.category)?.label ?? check.category;
}

export function problemsSection(report: Report): string {
  const picked = topFixes(report.checks);
  if (picked.length === 0) {
    return `<section id="problems" class="problems" aria-labelledby="problems-title">
  <h2 id="problems-title" class="section-title">Needs work <span class="count">0</span></h2>
  <p class="all-clear"><span class="glyph st-pass" aria-hidden="true">✓</span> No fixes needed: every applicable check passes.</p>
</section>`;
  }
  const items = picked
    .map(({ check, lost }, i) => {
      const fix = check.fix.trim() ? `<div class="f-col"><p class="f-label">Fix</p><p class="fix">${esc(check.fix)}</p></div>` : "";
      return `<li class="finding is-${check.status}" id="${anchorFor(check.id)}">
    <p class="f-no" aria-hidden="true">${pad2(i + 1)}</p>
    <div class="f-main">
      <div class="f-head">
        <h3 class="f-title">${esc(check.title)}</h3>
        <p class="f-loss"><span aria-hidden="true">−</span>${fmtNum(lost)} pts<span class="sr-only"> lost</span></p>
      </div>
      <p class="f-meta">${statusBadge(check.status)}<span>${esc(categoryLabel(report, check))}</span><span>Severity: ${esc(SEVERITY_LABEL[check.severity])}</span><span>${fmtNum(check.earned)} / ${fmtNum(check.weight)} pts</span></p>
      <div class="f-body">
        <div class="f-col"><p class="f-label">Evidence</p>${evidenceList(check.evidence)}</div>
        ${fix}
      </div>
    </div>
  </li>`;
    })
    .join("");
  return `<section id="problems" class="problems" aria-labelledby="problems-title">
  <h2 id="problems-title" class="section-title">Needs work <span class="count">${picked.length}</span></h2>
  <p class="note">Ordered by points lost: fix these first.</p>
  <ol class="findings">${items}</ol>
</section>`;
}

/* ------------------------------------------------------------------ */
/* Passing + N/A checks, collapsed                                     */
/* ------------------------------------------------------------------ */

export function passingSection(report: Report): string {
  const rows = report.checks.filter((c) => c.status === "pass" || c.status === "na");
  const nPass = rows.filter((c) => c.status === "pass").length;
  const nNa = rows.length - nPass;
  const title = nNa ? `Passing and N/A <span class="count">${nPass} + ${nNa}</span>` : `Passing <span class="count">${nPass}</span>`;
  const body = rows.length
    ? `<ul class="passlist">${rows
        .map(
          (c) => `<li id="${anchorFor(c.id)}"><details>
      <summary>${statusBadge(c.status)}<span class="p-title">${esc(c.title)}</span><span class="p-cat">${esc(categoryLabel(report, c))}</span><span class="p-pts">${c.status === "na" ? "Not counted" : `${fmtNum(c.earned)} / ${fmtNum(c.weight)} pts`}</span></summary>
      ${evidenceList(c.evidence)}
    </details></li>`,
        )
        .join("")}</ul>`
    : `<p class="note">No checks pass yet.</p>`;
  return `<section id="passing" class="passing" aria-labelledby="passing-title">
  <h2 id="passing-title" class="section-title">${title}</h2>
  ${rows.length ? `<p class="note">Open a row to see its evidence.</p>` : ""}
  ${body}
</section>`;
}

/* ------------------------------------------------------------------ */
/* Crawl log: pages, resources, warnings                               */
/* ------------------------------------------------------------------ */

function statusCell(status: number): string {
  const ok = status >= 200 && status < 300;
  const cls = ok ? "http-ok" : "http-bad";
  const text = status === 0 ? "ERR" : String(status);
  return `<td class="c-http ${cls}" data-label="HTTP"><span class="sr-only">HTTP status </span>${ok ? "" : `<span aria-hidden="true">✕ </span>`}${esc(text)}</td>`;
}

export function crawlSection(report: Report): string {
  const pageRows = report.pages
    .map((p) => {
      const redirected = p.url !== p.finalUrl ? `<span class="redirect">redirected from ${esc(p.url)}</span>` : "";
      return `<tr><th scope="row" class="c-kind">${esc(p.role)}</th>${statusCell(p.status)}<td class="c-ms">${esc(p.ms)} ms</td><td class="c-size">${esc(fmtBytes(p.bytes))}</td><td class="c-url">${linkOrText(p.finalUrl)}${redirected}</td></tr>`;
    })
    .join("");
  const res: Array<[string, ResourceSummary | null]> = [
    ["robots.txt", report.meta.resources.robots],
    ["sitemap.xml", report.meta.resources.sitemap],
    ["llms.txt", report.meta.resources.llms],
  ];
  const resRows = res
    .map(([name, r]) =>
      r === null
        ? `<tr><th scope="row" class="c-kind">${esc(name)}</th><td class="c-http">–</td><td class="c-ms">–</td><td class="c-size">–</td><td class="c-url note">Not requested</td></tr>`
        : `<tr><th scope="row" class="c-kind">${esc(name)}</th>${statusCell(r.status)}<td class="c-ms">–</td><td class="c-size">${esc(fmtBytes(r.bytes))}</td><td class="c-url">${linkOrText(r.url)}</td></tr>`,
    )
    .join("");
  const warnings = report.meta.warnings.length
    ? `<ul class="warnings">${report.meta.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>`
    : `<p class="note">No warnings.</p>`;
  return `<section id="crawl" class="crawl" aria-labelledby="crawl-title">
  <h2 id="crawl-title" class="section-title">Crawl log</h2>
  <table class="log">
    <caption class="sr-only">Pages and files fetched</caption>
    <thead><tr><th scope="col">Fetched</th><th scope="col">HTTP</th><th scope="col">Time</th><th scope="col">Size</th><th scope="col">URL</th></tr></thead>
    <tbody>${pageRows}${resRows}</tbody>
  </table>
  <h3 class="sub-title">Warnings</h3>
  ${warnings}
</section>`;
}

/* ------------------------------------------------------------------ */
/* Method and limits                                                   */
/* ------------------------------------------------------------------ */

export function methodSection(meta: Report["meta"]): string {
  return `<section id="method" class="method" aria-labelledby="method-title">
  <h2 id="method-title" class="section-title">Method and limits</h2>
  <div class="method-grid">
    <div>
      <h3 class="sub-title">Scoring rules</h3>
      <p>${esc(meta.scoring)}</p>
      <dl class="kv">
        <div><dt>Audit time</dt><dd>${esc(meta.durationMs)} ms</dd></div>
        <div><dt>User agent</dt><dd>${esc(meta.userAgent)}</dd></div>
      </dl>
    </div>
    <div id="limits">
      <h3 class="sub-title">Limits of v1</h3>
      <ul class="limits">
        <li>Static HTML only: pages are read as served. No JavaScript is run, so content added by scripts is not seen.</li>
        <li>Up to 5 pages per audit, including the home page.</li>
        <li>The score is a proxy for how ready the site is for AI agents, not a guarantee of how any agent will behave on the site.</li>
      </ul>
    </div>
  </div>
</section>`;
}
