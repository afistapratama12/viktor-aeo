/** docs-faq (10) — docs/CHECKS.md § Actionability. */
import type { CheckDef, CheckOutcome, ParsedPage } from "../types.js";
import { documentationSite } from "./site-profile.js";
import { describe, isOkHtml, label, ldBlocks, outcome } from "./util.js";

/** Heading-anchor rule: pass if a page has ≥ 2 h2/h3 with id or FAQPage JSON-LD, else partial. */
function judge(pages: ParsedPage[], lead: string[] = []): CheckOutcome {
  const ev: string[] = [...lead];
  let anyHeadings = false;
  for (const p of pages) {
    if (!isOkHtml(p)) {
      ev.push(`${label(p)} ${p.url}: ${describe(p)}`);
      continue;
    }
    const heads = Array.from(p.document.querySelectorAll("h2, h3"));
    const withId = heads.filter((h) => (h.getAttribute("id") ?? "").trim() !== "");
    const faqLd = ldBlocks(p).some((b) => b.types.includes("FAQPage"));
    if (heads.length) anyHeadings = true;
    const line = `${label(p)}: ${heads.length} h2/h3, ${withId.length} with id${faqLd ? ", FAQPage JSON-LD" : ""}`;
    if (withId.length >= 2 || faqLd) {
      const anchors = withId.slice(0, 4).map((h) => `${p.finalUrl.split("#")[0]}#${h.getAttribute("id")}`);
      return outcome("pass", [...lead, line, ...anchors.slice(0, 2)]);
    }
    ev.push(line);
  }
  return outcome(
    "partial",
    ev,
    anyHeadings
      ? "Add an id to every h2/h3 on your docs/FAQ pages (e.g. <h2 id=\"billing\">) so agents can link straight to the answer; FAQPage JSON-LD helps too."
      : "Make sure the docs/FAQ page loads (HTTP 200) and splits answers into h2/h3 sections with ids, so each answer has its own URL.",
  );
}

export const docsFaq: CheckDef = {
  id: "docs-faq",
  run(ctx) {
    const pages = ctx.pages.filter((p) => p.role === "docs" || p.role === "faq");
    if (pages.length === 0) {
      const doc = documentationSite(ctx);
      if (doc) return judge([ctx.home], [`documentation site (${doc}) — home evaluated as docs`]);
    }
    if (pages.length === 0)
      return outcome(
        "fail",
        ["no docs, FAQ or help link on the home page"],
        "Publish docs or an FAQ at a stable URL like /docs or /faq, link it from the home page, and give each section heading an id so answers can be deep-linked.",
      );
    return judge(pages);
  },
};
