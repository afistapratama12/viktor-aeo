import { describe, expect, it } from "vitest";
import { assertAuditableUrl, guardedLookup, isBlockedHostname, isPrivateAddress, MAX_URL_LENGTH, UrlRejectedError, type Resolver } from "../src/url-guard.js";

/** Fake DNS: no real lookups in this file. */
const DNS: Record<string, string[]> = {
  "example.com": ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"],
  "public.test": ["8.8.8.8"],
  "intranet.test": ["10.1.2.3"],
  "metadata.test": ["169.254.169.254"],
  "mixed.test": ["8.8.8.8", "192.168.0.10"], // one bad address is enough to block
  "v6-ula.test": ["fd12:3456::1"],
  "v6-mapped.test": ["::ffff:127.0.0.1"],
  "v6-mapped-public.test": ["::ffff:8.8.8.8"],
  "cgnat.test": ["100.64.1.1"],
};
const calls: string[] = [];
const resolve: Resolver = async (h) => {
  calls.push(h);
  const a = DNS[h];
  if (!a) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${h}`), { code: "ENOTFOUND" });
  return a.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
};

async function rejection(input: string, allowPrivate = false): Promise<UrlRejectedError> {
  try {
    await assertAuditableUrl(input, { allowPrivate, resolve });
  } catch (e) {
    if (e instanceof UrlRejectedError) return e;
    throw e;
  }
  throw new Error(`expected ${input} to be rejected`);
}

describe("isPrivateAddress", () => {
  const blocked = [
    "127.0.0.1", "127.255.255.254", "10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.1",
    "169.254.169.254", "169.254.0.1", "100.64.0.1", "100.127.255.255", "0.0.0.0", "0.1.2.3",
    "224.0.0.1", "239.255.255.250", "255.255.255.255",
    "::", "::1", "fc00::1", "fd00:ec2::254", "fe80::1", "fe80::1%en0", "ff02::1",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "::ffff:a9fe:a9fe", "::127.0.0.1",
    "64:ff9b::a9fe:a9fe", "64:ff9b::10.0.0.1", "2002:c0a8:0101::1", "[::1]",
  ];
  const allowed = ["8.8.8.8", "93.184.216.34", "1.1.1.1", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:0808:0808::1"];
  for (const ip of blocked) it(`blocks ${ip}`, () => expect(isPrivateAddress(ip)).toBe(true));
  for (const ip of allowed) it(`allows ${ip}`, () => expect(isPrivateAddress(ip)).toBe(false));
  it("is false for non-IPs", () => expect(isPrivateAddress("example.com")).toBe(false));
});

describe("isBlockedHostname", () => {
  it("blocks local names and private literals", () => {
    for (const h of ["localhost", "LOCALHOST.", "foo.localhost", "printer.local", "db.internal", "metadata.google.internal", "127.0.0.1", "[::1]", ""]) expect(isBlockedHostname(h), h).toBe(true);
    for (const h of ["example.com", "localhost.example.com", "internal.example.com", "8.8.8.8"]) expect(isBlockedHostname(h), h).toBe(false);
  });
});

describe("assertAuditableUrl", () => {
  it("normalizes: trims and adds https://", async () => {
    expect((await assertAuditableUrl("  example.com/pricing ", { resolve })).href).toBe("https://example.com/pricing");
    expect((await assertAuditableUrl("http://EXAMPLE.com", { resolve })).href).toBe("http://example.com/");
  });

  it("invalid_url: empty, bad syntax, non-http(s), credentials, too long", async () => {
    for (const bad of ["", "   ", "http://exa mple.com", "http://", "ftp://example.com", "javascript://alert(1)", "file:///etc/passwd", "https://user:pass@example.com/", "https://user@example.com/", `https://example.com/${"a".repeat(MAX_URL_LENGTH)}`]) {
      const e = await rejection(bad);
      expect(e.code, bad).toBe("invalid_url");
    }
  });

  it("credentials and length are rejected even with allowPrivate", async () => {
    expect((await rejection("http://a:b@localhost/", true)).code).toBe("invalid_url");
    expect((await rejection(`http://localhost/${"a".repeat(3000)}`, true)).code).toBe("invalid_url");
  });

  it("blocked_url: local names and literal private IPs (IPv4, IPv6, mapped, decimal/hex IPv4 forms)", async () => {
    for (const u of [
      "http://localhost/", "http://foo.localhost/", "http://nas.local/", "http://metadata.google.internal/computeMetadata/v1/",
      "http://127.0.0.1/", "http://10.0.0.1/", "http://192.168.1.1/", "http://172.16.5.4/", "http://100.64.0.1/", "http://0.0.0.0/",
      "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://[fd00::1]/", "http://[fe80::1]/", "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:169.254.169.254]/", "http://2130706433/", "http://0x7f.0.0.1/", "http://017700000001/", "http://127.1/",
    ]) {
      const e = await rejection(u);
      expect(e.code, u).toBe("blocked_url");
    }
  });

  it("blocked_url: DNS names resolving to any private address", async () => {
    for (const h of ["intranet.test", "metadata.test", "mixed.test", "v6-ula.test", "v6-mapped.test", "cgnat.test"]) {
      const e = await rejection(`https://${h}/`);
      expect(e.code, h).toBe("blocked_url");
      expect(e.message).toMatch(/private address/);
    }
  });

  it("blocked_url: non-standard ports in public mode", async () => {
    expect((await rejection("https://example.com:8443/")).code).toBe("blocked_url");
    expect((await assertAuditableUrl("https://example.com:443/", { resolve })).href).toBe("https://example.com/");
    expect((await assertAuditableUrl("http://example.com:80/", { resolve })).href).toBe("http://example.com/");
  });

  it("allows public names and IPs", async () => {
    for (const u of ["https://example.com/", "https://public.test/", "http://8.8.8.8/", "https://v6-mapped-public.test/", "http://[2606:4700:4700::1111]/"])
      expect((await assertAuditableUrl(u, { resolve })).protocol).toMatch(/^https?:$/);
  });

  it("unresolvable names pass the guard (the fetch then fails with 502)", async () => {
    expect((await assertAuditableUrl("https://does-not-exist.test/", { resolve })).hostname).toBe("does-not-exist.test");
  });

  it("allowPrivate skips the network checks and does not resolve", async () => {
    calls.length = 0;
    expect((await assertAuditableUrl("http://localhost:4101/", { allowPrivate: true, resolve })).port).toBe("4101");
    expect((await assertAuditableUrl("http://10.0.0.1/", { allowPrivate: true, resolve })).hostname).toBe("10.0.0.1");
    expect(calls).toEqual([]);
  });
});

describe("guardedLookup (connect-time check used by fetch)", () => {
  const lookup = (host: string, options: object) =>
    new Promise<{ err: NodeJS.ErrnoException | null; address: unknown; family?: number }>((r) =>
      (guardedLookup(resolve) as unknown as (h: string, o: object, cb: (e: NodeJS.ErrnoException | null, a: unknown, f?: number) => void) => void)(host, options, (err, address, family) => r({ err, address, family })),
    );
  it("returns public addresses (single and all)", async () => {
    expect(await lookup("public.test", {})).toEqual({ err: null, address: "8.8.8.8", family: 4 });
    expect((await lookup("example.com", { all: true })).address).toHaveLength(2);
    expect((await lookup("example.com", { family: 6 })).address).toBe("2606:2800:220:1:248:1893:25c8:1946");
  });
  it("fails with EBLOCKED when any address is private", async () => {
    const r = await lookup("mixed.test", { all: true });
    expect(r.err?.code).toBe("EBLOCKED");
    expect(r.err?.message).toMatch(/192\.168\.0\.10/);
  });
  it("passes DNS errors through", async () => expect((await lookup("nope.test", {})).err?.code).toBe("ENOTFOUND"));
});
