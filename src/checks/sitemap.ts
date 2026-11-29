/** sitemap (10) — docs/CHECKS.md § Discoverability. */
import { ARCHIVE_PATTERN } from "../constants.js";
import { keyRoleOfPath } from "./key-pages.js";
import type { CheckDef } from "../types.js";
import { describe, outcome, pathOf } from "./util.js";

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");

export function sitemapLocs(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<(?:[\w-]+:)?loc\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?loc>/gi)) {
    const v = decode(m[1]!.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "").trim());
    if (v) out.push(v);
  }
  return out;
}

const noSlash = (u: string) => u.replace(/\/+$/, "");

export const sitemap: CheckDef = {
  id: "sitemap",
  run(ctx) {
    const r = ctx.site.sitemap;
    const where = r?.finalUrl || `${ctx.site.origin}/sitemap.xml`;
    const fixMissing =
      "Publish /sitemap.xml (and reference it with a 'Sitemap:' line in robots.txt) listing your home, pricing, docs, FAQ and contact pages.";
    if (!r || !r.ok) return outcome("fail", [`${where}: ${describe(r)}`], fixMissing);
    const locs = sitemapLocs(r.body);
    if (locs.length === 0) return outcome("fail", [`${where}: HTTP ${r.status} but no <loc> entries`], fixMissing);

    if (/<(?:[\w-]+:)?sitemapindex\b/i.test(r.body))
      return outcome(
        "partial",
        [`${where}: sitemap index with ${locs.length} child sitemap(s) — child sitemaps are not followed in v1`, `first: ${locs[0]}`],
        "Make sure your key pages are reachable from the sitemap index, or serve a flat /sitemap.xml that lists home, pricing, docs, FAQ and contact directly.",
      );

    const home = noSlash(ctx.site.origin);
    const hasHome = locs.some((l) => noSlash(l) === home);
    const keyHits = locs.filter((l) => {
      const p = pathOf(l);
      return !!p && keyRoleOfPath(p) !== null;
    });
    const archive = locs.filter((l) => ARCHIVE_PATTERN.test(pathOf(l) ?? l)).length;
    const archiveShare = archive / locs.length;
    const ev = [
      `${where}: ${locs.length} URL(s)`,
      hasHome ? "home page listed" : `home page ${home}/ not listed`,
      keyHits.length ? `key pages: ${keyHits.slice(0, 4).join(", ")}` : "no pricing/docs/faq/contact/about URLs",
      `${archive} of ${locs.length} URL(s) are archive/tag/pagination pages (${Math.round(archiveShare * 100)}%)`,
    ];
    if (hasHome && keyHits.length > 0 && archiveShare < 0.5) return outcome("pass", ev);
    const todo = [
      !hasHome && "add the home page",
      keyHits.length === 0 && "add your pricing, docs, FAQ and contact pages",
      archiveShare >= 0.5 && "drop tag/category/pagination URLs so important pages are not buried",
    ].filter(Boolean);
    return outcome("partial", ev, `Update the sitemap: ${todo.join("; ")}.`);
  },
};
