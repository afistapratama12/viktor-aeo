import { describe, expect, it } from "vitest";
import { llmsTxt } from "../../src/checks/llms-txt.js";
import { groupFor, isBlocked, parseRobots, robotsAi } from "../../src/checks/robots-ai.js";
import { sitemap, sitemapLocs } from "../../src/checks/sitemap.js";
import { GOOD_BODY, ORIGIN, ctx, html, res } from "./helpers.js";

const home = [{ role: "home" as const, path: "/", html: html(GOOD_BODY) }];

describe("llms-txt", () => {
  const run = (llms: ReturnType<typeof res> | null) => llmsTxt.run(ctx({ pages: home, llms }));
  const GOOD = `# Acme\n\n> Invoicing.\n\n- [Pricing](${ORIGIN}/pricing): plans\n- [Docs](/docs/start): guides\n`;

  it("passes with H1, links and ≥ 2 key roles", () => {
    const o = run(res("/llms.txt", GOOD));
    expect(o.status).toBe("pass");
    expect(o.fix).toBe("");
    expect(o.evidence.join(" ")).toMatch(/pricing, docs/);
  });
  it("partial without H1", () => expect(run(res("/llms.txt", GOOD.replace("# Acme", "Acme"))).status).toBe("partial"));
  it("partial with only one key role", () => {
    const o = run(res("/llms.txt", `# Acme\n- [Pricing](/pricing)\n- [Blog](/blog)\n`));
    expect(o.status).toBe("partial");
    expect(o.fix).toMatch(/at least two/);
  });
  it("partial with no links", () => expect(run(res("/llms.txt", "# Acme\nWe sell invoices.\n")).status).toBe("partial"));
  it("fails on 404", () => expect(run(res("/llms.txt", "nope", { status: 404 })).status).toBe("fail"));
  it("fails on a soft 404 (200 + HTML)", () => {
    const o = run(res("/llms.txt", "<!doctype html><title>Home</title>", { contentType: "text/html" }));
    expect(o.status).toBe("fail");
    expect(o.evidence[0]).toMatch(/soft 404/);
  });
  it("fails on HTML body even with a text content-type", () =>
    expect(run(res("/llms.txt", "  <html><body># hi</body></html>", { contentType: "text/plain" })).status).toBe("fail"));
  it("fails on network error / not requested", () => {
    expect(run(res("/llms.txt", "", { status: 0, error: "timed out" })).status).toBe("fail");
    expect(run(null).status).toBe("fail");
  });
});

describe("robots-ai", () => {
  const run = (robots: ReturnType<typeof res> | null) => robotsAi.run(ctx({ pages: home, robots }));
  const txt = (body: string, init = {}) => res("/robots.txt", body, { contentType: "text/plain", ...init });

  it("passes on 404 with explicit evidence", () => {
    const o = run(txt("", { status: 404 }));
    expect(o.status).toBe("pass");
    expect(o.evidence[0]).toMatch(/no robots\.txt.*all crawlers allowed/);
  });
  it("passes when * allows", () => expect(run(txt("User-agent: *\nAllow: /\nDisallow: /admin\n")).status).toBe("pass"));
  it("partial when some crawlers are blocked, listing them", () => {
    const o = run(txt("User-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n"));
    expect(o.status).toBe("partial");
    expect(o.evidence).toContain("robots.txt: GPTBot → Disallow: /");
    expect(o.evidence).toContain("robots.txt: ClaudeBot → Disallow: /");
  });
  it("fails when * disallows everything", () => {
    const o = run(txt("User-agent: *\nDisallow: /\n"));
    expect(o.status).toBe("fail");
    expect(o.evidence.join(" ")).toMatch(/via User-agent: \*/);
  });
  it("a named group overrides *", () => expect(run(txt("User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: PerplexityBot\nUser-agent: Google-Extended\nAllow: /\n")).status).toBe("pass"));
  it("Allow: / cancels Disallow: /", () => expect(run(txt("User-agent: *\nDisallow: /\nAllow: /\n")).status).toBe("pass"));
  it("Disallow of a sub-path is not a block; matching is case-insensitive", () => {
    expect(run(txt("User-agent: gptbot\nDisallow: /private\n")).status).toBe("pass");
    expect(run(txt("user-agent: GPTBOT # comment\ndisallow: / # all\n")).status).toBe("partial");
  });
  it("fails on 5xx (RFC 9309 full disallow)", () => {
    const o = run(txt("", { status: 503 }));
    expect(o.status).toBe("fail");
    expect(o.evidence[0]).toMatch(/RFC 9309/);
  });
  it("parser groups consecutive user-agents and merges rules", () => {
    const g = parseRobots("User-agent: a\nUser-agent: b\nDisallow: /\nUser-agent: c\nAllow: /x\n");
    expect(g.map((x) => x.agents)).toEqual([["a", "b"], ["c"]]);
    expect(isBlocked(groupFor(g, "B")!.rules)).toBe(true);
    expect(groupFor(g, "zzz")).toBeNull();
  });
});

describe("sitemap", () => {
  const run = (sm: ReturnType<typeof res> | null) => sitemap.run(ctx({ pages: home, sitemap: sm }));
  const xml = (locs: string[]) =>
    res("/sitemap.xml", `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs.map((l) => `<url><loc>${l}</loc></url>`).join("")}</urlset>`);

  it("passes with home + key page and little archive noise", () => expect(run(xml([ORIGIN, `${ORIGIN}/pricing`, `${ORIGIN}/blog/hello`])).status).toBe("pass"));
  it("home match is trailing-slash-insensitive", () => expect(run(xml([`${ORIGIN}/`, `${ORIGIN}/docs/`])).status).toBe("pass"));
  it("partial without home", () => expect(run(xml([`${ORIGIN}/pricing`])).status).toBe("partial"));
  it("partial without key pages", () => expect(run(xml([`${ORIGIN}/`, `${ORIGIN}/blog/a`])).status).toBe("partial"));
  it("partial when ≥ 50% archive URLs", () => {
    const o = run(xml([`${ORIGIN}/`, `${ORIGIN}/pricing`, `${ORIGIN}/tag/a`, `${ORIGIN}/2024/05/post`]));
    expect(o.status).toBe("partial");
    expect(o.fix).toMatch(/tag\/category/);
  });
  it("partial for a sitemapindex (children not followed)", () => {
    const o = run(res("/sitemap.xml", `<sitemapindex><sitemap><loc>${ORIGIN}/sitemap-1.xml</loc></sitemap></sitemapindex>`));
    expect(o.status).toBe("partial");
    expect(o.evidence[0]).toMatch(/sitemap index/);
  });
  it("fails when missing, non-200 or without <loc>", () => {
    expect(run(res("/sitemap.xml", "", { status: 404 })).status).toBe("fail");
    expect(run(res("/sitemap.xml", "", { status: 500 })).status).toBe("fail");
    expect(run(res("/sitemap.xml", "<urlset></urlset>")).status).toBe("fail");
    expect(run(res("/sitemap.xml", "<<<not xml at all")).status).toBe("fail");
    expect(run(null).status).toBe("fail");
  });
  it("loc parser handles CDATA, entities and namespaces", () => {
    expect(sitemapLocs(`<loc><![CDATA[ https://a.com/x ]]></loc><s:loc>https://a.com/?a=1&amp;b=2</s:loc>`)).toEqual(["https://a.com/x", "https://a.com/?a=1&b=2"]);
  });
});
