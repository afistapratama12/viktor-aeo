/** "Strict N/A" for non-commercial/blog sites (pricing-next-step) and documentation sites (docs-faq). */
import { describe, expect, it } from "vitest";
import { docsFaq } from "../../src/checks/docs-faq.js";
import { pricingNextStep } from "../../src/checks/pricing-next-step.js";
import { datedSitemapShare, documentationSite, nonCommercialTld } from "../../src/checks/site-profile.js";
import { ctx, html, res, type PageInput } from "./helpers.js";

const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", ...(o as object) })}</script>`;
const home = (body: string, head = ""): PageInput => ({ role: "home", path: "/", html: html(body, "<title>t</title>" + head) });
const urlset = (origin: string, paths: string[]) =>
  res(`${origin}/sitemap.xml`, `<urlset>${paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>`);

describe("pricing-next-step strict N/A", () => {
  it(".go.id site with no sales signals → na with the reason", () => {
    const o = pricingNextStep.run(ctx({ origin: "https://www.bmkg.go.id", pages: [home(`<p>Prakiraan cuaca hari ini.</p><a href="/profil">Profil</a>`)] }));
    expect(o.status).toBe("na");
    expect(o.evidence[0]).toBe("non-commercial site (.go.id, no offers or CTA) — pricing not applicable");
    expect(o.fix).toBe("");
  });

  it("blog via BlogPosting JSON-LD, quoting prices in its text → na", () => {
    const o = pricingNextStep.run(
      ctx({ origin: "https://simonwillison.net", pages: [home(`<article><p>The new model costs $3/million input tokens.</p></article>`, ld({ "@type": "BlogPosting", headline: "x" }))] }),
    );
    expect(o.status).toBe("na");
    expect(o.evidence[0]).toBe("blog site (JSON-LD BlogPosting, no offers or CTA) — pricing not applicable");
    expect(o.evidence[1]).toMatch(/home quotes a price \("\$3\/million/);
  });

  it("blog via ≥ 50% dated sitemap URLs, quoting prices → na with the percentage", () => {
    const o = "https://simonwillison.net";
    const sm = urlset(o, ["/", "/about/", "/2025/Mar/17/docs/", "/2024/Dec/1/llm-pricing/", "/2009/Nov/11/x/", "/2023/05/y/", "/tags/llm/", "/2022/Jan/2/z/"]);
    const out = pricingNextStep.run(ctx({ origin: o, pages: [home(`<p>Gemini is $0.10 per million tokens.</p>`)], sitemap: sm }));
    expect(out.status).toBe("na");
    expect(out.evidence[0]).toBe("blog site (62% dated sitemap URLs, no offers or CTA) — pricing not applicable");
  });

  it("< 50% dated sitemap URLs is not a blog signal; a sitemapindex is ignored", () => {
    const o = "https://acme.test";
    expect(datedSitemapShare(ctx({ origin: o, pages: [home("")], sitemap: urlset(o, ["/", "/a", "/2025/01/x"]) }))).toBeCloseTo(1 / 3);
    expect(pricingNextStep.run(ctx({ origin: o, pages: [home("<p>$5</p>")], sitemap: urlset(o, ["/", "/a", "/2025/01/x"]) })).status).toBe("partial");
    const idx = res(`${o}/sitemap.xml`, `<sitemapindex><sitemap><loc>${o}/2025/01/s.xml</loc></sitemap></sitemapindex>`);
    expect(datedSitemapShare(ctx({ origin: o, pages: [home("")], sitemap: idx }))).toBeNull();
  });

  it("commercial site without a pricing page but with a CTA → still partial; with nothing → fail", () => {
    expect(pricingNextStep.run(ctx({ origin: "https://acme.test", pages: [home(`<a href="/signup">Get started</a>`)] })).status).toBe("partial");
    expect(pricingNextStep.run(ctx({ origin: "https://acme.test", pages: [home(`<p>We build things.</p>`)] })).status).toBe("fail");
  });

  it("a blog with a CTA or offers is not na", () => {
    const blog = ld({ "@type": "Blog" });
    expect(pricingNextStep.run(ctx({ origin: "https://b.test", pages: [home(`<a href="/x">Subscribe</a>`, blog)] })).status).toBe("partial");
    expect(pricingNextStep.run(ctx({ origin: "https://b.test", pages: [home("", blog + ld({ "@type": "Product", name: "Course" }))] })).status).toBe("fail");
  });

  it(".gov site with a CTA, Offer JSON-LD (nested) or a pricing page → not na", () => {
    const gov = "https://www.example.gov";
    expect(pricingNextStep.run(ctx({ origin: gov, pages: [home(`<a href="/apply">Sign up</a>`)] })).status).toBe("partial");
    expect(pricingNextStep.run(ctx({ origin: gov, pages: [home("", ld({ "@type": "GovernmentService", offers: { "@type": "Offer", price: "25" } }))] })).status).toBe("fail");
    expect(
      pricingNextStep.run(ctx({ origin: gov, pages: [home(""), { role: "pricing", path: "/fees", html: "", status: 404 }] })).status,
    ).toBe("partial"); // a failed pricing page still counts as a commercial signal
  });

  it("JSON-LD GovernmentOrganization / EducationalOrganization / NGO on a normal TLD → na", () => {
    for (const t of ["GovernmentOrganization", "EducationalOrganization", "NGO"]) {
      const o = pricingNextStep.run(ctx({ origin: "https://org.test", pages: [home("", ld({ "@type": t, name: "X" }))] }));
      expect(o.status, t).toBe("na");
      expect(o.evidence[0]).toBe(`non-commercial site (JSON-LD ${t}, no offers or CTA) — pricing not applicable`);
    }
  });

  it("a normal commercial-TLD site with only price text is not na (needs a positive non-commercial signal)", () =>
    expect(pricingNextStep.run(ctx({ origin: "https://shop.test", pages: [home("<p>From $9</p>")] })).status).toBe("partial"));

  it("non-commercial TLD list is exact", () => {
    for (const [h, t] of [["www.bmkg.go.id", ".go.id"], ["ui.ac.id", ".ac.id"], ["usa.gov", ".gov"], ["mit.edu", ".edu"], ["army.mil", ".mil"], ["www.gov.uk", ".gov.uk"], ["ox.ac.uk", ".ac.uk"], ["unsw.edu.au", ".edu.au"]] as const)
      expect(nonCommercialTld(h), h).toBe(t);
    for (const h of ["stripe.com", "example.co.id", "gov.example.com", "nic.ac", "tokopedia.co.id", "google.go.jp"]) expect(nonCommercialTld(h), h).toBeNull();
  });
});

describe("docs-faq: documentation sites evaluate home as docs", () => {
  const anchored = `<main><h1>Docs</h1><h2 id="a">A</h2><h2 id="b">B</h2></main>`;
  it("docs.* host with id'd headings → pass, reason in evidence", () => {
    const o = docsFaq.run(ctx({ origin: "https://docs.stripe.com", pages: [home(anchored)] }));
    expect(o.status).toBe("pass");
    expect(o.evidence[0]).toBe("documentation site (host docs.stripe.com) — home evaluated as docs");
    expect(o.evidence).toContain("https://docs.stripe.com/#a");
  });
  it("developer(s)./help./support. hosts and TechArticle on home are documentation; headings without ids → partial", () => {
    for (const h of ["developer.mozilla.org", "developers.google.com", "help.github.com", "support.apple.com"]) {
      const o = docsFaq.run(ctx({ origin: `https://${h}`, pages: [home(`<h2>Intro</h2><h2>Setup</h2>`)] }));
      expect(o.status, h).toBe("partial");
      expect(o.evidence[0]).toBe(`documentation site (host ${h}) — home evaluated as docs`);
      expect(o.fix.length).toBeGreaterThan(10);
    }
    const tech = docsFaq.run(ctx({ origin: "https://acme.test", pages: [home(anchored, ld({ "@type": "TechArticle", headline: "x" }))] }));
    expect(tech.status).toBe("pass");
    expect(tech.evidence[0]).toBe("documentation site (JSON-LD TechArticle on home) — home evaluated as docs");
  });
  it("FAQPage JSON-LD on a docs host home → pass", () =>
    expect(docsFaq.run(ctx({ origin: "https://help.acme.test", pages: [home("", ld({ "@type": "FAQPage" }))] })).status).toBe("pass"));
  it("a marketing page with id'd headings on a normal host is not treated as docs → fail", () => {
    const o = docsFaq.run(ctx({ origin: "https://www.acme.test", pages: [home(`<h2 id="features">Features</h2><h2 id="plans">Plans</h2><h2 id="faq">FAQ</h2>`)] }));
    expect(o.status).toBe("fail");
    expect(documentationSite(ctx({ origin: "https://www.acme.test", pages: [home(anchored)] }))).toBeNull();
    expect(documentationSite(ctx({ origin: "https://mydocs.test", pages: [home("")] }))).toBeNull();
  });
  it("a separately fetched docs/faq page keeps the current behaviour on a docs host", () => {
    const o = docsFaq.run(ctx({ origin: "https://docs.acme.test", pages: [home(anchored), { role: "faq", path: "/faq", html: html(`<h2>Q</h2>`) }] }));
    expect(o.status).toBe("partial");
    expect(o.evidence[0]).toMatch(/^faq \(\/faq\)/);
  });
});

describe("N/A gate: only same-site CTAs (or buttons) count as commercial", () => {
  const o = "https://simonwillison.net";
  const blogMap = urlset(o, ["/2025/Mar/17/docs/", "/2024/Dec/1/x/"]);
  const blog = (body: string) => ctx({ origin: o, pages: [home(`<p>$3/million input</p>${body}`)], sitemap: blogMap });

  it("blog + off-site CTA ('Sponsor & subscribe' → github.com) → na", () => {
    const out = pricingNextStep.run(blog(`<a href="https://github.com/sponsors/simonw/">Sponsor &amp; subscribe</a>`));
    expect(out.status).toBe("na");
    expect(out.evidence[0]).toBe("blog site (100% dated sitemap URLs, no offers or CTA) — pricing not applicable");
  });

  it("blog + same-domain CTA (relative or sister subdomain) → not na, with the reason in evidence", () => {
    const a = pricingNextStep.run(blog(`<a href="/signup">Start free</a>`));
    expect(a.status).toBe("partial");
    expect(a.evidence).toContain('blog-shaped site (100% dated sitemap URLs), but home CTA "Start free" → /signup — pricing still applies');
    const b = pricingNextStep.run(blog(`<a href="https://app.simonwillison.net/join">Sign up</a>`));
    expect(b.status).toBe("partial");
    expect(b.evidence.at(-1)).toBe('blog-shaped site (100% dated sitemap URLs), but home CTA "Sign up" → https://app.simonwillison.net/join — pricing still applies');
  });

  it("a <button> or submit CTA blocks na", () => {
    expect(pricingNextStep.run(blog(`<button>Subscribe</button>`)).evidence.at(-1)).toBe('blog-shaped site (100% dated sitemap URLs), but home CTA button "Subscribe" — pricing still applies');
    expect(pricingNextStep.run(blog(`<form><input type="submit" value="Sign up"></form>`)).status).toBe("partial");
  });

  it("a pricing page or Offer JSON-LD blocking na is explained too", () => {
    const gov = "https://www.example.gov";
    const p = pricingNextStep.run(ctx({ origin: gov, pages: [home(""), { role: "pricing", path: "/fees", html: html("<p>Fee $25</p>") }] }));
    expect(p.status).toBe("pass");
    expect(p.evidence.at(-1)).toBe(`non-commercial site (.gov), but pricing page ${gov}/fees — pricing still applies`);
    const l = pricingNextStep.run(ctx({ origin: gov, pages: [home("", ld({ "@type": "GovernmentService", offers: { "@type": "Offer", price: "25" } }))] }));
    expect(l.status).toBe("fail");
    expect(l.evidence.at(-1)).toBe("non-commercial site (.gov), but JSON-LD Offer — pricing still applies");
  });

  it("commercial site with only an off-site CTA and no non-commercial signal → unchanged partial/fail, no extra line", () => {
    const off = `<a href="https://app.othervendor.com/signup">Get started</a>`;
    const a = pricingNextStep.run(ctx({ origin: "https://acme.test", pages: [home(off)] }));
    expect(a.status).toBe("partial");
    expect(a.evidence).toEqual(["no pricing page linked from home", 'home CTA: "Get started"']);
    expect(pricingNextStep.run(ctx({ origin: "https://acme.test", pages: [home(`<a href="https://github.com/acme">GitHub</a>`)] })).status).toBe("fail");
  });
});
