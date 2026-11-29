/** Scoring. Owner: Lead engineer. */
import { CATEGORIES, CHECKS } from "./constants.js";
import type { CategoryScore, CheckId, CheckOutcome, CheckResult, Grade, Severity, Status } from "./types.js";

export const STATUS_FACTOR: Record<Exclude<Status, "na">, number> = { pass: 1, partial: 0.5, fail: 0 };

export const SCORING_RULES =
  "pass = 1, partial = 0.5, fail = 0, N/A excluded from the denominator. " +
  "Score = earned / possible × 100. Grade: A ≥ 90, B 75–89, C 60–74, D 40–59, F < 40.";

/** fail on a ≥10-point check = critical; any other fail/partial = warn; pass/na = info. llms.txt (5) is never critical. */
export function severityFor(status: Status, weight: number): Severity {
  if (status === "fail") return weight >= 10 ? "critical" : "warn";
  if (status === "partial") return "warn";
  return "info";
}

export function gradeFor(score: number): Grade {
  if (score >= 90) return "A";
  if (score >= 75) return "B";
  if (score >= 60) return "C";
  if (score >= 40) return "D";
  return "F";
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function toCheckResult(id: CheckId, outcome: CheckOutcome): CheckResult {
  const def = CHECKS.find((c) => c.id === id);
  if (!def) throw new Error(`Unknown check id: ${id}`);
  const earned = outcome.status === "na" ? 0 : def.weight * STATUS_FACTOR[outcome.status];
  return {
    id,
    category: def.category,
    title: def.title,
    status: outcome.status,
    weight: def.weight,
    earned,
    evidence: outcome.evidence.slice(0, 5),
    fix: outcome.status === "pass" || outcome.status === "na" ? "" : outcome.fix,
    severity: severityFor(outcome.status, def.weight),
  };
}

export function scoreChecks(checks: CheckResult[]): { score: number; grade: Grade; categories: CategoryScore[] } {
  const counted = checks.filter((c) => c.status !== "na");
  const possible = counted.reduce((s, c) => s + c.weight, 0);
  const earned = counted.reduce((s, c) => s + c.earned, 0);
  const score = possible === 0 ? 0 : Math.round((earned / possible) * 100);
  const categories = CATEGORIES.map(({ category, label, max }) => {
    const inCat = counted.filter((c) => c.category === category);
    const p = inCat.reduce((s, c) => s + c.weight, 0);
    const e = inCat.reduce((s, c) => s + c.earned, 0);
    return { category, label, earned: round1(e), possible: p, max, percent: p === 0 ? null : Math.round((e / p) * 100) };
  });
  return { score, grade: gradeFor(score), categories };
}
