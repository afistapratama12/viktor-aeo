/** Report metadata reflects what was actually sent. Owner: Lead engineer. */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "../src/audit.js";
import { USER_AGENT } from "../src/constants.js";

let origin = "";
const seen: string[] = [];
const server = http.createServer((req, res) => {
  seen.push(String(req.headers["user-agent"]));
  if (req.url === "/") res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>t</title><main><h1>Hi</h1></main>");
  else res.writeHead(404).end();
});

beforeAll(() => new Promise<void>((r) => server.listen(0, "127.0.0.1", () => ((origin = `http://localhost:${(server.address() as AddressInfo).port}`), r()))));
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("meta.userAgent", () => {
  it("records a custom user agent, and it is the one the server received", async () => {
    seen.length = 0;
    const r = await audit(origin + "/", { allowPrivate: true, userAgent: "custom-ua/9" });
    expect(r.meta.userAgent).toBe("custom-ua/9");
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set(["custom-ua/9"]));
  });

  it("defaults to USER_AGENT (with the repo URL) when none is given", async () => {
    seen.length = 0;
    const r = await audit(origin + "/", { allowPrivate: true });
    expect(r.meta.userAgent).toBe(USER_AGENT);
    expect(USER_AGENT).toContain("github.com/afistapratama12/viktor-aeo");
    expect(new Set(seen)).toEqual(new Set([USER_AGENT]));
  });
});
