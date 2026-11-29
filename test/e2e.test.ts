/** End-to-end on the fixtures. Owner: Lead engineer. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "../src/audit.js";
import { checks } from "../src/checks/index.js";
import { CHECKS } from "../src/constants.js";
import { main } from "../src/cli.js";
import { serveFixture } from "../scripts/serve-fixtures.js";
import type { Report, Status } from "../src/types.js";

const NOW = new Date("2026-11-29T00:00:00Z");
const servers: Record<string, { origin: string; close: () => Promise<void> }> = {};
const reports: Record<string, Report> = {};

beforeAll(async () => {
  for (const name of ["good", "medium", "bad"]) {
    servers[name] = await serveFixture(name);
    reports[name] = await audit(servers[name].origin + "/", { now: NOW, allowPrivate: true });
  }
});
afterAll(async () => {
  await Promise.all(Object.values(servers).map((s) => s.close()));
});

describe("pipeline (works with stubs)", () => {
  it("report has the contract shape", () => {
    const r = reports.good!;
    expect(r.checks.map((c) => c.id)).toEqual(CHECKS.map((c) => c.id));
    expect(r.categories.map((c) => c.category)).toEqual(["discoverability", "structure", "actionability", "trust"]);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(100);
    expect(r.pages[0]!.role).toBe("home");
    expect(r.meta.isLocal).toBe(true);
    expect(r.generatedAt).toBe(NOW.toISOString());
  });

  it("CLI writes report.json + report.html, exit 0", async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "ar-"));
    const code = await main([servers.good!.origin, "--out", out, "--quiet"]);
    expect(code).toBe(0);
    const json = JSON.parse(fs.readFileSync(path.join(out, "report.json"), "utf8")) as Report;
    expect(json.checks).toHaveLength(12);
    expect(fs.readFileSync(path.join(out, "report.html"), "utf8")).toMatch(/^<!doctype html>/i);
    fs.rmSync(out, { recursive: true, force: true });
  });

  it("CLI: bad args → 2, unreachable site → 3", async () => {
    expect(await main([])).toBe(2);
    expect(await main(["--bogus"])).toBe(2);
    expect(await main(["http://127.0.0.1:9/", "--out", os.tmpdir(), "--quiet"])).toBe(3);
  });
});

/** Expected per docs/CHECKS.md § Fixtures. Enabled once all 12 checks are implemented. */
const EXPECTED: Record<string, Record<string, Status>> = {
  good: { "llms-txt": "pass", "robots-ai": "pass", sitemap: "pass", landmarks: "pass", "json-ld": "pass", "meta-og": "pass", "no-js-content": "pass", "pricing-next-step": "pass", "docs-faq": "pass", contact: "pass", "https-canonical": "na", "freshness-author": "pass" },
  medium: { "llms-txt": "fail", "robots-ai": "partial", sitemap: "partial", landmarks: "pass", "json-ld": "pass", "meta-og": "partial", "no-js-content": "partial", "pricing-next-step": "partial", "docs-faq": "partial", contact: "pass", "https-canonical": "na", "freshness-author": "partial" },
  bad: { "llms-txt": "fail", "robots-ai": "pass", sitemap: "fail", landmarks: "fail", "json-ld": "fail", "meta-og": "partial", "no-js-content": "fail", "pricing-next-step": "fail", "docs-faq": "fail", contact: "partial", "https-canonical": "na", "freshness-author": "fail" },
};

describe.runIf(checks.length === CHECKS.length)("fixture acceptance", () => {
  for (const name of ["good", "medium", "bad"]) {
    it(`${name}: every check matches the spec table`, () => {
      const got = Object.fromEntries(reports[name]!.checks.map((c) => [c.id, c.status]));
      expect(got).toEqual(EXPECTED[name]);
      for (const c of reports[name]!.checks) {
        expect(c.evidence.length, `${c.id} evidence`).toBeGreaterThan(0);
        if (c.status === "fail" || c.status === "partial") expect(c.fix.length, `${c.id} fix`).toBeGreaterThan(10);
      }
    });
  }

  it("score targets: good ≥ 80, medium 55–75, bad ≤ 50, good > medium > bad", () => {
    const [g, m, b] = ["good", "medium", "bad"].map((n) => reports[n]!.score) as [number, number, number];
    expect(g).toBeGreaterThanOrEqual(80);
    expect(m).toBeGreaterThanOrEqual(55);
    expect(m).toBeLessThanOrEqual(75);
    expect(b).toBeLessThanOrEqual(50);
    expect(g).toBeGreaterThan(m);
    expect(m).toBeGreaterThan(b);
  });

  it("fetched the key pages", () => {
    expect(reports.good!.pages.map((p) => p.role)).toEqual(["home", "pricing", "docs", "faq", "contact"]);
    expect(reports.medium!.pages.map((p) => p.role)).toEqual(["home", "pricing", "faq"]);
    expect(reports.bad!.pages.map((p) => p.role)).toEqual(["home", "contact"]);
  });

  it("audit of one fixture takes < 2 s", () => {
    for (const r of Object.values(reports)) expect(r.meta.durationMs).toBeLessThan(2000);
  });
});
