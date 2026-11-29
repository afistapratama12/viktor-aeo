import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "../src/audit.js";
import { AuditError } from "../src/fetch.js";
import { TOOL_NAME, TOOL_VERSION } from "../src/constants.js";
import { CSP, startServer, type ServerOptions } from "../src/server.js";
import type { Report } from "../src/types.js";
import type { Resolver } from "../src/url-guard.js";
import { serveFixture } from "../scripts/serve-fixtures.js";

type Srv = { origin: string; close: () => Promise<void> };
const toClose: Srv[] = [];
let fixture: Srv;
let report: Report;

beforeAll(async () => {
  fixture = await serveFixture("good");
  report = await audit(fixture.origin + "/", { allowPrivate: true });
});
afterAll(async () => {
  await Promise.all([fixture, ...toClose].map((s) => s.close()));
});

const resolve: Resolver = async (h) => {
  const table: Record<string, string> = { "public.test": "93.184.216.34", "intranet.test": "10.0.0.7" };
  if (!table[h]) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
  return [{ address: table[h]!, family: 4 }];
};

async function start(opts: ServerOptions = {}): Promise<Srv> {
  const s = await startServer({ port: 0, resolve, ...opts });
  toClose.push(s);
  return s;
}
const post = (s: Srv, body: unknown, headers: Record<string, string> = { "content-type": "application/json" }) =>
  fetch(`${s.origin}/api/audit`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

/** Raw request so the path is sent exactly as written (fetch would normalize "../"). */
function raw(s: Srv, method: string, path: string, body?: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  const u = new URL(s.origin);
  return new Promise((resolveP, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, method, path, headers }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => resolveP({ status: res.statusCode ?? 0, headers: res.headers, body: b }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/** An audit function that waits until released, then returns the real fixture report. */
function gatedAudit() {
  const pending: (() => void)[] = [];
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    release: () => pending.splice(0).forEach((r) => r()),
    fn: async () => {
      calls++;
      await new Promise<void>((r) => pending.push(r));
      return report;
    },
  };
}
const until = async (cond: () => boolean, ms = 2000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("timeout waiting for condition");
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe("POST /api/audit limits", () => {
  it("413 for a body over 2 KB (content-length) and for a chunked body over 2 KB", async () => {
    const s = await start({ allowLocal: true });
    const big = JSON.stringify({ url: "https://example.com/" + "a".repeat(3000) });
    const r1 = await post(s, big);
    expect(r1.status).toBe(413);
    expect(await r1.json()).toMatchObject({ error: "too_large" });

    const r2 = await new Promise<number>((res, rej) => {
      const u = new URL(s.origin);
      const req = http.request({ host: u.hostname, port: u.port, method: "POST", path: "/api/audit", headers: { "content-type": "application/json", "transfer-encoding": "chunked" } }, (r) => {
        r.resume();
        res(r.statusCode ?? 0);
      });
      req.on("error", rej);
      for (let i = 0; i < 5; i++) req.write("a".repeat(1000));
      req.end();
    });
    expect(r2).toBe(413);
  });

  it("2 KB exactly is accepted (limit is inclusive)", async () => {
    const s = await start({ allowLocal: true, auditFn: async () => report });
    const url = fixture.origin + "/?" + "q".repeat(2048 - JSON.stringify({ url: fixture.origin + "/?" }).length);
    const body = JSON.stringify({ url });
    expect(Buffer.byteLength(body)).toBe(2048);
    expect((await post(s, body)).status).toBe(200);
  });

  it("415 for non-JSON or missing content-type; +json is accepted", async () => {
    const s = await start({ allowLocal: true, auditFn: async () => report });
    for (const ct of ["application/x-www-form-urlencoded", "text/plain", "multipart/form-data; boundary=x"]) {
      const r = await post(s, "url=https://example.com", { "content-type": ct });
      expect(r.status, ct).toBe(415);
      expect(await r.json()).toMatchObject({ error: "unsupported_media_type" });
    }
    expect((await raw(s, "POST", "/api/audit", '{"url":"x"}')).status).toBe(415);
    expect((await post(s, { url: fixture.origin }, { "content-type": "application/merge-patch+json; charset=utf-8" })).status).toBe(200);
  });

  it("400 invalid_url for invalid JSON, non-object bodies and bad urls", async () => {
    const s = await start({ allowLocal: true, auditFn: async () => report });
    for (const b of ["{", "[]", "null", '"https://example.com"', JSON.stringify({ url: "" }), JSON.stringify({ url: ["https://x.com"] })]) {
      const r = await post(s, b);
      expect(r.status, b).toBe(400);
      expect(await r.json()).toMatchObject({ error: "invalid_url" });
    }
  });

  it("405 for GET /api/audit", async () => {
    const s = await start();
    const r = await fetch(`${s.origin}/api/audit`);
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
  });

  it("429 busy when 2 audits are already in flight; the slot frees afterwards", async () => {
    const g = gatedAudit();
    const s = await start({ allowLocal: true, auditFn: g.fn });
    const a = post(s, { url: fixture.origin });
    const b = post(s, { url: fixture.origin });
    await until(() => g.calls === 2);
    const c = await post(s, { url: fixture.origin });
    expect(c.status).toBe(429);
    expect(await c.json()).toMatchObject({ error: "busy" });
    expect(g.calls).toBe(2); // rejected request never started an audit
    g.release();
    expect((await a).status).toBe(200);
    expect((await b).status).toBe(200);
    const d = post(s, { url: fixture.origin });
    await until(() => g.calls === 3);
    g.release();
    expect((await d).status).toBe(200);
  });

  it("504 when the whole audit exceeds the deadline; the slot is held until the audit really ends", async () => {
    const g = gatedAudit();
    const s = await start({ allowLocal: true, auditFn: g.fn, auditTimeoutMs: 100, maxInFlight: 1 });
    const r = await post(s, { url: fixture.origin });
    expect(r.status).toBe(504);
    expect(await r.json()).toMatchObject({ error: "timeout" });
    expect((await post(s, { url: fixture.origin })).status).toBe(429); // first audit still running
    g.release();
    await new Promise((res) => setTimeout(res, 20));
    const ok = post(s, { url: fixture.origin });
    await until(() => g.calls === 2);
    g.release();
    expect((await ok).status).toBe(200);
  });

  it("502 unreachable passes the AuditError message and status", async () => {
    const s = await start({ allowLocal: true, auditFn: async () => Promise.reject(new AuditError("https://x.test/ returned 403 Forbidden — blocked.", 403)) });
    const r = await post(s, { url: "https://x.test/" });
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: "unreachable", message: "https://x.test/ returned 403 Forbidden — blocked.", status: 403 });
  });

  it("500 internal without a stack trace", async () => {
    const s = await start({ allowLocal: true, auditFn: async () => Promise.reject(new TypeError("secret detail at /Users/x/src/a.ts:1")) });
    const orig = console.error;
    console.error = () => undefined;
    try {
      const r = await post(s, { url: "https://x.test/" });
      expect(r.status).toBe(500);
      const text = await r.text();
      expect(JSON.parse(text)).toEqual({ error: "internal", message: "Unexpected error while auditing." });
      expect(text).not.toMatch(/secret|\/Users|at /);
    } finally {
      console.error = orig;
    }
  });

  it("public mode: blocked_url for private targets, before any audit runs", async () => {
    let calls = 0;
    const s = await start({ allowLocal: false, auditFn: async () => (calls++, report) });
    for (const url of ["https://intranet.test/", "http://169.254.169.254/", "http://[::ffff:10.0.0.1]/", "https://public.test:8080/", fixture.origin]) {
      const r = await post(s, { url });
      expect(r.status, url).toBe(400);
      expect(await r.json(), url).toMatchObject({ error: "blocked_url" });
    }
    expect(calls).toBe(0);
    expect((await post(s, { url: "https://public.test/" })).status).toBe(200);
    expect(calls).toBe(1);
  });

  it("passes allowPrivate to the audit (public: false, --allow-local: true)", async () => {
    const seen: (boolean | undefined)[] = [];
    const fn: ServerOptions["auditFn"] = async (_u, o) => (seen.push(o.allowPrivate), report);
    const pubS = await start({ allowLocal: false, auditFn: fn });
    const locS = await start({ allowLocal: true, auditFn: fn });
    await post(pubS, { url: "https://public.test/" });
    await post(locS, { url: fixture.origin });
    expect(seen).toEqual([false, true]);
  });
});

describe("static files, headers and other routes", () => {
  it("security headers on JSON and HTML; CSP only on HTML", async () => {
    const s = await start();
    const page = await fetch(s.origin + "/");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toBe(CSP);
    expect(CSP).toContain("default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; script-src 'self'");
    for (const r of [page, await fetch(s.origin + "/api/health"), await fetch(s.origin + "/app.js")]) {
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
    expect((await fetch(s.origin + "/app.js")).headers.get("content-type")).toMatch(/text\/javascript/);
  });

  it("health", async () => {
    const s = await start();
    const r = await fetch(s.origin + "/api/health");
    expect(await r.json()).toEqual({ ok: true, name: TOOL_NAME, version: TOOL_VERSION });
  });

  it("is path-traversal safe", async () => {
    const s = await start();
    for (const p of ["/../package.json", "/..%2fpackage.json", "/%2e%2e/package.json", "/%2e%2e%2fsrc%2fserver.ts", "/..\\package.json", "/%00index.html", "/%E0%A4%A", "//etc/passwd", "/web/../../package.json"]) {
      const r = await raw(s, "GET", p);
      expect(r.status, p).toBe(404);
      expect(r.body, p).not.toMatch(/"devDependencies"|startServer/);
    }
  });

  it("unknown paths → 404 JSON", async () => {
    const s = await start();
    const r = await fetch(s.origin + "/nope");
    expect(r.status).toBe(404);
    expect(await r.json()).toMatchObject({ error: "not_found" });
    expect((await fetch(s.origin + "/api/nope")).status).toBe(404);
  });

  it("GET /report renders the report HTML, or an escaped HTML error page", async () => {
    const s = await start({ allowLocal: true, auditFn: async () => report });
    const ok = await fetch(`${s.origin}/report?url=${encodeURIComponent(fixture.origin)}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toMatch(/text\/html/);
    expect(ok.headers.get("content-security-policy")).toBe(CSP);
    expect(await ok.text()).toMatch(/^<!doctype html>/i);

    const bad = await fetch(`${s.origin}/report?url=${encodeURIComponent("ftp://<script>x</script>")}`);
    expect(bad.status).toBe(400);
    const html = await bad.text();
    expect(html).toMatch(/Audit failed/);
    expect(html).not.toContain("<script>x");
  });
});
