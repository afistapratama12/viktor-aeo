/**
 * Site profile signals for "strict N/A" (docs/CHECKS.md). Pure. Owner: Full-stack engineer.
 *  - commercial signals: pricing key page (even failed), CTA on home, JSON-LD Offer/Product/SoftwareApplication anywhere
 *  - non-commercial signals: government/education/military TLD, JSON-LD Government/Educational org or NGO,
 *    blog shape (JSON-LD Blog/BlogPosting, or ≥ 50% dated sitemap URLs)
 *  - documentation site: host docs./developer./developers./help./support., or JSON-LD TechArticle on home
 * Price text alone is NOT a commercial signal (blogs quote prices).
 */
import type { AuditContext } from "../types.js";
import { CTA_PATTERN } from "../constants.js";
import { isDatedPath, registrableDomain } from "./key-pages.js";
import { sitemapLocs } from "./sitemap.js";
import { htmlPages, ldBlocks, walkJson } from "./util.js";

const bare = (t: string) => t.replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, "");

/** Every @type in parsed JSON-LD on the given pages, including nested entities (e.g. offers → Offer). */
function ldTypesDeep(pages: AuditContext["pages"]): Set<string> {
  const out = new Set<string>();
  for (const p of pages)
    for (const b of ldBlocks(p)) {
      if (!b.ok) continue;
      walkJson(b.data, (o) => {
        const t = o["@type"];
        for (const x of Array.isArray(t) ? t : [t]) if (typeof x === "string") out.add(bare(x));
      });
    }
  return out;
}

const COMMERCIAL_LD = ["Offer", "AggregateOffer", "Product", "SoftwareApplication"];
const NONCOMMERCIAL_LD = ["GovernmentOrganization", "EducationalOrganization", "NGO"];
const BLOG_LD = ["Blog", "BlogPosting"];

export function hostOf(ctx: AuditContext): string {
  try {
    return new URL(ctx.home.finalUrl || ctx.site.origin).hostname.toLowerCase().replace(/\.+$/, "");
  } catch {
    return "";
  }
}

/** ".go.id", ".gov", ".ac.uk"… or null. Exact list: .gov .edu .mil .go.id .ac.id and .gov.xx/.edu.xx/.ac.xx. */
export function nonCommercialTld(hostname: string): string | null {
  const h = hostname.toLowerCase().replace(/\.+$/, "");
  const m = /\.(go\.id|ac\.id|(?:gov|edu|ac)\.[a-z]{2}|gov|edu|mil)$/.exec(h);
  return m ? `.${m[1]}` : null;
}

/**
 * Home CTA that counts as a commercial signal for the N/A gate: a <button>/submit input, or a link whose
 * target stays on the site's registrable domain (relative, same host, sister subdomain). Off-site links
 * ("Sponsor & subscribe" → github.com/sponsors/…) don't count. Pure; used ONLY by the N/A gate.
 */
export function sameSiteCta(ctx: AuditContext): string | null {
  const base = ctx.home.finalUrl || ctx.site.origin;
  let site: string;
  try {
    site = registrableDomain(new URL(base).hostname);
  } catch {
    return null;
  }
  const doc = ctx.home.document;
  for (const el of Array.from(doc.querySelectorAll("a, button, input[type=submit], input[type=button]"))) {
    const tag = el.tagName.toUpperCase();
    const t = ((tag === "INPUT" ? el.getAttribute("value") : el.textContent) ?? "").replace(/\s+/g, " ").trim();
    if (!t || !CTA_PATTERN.test(t)) continue;
    if (tag !== "A") return `home CTA ${tag === "BUTTON" ? "button" : "submit"} "${t}"`;
    const href = (el.getAttribute("href") ?? "").trim();
    if (!href || href.startsWith("#") || /^javascript:/i.test(href)) return `home CTA "${t}" (same page)`;
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      continue;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    if (registrableDomain(u.hostname) !== site) continue;
    const shown = u.origin === new URL(base).origin ? u.pathname + u.search : u.href;
    return `home CTA "${t}" → ${shown}`;
  }
  return null;
}

/** Commercial signals for the N/A gate; empty = none. Price text alone is not one. */
export function commercialSignals(ctx: AuditContext): string[] {
  const out: string[] = [];
  const pricing = ctx.pages.find((p) => p.role === "pricing");
  if (pricing) out.push(`pricing page ${pricing.finalUrl || pricing.url}`);
  const cta = sameSiteCta(ctx);
  if (cta) out.push(cta);
  const types = ldTypesDeep(htmlPages(ctx));
  const ld = COMMERCIAL_LD.filter((t) => types.has(t));
  if (ld.length) out.push(`JSON-LD ${ld.join("/")}`);
  return out;
}

/** Share of sitemap URLs with a dated (year-first) path; null when there is no usable urlset. */
export function datedSitemapShare(ctx: AuditContext): number | null {
  const r = ctx.site.sitemap;
  if (!r || !r.ok || /<(?:[\w-]+:)?sitemapindex\b/i.test(r.body)) return null;
  const locs = sitemapLocs(r.body);
  if (locs.length === 0) return null;
  const dated = locs.filter((l) => {
    try {
      return isDatedPath(new URL(l, ctx.site.origin).pathname);
    } catch {
      return false;
    }
  }).length;
  return dated / locs.length;
}

/** First non-commercial signal as { kind, detail }, or null. */
export function nonCommercialSignal(ctx: AuditContext): { kind: "non-commercial" | "blog"; detail: string } | null {
  const tld = nonCommercialTld(hostOf(ctx));
  if (tld) return { kind: "non-commercial", detail: tld };
  const types = ldTypesDeep(htmlPages(ctx));
  const org = NONCOMMERCIAL_LD.find((t) => types.has(t));
  if (org) return { kind: "non-commercial", detail: `JSON-LD ${org}` };
  const blog = BLOG_LD.find((t) => types.has(t));
  if (blog) return { kind: "blog", detail: `JSON-LD ${blog}` };
  const share = datedSitemapShare(ctx);
  if (share !== null && share >= 0.5) return { kind: "blog", detail: `${Math.floor(share * 100)}% dated sitemap URLs` };
  return null;
}

const DOCS_HOST = /^(?:docs|developer|developers|help|support)\./i;

/** Reason the site itself is documentation, or null. Never inferred from headings. */
export function documentationSite(ctx: AuditContext): string | null {
  const host = hostOf(ctx);
  if (DOCS_HOST.test(host)) return `host ${host}`;
  if (ldBlocks(ctx.home).some((b) => b.ok && b.types.map(bare).includes("TechArticle"))) return "JSON-LD TechArticle on home";
  return null;
}
