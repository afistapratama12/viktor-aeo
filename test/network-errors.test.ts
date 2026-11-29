/** Human-readable network failures: no raw error codes in user-facing text. Owner: Full-stack engineer. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { audit } from "../src/audit.js";
import { main } from "../src/cli.js";
import { AuditError, classifyNetworkError, fetchSite, homeFailureMessage, type NetFailure } from "../src/fetch.js";
import { createHandler } from "../src/handler.js";
import type { Resolver } from "../src/url-guard.js";

const RAW = /E[A-Z]{3,}|getaddrinfo/;
const errno = (code: string, message = `${code} something`, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), { code, ...extra });

async function auditError(p: Promise<unknown>): Promise<AuditError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AuditError) return e;
    throw e;
  }
  throw new Error("expected AuditError");
}

/** Fake DNS that fails like the production case (getaddrinfo EBUSY), used through the guarded lookup. */
const failingDns = (code: string): Resolver => async (h) => {
  throw Object.assign(new Error(`getaddrinfo ${code} ${h}`), { code, syscall: "getaddrinfo", hostname: h });
};

describe("classifyNetworkError", () => {
  const cases: [string, unknown, NetFailure][] = [
    ["ENOTFOUND", errno("ENOTFOUND", "getaddrinfo ENOTFOUND x.invalid", { syscall: "getaddrinfo" }), "dns"],
    ["EAI_AGAIN", errno("EAI_AGAIN", "getaddrinfo EAI_AGAIN x.test", { syscall: "getaddrinfo" }), "dns"],
    ["EBUSY from getaddrinfo (production case)", errno("EBUSY", "getaddrinfo EBUSY nonexistent-domain-viktor-aeo-test.invalid", { syscall: "getaddrinfo" }), "dns"],
    ["c-ares ENODATA", errno("ENODATA", "queryA ENODATA x.test", { syscall: "queryA" }), "dns"],
    ["ECONNREFUSED", errno("ECONNREFUSED", "connect ECONNREFUSED 1.2.3.4:443"), "refused"],
    ["ECONNRESET / socket hang up", errno("ECONNRESET", "socket hang up"), "refused"],
    ["AbortSignal.timeout", Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }), "timeout"],
    ["ETIMEDOUT", errno("ETIMEDOUT", "connect ETIMEDOUT 1.2.3.4:443"), "timeout"],
    ["expired cert", errno("CERT_HAS_EXPIRED", "certificate has expired"), "certificate"],
    ["self-signed", errno("DEPTH_ZERO_SELF_SIGNED_CERT", "self-signed certificate"), "certificate"],
    ["wrong host", errno("ERR_TLS_CERT_ALTNAME_INVALID", "Hostname/IP does not match certificate's altnames"), "certificate"],
    ["TLS handshake", errno("ERR_SSL_WRONG_VERSION_NUMBER", "ssl3_get_record:wrong version number"), "tls"],
    ["wrapped cause", Object.assign(new TypeError("fetch failed"), { cause: errno("ECONNREFUSED") }), "refused"],
    ["guard refusal", errno("EBLOCKED", "blocked: x resolves to private address 10.0.0.1"), "blocked"],
    ["unknown", errno("EHOSTUNREACH", "connect EHOSTUNREACH 1.2.3.4:443"), "other"],
    ["non-error", "boom", "other"],
  ];
  for (const [name, e, kind] of cases) it(`${name} → ${kind}`, () => expect(classifyNetworkError(e)).toBe(kind));
});

