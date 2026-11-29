/**
 * viktor-AEO web UI controller. Owner: Frontend engineer. Spec: docs/WEB.md § Web page.
 * The report itself is rendered by the server (src/report/render.ts) and shown in a sandboxed
 * srcdoc iframe. This file never parses data as HTML in the page; it uses textContent and srcdoc only.
 */
import { describeError, fileStem, formatWait, normalizeUrl, searchFor, summaryText, urlFromSearch } from "./lib.js";

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const form = /** @type {HTMLFormElement} */ ($("audit-form"));
const input = /** @type {HTMLInputElement} */ ($("url"));
const submit = /** @type {HTMLButtonElement} */ ($("submit"));
const fieldError = $("url-error");
const status = $("status");
const elapsed = $("elapsed");
/**
 * The report frame is replaced (never re-navigated) for each report: navigating an existing
 * iframe adds browser history entries, which would break Back/Forward for ?url=.
 */
let frame = /** @type {HTMLIFrameElement} */ ($("report-frame"));
const frameTemplate = /** @type {HTMLIFrameElement} */ (frame.cloneNode(false));

const states = {
  idle: $("state-idle"),
  loading: $("state-loading"),
  error: $("state-error"),
  result: $("state-result"),
};

const REQUEST_TIMEOUT_MS = 45_000; // server caps a whole audit at 30 s

/** @type {{ report: any, html: string } | null} */
let current = null;
/** @type {AbortController | null} */
let inFlight = null;
let lastUrl = "";
let timer = 0;
let retryTimer = 0;
/** @type {ResizeObserver | null} */
let frameObserver = null;

/**
 * The report is self-contained and uses system font stacks; on the web we add the self-hosted
 * fonts to same-origin report frames (a stylesheet link, no script runs inside the frame).
 */
function addFonts(doc) {
  if (!doc?.head || doc.getElementById("vaeo-fonts")) return;
  const link = doc.createElement("link");
  link.id = "vaeo-fonts";
  link.rel = "stylesheet";
  link.href = "/fonts/fonts.css";
  doc.head.append(link);
}

function show(name) {
  for (const [key, el] of Object.entries(states)) el.hidden = key !== name;
  document.body.dataset.state = name;
  const busy = name === "loading";
  form.setAttribute("aria-busy", String(busy));
  states.loading.setAttribute("aria-busy", String(busy));
  submit.disabled = busy;
  submit.textContent = busy ? "Auditing…" : "Audit";
}

function setFieldError(message) {
  fieldError.textContent = message ?? "";
  fieldError.hidden = !message;
  if (message) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

function startTimer() {
  const started = Date.now();
  elapsed.textContent = "";
  clearInterval(timer);
  timer = window.setInterval(() => {
    elapsed.textContent = `(${Math.round((Date.now() - started) / 1000)} s)`;
  }, 1000);
}

function stopTimer() {
  clearInterval(timer);
  elapsed.textContent = "";
}

function setQuery(url, mode) {
  const next = `${location.pathname}${searchFor(url)}`;
  if (next === `${location.pathname}${location.search}`) return;
  history[mode === "push" ? "pushState" : "replaceState"]({ url }, "", next);
}

async function runAudit(url, { push = true } = {}) {
  const checked = normalizeUrl(url);
  if (!checked.ok) {
    setFieldError(checked.message);
    show("idle");
    input.focus();
    return;
  }
  setFieldError(null);
  lastUrl = checked.url;
  input.value = checked.url;
  setQuery(checked.url, push ? "push" : "replace");

  inFlight?.abort();
  const controller = new AbortController();
  inFlight = controller;
  const timeout = window.setTimeout(() => controller.abort(new DOMException("timeout", "TimeoutError")), REQUEST_TIMEOUT_MS);

  show("loading");
  status.textContent = `Auditing ${checked.url}. Fetching pages…`;
  startTimer();

  let res;
  let body = null;
  try {
    res = await fetch("/api/audit", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ url: checked.url }),
      signal: controller.signal,
    });
    body = await res.json().catch(() => null);
  } catch (err) {
    if (inFlight !== controller) return; // superseded by a newer audit
    const timedOut = /** @type {any} */ (err)?.name === "TimeoutError" || controller.signal.reason?.name === "TimeoutError";
    finishError(timedOut ? 504 : 0, timedOut ? { message: "No answer from the server within 45 seconds." } : null);
    return;
  } finally {
    clearTimeout(timeout);
  }
  if (inFlight !== controller) return;
  inFlight = null;
  stopRetryCountdown();

  if (!res.ok || !body || typeof body.html !== "string" || !body.report) {
    finishError(res.ok ? 500 : res.status, body, res.headers.get("retry-after"));
    return;
  }
  finishSuccess(body);
}

