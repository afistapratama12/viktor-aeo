/** Key-page matching + registrable domain. Real-site regressions from Research's 5-site audit. */
import { describe, expect, it } from "vitest";
import { contact } from "../../src/checks/contact.js";
import { isArchivePath, keyRoleOfPath, menuLabel, pathMatches, registrableDomain, sameSite, textMatches } from "../../src/checks/key-pages.js";
import { sitemap } from "../../src/checks/sitemap.js";
import { discoverKeyPages } from "../../src/fetch.js";
import { ctx, html, res } from "./helpers.js";

const page = (body: string) => html(body, "<title>t</title>");

describe("path match: first segment only, optional locale", () => {
  it("still matches /pricing, /en/pricing, /id/harga, /en-us/pricing, /pricing.html, /docs/start", () => {
    for (const p of ["/pricing", "/pricing/", "/en/pricing", "/id/harga", "/en-us/pricing", "/EN-GB/plans", "/pricing.html", "/paket"]) expect(pathMatches("pricing", p), p).toBe(true);
    expect(pathMatches("docs", "/docs/start")).toBe(true);
    expect(pathMatches("faq", "/id/bantuan")).toBe(true);
    expect(pathMatches("contact", "/hubungi")).toBe(true);
  });
  it("does not match deeper segments, two locale segments, or archives", () => {
    for (const p of ["/tags/llm-pricing/", "/tags/pricing/", "/blog/pricing", "/billing/how-metronome-works-with-stripe", "/en/us/pricing", "/products/plans", "/pricingx"]) expect(pathMatches("pricing", p), p).toBe(false);
    for (const p of ["/2025/Mar/17/docs/", "/2009/Nov/11/documentation/", "/2009/Mar/30/help/", "/payments/payment-intents"]) expect(keyRoleOfPath(p), p).toBeNull();
    expect(isArchivePath("/tags/llm-pricing/")).toBe(true);
    expect(pathMatches("pricing", "/category/pricing/")).toBe(false);
    for (const p of ["/2025/Mar/17/docs/", "/2009/", "/en/2024/05/pricing"]) expect(isArchivePath(p), p).toBe(true);
    for (const p of ["/pricing", "/docs/2024-changes", "/v2025/docs", "/12345/help"]) expect(isArchivePath(p), p).toBe(false);
  });
});

describe("text match: menu-like whole labels only", () => {
  it("accepts menu labels", () => {
    for (const t of ["Pricing", "  Plans ", "Plans & pricing", "Pricing and plans", "Harga", "Pricing →"]) expect(textMatches("pricing", t), t).toBe(true);
    for (const t of ["Help center", "Help Centre", "FAQ", "Bantuan"]) expect(textMatches("faq", t), t).toBe(true);
    for (const t of ["Contact us", "Contact Sales", "Contact Support", "Hubungi kami"]) expect(textMatches("contact", t), t).toBe(true);
    for (const t of ["About us", "Tentang kami"]) expect(textMatches("about", t), t).toBe(true);
    expect(textMatches("docs", "API reference")).toBe(true);
  });
  it("rejects words inside sentences and long labels (Stripe docs anchors)", () => {
    expect(textMatches("pricing", "Offer usage-based pricing")).toBe(false);
    expect(textMatches("about", "Learn more about Payment Intents")).toBe(false);
    expect(textMatches("pricing", "llm-pricing")).toBe(false);
    expect(textMatches("pricing", "Compare plans")).toBe(false);
    expect(menuLabel("Read the full pricing comparison for every plan")).toBeNull(); // > 30 chars
    expect(menuLabel("one two three four five")).toBeNull(); // > 4 words
    expect(menuLabel("Pricing")).toBe("Pricing");
  });
});

describe("discoverKeyPages on real-site patterns", () => {
  it("docs.stripe.com: sentence anchors are not pricing/about; cross-subdomain contact links are not fetched", () => {
    const homeHtml = page(`
      <p>Learn how to <a href="/billing/how-metronome-works-with-stripe">Offer usage-based pricing</a>.</p>
      <p><a href="/payments/payment-intents">Learn more about Payment Intents</a></p>
      <a href="https://support.stripe.com/">Contact Support</a>
      <a href="https://stripe.com/contact/sales">Contact Sales</a>`);
    expect(discoverKeyPages(homeHtml, "https://docs.stripe.com/")).toEqual([]);
  });
  it("simonwillison.net: /tags/llm-pricing/ is not pricing, even with a 'Pricing' label", () => {
    const homeHtml = page(`<a href="/tags/llm-pricing/">llm-pricing</a> <a href="/tags/pricing/">Pricing</a> <a href="/2025/Mar/17/docs/">Docs</a>`);
    expect(discoverKeyPages(homeHtml, "https://simonwillison.net/")).toEqual([]);
  });
  it("'Plans' → /pricing still works, and a path match beats an earlier text match", () => {
    expect(discoverKeyPages(page(`<a href="/pricing">Plans</a>`), "https://acme.test/")).toEqual([{ role: "pricing", url: "https://acme.test/pricing" }]);
    expect(discoverKeyPages(page(`<a href="/store">Pricing</a><a href="/en/pricing">See what it costs</a>`), "https://acme.test/")).toEqual([{ role: "pricing", url: "https://acme.test/en/pricing" }]);
    expect(discoverKeyPages(page(`<a href="/store">Pricing</a>`), "https://acme.test/")).toEqual([{ role: "pricing", url: "https://acme.test/store" }]);
  });
});

