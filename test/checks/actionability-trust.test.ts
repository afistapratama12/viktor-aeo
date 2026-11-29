import { describe, expect, it } from "vitest";
import { checks } from "../../src/checks/index.js";
import { contact } from "../../src/checks/contact.js";
import { docsFaq } from "../../src/checks/docs-faq.js";
import { freshnessAuthor } from "../../src/checks/freshness-author.js";
import { httpsCanonical } from "../../src/checks/https-canonical.js";
import { pricingNextStep } from "../../src/checks/pricing-next-step.js";
import { CHECKS } from "../../src/constants.js";
import { GOOD_BODY, ORIGIN, ctx, html, type PageInput } from "./helpers.js";

const homeP = (body: string, head = ""): PageInput => ({ role: "home", path: "/", html: html(body, head) });

describe("index", () => {
  it("exports all 12 checks in CHECKS order", () => expect(checks.map((c) => c.id)).toEqual(CHECKS.map((c) => c.id)));
  it("no check throws on an empty / non-HTML site", () => {
    const c = ctx({ pages: [{ role: "home", path: "/", html: "%PDF-1.4 garbage" }], robots: null, sitemap: null, llms: null });
    for (const def of checks) {
      const o = def.run(c);
      expect(o.evidence.length, def.id).toBeGreaterThan(0);
      expect(o.evidence.length, def.id).toBeLessThanOrEqual(5);
    }
  });
});

describe("pricing-next-step", () => {
  it("passes with a price on the pricing page", () =>
    expect(pricingNextStep.run(ctx({ pages: [homeP(GOOD_BODY), { role: "pricing", path: "/pricing", html: html("<p>Rp 49.000 / bulan</p>") }] })).status).toBe("pass"));
  it("passes when the price is only on home but a pricing page exists", () =>
    expect(pricingNextStep.run(ctx({ pages: [homeP("<p>Free plan forever</p>"), { role: "pricing", path: "/pricing", html: html("<p>Plans</p>") }] })).status).toBe("pass"));
  it("partial when the pricing page has no static price", () =>
    expect(pricingNextStep.run(ctx({ pages: [homeP(GOOD_BODY), { role: "pricing", path: "/pricing", html: html("<p>Contact us</p>") }] })).status).toBe("partial"));
  it("partial when the pricing page failed", () => {
    const o = pricingNextStep.run(ctx({ pages: [homeP("<p>$5</p>"), { role: "pricing", path: "/pricing", html: "", status: 500 }] }));
    expect(o.status).toBe("partial");
    expect(o.evidence[0]).toMatch(/HTTP 500/);
  });
  it("partial with only a CTA on home", () => {
    const o = pricingNextStep.run(ctx({ pages: [homeP(`<button>Book a demo</button>`)] }));
    expect(o.status).toBe("partial");
    expect(o.evidence[1]).toMatch(/Book a demo/);
  });
  it("partial for a single-page site with price text on home and no pricing page", () => {
    const o = pricingNextStep.run(ctx({ pages: [homeP("<p>One plan: Rp 99.000 per month.</p>")] }));
    expect(o.status).toBe("partial");
    expect(o.evidence).toEqual(["no pricing page linked from home", 'home: "Rp 99.000 per month."']);
    expect(o.fix).toMatch(/\/pricing page/);
  });
  it("price text inside a script on home does not count", () =>
    expect(pricingNextStep.run(ctx({ pages: [homeP(`<script>const p = "$19/mo"</script><a href="/contact">Contact</a>`)] })).status).toBe("fail"));
  it("fails with neither", () => expect(pricingNextStep.run(ctx({ pages: [homeP(`<a href="/contact">Contact</a>`)] })).status).toBe("fail"));
});

describe("docs-faq", () => {
  const withDocs = (body: string, status = 200, head = "") => ctx({ pages: [homeP(GOOD_BODY), { role: "docs", path: "/docs", html: status === 200 ? html(body, head) : "", status }] });
  it("passes with ≥ 2 headings with ids", () => {
    const o = docsFaq.run(withDocs(`<h2 id="a">A</h2><h3 id="b">B</h3>`));
    expect(o.status).toBe("pass");
    expect(o.evidence.join(" ")).toContain(`${ORIGIN}/docs#a`);
  });
  it("passes with FAQPage JSON-LD", () =>
    expect(docsFaq.run(withDocs("<h2>Q</h2>", 200, `<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage"}</script>`)).status).toBe("pass"));
  it("partial with headings without ids", () => {
    const o = docsFaq.run(withDocs(`<h2>A</h2><h2>B</h2><h2 id="c">C</h2>`));
    expect(o.status).toBe("partial");
    expect(o.fix).toMatch(/id/);
  });
  it("partial when the docs page failed", () => expect(docsFaq.run(withDocs("", 404)).status).toBe("partial"));
  it("fails without a docs/faq link", () => expect(docsFaq.run(ctx({ pages: [homeP(GOOD_BODY)] })).status).toBe("fail"));
});

