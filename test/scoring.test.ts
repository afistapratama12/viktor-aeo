import { describe, expect, it } from "vitest";
import { CHECKS } from "../src/constants.js";
import { gradeFor, scoreChecks, severityFor, toCheckResult } from "../src/scoring.js";
import type { CheckId, Status } from "../src/types.js";

const all = (status: Status, overrides: Partial<Record<CheckId, Status>> = {}) =>
  CHECKS.map((c) => toCheckResult(c.id, { status: overrides[c.id] ?? status, evidence: ["e"], fix: "do x" }));

describe("scoring", () => {
  it("weights sum to 100 and categories to 25/30/30/15", () => {
    expect(CHECKS.reduce((s, c) => s + c.weight, 0)).toBe(100);
    const by = (cat: string) => CHECKS.filter((c) => c.category === cat).reduce((s, c) => s + c.weight, 0);
    expect([by("discoverability"), by("structure"), by("actionability"), by("trust")]).toEqual([25, 30, 30, 15]);
  });

  it("all pass = 100 A, all fail = 0 F, all partial = 50 D", () => {
    expect(scoreChecks(all("pass"))).toMatchObject({ score: 100, grade: "A" });
    expect(scoreChecks(all("fail"))).toMatchObject({ score: 0, grade: "F" });
    expect(scoreChecks(all("partial"))).toMatchObject({ score: 50, grade: "D" });
  });

  it("N/A is excluded from the denominator", () => {
    const r = scoreChecks(all("pass", { "https-canonical": "na", "llms-txt": "fail" }));
    expect(r.score).toBe(Math.round((87 / 92) * 100)); // 95
    const trust = r.categories.find((c) => c.category === "trust")!;
    expect(trust).toMatchObject({ earned: 7, possible: 7, max: 15, percent: 100 });
  });

  it("category with only N/A has percent null", () => {
    const r = scoreChecks(all("pass", { "https-canonical": "na", "freshness-author": "na" }));
    expect(r.categories.find((c) => c.category === "trust")!.percent).toBeNull();
  });

  it("grade boundaries", () => {
    expect([90, 89, 75, 74, 60, 59, 40, 39].map(gradeFor)).toEqual(["A", "B", "B", "C", "C", "D", "D", "F"]);
  });

  it("severity: llms.txt never critical; fail on ≥10 points is critical", () => {
    expect(severityFor("fail", 5)).toBe("warn");
    expect(severityFor("fail", 10)).toBe("critical");
    expect(severityFor("partial", 10)).toBe("warn");
    expect(severityFor("pass", 10)).toBe("info");
    expect(toCheckResult("llms-txt", { status: "fail", evidence: [], fix: "add" }).severity).toBe("warn");
  });

  it("fix is cleared for pass/na, evidence capped at 5", () => {
    const r = toCheckResult("sitemap", { status: "pass", evidence: ["1", "2", "3", "4", "5", "6"], fix: "x" });
    expect(r.fix).toBe("");
    expect(r.evidence).toHaveLength(5);
    expect(r.earned).toBe(10);
  });
});
