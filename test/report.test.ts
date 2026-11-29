import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { esc } from "../src/report/escape.js";
import { renderHtml } from "../src/report/render.js";
import type { Report } from "../src/types.js";

const sample = JSON.parse(
  readFileSync(new URL("../examples/sample-report.json", import.meta.url), "utf8"),
) as Report;

const clone = (): Report => structuredClone(sample);

/** Every src= and href= attribute value in the document (quoted or bare). */
function resourceAttrs(html: string): Array<{ attr: string; value: string }> {
  return [...html.matchAll(/\b(src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map((m) => ({
    attr: m[1]!.toLowerCase(),
    value: (m[2] ?? m[3] ?? m[4] ?? "").replace(/&amp;/g, "&"),
  }));
}

describe("report renderer", () => {
  it("renders the sample as one self-contained document", () => {
    const html = renderHtml(sample);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain('<html lang="en">');
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(html).toContain("@media print");
    expect(html).not.toMatch(/<script[\s>]/i);
    expect(html).not.toMatch(/<(iframe|img|object|embed)\b/i);
    // The only <link> is the empty inline icon (no /favicon.ico request when served at /report).
    expect(html.match(/<link\b[^>]*>/gi)).toEqual(['<link rel="icon" href="data:,">']);
  });

  it("shows the score, grade and all 12 check titles", () => {
    expect(sample.checks).toHaveLength(12);
    const html = renderHtml(sample);
    expect(html).toContain('<span class="score-value">61</span>');
    expect(html).toContain('<span class="grade-letter">C</span>');
    for (const check of sample.checks) {
      expect(html).toContain(esc(check.title));
    }
    for (const cat of sample.categories) {
      expect(html).toContain(esc(cat.label));
    }
  });

  it("escapes injected markup in evidence, fix, title and URLs", () => {
    const report = clone();
    const payload = `<script>alert("evidence")</script>`;
    report.checks[0]!.evidence = [payload];
    report.checks[0]!.fix = `<img src=x onerror=alert(1)>`;
    report.url = `https://evil.example/"><script>alert("url")</script>`;
    report.finalUrl = report.url;
    report.pages[0]!.url = report.url;
    report.pages[0]!.finalUrl = report.url;

    const html = renderHtml(report);
    expect(html).not.toMatch(/<script[\s>]/i);
    expect(html).not.toMatch(/<img\b/i);
    expect(html).toContain(esc(payload));
    expect(html).toContain("&lt;script&gt;alert(&quot;evidence&quot;)&lt;/script&gt;");
    expect(html).not.toMatch(/href="javascript:/i);
  });

  it("refuses to link non-http(s) URLs", () => {
    const report = clone();
    report.url = "javascript:alert(1)";
    report.finalUrl = "data:text/html,<script>alert(1)</script>";
    const html = renderHtml(report);
    expect(html).not.toMatch(/<a\b[^>]*href="(javascript|data):/i);
    expect(html).toContain("javascript:alert(1)");
  });

  it("handles a category with percent null and a report with warnings", () => {
    const report = clone();
    const trust = report.categories.find((c) => c.category === "trust")!;
    trust.percent = null;
    trust.earned = 0;
    trust.possible = 0;
    report.meta.warnings = ["pricing page returned 404", "robots.txt timed out"];

    const html = renderHtml(report);
    expect(html).toContain('<span class="cat-score">N/A</span>');
    expect(html).toContain("Every check in this category is not applicable to this site.");
    expect(html).toContain("<li>pricing page returned 404</li>");
    expect(html).toContain("<li>robots.txt timed out</li>");
    expect(html).not.toMatch(/NaN|undefined/);
  });

  it("says so when there are no warnings", () => {
    const report = clone();
    report.meta.warnings = [];
    expect(renderHtml(report)).toContain("<p>No warnings.</p>");
  });

  it("loads nothing external: only fragments and links to the audited origin", () => {
    const html = renderHtml(sample);
    const origin = new URL(sample.finalUrl).origin;
    for (const { attr, value } of resourceAttrs(html)) {
      if (attr === "src") {
        expect(value, `src="${value}"`).not.toMatch(/^(https?:)?\/\//i);
        continue;
      }
      if (value.startsWith("#") || value === "data:,") continue;
      const ok = value === origin || value.startsWith(`${origin}/`);
      expect(ok, `href="${value}" must point at the audited site`).toBe(true);
    }
    expect(html).not.toMatch(/url\(\s*['"]?(https?:)?\/\//i);
    expect(html).not.toMatch(/@import/i);
  });

  it("lists the fixes largest loss first, skipping passes and N/A", () => {
    const html = renderHtml(sample);
    const fixes = html.slice(html.indexOf('<ol class="fixes">'), html.indexOf("</ol>", html.indexOf('<ol class="fixes">')));
    const items = [...fixes.matchAll(/<a href="#([^"]+)">/g)].map((m) => m[1]);
    expect(items).toEqual([
      "check-llms-txt",
      "check-robots-ai",
      "check-sitemap",
      "check-pricing-next-step",
      "check-docs-faq",
    ]);
    expect(fixes).not.toContain("check-contact");
    expect(fixes).not.toContain("check-landmarks");
  });

  it("says no fixes are needed when every applicable check passes", () => {
    const report = clone();
    for (const c of report.checks) {
      c.status = "pass";
      c.earned = c.weight;
      c.fix = "";
    }
    expect(renderHtml(report)).toContain("No fixes needed: every applicable check passes.");
  });

  it("marks N/A checks as not counted", () => {
    const report = clone();
    const check = report.checks.find((c) => c.id === "https-canonical")!;
    check.status = "na";
    check.earned = 0;
    check.weight = 0;
    check.fix = "";
    check.evidence = ["localhost — HTTPS not applicable"];
    const html = renderHtml(report);
    expect(html).toContain('<span class="pts">Not counted</span>');
    expect(html).toContain('<span class="badge st-na"><span aria-hidden="true">–</span> N/A</span>');
  });

  it("uses a text label for status, not colour alone", () => {
    const html = renderHtml(sample);
    expect(html).toContain("✕</span> Fail");
    expect(html).toContain("!</span> Partial");
    expect(html).toContain("✓</span> Pass");
  });
});
