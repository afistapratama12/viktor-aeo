/** Shared handler: routing, rate-limit bounds, local IP source. Owner: Full-stack engineer. */
import { afterAll, describe, expect, it } from "vitest";
import { createHandler, MAX_TRACKED_CLIENTS } from "../src/handler.js";
import { startServer } from "../src/server.js";
import type { Report } from "../src/types.js";

const report = {} as Report;
const ok = async () => report;
const auditReq = (ip?: string) => [new Request("http://x/api/audit", { method: "POST", headers: { "content-type": "application/json" }, body: '{"url":"http://localhost:1/"}' }), { clientIp: ip }] as const;
const toClose: { close: () => Promise<void> }[] = [];
afterAll(() => Promise.all(toClose.map((s) => s.close())));

describe("handler routing", () => {
  const h = createHandler({ allowLocal: true, auditFn: ok });
  it("accepts trailing slashes and /api/report as an alias of /report", async () => {
    expect((await h(new Request("http://x/api/health/"))).status).toBe(200);
    const a = await h(new Request("http://x/report?url=http%3A%2F%2Flocalhost%3A1%2F"));
    const b = await h(new Request("http://x/api/report?url=http%3A%2F%2Flocalhost%3A1%2F"));
    expect([a.status, b.status]).toEqual([500, 500]); // empty fake report can't render: generic error page, same on both paths
    expect((await h(new Request("http://x/nope"))).status).toBe(404);
    expect((await h(new Request("http://x/api/health", { method: "DELETE" }))).status).toBe(404);
  });
  it("allowLocal defaults to false (only an explicit true opens local targets)", async () => {
    const pub = createHandler({ auditFn: ok });
    expect((await pub(...auditReq())).status).toBe(400);
  });
});

describe("rate limiter", () => {
  it("is off by default; when on, keys by client IP and stays bounded", async () => {
    const off = createHandler({ allowLocal: true, auditFn: ok, maxInFlight: 100 });
    for (let i = 0; i < 30; i++) expect((await off(...auditReq("1.1.1.1"))).status).not.toBe(429);

    let t = 0;
    const on = createHandler({ allowLocal: true, auditFn: ok, maxInFlight: 100, rateLimit: { max: 1, windowMs: 1000 }, now: () => t });
    for (let i = 0; i < MAX_TRACKED_CLIENTS + 50; i++) await on(...auditReq(`ip-${i}`)); // fills and evicts without throwing
    expect((await on(...auditReq("ip-last"))).status).not.toBe(429);
    expect((await on(...auditReq("ip-last"))).status).toBe(429);
    t = 1000;
    expect((await on(...auditReq("ip-last"))).status).not.toBe(429);
  });

  it("local server keys by socket address and ignores a spoofed x-forwarded-for", async () => {
    const s = await startServer({ port: 0, allowLocal: true, auditFn: ok, rateLimit: { max: 1, windowMs: 60_000 } });
    toClose.push(s);
    const send = (xff: string) =>
      fetch(`${s.origin}/api/audit`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": xff }, body: '{"url":"http://localhost:1/"}' });
    expect((await send("1.1.1.1")).status).not.toBe(429);
    expect((await send("2.2.2.2")).status).toBe(429);
  });
});
