/** meta-og (7) — docs/CHECKS.md § Structure. */
import type { CheckDef } from "../types.js";
import { htmlPages, isOkHtml, label, meta, outcome } from "./util.js";

const fields = (doc: Document) => ({
  title: (doc.querySelector("title")?.textContent ?? "").replace(/\s+/g, " ").trim(),
  description: meta(doc, "name", "description"),
  ogTitle: meta(doc, "property", "og:title") || meta(doc, "name", "og:title"),
  ogDescription: meta(doc, "property", "og:description") || meta(doc, "name", "og:description"),
});

function dupes(values: string[]): string[] {
  const seen = new Map<string, number>();
  for (const v of values) if (v) seen.set(v, (seen.get(v) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([v]) => v);
}

export const metaOg: CheckDef = {
  id: "meta-og",
  run(ctx) {
    const home = ctx.home;
    const hf = fields(home.document);
    if (!isOkHtml(home) || !hf.title || !hf.description)
      return outcome(
        "fail",
        [`home: ${!hf.title ? "no <title>" : `title "${hf.title}"`}; ${!hf.description ? "no meta description" : "has meta description"}`],
        "Give the home page a descriptive <title> and a <meta name=\"description\"> (one or two sentences about what you offer), then add og:title and og:description.",
      );
    const pages = htmlPages(ctx);
    const all = pages.map((p) => ({ p, f: fields(p.document) }));
    const ev: string[] = [];
    for (const { p, f } of all) {
      const miss = [!f.title && "title", !f.description && "description", !f.ogTitle && "og:title", !f.ogDescription && "og:description"].filter(Boolean);
      if (miss.length) ev.push(`${label(p)}: missing ${miss.join(", ")}`);
    }
    const dupT = dupes(all.map((a) => a.f.title));
    const dupD = dupes(all.map((a) => a.f.description));
    for (const t of dupT) ev.push(`duplicate title on ${all.filter((a) => a.f.title === t).length} pages: "${t}"`);
    for (const d of dupD) ev.push(`duplicate description on ${all.filter((a) => a.f.description === d).length} pages: "${d.slice(0, 60)}"`);
    if (ev.length === 0) return outcome("pass", [`${pages.length} page(s): unique title + description, og:title + og:description present`]);
    return outcome(
      "partial",
      ev,
      "Give every page its own <title> and meta description, and add og:title and og:description tags so agents and link previews can summarise each page correctly.",
    );
  },
};
