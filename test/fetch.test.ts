import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, USER_AGENT } from "../src/constants.js";
import { AuditError, MAX_REQUESTS, discoverKeyPages, fetchSite, isLocalHost, isPrivateAddress, sitemapFromRobots } from "../src/fetch.js";

type Handler = (req: http.IncomingMessage, res: http.ServerResponse, origin: string) => void | Promise<void>;
interface TestServer {
  origin: string;
  hits: string[];
  maxInFlight: number;
  userAgents: string[];
  close: () => Promise<void>;
}
const open: TestServer[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((s) => s.close()));
});

/** These tests talk to a server on 127.0.0.1, so they opt in to local targets. */
const LOCAL = { allowPrivate: true } as const;
const page = (body: string, head = "<title>t</title>") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** routes: path → html string | handler. Unknown paths → 404 HTML. */
async function serve(routes: Record<string, string | Handler>): Promise<TestServer> {
  const state = { hits: [] as string[], inFlight: 0, maxInFlight: 0, userAgents: [] as string[] };
  const sockets = new Set<import("node:net").Socket>();
  const server = http.createServer(async (req, res) => {
    const origin = `http://${req.headers.host}`;
    state.hits.push(req.url ?? "/");
    state.userAgents.push(String(req.headers["user-agent"]));
    state.inFlight++;
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    res.on("close", () => state.inFlight--);
    const r = routes[req.url ?? "/"];
    if (typeof r === "function") return void (await r(req, res, origin));
    if (typeof r === "string") {
      const type = req.url!.endsWith(".txt") ? "text/plain" : req.url!.endsWith(".xml") ? "application/xml" : "text/html; charset=utf-8";
      return void res.writeHead(200, { "content-type": type }).end(r.replaceAll("{{ORIGIN}}", origin));
    }
    res.writeHead(404, { "content-type": "text/html" }).end("<!doctype html><h1>404</h1>");
  });
  server.on("connection", (s) => (sockets.add(s), s.on("close", () => sockets.delete(s))));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const s: TestServer = {
    origin,
    get hits() {
      return state.hits;
    },
    get maxInFlight() {
      return state.maxInFlight;
    },
    get userAgents() {
      return state.userAgents;
    },
    close: () =>
      new Promise((r) => {
        for (const so of sockets) so.destroy();
        server.close(() => r());
      }),
  };
  open.push(s);
  return s;
}

const errOf = async (p: Promise<unknown>): Promise<AuditError> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof AuditError) return e;
    throw e;
  }
  throw new Error("expected AuditError");
};

describe("discoverKeyPages", () => {
  const base = "https://acme.test/";
  it("picks the first match per role in KEY_PAGES order, by path or text", () => {
    const html = page(`
      <a href="/">Home</a>
      <a href="#top">Top</a>
      <a href="mailto:a@b.c">Mail</a>
      <a href="https://other.test/pricing">Pricing elsewhere</a>
      <a href="/about-us">About</a>
      <a href="/kontak">Hubungi kami</a>
      <a href="/plans#team">Plans</a>
      <a href="/pricing">Pricing again</a>
      <a href="/learn">Documentation</a>
      <a href="/help/">Help</a>`);
    expect(discoverKeyPages(html, base)).toEqual([
      { role: "pricing", url: "https://acme.test/plans" },
      { role: "docs", url: "https://acme.test/learn" },
      { role: "faq", url: "https://acme.test/help/" },
      { role: "contact", url: "https://acme.test/kontak" },
    ]);
  });
  it("never picks the same URL twice or the home page", () => {
    const html = page(`<a href="/">Pricing</a><a href="/support">Help and FAQ</a><a href="/support#x">Contact</a>`);
    expect(discoverKeyPages(html, base)).toEqual([{ role: "faq", url: "https://acme.test/support" }]);
  });
  it("respects the limit and tolerates junk hrefs", () => {
    const html = page(`<a href="http://[bad">x</a><a href="javascript:void(0)">Pricing</a><a href="/pricing">p</a><a href="/docs">d</a>`);
    expect(discoverKeyPages(html, base, 1)).toEqual([{ role: "pricing", url: "https://acme.test/pricing" }]);
    expect(discoverKeyPages("not html", base)).toEqual([]);
  });
});

describe("sitemapFromRobots", () => {
  it("returns the first same-origin Sitemap line", () => {
    const robots = "User-agent: *\nSitemap: https://cdn.other.test/s.xml\nsitemap:   https://acme.test/s1.xml\nSitemap: https://acme.test/s2.xml";
    expect(sitemapFromRobots(robots, "https://acme.test")).toBe("https://acme.test/s1.xml");
    expect(sitemapFromRobots("Sitemap: https://x.test/s.xml", "https://acme.test")).toBeNull();
  });
});

