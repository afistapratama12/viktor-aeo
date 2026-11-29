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

/** Shown when the response has no usable JSON `message` (e.g. a platform error page). */
const FALLBACK_MESSAGES = {
  0: "Could not reach viktor-AEO.",
  429: "Too many audits are running right now.",
  500: "Something went wrong while auditing this site.",
  502: "The site could not be fetched.",
  503: "viktor-AEO is temporarily unavailable.",
  504: "The audit took too long and was stopped.",
};

const HINTS = {
  0: "Check your internet connection, then retry.",
  502: "The site may be down or blocking automated requests. Check the address, or retry in a minute.",
  503: "Retry in a minute.",
  504: "Slow sites can hit the 30-second limit. Retry in a minute, or audit a faster page of the same site.",
};

/**
 * Seconds to wait from a Retry-After value: delay-seconds or an HTTP date (RFC 9110).
 * @param {unknown} value header string or number
 * @param {number} [now] epoch ms, for tests
 * @returns {number | null} whole seconds ≥ 1, or null when absent/invalid
 */
export function parseRetryAfter(value, now = Date.now()) {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim();
  let seconds = null;
  if (/^\d+$/.test(text)) seconds = Number(text);
  else {
    const at = Date.parse(text);
    if (Number.isFinite(at)) seconds = Math.ceil((at - now) / 1000);
  }
  if (seconds === null || !Number.isFinite(seconds)) return null;
  return Math.min(Math.max(seconds, 1), 24 * 3600);
}

/** "20 seconds", "1 minute", "3 minutes". */
export function formatWait(seconds) {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

/**
 * Turn an API error into what the page shows.
 * @param {number} status HTTP status, 0 = network failure
 * @param {unknown} body parsed JSON body or null
 * @param {unknown} [retryAfter] Retry-After header value (or body.retryAfter)
 * @returns {{ message: string, hint: string | null, retry: boolean, wait: number | null }}
 *   wait: seconds before Retry is enabled (429 with Retry-After), else null
 */
export function describeError(status, body, retryAfter = null) {
  const obj = body && typeof body === "object" ? /** @type {Record<string, unknown>} */ (body) : null;
  const apiMessage = obj && typeof obj.message === "string" && obj.message.trim() ? obj.message.trim() : null;
  const message =
    apiMessage ?? FALLBACK_MESSAGES[status] ?? `Unexpected error from viktor-AEO (HTTP ${status}).`;

  let hint = HINTS[status] ?? null;
  let wait = null;
  if (status === 429) {
    wait = parseRetryAfter(retryAfter ?? obj?.retryAfter ?? null);
    hint = wait ? `Wait about ${formatWait(wait)}, then retry.` : "Wait a few seconds, then retry.";
  }
  return { message, hint, retry: hint !== null, wait };
}

/** Short one-line summary for the result bar and the status region. */
export function summaryText(report) {
  return `Score ${report.score}/100, grade ${report.grade}, for ${report.finalUrl}`;
}
