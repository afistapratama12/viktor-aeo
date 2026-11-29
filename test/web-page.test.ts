/** Static checks of the web UI (web/**). Owner: Frontend engineer. Spec: docs/WEB.md § Web page. */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startServer } from "../src/server.js";

const read = (file: string) => readFileSync(new URL(`../web/${file}`, import.meta.url), "utf8");
const html = read("index.html");
const appJs = read("app.js");
const libJs = read("lib.js");
const css = read("styles.css");

/** Attributes of every element with the given tag name. */
function tags(source: string, name: string): Array<Record<string, string>> {
  return [...source.matchAll(new RegExp(`<${name}\\b([^>]*)>`, "gi"))].map((m) => {
    const attrs: Record<string, string> = {};
    for (const a of m[1]!.matchAll(/([a-z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gi)) {
      attrs[a[1]!.toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? "";
    }
    return attrs;
  });
}

interface Lib {
  normalizeUrl(input: string): { ok: true; url: string } | { ok: false; message: string };
  urlFromSearch(search: string): string | null;
  searchFor(url: string | null): string;
  fileStem(report: { url: string; finalUrl: string; generatedAt: string }): string;
  describeError(status: number, body: unknown, retryAfter?: unknown): { message: string; hint: string | null; retry: boolean };
  parseRetryAfter(value: unknown, now?: number): number | null;
  formatWait(seconds: number): string;
  summaryText(report: { score: number; grade: string; finalUrl: string }): string;
}
const libPath = new URL("../web/lib.js", import.meta.url).href;
const lib = (await import(libPath)) as Lib;

describe("web page markup", () => {
  it("has one h1, a labelled URL input and a submit button", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    const [input] = tags(html, "input").filter((a) => a.name === "url");
    expect(input).toBeDefined();
    expect(html).toContain(`<label for="${input!.id}"`);
    expect(input!["aria-describedby"]).toContain("url-error");
    const submit = tags(html, "button").find((a) => a.type === "submit");
    expect(submit?.id).toBe("submit");
    expect(html).toMatch(/<button id="submit"[^>]*>Audit<\/button>/);
  });

  it("has a polite live status region", () => {
    const [status] = tags(html, "div").filter((a) => a.role === "status");
    expect(status).toBeDefined();
    expect(status!["aria-live"]).toBe("polite");
  });

  it("explains what is checked and the v1 limits in the idle state", () => {
    for (const text of ["Discoverability", "Structure", "Actionability", "Trust", "Static HTML only", "Up to 5 pages", "not a guarantee"]) {
      expect(html).toContain(text);
    }
  });

  it("has the result actions", () => {
    for (const label of ["Print report", "Download report.json", "Download report.html", "Audit another"]) {
      expect(html).toContain(`>${label}</button>`);
    }
  });

  it("sandboxes the report frame without scripts", () => {
    const frames = tags(html, "iframe");
    expect(frames).toHaveLength(1);
    const sandbox = frames[0]!.sandbox;
    expect(sandbox).toBeDefined();
    expect(sandbox).not.toMatch(/allow-scripts|allow-top-navigation|allow-forms/);
    expect(frames[0]!.title).toBeTruthy();
  });
});

describe("CSP and external resources", () => {
  it("has no inline script: every script is an external same-origin module", () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attrs, body] of scripts) {
      expect(body!.trim()).toBe("");
      expect(attrs).toMatch(/\bsrc="\/[^/]/);
      expect(attrs).toMatch(/type="module"/);
    }
  });

  it("has no inline event handlers or javascript: URLs", () => {
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/javascript:/i);
  });

  it("loads nothing from other origins", () => {
    for (const tag of ["script", "link", "img", "iframe", "source", "a", "form"]) {
      for (const a of tags(html, tag)) {
        for (const attr of ["src", "href", "action"]) {
          const v = a[attr];
          if (v === undefined) continue;
          expect(v, `<${tag} ${attr}="${v}">`).not.toMatch(/^(https?:)?\/\//i);
        }
      }
    }
    expect(css).not.toMatch(/@import|url\(\s*['"]?(https?:)?\/\//i);
    for (const js of [appJs, libJs]) {
      expect(js).not.toMatch(/\bimport\s*\(|from\s+["']https?:/);
      expect(js).not.toMatch(/fetch\(\s*["'`]https?:/);
    }
    expect(appJs).toMatch(/fetch\("\/api\/audit"/);
  });

  it("never writes HTML from data in the page (textContent and srcdoc only)", () => {
    for (const js of [appJs, libJs]) {
      expect(js).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/);
    }
  });

  it("does not re-implement the report: the frame shows the server html", () => {
    expect(appJs).toMatch(/\.srcdoc = html/);
    expect(appJs).not.toMatch(/score-value|findings|evidence/);
  });
});

describe("web helpers (web/lib.js)", () => {
  it("normalizes and validates URLs", () => {
    expect(lib.normalizeUrl("example.com")).toEqual({ ok: true, url: "https://example.com/" });
    expect(lib.normalizeUrl("  http://localhost:4101  ")).toEqual({ ok: true, url: "http://localhost:4101/" });
    for (const bad of ["", "   ", "ftp://example.com", "javascript:alert(1)", "http://exa mple.com", "https://user:pw@example.com", "intranet"]) {
      expect(lib.normalizeUrl(bad).ok, bad).toBe(false);
    }
    expect(lib.normalizeUrl(`https://example.com/${"a".repeat(2100)}`).ok).toBe(false);
  });

  it("round-trips ?url=", () => {
    const url = "https://example.com/a?b=1&c=2#x";
    expect(lib.urlFromSearch(lib.searchFor(url))).toBe(url);
    expect(lib.urlFromSearch("")).toBeNull();
    expect(lib.urlFromSearch("?url=%20%20")).toBeNull();
    expect(lib.searchFor(null)).toBe("");
  });

  it("builds safe download names", () => {
    expect(lib.fileStem({ url: "x", finalUrl: "https://Brightdesk.example/", generatedAt: "2026-11-29T05:00:00.000Z" })).toBe(
      "viktor-aeo-brightdesk.example-2026-11-29",
    );
    expect(lib.fileStem({ url: "bad", finalUrl: "not a url", generatedAt: "" })).toBe("viktor-aeo-site-report");
  });

  it("shows the API message, with a retry hint only for 429/502/504/network", () => {
    const busy = lib.describeError(429, { error: "busy", message: "Too many audits running." });
    expect(busy).toMatchObject({ message: "Too many audits running.", retry: true });
    expect(busy.hint).toMatch(/retry/i);
    expect(lib.describeError(502, { error: "unreachable", message: "x returned 403" })).toMatchObject({ message: "x returned 403", retry: true });
    expect(lib.describeError(400, { error: "invalid_url", message: "Not a valid URL" })).toEqual({ message: "Not a valid URL", hint: null, retry: false });
    expect(lib.describeError(500, null).message).toBe("Something went wrong while auditing this site.");
    expect(lib.describeError(418, null).message).toMatch(/HTTP 418/);
    const offline = lib.describeError(0, null);
    expect(offline.retry).toBe(true);
    expect(offline.hint).not.toMatch(/npm|localhost|127\.0\.0\.1/);
  });

  it("uses Retry-After for 429 and reads well without a JSON body", () => {
    expect(lib.describeError(429, { error: "rate_limited", message: "Too many audits from your network." }, "20")).toEqual({
      message: "Too many audits from your network.",
      hint: "Wait about 20 seconds, then retry.",
      retry: true,
    });
    expect(lib.describeError(429, null, "90").hint).toBe("Wait about 2 minutes, then retry.");
    expect(lib.describeError(429, { message: "Busy", retryAfter: 1 }).hint).toBe("Wait about 1 second, then retry.");
    expect(lib.describeError(429, null, "soon")).toMatchObject({ message: "Too many audits are running right now.", hint: "Wait a few seconds, then retry." });
    const timeout = lib.describeError(504, null);
    expect(timeout).toMatchObject({ message: "The audit took too long and was stopped.", retry: true });
    expect(timeout.hint).toMatch(/30-second limit/);
    expect(lib.describeError(504, { error: "timeout", message: "The audit took longer than 30 s." }).message).toBe("The audit took longer than 30 s.");
  });

  it("parses Retry-After as seconds or an HTTP date", () => {
    const now = Date.parse("2026-11-29T10:00:00Z");
    expect(lib.parseRetryAfter("30", now)).toBe(30);
    expect(lib.parseRetryAfter("0", now)).toBe(1);
    expect(lib.parseRetryAfter("Sun, 29 Nov 2026 10:01:00 GMT", now)).toBe(60);
    expect(lib.parseRetryAfter(null, now)).toBeNull();
    expect(lib.parseRetryAfter("later", now)).toBeNull();
    expect(lib.formatWait(45)).toBe("45 seconds");
    expect(lib.formatWait(61)).toBe("2 minutes");
  });
});

describe("works on a plain static host (Vercel CDN)", () => {
  it("references only root-relative or relative same-site paths, never the local dev server", () => {
    for (const source of [html, appJs, libJs, css]) {
      expect(source).not.toMatch(/127\.0\.0\.1|:4100|npm run|runs on your machine/i);
    }
    const paths = [...html.matchAll(/\b(?:src|href|action)="([^"#][^"]*)"/g)].map((m) => m[1]);
    expect(paths.sort()).toEqual(["/app.js", "/report", "/styles.css", "data:,"]);
    expect([...appJs.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1])).toEqual(["./lib.js"]);
  });

  it("keeps the no-JS fallback: GET /report with a url field", () => {
    expect(html).toMatch(/<form[^>]*action="\/report"[^>]*method="get"/);
    expect(html).toMatch(/<input[^>]*name="url"/);
  });
});

describe("served by the web server", () => {
  let srv: { origin: string; close: () => Promise<void> };
  beforeAll(async () => {
    srv = await startServer({ port: 0 });
  });
  afterAll(async () => {
    await srv.close();
  });

  it("serves the page, script, helpers and stylesheet with the right types", async () => {
    const expected: Array<[string, RegExp]> = [
      ["/", /text\/html/],
      ["/app.js", /javascript/],
      ["/lib.js", /javascript/],
      ["/styles.css", /text\/css/],
    ];
    for (const [path, type] of expected) {
      const res = await fetch(srv.origin + path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type"), path).toMatch(type);
    }
  });
});
