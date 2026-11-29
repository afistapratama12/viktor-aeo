/**
 * Small display helpers. Output is plain text or fixed markup; callers escape report strings.
 * Owner: Frontend engineer.
 */
import type { Grade, Severity, Status } from "../types.js";

/** Status = shape + glyph + word + colour, never colour alone. */
export const STATUS_META: Record<Status, { label: string; icon: string; cls: string }> = {
  pass: { label: "Pass", icon: "✓", cls: "st-pass" },
  partial: { label: "Partial", icon: "◐", cls: "st-partial" },
  fail: { label: "Fail", icon: "✕", cls: "st-fail" },
  na: { label: "N/A", icon: "–", cls: "st-na" },
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  warn: "Warning",
  info: "Info",
};

export const GRADE_VERDICT: Record<Grade, string> = {
  A: "Ready for AI agents",
  B: "Mostly ready for AI agents",
  C: "Partly ready for AI agents",
  D: "Hard for AI agents to use",
  F: "Not ready for AI agents",
};

/** Grade bands of the 0–100 scale (scoring.ts): F < 40, D 40–59, C 60–74, B 75–89, A ≥ 90. */
export const GRADE_BANDS: Array<{ grade: Grade; from: number; to: number }> = [
  { grade: "F", from: 0, to: 40 },
  { grade: "D", from: 40, to: 60 },
  { grade: "C", from: 60, to: 75 },
  { grade: "B", from: 75, to: 90 },
  { grade: "A", from: 90, to: 100 },
];

/** Grade letter safe for a class name ("x" for anything unexpected). */
export function gradeKey(grade: string): string {
  return /^[A-F]$/.test(grade) ? grade : "x";
}

/** The grade a 0–100 value falls in; used to colour category meters with the same meaning. */
export function bandFor(percent: number): Grade {
  if (percent >= 90) return "A";
  if (percent >= 75) return "B";
  if (percent >= 60) return "C";
  if (percent >= 40) return "D";
  return "F";
}

/** Status mark: shaped glyph + word. */
export function statusBadge(status: Status): string {
  const m = STATUS_META[status];
  return `<span class="status ${m.cls}"><span class="glyph" aria-hidden="true">${m.icon}</span>${m.label}</span>`;
}

/** Number with at most one decimal place (7.5 → "7.5", 10 → "10"). */
export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Clamp to an integer 0–100 (safe for inline style widths). */
export function clampPct(n: number): number {
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 0;
}

/** HTTP status as text. 0 = no response (network error or timeout). */
export function httpStatusText(status: number): string {
  if (status === 0) return "No response";
  if (status >= 200 && status < 300) return `${status} OK`;
  return `HTTP ${status}`;
}

export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Number.isFinite(bytes) ? bytes : 0} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** "2026-11-29T07:02:22.832Z" → "2026-11-29 07:02 UTC"; anything else is returned as-is. */
export function fmtDate(iso: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  return m ? `${m[1]} ${m[2]} UTC` : iso;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Two-digit index: 1 → "01". */
export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
