/** Shared constants. Owner: Lead engineer. */
import type { Category, CheckId, PageRole } from "./types.js";

/** Brand (display) and technical (package, binary, user agent) names. */
export const TOOL_NAME = "viktor-AEO";
export const TOOL_SLUG = "viktor-aeo";
export const TOOL_VERSION = "0.1.0";
export const USER_AGENT = `${TOOL_SLUG}/${TOOL_VERSION} (+https://github.com/afistapratama12/viktor-aeo; static audit, no JS)`;
export const MAX_PAGES = 5;
export const REQUEST_TIMEOUT_MS = 10_000;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

export const CATEGORIES: { category: Category; label: string; max: number }[] = [
  { category: "discoverability", label: "Discoverability", max: 25 },
  { category: "structure", label: "Structure", max: 30 },
  { category: "actionability", label: "Actionability", max: 30 },
  { category: "trust", label: "Trust", max: 15 },
];

/** Fixed order of checks in the report. Weights sum to 100. */
export const CHECKS: { id: CheckId; category: Category; title: string; weight: number }[] = [
  { id: "llms-txt", category: "discoverability", title: "llms.txt exists and lists key pages", weight: 5 },
  { id: "robots-ai", category: "discoverability", title: "robots.txt does not block AI crawlers", weight: 10 },
  { id: "sitemap", category: "discoverability", title: "sitemap.xml lists important pages", weight: 10 },
  { id: "landmarks", category: "structure", title: "Semantic landmarks (header, nav, main, one h1)", weight: 8 },
  { id: "json-ld", category: "structure", title: "Valid JSON-LD structured data", weight: 8 },
  { id: "meta-og", category: "structure", title: "Unique title, meta description and Open Graph", weight: 7 },
  { id: "no-js-content", category: "structure", title: "Key content present without JavaScript", weight: 7 },
  { id: "pricing-next-step", category: "actionability", title: "Pricing or a clear next step is public", weight: 10 },
  { id: "docs-faq", category: "actionability", title: "Docs/FAQ have stable, deep-linkable URLs", weight: 10 },
  { id: "contact", category: "actionability", title: "Contact/support is machine-findable", weight: 10 },
  { id: "https-canonical", category: "trust", title: "HTTPS and canonical URLs", weight: 8 },
  { id: "freshness-author", category: "trust", title: "Freshness and author/organization visible", weight: 7 },
];

/** AI crawler user-agent tokens checked in robots.txt. */
export const AI_CRAWLERS = ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"] as const;

/**
 * Key page discovery (docs/CHECKS.md § Fetch 4).
 * `path`: the FIRST path segment only, optionally after one locale segment (/en/, /id/, /en-us/).
 * `text`: the WHOLE menu label (already trimmed, ≤ 30 chars, ≤ 4 words — see src/checks/key-pages.ts),
 * never a word inside a sentence. English + Indonesian. Fetch order: pricing, docs, faq, contact, about.
 */
const LOCALE = String.raw`(?:[a-z]{2}(?:-[a-z]{2})?/)?`;
const keyPath = (alts: string) => new RegExp(String.raw`^/${LOCALE}(${alts})(/|\.html?$|$)`, "i");
const keyText = (alts: string) => new RegExp(String.raw`^(?:${alts})$`, "iu");
const AND = String.raw`\s*(?:&|and|dan|\+)\s*`;
export const KEY_PAGES: { role: Exclude<PageRole, "home">; path: RegExp; text: RegExp }[] = [
  {
    role: "pricing",
    path: keyPath("pricing|prices|plans|harga|paket"),
    text: keyText(String.raw`pricing|prices|plans|pricing plans|plans${AND}pricing|pricing${AND}plans|harga|paket|daftar harga|paket${AND}harga`),
  },
  {
    role: "docs",
    path: keyPath("docs|documentation|dokumentasi|guide|guides|api"),
    text: keyText(String.raw`docs|documentation|dokumentasi|guides?|user guide|developer docs|api docs|api reference|api`),
  },
  {
    role: "faq",
    path: keyPath("faq|faqs|help|support|bantuan"),
    text: keyText(String.raw`faqs?|help|help cent(?:er|re)|support|support cent(?:er|re)|help${AND}support|knowledge base|bantuan|pusat bantuan|tanya jawab`),
  },
  {
    role: "contact",
    path: keyPath("(?:contact|kontak|hubungi)(?:-[a-z0-9-]+)?"), // contact, contact-sales, contact-us, kontak-kami, hubungi-kami…
    text: keyText(String.raw`contact|contact us|contact sales|contact support|get in touch|kontak|kontak kami|hubungi|hubungi kami`),
  },
  {
    role: "about",
    path: keyPath("about|about-us|tentang"),
    text: keyText(String.raw`about|about us|tentang|tentang kami`),
  },
];

/** Price-like text in static HTML: "$12", "€9", "Rp 49.000", "IDR 50k", "USD 10", "free plan"/"gratis". */
export const PRICE_PATTERN = /(?:[$€£¥]\s?\d|\b(?:rp|idr|usd|eur)\.?\s?\d|\bfree\s+(?:plan|tier|forever)\b|\bgratis\b)/i;

/** Call-to-action text for a "next step". */
export const CTA_PATTERN =
  /\b(get started|start free|start trial|sign up|signup|book a demo|request a demo|contact sales|buy now|subscribe|try (?:it )?free|daftar|coba gratis|mulai|hubungi sales)\b/i;

/** Sitemap URLs that are archive/listing noise rather than important pages. */
export const ARCHIVE_PATTERN = /\/(tag|tags|category|categories|author|page\/\d+|archive|\d{4}\/\d{2})(\/|$)/i;

/** schema.org types that count as useful structured data. */
export const USEFUL_LD_TYPES = [
  "Organization",
  "Corporation",
  "LocalBusiness",
  "WebSite",
  "Product",
  "SoftwareApplication",
  "Service",
  "Offer",
  "FAQPage",
  "Article",
  "BlogPosting",
  "NewsArticle",
  "TechArticle",
  "HowTo",
] as const;