describe("contact", () => {
  it("passes with mailto anywhere", () => expect(contact.run(ctx({ pages: [homeP(`<a href="MAILTO:a@b.co">a</a>`)] })).status).toBe("pass"));
  it("passes with tel", () => expect(contact.run(ctx({ pages: [homeP(`<a href="tel:+62211234">call</a>`)] })).status).toBe("pass"));
  it("passes with a form on the contact page", () =>
    expect(contact.run(ctx({ pages: [homeP(""), { role: "contact", path: "/contact", html: html("<form><input name=e></form>") }] })).status).toBe("pass"));
  it("passes with a plain email on the contact page", () =>
    expect(contact.run(ctx({ pages: [homeP(""), { role: "contact", path: "/contact", html: html("<p>Write to hello@acme.test</p>") }] })).status).toBe("pass"));
  it("a form on a non-contact page does not count", () => expect(contact.run(ctx({ pages: [homeP("<form></form>")] })).status).toBe("fail"));
  it("partial with only a contact page link", () =>
    expect(contact.run(ctx({ pages: [homeP(""), { role: "contact", path: "/contact", html: html(`<div id="root"></div>`) }] })).status).toBe("partial"));
  it("partial when the contact page failed", () =>
    expect(contact.run(ctx({ pages: [homeP(""), { role: "contact", path: "/contact", html: "", status: 404 }] })).status).toBe("partial"));
});

describe("https-canonical", () => {
  const canon = (href: string) => `<link rel="canonical" href="${href}">`;
  it("is N/A on localhost", () => {
    const o = httpsCanonical.run(ctx({ pages: [homeP("")], isLocal: true, origin: "http://localhost:4101" }));
    expect(o.status).toBe("na");
    expect(o.evidence[0]).toMatch(/localhost/);
  });
  it("passes with https and absolute same-origin canonicals", () => expect(httpsCanonical.run(ctx({ pages: [homeP("", canon(`${ORIGIN}/`))] })).status).toBe("pass"));
  it("partial on mixed content", () => {
    const o = httpsCanonical.run(ctx({ pages: [homeP(`<img src="http://cdn.example.com/a.png">`, canon(`${ORIGIN}/`) + `<link rel="stylesheet" href="http://cdn.example.com/a.css">`)] }));
    expect(o.status).toBe("partial");
    expect(o.evidence.join(" ")).toMatch(/insecure img http:\/\/cdn/);
  });
  it("http:// in a non-stylesheet link is not mixed content", () =>
    expect(httpsCanonical.run(ctx({ pages: [homeP("", canon(`${ORIGIN}/`) + `<link rel="alternate" href="http://x.com/feed">`)] })).status).toBe("pass"));
  it("partial on missing, relative or cross-origin canonical", () => {
    expect(httpsCanonical.run(ctx({ pages: [homeP("")] })).status).toBe("partial");
    expect(httpsCanonical.run(ctx({ pages: [homeP("", canon("/"))] })).status).toBe("partial");
    expect(httpsCanonical.run(ctx({ pages: [homeP("", canon("https://other.com/"))] })).status).toBe("partial");
  });
  it("fails on plain http", () => expect(httpsCanonical.run(ctx({ pages: [homeP("")], origin: "http://example.com" })).status).toBe("fail"));
});

describe("freshness-author", () => {
  const author = `<meta name="author" content="Acme">`;
  it("passes with a recent date and an author", () =>
    expect(freshnessAuthor.run(ctx({ pages: [homeP(`<time datetime="2026-10-01">Oct</time>`, author)] })).status).toBe("pass"));
  it("uses JSON-LD dateModified and Organization name", () =>
    expect(
      freshnessAuthor.run(ctx({ pages: [homeP("", `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme","dateModified":"2026-01-01"}</script>`)] })).status,
    ).toBe("pass"));
  it("uses the Last-Modified header on home", () =>
    expect(freshnessAuthor.run(ctx({ pages: [{ ...homeP("", author), headers: { "last-modified": "Tue, 01 Sep 2026 10:00:00 GMT" } }] })).status).toBe("pass"));
  it("partial with author only", () => expect(freshnessAuthor.run(ctx({ pages: [homeP("", author)] })).status).toBe("partial"));
  it("partial with date only", () =>
    expect(freshnessAuthor.run(ctx({ pages: [homeP("", `<meta property="article:modified_time" content="2026-11-01T00:00:00Z">`)] })).status).toBe("partial"));
  it("partial when the newest date is older than 24 months", () => {
    const o = freshnessAuthor.run(ctx({ pages: [homeP(`<time datetime="2024-11-01">old</time><time datetime="garbage">x</time>`, author)] }));
    expect(o.status).toBe("partial");
    expect(o.evidence[0]).toMatch(/older than 24 months/);
  });
  it("partial on a visible interstitial; hidden ones don't count", () => {
    const body = `<time datetime="2026-10-01">Oct</time>`;
    expect(freshnessAuthor.run(ctx({ pages: [homeP(body + `<dialog open>Subscribe!</dialog>`, author)] })).status).toBe("partial");
    expect(freshnessAuthor.run(ctx({ pages: [homeP(body + `<div aria-modal="true" hidden>cookies</div>`, author)] })).status).toBe("pass");
  });
  it("fails with neither", () => expect(freshnessAuthor.run(ctx({ pages: [homeP(GOOD_BODY)] })).status).toBe("fail"));
});