function finishError(code, body, retryAfter = null) {
  inFlight = null;
  stopTimer();
  const view = describeError(code, body, retryAfter);
  $("error-message").textContent = view.message;
  const hint = $("error-hint");
  hint.textContent = view.hint ?? "";
  hint.hidden = !view.hint;
  const retry = /** @type {HTMLButtonElement} */ ($("retry"));
  retry.hidden = !view.retry;
  show("error");
  if (view.retry && view.wait) {
    status.textContent = `Audit failed: ${view.message} Retry is available in ${formatWait(view.wait)}.`;
    startRetryCountdown(view.wait);
  } else {
    stopRetryCountdown();
    status.textContent = `Audit failed: ${view.message}`;
  }
}

/**
 * 429: the Retry button stays disabled and counts down to 0. The visible number ticks every second;
 * screen readers get one announcement at the start and one when retry is available (no per-second spam).
 */
function startRetryCountdown(seconds) {
  const retry = /** @type {HTMLButtonElement} */ ($("retry"));
  const end = Date.now() + seconds * 1000;
  clearInterval(retryTimer);
  const tick = () => {
    const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    retry.disabled = left > 0;
    retry.textContent = left > 0 ? `Retry in ${left} sec` : "Retry";
    if (left === 0) {
      clearInterval(retryTimer);
      retryTimer = 0;
      status.textContent = "You can retry the audit now.";
    }
  };
  tick();
  retryTimer = window.setInterval(tick, 250);
}

function stopRetryCountdown() {
  clearInterval(retryTimer);
  retryTimer = 0;
  const retry = /** @type {HTMLButtonElement} */ ($("retry"));
  retry.disabled = false;
  retry.textContent = "Retry";
}

function finishSuccess(data) {
  stopTimer();
  current = data;
  $("result-summary").textContent = summaryText(data.report);
  mountFrame(data.html);
  show("result");
  status.textContent = `Audit finished. ${summaryText(data.report)}.`;
  $("result-title").focus({ preventScroll: true });
}

/* ---------------- report frame: height, links ---------------- */

function frameDoc() {
  try {
    return frame.contentDocument;
  } catch {
    return null;
  }
}

function fitFrame() {
  const doc = frameDoc();
  const root = doc?.documentElement;
  if (!root) return;
  const content = Math.ceil(Math.max(root.getBoundingClientRect().height, doc.body?.scrollHeight ?? 0));
  const borders = frame.offsetHeight - frame.clientHeight; // border-box: the height includes the frame border
  if (content > 0) frame.style.height = `${content + borders}px`;
}

function scrollToInFrame(id) {
  const doc = frameDoc();
  const target = doc?.getElementById(id);
  if (!target) return;
  const top = window.scrollY + frame.getBoundingClientRect().top + target.getBoundingClientRect().top - 12;
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
}

/** Links inside the srcdoc would otherwise navigate the frame itself (fragments resolve against this page). */
function onFrameClick(event) {
  const start = /** @type {any} */ (event.target);
  const link = start && typeof start.closest === "function" ? start.closest("a[href]") : null;
  if (!link) return;
  const href = link.getAttribute("href") ?? "";
  event.preventDefault();
  if (href.startsWith("#")) {
    scrollToInFrame(decodeURIComponent(href.slice(1)));
    return;
  }
  try {
    const url = new URL(href);
    if (url.protocol === "https:" || url.protocol === "http:") window.open(url.href, "_blank", "noopener,noreferrer");
  } catch {
    /* ignore unparsable links */
  }
}

function onFrameLoad() {
  const doc = frameDoc();
  if (!doc || !doc.body || !frame.srcdoc) return;
  addFonts(doc);
  fitFrame();
  doc.addEventListener("click", onFrameClick);
  doc.addEventListener("keydown", onPrintShortcut);
  frameObserver?.disconnect();
  if ("ResizeObserver" in window) {
    frameObserver = new ResizeObserver(() => fitFrame());
    frameObserver.observe(doc.documentElement);
  }
}

/** Swap in a fresh iframe (srcdoc set before insertion, so no history entry is created). */
function mountFrame(html) {
  frameObserver?.disconnect();
  frameObserver = null;
  const fresh = /** @type {HTMLIFrameElement} */ (frameTemplate.cloneNode(false));
  fresh.style.height = "60vh";
  if (html) fresh.srcdoc = html;
  fresh.addEventListener("load", onFrameLoad);
  frame.replaceWith(fresh);
  frame = fresh;
}