describe("sitemap: dated blog posts are not key pages", () => {
  it("simonwillison.net-style sitemap → partial, no key pages counted", () => {
    const o = "https://simonwillison.net";
    const xml = `<urlset>${["/", "/2025/Mar/17/docs/", "/2009/Nov/11/documentation/", "/2009/Mar/30/help/"].map((p) => `<url><loc>${o}${p}</loc></url>`).join("")}</urlset>`;
    const out = sitemap.run(ctx({ origin: o, pages: [{ role: "home", path: "/", html: page("x") }], sitemap: res(`${o}/sitemap.xml`, xml) }));
    expect(out.status).toBe("partial");
    expect(out.evidence).toContain("no pricing/docs/faq/contact/about URLs");
  });
});

describe("registrableDomain", () => {
  it("uses the last 2 labels, or 3 for known two-label suffixes", () => {
    expect(registrableDomain("stripe.com")).toBe("stripe.com");
    expect(registrableDomain("docs.stripe.com")).toBe("stripe.com");
    expect(registrableDomain("www.bmkg.go.id")).toBe("bmkg.go.id");
    expect(registrableDomain("example.co.uk")).toBe("example.co.uk");
    expect(registrableDomain("shop.example.co.uk")).toBe("example.co.uk");
    expect(registrableDomain("WWW.Tokopedia.CO.ID.")).toBe("tokopedia.co.id");
    expect(registrableDomain("localhost")).toBe("localhost");
    expect(registrableDomain("127.0.0.1")).toBe("127.0.0.1");
    expect(sameSite("https://docs.stripe.com/", "http://stripe.com/contact")).toBe(true);
    expect(sameSite("https://a.co.uk/", "https://b.co.uk/")).toBe(false);
  });
});

describe("contact: same-site links on another subdomain", () => {
  const stripeHome = (body: string) => ctx({ origin: "https://docs.stripe.com", pages: [{ role: "home", path: "/", html: page(body) }] });
  it("docs.stripe.com 'Contact Support' / 'Contact Sales' → partial with evidence, not fail", () => {
    const o = contact.run(stripeHome(`<a href="https://support.stripe.com/">Contact Support</a><a href="https://stripe.com/contact/sales">Contact Sales</a>`));
    expect(o.status).toBe("partial");
    expect(o.evidence).toEqual([
      "contact link to https://support.stripe.com/ (other subdomain, not fetched)",
      "contact link to https://stripe.com/contact/sales (other subdomain, not fetched)",
    ]);
    expect(o.fix).toMatch(/support\.stripe\.com/);
  });
  it("a contact path with any label counts; other domains and sentence links don't", () => {
    expect(contact.run(stripeHome(`<a href="http://stripe.com/contact">Talk to someone today about your plan</a>`)).status).toBe("partial");
    expect(contact.run(stripeHome(`<a href="https://notstripe.com/contact">Contact us</a>`)).status).toBe("fail");
    expect(contact.run(stripeHome(`<a href="https://support.stripe.com/">If you are stuck, please contact us</a>`)).status).toBe("fail");
  });
  it("mailto still passes", () => expect(contact.run(stripeHome(`<a href="https://support.stripe.com/">Contact Support</a><a href="mailto:x@stripe.com">x</a>`)).status).toBe("pass"));
});

describe("contact path variants", () => {
  it("/contact-sales, /en/contact-sales, /contact-us, /kontak-kami, /hubungi-kami → contact; /contactless-payments → not", () => {
    for (const p of ["/contact-sales", "/en/contact-sales", "/en-us/contact-sales/", "/contact-us", "/contact-support", "/kontak-kami", "/id/hubungi-kami", "/contact"]) {
      expect(pathMatches("contact", p), p).toBe(true);
      expect(keyRoleOfPath(p), p).toBe("contact");
    }
    for (const p of ["/contactless-payments", "/contacts", "/en/contactless", "/blog/contact-sales", "/contact_sales"]) expect(pathMatches("contact", p), p).toBe(false);
  });
  it("text 'Request a demo' is not a contact label", () => expect(textMatches("contact", "Request a demo")).toBe(false));
  it("Notion-like home: 'Request a demo' → /contact-sales becomes the contact page", () => {
    const homeHtml = page(`<a href="/pricing">Pricing</a> <a href="/contact-sales">Request a demo</a> <a href="/contact-sales">Request a demo</a> <a href="/about">About</a>`);
    expect(discoverKeyPages(homeHtml, "https://www.notion.com/")).toEqual([
      { role: "pricing", url: "https://www.notion.com/pricing" },
      { role: "contact", url: "https://www.notion.com/contact-sales" },
      { role: "about", url: "https://www.notion.com/about" },
    ]);
  });
  it("then the existing contact rules apply: form → pass, nothing → partial", () => {
    const n = (cp: string) => contact.run(ctx({ origin: "https://www.notion.com", pages: [{ role: "home", path: "/", html: page(`<a href="/contact-sales">Request a demo</a>`) }, { role: "contact", path: "/contact-sales", html: page(cp) }] }));
    expect(n(`<form><input name="email"></form>`).status).toBe("pass");
    expect(n(`<div id="root"></div>`).status).toBe("partial");
  });
});
