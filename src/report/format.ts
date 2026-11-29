/**
 * Small display helpers. Output is plain text or fixed markup; callers escape report strings.
 * Owner: Frontend engineer.
 */
import type { Severity, Status } from "../types.js";

export const STATUS_META: Record<Status, { label: string; icon: string; cls: string }> = {
  pass: { label: "Pass", icon: "✓", cls: "st-pass" },
  partial: { label: "Partial", icon: "!", cls: "st-partial" },
  fail: { label: "Fail", icon: "✕", cls: "st-fail" },
  na: { label: "N/A", icon: "–", cls: "st-na" },
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  warn: "Warning",
  info: "Info",
};

/** Status badge: icon + text label, so status never relies on colour alone. */
export function statusBadge(status: Status): string {
  const m = STATUS_META[status];
  return `<span class="badge ${m.cls}"><span aria-hidden="true">${m.icon}</span> ${m.label}</span>`;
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

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
