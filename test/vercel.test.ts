/** Vercel entry: public mode is hard-wired, limits, no leaks. Owner: Full-stack engineer. */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildReport } from "../src/audit.js";
import { fetchSite } from "../src/fetch.js";
import { CSP, PUBLIC_RATE_LIMIT } from "../src/handler.js";
import type { Report } from "../src/types.js";
import { isPrivateAddress, type Resolver } from "../src/url-guard.js";
import { serveFixture } from "../scripts/serve-fixtures.js";

const ROOT = path.resolve(import.meta.dirname, "..");
type Entry = { fetch(request: Request): Promise<Response> };
let entry: Entry;
let createVercelHandler: typeof import("../src/vercel.js").createVercelHandler;
let fixture: { origin: string; close: () => Promise<void> };
let ipSeq = 0;
const nextIp = () => `203.0.113.${++ipSeq}`;

const post = (h: Entry, body: unknown, headers: Record<string, string> = {}) =>
  h.fetch(
    new Request("https://viktor-aeo.vercel.app/api/audit", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": nextIp(), ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const get = (h: Entry, pathAndQuery: string, headers: Record<string, string> = {}) =>
  h.fetch(new Request(`https://viktor-aeo.vercel.app${pathAndQuery}`, { headers: { "x-forwarded-for": nextIp(), ...headers } }));

beforeAll(async () => {
  // The flag that unlocks local targets for `npm run dev:local` must have no effect on Vercel.
  process.env.VIKTOR_AEO_ALLOW_LOCAL = "1";
  const mod = await import("../src/vercel.js");
  entry = mod.default;
  createVercelHandler = mod.createVercelHandler;
  fixture = await serveFixture("good");
});
afterAll(async () => {
  delete process.env.VIKTOR_AEO_ALLOW_LOCAL;
  await fixture.close();
});

describe("api/*.js entry files", () => {
  for (const name of ["audit", "health", "report"])
    it(`api/${name}.js only re-exports dist/vercel.js (no env, no options)`, () => {
      const src = fs.readFileSync(path.join(ROOT, "api", `${name}.js`), "utf8");
      const code = src.replace(/^\s*\/\/.*$/gm, "").trim();
      expect(code).toBe('export { default } from "../dist/vercel.js";');
      expect(src).not.toMatch(/process|env|allowLocal|ALLOW_LOCAL/);
    });
  it("src/vercel.ts never reads env and hard-wires allowLocal: false", () => {
    const src = fs.readFileSync(path.join(ROOT, "src", "vercel.ts"), "utf8");
    expect(src).not.toMatch(/process\.env|ALLOW_LOCAL/);
    expect(src).toMatch(/allowLocal: false/);
  });
});

describe("public mode is hard-wired (VIKTOR_AEO_ALLOW_LOCAL=1 is set)", () => {
  const blocked = [
    "http://localhost/",
    "http://127.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.1/",
    "http://[::1]/",
    "https://example.com:8080/",
    "http://foo.localhost/",
    "http://[::ffff:127.0.0.1]/",
  ];
  it("POST /api/audit → 400 blocked_url for local, private, metadata and non-standard-port targets", async () => {
    expect(process.env.VIKTOR_AEO_ALLOW_LOCAL).toBe("1");
    for (const url of [...blocked, fixture.origin + "/"]) {
      const r = await post(entry, { url });
      expect(r.status, url).toBe(400);
      expect(((await r.json()) as { error: string }).error, url).toBe("blocked_url");
    }
  });
  it("no header or query can switch it on", async () => {
    const r = await post(entry, { url: "http://127.0.0.1/", allowLocal: true }, { "x-allow-local": "1", "x-viktor-aeo-allow-local": "1" });
    expect(r.status).toBe(400);
    const q = await get(entry, `/report?url=${encodeURIComponent("http://127.0.0.1/")}&allowLocal=1&allow-local=1`);
    expect(q.status).toBe(400);
    expect(await q.text()).toMatch(/Audit failed/);
  });
  it("GET /report and the rewritten /api/report path are blocked the same way (HTML error page)", async () => {
    for (const p of ["/report", "/api/report"]) {
      const r = await get(entry, `${p}?url=${encodeURIComponent("http://169.254.169.254/")}`);
      expect(r.status, p).toBe(400);
      expect(r.headers.get("content-type")).toMatch(/text\/html/);
      expect(r.headers.get("content-security-policy")).toBe(CSP);
    }
  });

  describe("a public URL that redirects to an internal address → 400 blocked_url", () => {
    let redirector: http.Server;
    let redirectorOrigin = "";
    const seen: { allowPrivate?: boolean }[] = [];
    beforeAll(async () => {
      redirector = http.createServer((_q, res) => void res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }).end());
      await new Promise<void>((r) => redirector.listen(0, "127.0.0.1", () => r()));
      redirectorOrigin = `http://127.0.0.1:${(redirector.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise<void>((r) => redirector.close(() => r())));

    it("with the real fetch guard and the options the entry passes", async () => {
      // "public.test" passes the up-front guard (fake public DNS). The audit then hits a test server that 302s
      // to the metadata IP. Only 127.0.0.1 (the test server itself) is treated as public by the fetch seam.
      const resolve: Resolver = async (h) => {
        if (h !== "public.test") throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
        return [{ address: "93.184.216.34", family: 4 }];
      };
      const h = createVercelHandler({
        resolve,
        auditFn: async (_url, opts) => {
          seen.push({ allowPrivate: opts.allowPrivate });
          const site = await fetchSite(redirectorOrigin + "/", opts, { isBlockedAddress: (ip) => ip !== "127.0.0.1" && isPrivateAddress(ip) });
          return buildReport(site);
        },
      });
      const r = await post(h, { url: "https://public.test/" });
      expect(r.status).toBe(400);
      const b = (await r.json()) as { error: string; message: string };
      expect(b.error).toBe("blocked_url");
      expect(b.message).toMatch(/blocked: 169\.254\.169\.254 is a local or private address/);
      expect(seen).toEqual([{ allowPrivate: false }]);
    });
  });
});

describe("Vercel limits", () => {
  it("default entry applies the public per-IP limit (10 / 60 s) → 429 rate_limited + Retry-After", async () => {
    expect(PUBLIC_RATE_LIMIT).toEqual({ max: 10, windowMs: 60_000 });
    const ip = "198.51.100.77";
    for (let i = 0; i < 10; i++) expect((await post(entry, { url: "http://10.0.0.1/" }, { "x-forwarded-for": ip })).status).toBe(400);
    const r = await post(entry, { url: "http://10.0.0.1/" }, { "x-forwarded-for": ip });
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await r.json()).toMatchObject({ error: "rate_limited", retryAfter: expect.any(Number) });
    expect((await post(entry, { url: "http://10.0.0.1/" }, { "x-forwarded-for": "198.51.100.78" })).status).toBe(400); // other client unaffected
  });

  it("uses the first x-forwarded-for value, then x-real-ip; the window resets", async () => {
    let t = 1_000_000;
    const report = {} as Report;
    const h = createVercelHandler({ rateLimit: { max: 2, windowMs: 60_000 }, now: () => t, auditFn: async () => report, resolve: async () => [{ address: "93.184.216.34", family: 4 }] });
    const body = { url: "https://public.test/" };
    const xff = { "x-forwarded-for": "192.0.2.10, 10.0.0.1, 10.0.0.2" };
    expect((await post(h, body, xff)).status).not.toBe(429);
    expect((await post(h, body, { "x-forwarded-for": "192.0.2.10" })).status).not.toBe(429);
    const limited = await post(h, body, xff);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
    t += 30_000;
    expect((await post(h, body, xff)).headers.get("retry-after")).toBe("30");
    t += 30_001;
    expect((await post(h, body, xff)).status).not.toBe(429);
    const real = (ip: string) => h.fetch(new Request("https://x/api/audit", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify(body) }));
    await real("192.0.2.99");
    await real("192.0.2.99");
    expect((await real("192.0.2.99")).status).toBe(429);
  });

  it("413 over 2 KB, 415 for non-JSON, 405 for GET /api/audit, health OK", async () => {
    expect((await post(entry, { url: "https://example.com/" + "a".repeat(3000) })).status).toBe(413);
    expect((await post(entry, "url=x", { "content-type": "application/x-www-form-urlencoded" })).status).toBe(415);
    expect((await get(entry, "/api/audit")).status).toBe(405);
    const h = await get(entry, "/api/health");
    expect(h.status).toBe(200);
    expect(h.headers.get("x-content-type-options")).toBe("nosniff");
    expect(h.headers.get("cache-control")).toBe("no-store");
  });
});

describe("errors never leak paths, env or stack traces", () => {
  const secret = "/Users/someone/project/src/secret.ts";
  process.env.VIKTOR_AEO_TEST_SECRET = "sk-test-do-not-leak";
  const boom = () => {
    const e = new Error(`ENOENT: open '${secret}' token=${process.env.VIKTOR_AEO_TEST_SECRET}`);
    e.stack = `Error: boom\n    at run (${secret}:12:3)`;
    throw e;
  };
  const leaks = (text: string) => /\/Users\/|secret\.ts|sk-test|at run|ENOENT|stack/i.test(text);

  it("500 JSON and 500 HTML bodies are generic", async () => {
    const h = createVercelHandler({ auditFn: async () => boom(), resolve: async () => [{ address: "93.184.216.34", family: 4 }] });
    const orig = console.error;
    console.error = () => undefined;
    try {
      const a = await post(h, { url: "https://public.test/" });
      expect(a.status).toBe(500);
      const aText = await a.text();
      expect(JSON.parse(aText)).toEqual({ error: "internal", message: "Unexpected error while auditing." });
      expect(leaks(aText)).toBe(false);
      const b = await get(h, "/report?url=https://public.test/");
      expect(b.status).toBe(500);
      const bText = await b.text();
      expect(bText).toMatch(/Unexpected error while auditing\./);
      expect(leaks(bText)).toBe(false);
    } finally {
      console.error = orig;
    }
  });

  it("a malformed request is a generic 4xx/404, never a crash", async () => {
    for (const r of [await get(entry, "/api/%E0%A4%A"), await get(entry, "/../../etc/passwd"), await post(entry, "{")]) {
      expect(r.status).toBeLessThan(500);
      expect(leaks(await r.text())).toBe(false);
    }
  });
});
