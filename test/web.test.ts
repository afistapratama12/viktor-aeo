/** Web API ↔ CLI parity + API contract. Owner: Lead engineer. Spec: docs/WEB.md. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "../src/audit.js";
import { startServer } from "../src/server.js";
import { URL_GUARD_STUB } from "../src/url-guard.js";
import { serveFixture } from "../scripts/serve-fixtures.js";
import type { Report } from "../src/types.js";

type Srv = { origin: string; close: () => Promise<void> };
const fixtures: Record<string, Srv> = {};
let local: Srv; // --allow-local
let pub: Srv; // public mode

const post = (srv: Srv, body: unknown, headers: Record<string, string> = { "content-type": "application/json" }) =>
  fetch(`${srv.origin}/api/audit`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
const comparable = (r: Report) => ({ score: r.score, grade: r.grade, categories: r.categories, checks: r.checks, finalUrl: r.finalUrl });

beforeAll(async () => {
  for (const n of ["good", "medium", "bad"]) fixtures[n] = await serveFixture(n);
  local = await startServer({ port: 0, allowLocal: true });
  pub = await startServer({ port: 0, allowLocal: false });
});
afterAll(async () => {
  await Promise.all([...Object.values(fixtures), local, pub].map((s) => s.close()));
});

describe("web API", () => {
  for (const n of ["good", "medium", "bad"]) {
    it(`${n}: API result is identical to the CLI core`, async () => {
      const url = fixtures[n]!.origin + "/";
      const res = await post(local, { url });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { report: Report; html: string };
      const cli = await audit(url, { allowPrivate: true });
      expect(comparable(body.report)).toEqual(comparable(cli));
      expect(body.html).toMatch(/^<!doctype html>/i);
      expect(body.html).toContain(String(body.report.score));
    });
  }

  it("serves the web page and health", async () => {
    const page = await fetch(local.origin + "/");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toMatch(/text\/html/);
    expect(await page.text()).toMatch(/Audit/);
    expect((await fetch(local.origin + "/api/health")).status).toBe(200);
    expect((await fetch(local.origin + "/../package.json")).status).toBe(404);
  });

  it("rejects bad input with 400 invalid_url", async () => {
    for (const body of [{}, { url: 42 }, { url: "ftp://example.com" }, { url: "http://exa mple.com" }, "not json"]) {
      const res = await post(local, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("invalid_url");
    }
  });

  it("unreachable target → 502 unreachable with a message", async () => {
    const res = await post(local, { url: "http://127.0.0.1:9/" });
    expect(res.status).toBe(502);
    const b = (await res.json()) as { error: string; message: string };
    expect(b.error).toBe("unreachable");
    expect(b.message.length).toBeGreaterThan(5);
  });
});

describe.runIf(!URL_GUARD_STUB)("web API security (public mode)", () => {
  it("blocks localhost, private and metadata targets", async () => {
    for (const url of [fixtures.good!.origin, "http://127.0.0.1/", "http://10.0.0.1/", "http://192.168.1.1/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://foo.localhost/"]) {
      const res = await post(pub, { url });
      expect(res.status, url).toBe(400);
      expect(((await res.json()) as { error: string }).error, url).toBe("blocked_url");
    }
  });

  it("rejects credentials in URL, oversized and non-JSON bodies", async () => {
    expect((await post(pub, { url: "https://user:pass@example.com/" })).status).toBe(400);
    expect((await post(pub, { url: "https://example.com/" + "a".repeat(3000) })).status).toBe(413);
    expect((await post(pub, "url=https://example.com", { "content-type": "application/x-www-form-urlencoded" })).status).toBe(415);
  });
});
