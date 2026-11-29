/** freshness-author (7) — docs/CHECKS.md § Trust. */
import type { CheckDef } from "../types.js";
import { attr, htmlPages, label, ldBlocks, meta, outcome, walkJson } from "./util.js";

const DAY = 86_400_000;

function parseDate(v: unknown): Date | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const d = new Date(v.trim());
  return Number.isNaN(d.getTime()) ? null : d;
}

function isHidden(el: Element): boolean {
  for (let n: Element | null = el; n; n = n.parentElement) {
    if (n.hasAttribute("hidden") || attr(n, "aria-hidden") === "true" || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr(n, "style"))) return true;
  }
  return false;
}

export const freshnessAuthor: CheckDef = {
  id: "freshness-author",
  run(ctx) {
    const dates: { d: Date; src: string }[] = [];
    const authors: string[] = [];
    const interstitials: string[] = [];
    const lm = parseDate(ctx.home.headers["last-modified"]);
    if (lm) dates.push({ d: lm, src: "home Last-Modified header" });

    for (const p of htmlPages(ctx)) {
      const doc = p.document;
      for (const t of Array.from(doc.querySelectorAll("time[datetime]"))) {
        const d = parseDate(attr(t, "datetime"));
        if (d) dates.push({ d, src: `${label(p)} <time>` });
      }
      for (const prop of ["article:modified_time", "article:published_time"]) {
        const d = parseDate(meta(doc, "property", prop));
        if (d) dates.push({ d, src: `${label(p)} ${prop}` });
      }
      const a = meta(doc, "name", "author");
      if (a) authors.push(`${label(p)} meta author "${a}"`);
      if (doc.querySelector("a[rel~=author]")) authors.push(`${label(p)} a[rel=author]`);
      for (const b of ldBlocks(p)) {
        if (!b.ok) continue;
        walkJson(b.data, (o) => {
          for (const k of ["dateModified", "datePublished"]) {
            const d = parseDate(o[k]);
            if (d) dates.push({ d, src: `${label(p)} JSON-LD ${k}` });
          }
          if (o.author || o.publisher) authors.push(`${label(p)} JSON-LD ${o.author ? "author" : "publisher"}`);
          const t = o["@type"];
          const isOrg = (x: unknown) => typeof x === "string" && /^(?:https?:\/\/schema\.org\/)?(Organization|Corporation|LocalBusiness)$/.test(x);
          if ((isOrg(t) || (Array.isArray(t) && t.some(isOrg))) && typeof o.name === "string" && o.name.trim())
            authors.push(`${label(p)} JSON-LD Organization "${o.name.trim()}"`);
        });
      }
      for (const el of Array.from(doc.querySelectorAll("dialog[open], [aria-modal=true]")))
        if (!isHidden(el)) interstitials.push(`${label(p)}: visible ${el.tagName.toLowerCase() === "dialog" ? "<dialog open>" : "aria-modal element"}`);
    }

    const now = ctx.now.getTime();
    const usable = dates.filter((x) => x.d.getTime() <= now + DAY); // ignore dates in the future
    const newest = usable.sort((a, b) => b.d.getTime() - a.d.getTime())[0];
    const cutoff = new Date(ctx.now);
    cutoff.setUTCMonth(cutoff.getUTCMonth() - 24);
    const fresh = !!newest && newest.d >= cutoff;
    const hasAuthor = authors.length > 0;

    const ev = [
      newest ? `newest date: ${newest.d.toISOString().slice(0, 10)} (${newest.src})${fresh ? "" : " — older than 24 months"}` : "no date signal (time[datetime], article:*_time, JSON-LD dates, Last-Modified)",
      hasAuthor ? `author/org: ${authors[0]}` : "no author or organization signal",
      ...interstitials.slice(0, 2),
    ];
    if (fresh && hasAuthor && interstitials.length === 0) return outcome("pass", ev);
    if (!newest && !hasAuthor)
      return outcome(
        "fail",
        ev,
        "Show who runs the site and when content was updated: add <meta name=\"author\"> or Organization JSON-LD with a name, and a <time datetime> or dateModified on your pages.",
      );
    const todo = [
      !newest && "add a visible \"last updated\" <time datetime=\"YYYY-MM-DD\"> or JSON-LD dateModified",
      newest && !fresh && "update your content and its dateModified — the newest date is more than 24 months old",
      !hasAuthor && "add <meta name=\"author\"> or Organization JSON-LD with a name",
      interstitials.length > 0 && "don't open a modal/interstitial on page load; it hides the content from agents",
    ].filter(Boolean);
    return outcome("partial", ev, `${todo.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()));
  },
};