describe("home failure messages", () => {
  it("are plain sentences with no raw codes, one per category", () => {
    const expected: Record<string, string> = {
      dns: "We couldn't find the site example.invalid. Check the spelling of the address.",
      refused: "example.invalid refused the connection. The site may be down.",
      timeout: "example.invalid didn't respond within 10 seconds.",
      certificate: "example.invalid has an invalid HTTPS certificate, so it can't be audited safely.",
      tls: "example.invalid couldn't set up a secure HTTPS connection, so it can't be audited safely.",
      redirects: "example.invalid redirected too many times (more than 5), so it can't be audited.",
      other: "We couldn't reach example.invalid. Check the address and try again.",
    };
    for (const [kind, msg] of Object.entries(expected)) {
      const m = homeFailureMessage(kind as NetFailure, "example.invalid", 10_000);
      expect(m, kind).toBe(msg);
      expect(m, kind).not.toMatch(RAW);
    }
    expect(homeFailureMessage("timeout", "a.test", 1000)).toBe("a.test didn't respond within 1 second.");
  });

  it("DNS failure (the production getaddrinfo EBUSY case) → plain message; raw cause kept only on .cause", async () => {
    const e = await auditError(fetchSite("https://nonexistent-domain-viktor-aeo-test.invalid/", { allowPrivate: false }, { resolve: failingDns("EBUSY") }));
    expect(e.message).toBe("We couldn't find the site nonexistent-domain-viktor-aeo-test.invalid. Check the spelling of the address.");
    expect(e.message).not.toMatch(RAW);
    expect(e.status).toBe(0);
    expect(e.code).toBeUndefined();
    expect(String((e.cause as Error).message)).toMatch(/getaddrinfo EBUSY/);
  });

  it("refused (real closed port)", async () => {
    expect((await auditError(fetchSite("http://127.0.0.1:9/", { allowPrivate: true }))).message).toBe("127.0.0.1:9 refused the connection. The site may be down.");
  });

  it("invalid HTTPS certificate (self-signed test server)", async (ctx) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vk-tls-"));
    try {
      try {
        execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "k.pem"), "-out", path.join(dir, "c.pem"), "-days", "2", "-subj", "/CN=localhost"], { stdio: "ignore" });
      } catch {
        ctx.skip(); // no openssl binary: the classification unit tests above still cover certificate errors
      }
      const srv = https.createServer({ key: fs.readFileSync(path.join(dir, "k.pem")), cert: fs.readFileSync(path.join(dir, "c.pem")) }, (_q, res) => res.end("<html></html>"));
      await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
      try {
        const port = (srv.address() as AddressInfo).port;
        const e = await auditError(fetchSite(`https://localhost:${port}/`, { allowPrivate: true }));
        expect(e.message).toBe(`localhost:${port} has an invalid HTTPS certificate, so it can't be audited safely.`);
      } finally {
        await new Promise<void>((r) => srv.close(() => r()));
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("blocked/private-address messages and the blocked code are unchanged", async () => {
    const e = await auditError(fetchSite("http://169.254.169.254/", { allowPrivate: false }));
    expect(e.message).toBe("Could not reach http://169.254.169.254/: blocked: 169.254.169.254 is a local or private address");
    expect(e.code).toBe("blocked");
  });

  it("key-page warnings and check evidence carry plain phrases, not raw codes", async () => {
    const srv = http.createServer((req, res) => {
      if (req.url === "/docs") return void req.socket.destroy(); // ECONNRESET for this key page
      res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>t</title><a href="/docs">Docs</a>`);
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    try {
      const origin = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const report = await audit(origin + "/", { allowPrivate: true });
      expect(report.meta.warnings).toContain(`docs page ${origin}/docs failed: the server refused or dropped the connection`);
      expect(JSON.stringify(report)).not.toMatch(RAW);
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });
});

describe("transports", () => {
  it("API 502 body has the plain message and no raw codes", async () => {
    const h = createHandler({ allowLocal: true });
    const r = await h(new Request("http://x/api/audit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: "http://127.0.0.1:9/" }) }));
    expect(r.status).toBe(502);
    const text = await r.text();
    expect(JSON.parse(text)).toEqual({ error: "unreachable", message: "127.0.0.1:9 refused the connection. The site may be down.", status: 0 });
    expect(text).not.toMatch(RAW);
  });

  it("CLI prints the plain message and exits 3", async () => {
    const lines: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void lines.push(a.join(" "));
    try {
      expect(await main(["http://127.0.0.1:9/", "--out", os.tmpdir(), "--quiet"])).toBe(3);
    } finally {
      console.error = orig;
    }
    expect(lines.join("\n")).toContain("127.0.0.1:9 refused the connection. The site may be down.");
    expect(lines.join("\n")).not.toMatch(RAW);
  });
});