window.addEventListener("resize", fitFrame);

/* ---------------- actions ---------------- */

function download(content, type, filename) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

$("dl-json").addEventListener("click", () => {
  if (!current) return;
  download(`${JSON.stringify(current.report, null, 2)}\n`, "application/json", `${fileStem(current.report)}.json`);
});

$("dl-html").addEventListener("click", () => {
  if (!current) return;
  download(current.html, "text/html;charset=utf-8", `${fileStem(current.report)}.html`);
});

/** Print the report document itself: it paginates properly with its own print CSS. */
function printReport() {
  const win = frame.contentWindow;
  try {
    win?.focus();
    win?.print();
  } catch {
    window.print(); // page print CSS also shows only the report
  }
}

$("print").addEventListener("click", printReport);

/** Cmd/Ctrl+P on a result prints the report frame (page printing would slice the iframe at page edges). */
function onPrintShortcut(event) {
  if (!current || document.body.dataset.state !== "result") return;
  if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "p") {
    event.preventDefault();
    printReport();
  }
}
window.addEventListener("keydown", onPrintShortcut);

function resetToIdle({ keepValue = false, push = true } = {}) {
  inFlight?.abort();
  inFlight = null;
  stopTimer();
  stopRetryCountdown();
  current = null;
  if (frame.hasAttribute("srcdoc")) mountFrame(null);
  if (!keepValue) input.value = "";
  setFieldError(null);
  status.textContent = "";
  setQuery(null, push ? "push" : "replace");
  show("idle");
  input.focus();
}

$("again").addEventListener("click", () => resetToIdle());
$("error-reset").addEventListener("click", () => resetToIdle({ keepValue: true }));
$("retry").addEventListener("click", () => runAudit(lastUrl || input.value, { push: false }));

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  runAudit(input.value);
});

input.addEventListener("input", () => {
  if (!fieldError.hidden) setFieldError(null);
});

/* "Try linear.app": links to /report?url= (works without JS); with JS the audit runs in the page. */
for (const link of document.querySelectorAll("a.try-link[data-url]")) {
  link.addEventListener("click", (event) => {
    const url = /** @type {HTMLElement} */ (link).dataset.url;
    if (!url || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    input.value = url;
    runAudit(url);
  });
}

/* ---------------- example report preview (idle) ---------------- */

const EXAMPLE_WIDTH = 1040; // render the example at desktop width, then scale it to the box
const EXAMPLE_HEIGHT = 1120; // masthead, score, categories and the first problems

function fitExample() {
  const box = document.getElementById("example-box");
  const ex = /** @type {HTMLIFrameElement | null} */ (document.getElementById("example-frame"));
  if (!box || !ex) return;
  const width = box.clientWidth;
  if (width < 560) {
    // Phones: show the report's own mobile layout instead of a tiny desktop thumbnail.
    ex.style.width = "";
    ex.style.height = "";
    ex.style.transform = "";
    box.style.height = "";
    return;
  }
  const scale = Math.min(1, width / EXAMPLE_WIDTH);
  ex.style.width = `${EXAMPLE_WIDTH}px`;
  ex.style.height = `${EXAMPLE_HEIGHT}px`;
  ex.style.transform = `scale(${scale})`;
  box.style.height = `${Math.round(EXAMPLE_HEIGHT * scale * 0.8)}px`;
}

const exampleFrame = /** @type {HTMLIFrameElement | null} */ (document.getElementById("example-frame"));
if (exampleFrame) {
  const exampleFonts = () => {
    try {
      const doc = exampleFrame.contentDocument;
      if (doc && doc.URL !== "about:blank") addFonts(doc);
    } catch {
      /* not same-origin: keep system fonts */
    }
  };
  exampleFrame.addEventListener("load", exampleFonts);
  // From a fast CDN the frame can finish loading before this module runs, so the load event is missed.
  exampleFonts();
  fitExample();
  window.addEventListener("resize", fitExample);
}

/* ---------------- ?url= sync ---------------- */

function syncFromLocation() {
  const url = urlFromSearch(location.search);
  if (url) {
    input.value = url;
    runAudit(url, { push: false });
  } else {
    resetToIdle({ keepValue: false, push: false });
  }
}

window.addEventListener("popstate", syncFromLocation);

const initial = urlFromSearch(location.search);
if (initial) {
  input.value = initial;
  runAudit(initial, { push: false });
} else {
  show("idle");
}
