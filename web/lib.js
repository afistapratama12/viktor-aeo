/**
 * Pure helpers for the web UI (no DOM). Imported by app.js and by test/web-page.test.ts.
 * Owner: Frontend engineer.
 */

export const MAX_URL_LENGTH = 2048;

/**
 * Client-side check before calling the API. The server validates again (docs/WEB.md).
 * @param {string} input
 * @returns {{ ok: true, url: string } | { ok: false, message: string }}
 */
export function normalizeUrl(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return { ok: false, message: "Enter a website URL, for example https://example.com." };
  if (raw.length > MAX_URL_LENGTH) return { ok: false, message: `The URL is too long (max ${MAX_URL_LENGTH} characters).` };
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
  if (hasScheme && !/^https?:\/\//i.test(raw)) {
    return { ok: false, message: "Only http:// and https:// URLs can be audited." };
  }
  let url;
  try {
    url = new URL(hasScheme ? raw : `https://${raw}`);
  } catch {
    return { ok: false, message: "That doesn't look like a valid URL. Check for spaces or typos." };
  }
  if (url.username || url.password) return { ok: false, message: "Remove the user name or password from the URL." };
  const host = url.hostname;
  const looksLikeHost = host === "localhost" || host.includes(".") || host.startsWith("[");
  if (!looksLikeHost) return { ok: false, message: "Add a full domain name, for example example.com." };
  return { ok: true, url: url.href };
}

/** Read ?url= from a location.search string. */
export function urlFromSearch(search) {
  const value = new URLSearchParams(search).get("url");
  return value && value.trim() ? value.trim() : null;
}

/** Build the query string for a URL ("" when null). */
export function searchFor(url) {
  return url ? `?${new URLSearchParams({ url }).toString()}` : "";
}

/** Safe file name stem: viktor-aeo-<host>-<yyyy-mm-dd>. */
export function fileStem(report) {
  let host = "site";
  try {
    host = new URL(report.finalUrl || report.url).hostname || host;
  } catch {
    /* keep default */
  }
  const date = /^\d{4}-\d{2}-\d{2}/.exec(String(report.generatedAt ?? ""))?.[0] ?? "report";
  const safe = `${host}-${date}`.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "");
  return `viktor-aeo-${safe || "report"}`;
}

const HINTS = {
  429: "The server is already running other audits. Wait a few seconds, then retry.",
  502: "The site could not be fetched or refused the request. Check the address, or retry in a minute.",
  504: "The site was too slow to answer within 30 seconds. Retry later.",
  0: "Could not reach the viktor-AEO server. Check that it is still running (npm run dev), then retry.",
};

/**
 * Turn an API error into what the page shows.
 * @param {number} status HTTP status, 0 = network failure
 * @param {unknown} body parsed JSON body or null
 * @returns {{ message: string, hint: string | null, retry: boolean }}
 */
export function describeError(status, body) {
  const apiMessage =
    body && typeof body === "object" && typeof body.message === "string" && body.message.trim() ? body.message.trim() : null;
  const message =
    apiMessage ??
    (status === 0 ? "The request did not reach the server." : `Unexpected error from the server (HTTP ${status}).`);
  const hint = HINTS[status] ?? null;
  return { message, hint, retry: hint !== null };
}

/** Short one-line summary for the result bar and the status region. */
export function summaryText(report) {
  return `Score ${report.score}/100, grade ${report.grade}, for ${report.finalUrl}`;
}