describe("isLocalHost / isPrivateAddress", () => {
  it("detects local hosts", () => {
    for (const h of ["localhost", "app.localhost", "127.0.0.1", "127.8.9.1", "[::1]", "0.0.0.0"]) expect(isLocalHost(h), h).toBe(true);
    for (const h of ["example.com", "10.0.0.1", "localhost.example.com"]) expect(isLocalHost(h), h).toBe(false);
  });
  it("detects private ranges", () => {
    for (const ip of ["10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "93.184.216.34", "2606:4700::1111", "example.com"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
});

describe("fetchSite", () => {
  const fullSite = {
    "/": page(`<a href="/pricing">Pricing</a><a href="/docs">Docs</a><a href="/faq">FAQ</a><a href="/contact">Contact</a><a href="/about">About</a>`),
    "/pricing": page("$9"),
    "/docs": page("docs"),
    "/faq": page("faq"),
    "/contact": page("contact"),
    "/about": page("about"),
    "/robots.txt": "User-agent: *\nAllow: /\nSitemap: {{ORIGIN}}/custom-sitemap.xml\n",
    "/custom-sitemap.xml": "<urlset><url><loc>{{ORIGIN}}/</loc></url></urlset>",
    "/sitemap.xml": "<urlset></urlset>",
    "/llms.txt": "# Acme\n",
  };

  it("fetches home, up to 4 key pages, robots, the robots sitemap and llms — ≤ 8 requests, ≤ 3 in flight", async () => {
    const slow: Record<string, string | Handler> = {};
    for (const [k, v] of Object.entries(fullSite))
      slow[k] = async (req, res, origin) => {
        await sleep(30);
        const type = k.endsWith(".txt") ? "text/plain" : k.endsWith(".xml") ? "application/xml" : "text/html";
        res.writeHead(200, { "content-type": type }).end(v.replaceAll("{{ORIGIN}}", origin));
      };
    const s = await serve(slow);
    const site = await fetchSite(s.origin + "/", LOCAL);
    expect(site.origin).toBe(s.origin);
    expect(site.isLocal).toBe(true);
    expect(site.pages.map((p) => p.role)).toEqual(["home", "pricing", "docs", "faq", "contact"]);
    expect(site.sitemap?.url).toBe(`${s.origin}/custom-sitemap.xml`);
    expect(site.robots?.status).toBe(200);
    expect(site.llms?.body).toBe("# Acme\n");
    expect(s.hits).toHaveLength(8);
    expect(s.hits).not.toContain("/about");
    expect(s.hits).not.toContain("/sitemap.xml");
    expect(s.hits.length).toBeLessThanOrEqual(MAX_REQUESTS);
    expect(s.maxInFlight).toBeLessThanOrEqual(3);
    expect(s.maxInFlight).toBeGreaterThan(1);
    expect(new Set(s.userAgents)).toEqual(new Set([USER_AGENT]));
    expect(site.warnings).toEqual([]);
  });

  it("falls back to /sitemap.xml, keeps 404s as results, and warns about failed key pages", async () => {
    const s = await serve({ "/": page(`<a href="/pricing">Pricing</a><a href="/docs">Docs</a>`), "/docs": page("d") });
    const site = await fetchSite(s.origin, LOCAL);
    expect(site.pages.map((p) => [p.role, p.status])).toEqual([
      ["home", 200],
      ["pricing", 404],
      ["docs", 200],
    ]);
    expect(site.robots?.status).toBe(404);
    expect(site.sitemap?.url).toBe(`${s.origin}/sitemap.xml`);
    expect(site.sitemap?.status).toBe(404);
    expect(site.llms?.status).toBe(404);
    expect(site.warnings).toEqual([`pricing page ${s.origin}/pricing returned 404`]);
  });

  it("follows redirects and uses the final origin", async () => {
    const target = await serve({ "/home": page("hi") });
    const s = await serve({ "/": (_q, res) => void res.writeHead(301, { location: `${target.origin}/home` }).end() });
    const site = await fetchSite(s.origin + "/", LOCAL);
    expect(site.origin).toBe(target.origin);
    expect(site.pages[0]!.finalUrl).toBe(`${target.origin}/home`);
    expect(site.pages[0]!.redirected).toBe(true);
    expect(site.warnings[0]).toMatch(/another origin/);
    expect(target.hits).toContain("/robots.txt");
  });

  it("stops after 5 redirects", async () => {
    let n = 0;
    const hops = await serve(
      Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`/r${i}`, ((_q, res) => void (n++, res.writeHead(302, { location: `/r${i + 1}` }).end())) as Handler])),
    );
    const e = await errOf(fetchSite(hops.origin + "/r0", LOCAL));
    expect(e.message).toMatch(/^127\.0\.0\.1:\d+ redirected too many times \(more than 5\), so it can't be audited\.$/);
    expect(n).toBe(6);
  });

  it("caps the body at MAX_BODY_BYTES and warns", async () => {
    const big = "<!doctype html><html><body>" + "x".repeat(MAX_BODY_BYTES + 50_000) + "</body></html>";
    const s = await serve({ "/": big });
    const site = await fetchSite(s.origin, LOCAL);
    expect(site.pages[0]!.bytes).toBe(MAX_BODY_BYTES);
    expect(site.pages[0]!.body.length).toBe(MAX_BODY_BYTES);
    expect(site.warnings.join(" ")).toMatch(/truncated/);
  });

  it("times out a slow key page without failing the audit", async () => {
    const s = await serve({
      "/": page(`<a href="/docs">Docs</a>`),
      "/docs": async (_q, res) => {
        await sleep(1500);
        res.writeHead(200, { "content-type": "text/html" }).end(page("late"));
      },
    });
    const site = await fetchSite(s.origin, { ...LOCAL, timeoutMs: 200 });
    expect(site.pages[1]).toMatchObject({ role: "docs", status: 0, ok: false });
    expect(site.pages[1]!.error).toBe("no response within 0.2 seconds");
    expect(site.warnings[0]).toMatch(/docs page .* failed: no response within 0\.2 seconds$/);
  });

  it("respects maxPages", async () => {
    const s = await serve(fullSite);
    const site = await fetchSite(s.origin, { ...LOCAL, maxPages: 2 });
    expect(site.pages.map((p) => p.role)).toEqual(["home", "pricing"]);
  });

  describe("home errors → AuditError", () => {
    it("403", async () => {
      const s = await serve({ "/": (_q, res) => void res.writeHead(403).end() });
      const e = await errOf(fetchSite(s.origin + "/", LOCAL));
      expect(e.message).toBe(`${s.origin}/ returned 403 Forbidden — the site blocks automated requests. Nothing to audit.`);
      expect(e.status).toBe(403);
    });
    it("429 with Retry-After, no retry", async () => {
      const s = await serve({ "/": (_q, res) => void res.writeHead(429, { "retry-after": "120" }).end() });
      const e = await errOf(fetchSite(s.origin + "/", LOCAL));
      expect(e.message).toBe(`${s.origin}/ returned 429 Too Many Requests — rate limited. Try again later (Retry-After: 120).`);
      expect(s.hits).toEqual(["/"]);
    });
    it("5xx", async () => {
      const s = await serve({ "/": (_q, res) => void res.writeHead(503).end() });
      const e = await errOf(fetchSite(s.origin + "/", LOCAL));
      expect(e.message).toMatch(/returned 503 Service Unavailable/);
      expect(e.status).toBe(503);
      expect(s.hits).toEqual(["/"]);
    });
    it("404", async () => {
      const s = await serve({});
      expect((await errOf(fetchSite(s.origin + "/", LOCAL))).message).toMatch(/returned 404 Not Found/);
    });
    it("non-HTML", async () => {
      const s = await serve({ "/": (_q, res) => void res.writeHead(200, { "content-type": "application/json" }).end("{}") });
      const e = await errOf(fetchSite(s.origin + "/", LOCAL));
      expect(e.message).toMatch(/returned 200 but it is not an HTML page \(content-type: application\/json\)/);
    });
    it("unreachable", async () => {
      const e = await errOf(fetchSite("http://127.0.0.1:9/", LOCAL));
      expect(e.message).toBe("127.0.0.1:9 refused the connection. The site may be down.");
      expect(e.status).toBe(0);
    });
    it("timeout", async () => {
      const s = await serve({ "/": async () => void (await sleep(1500)) });
      const e = await errOf(fetchSite(s.origin, { ...LOCAL, timeoutMs: 150 }));
      expect(e.message).toMatch(/^127\.0\.0\.1:\d+ didn't respond within 0\.15 seconds\.$/);
    });
    it("invalid URL", async () => {
      expect((await errOf(fetchSite("not a url"))).message).toBe("not a url is not a valid web address. Check it and try again.");
    });
  });

  it("secure default: undefined and false block local targets; only true allows them", async () => {
    const s = await serve({ "/": page("hi") });
    for (const opts of [{ allowPrivate: false }, {}, undefined]) {
      const e = await errOf(fetchSite(s.origin, opts));
      expect(e.message, JSON.stringify(opts)).toMatch(/Could not reach .*blocked: 127\.0\.0\.1 is a local or private address/);
    }
    expect(s.hits).toEqual([]);
    expect((await fetchSite(s.origin, { allowPrivate: true })).pages).toHaveLength(1);
  });
});

describe("fetchSite SSRF guard (allowPrivate: false) on every hop", () => {
  // The test server lives on 127.0.0.1, so that one loopback address is treated as "public" here;
  // everything else uses the real classification. DNS is faked.
  const internals = {
    isBlockedAddress: (ip: string) => ip !== "127.0.0.1" && isPrivateAddress(ip),
    resolve: async (h: string) => {
      const table: Record<string, string> = { "evil.test": "10.0.0.5", "meta.test": "169.254.169.254", "rebound.test": "127.0.0.1" };
      if (!table[h]) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${h}`), { code: "ENOTFOUND" });
      return [{ address: table[h]!, family: 4 }];
    },
  };
  const redirectTo = (loc: string | ((origin: string) => string)): Handler => (_q, res, origin) =>
    void res.writeHead(302, { location: typeof loc === "string" ? loc : loc(origin) }).end();

  it("blocks a home redirect to the metadata IP before connecting", async () => {
    const s = await serve({ "/": redirectTo("http://169.254.169.254/latest/meta-data/") });
    const e = await errOf(fetchSite(s.origin + "/", { allowPrivate: false }, internals));
    expect(e.message).toMatch(/^Could not reach .*blocked: 169\.254\.169\.254 is a local or private address/);
    expect(s.hits).toEqual(["/"]);
  });

  for (const target of ["http://localhost/", "http://foo.localhost/", "http://[::1]/", "http://[::ffff:7f00:2]/", "http://2130706434/", "http://box.internal/"])
    it(`blocks a home redirect to ${target}`, async () => {
      const s = await serve({ "/": redirectTo(target) });
      expect((await errOf(fetchSite(s.origin + "/", { allowPrivate: false }, internals))).message).toMatch(/blocked/);
    });

  it("blocks a redirect to a name that resolves to a private address (checked at connect time)", async () => {
    const s = await serve({ "/": redirectTo((o) => o.replace("127.0.0.1", "evil.test")) });
    const e = await errOf(fetchSite(s.origin + "/", { allowPrivate: false }, internals));
    expect(e.message).toMatch(/blocked: evil\.test resolves to private address 10\.0\.0\.5/);
  });

  it("the connection uses the checked address (no second, unchecked DNS lookup)", async () => {
    // rebound.test → 127.0.0.1 through the injected resolver only; real DNS doesn't know it.
    const s = await serve({ "/": redirectTo((o) => o.replace("127.0.0.1", "rebound.test") + "/home"), "/home": page("hi") });
    const site = await fetchSite(s.origin + "/", { allowPrivate: false }, internals);
    expect(site.pages[0]!.finalUrl).toMatch(/^http:\/\/rebound\.test:\d+\/home$/);
    expect(s.hits).toContain("/home");
  });

  it("blocks key pages and robots/sitemap/llms that redirect to private addresses, without failing the audit", async () => {
    const s = await serve({
      "/": page(`<a href="/pricing">Pricing</a><a href="/docs">Docs</a>`),
      "/pricing": redirectTo("http://192.168.1.1/admin"),
      "/docs": redirectTo((o) => o.replace("127.0.0.1", "meta.test") + "/x"),
      "/robots.txt": redirectTo("http://[fd00::1]/robots.txt"),
      "/sitemap.xml": redirectTo("http://10.1.1.1/sitemap.xml"),
      "/llms.txt": redirectTo("http://0.0.0.0/llms.txt"),
    });
    const site = await fetchSite(s.origin, { allowPrivate: false }, internals);
    expect(site.pages.map((p) => [p.role, p.status])).toEqual([["home", 200], ["pricing", 0], ["docs", 0]]);
    for (const r of [site.pages[1]!, site.pages[2]!, site.robots!, site.sitemap!, site.llms!]) expect(r.error, r.url).toMatch(/^blocked: /);
    expect(site.warnings.join("\n")).toMatch(/pricing page .* failed: blocked: 192\.168\.1\.1/);
  });

  it("without allowPrivate: false the same redirects are followed (CLI mode)", async () => {
    const target = await serve({ "/x": page("local ok") });
    const s = await serve({ "/": redirectTo(target.origin.replace("127.0.0.1", "localhost") + "/x") });
    const site = await fetchSite(s.origin + "/", { allowPrivate: true });
    expect(site.pages[0]!.body).toContain("local ok");
  });

  it("decodes gzip bodies", async () => {
    const { gzipSync } = await import("node:zlib");
    const s = await serve({ "/": (_q, res) => void res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end(gzipSync(page("zipped"))) });
    const site = await fetchSite(s.origin, LOCAL);
    expect(site.pages[0]!.body).toContain("zipped");
  });
});
