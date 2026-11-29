/**
 * HTML escaping for every string that comes from the report (incl. evidence taken from the audited site).
 * Owner: Frontend engineer.
 */

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escape any value for HTML text or a quoted attribute. */
export function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);
}

/**
 * Escaped href for http(s) URLs only. Returns null for anything else
 * (javascript:, data:, mailto:, relative or unparsable values), so no unsafe link is emitted.
 */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return esc(parsed.href);
  } catch {
    return null;
  }
}
