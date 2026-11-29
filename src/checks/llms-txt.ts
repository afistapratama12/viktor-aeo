/** llms-txt (5) — docs/CHECKS.md § Discoverability. */
import { KEY_PAGES } from "../constants.js";
import type { CheckDef } from "../types.js";
import { describe, looksLikeHtml, outcome, pathOf } from "./util.js";

const ROLES = ["pricing", "docs", "faq", "contact"] as const;
const LINK = /\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g;

export const llmsTxt: CheckDef = {
  id: "llms-txt",
  run(ctx) {
    const r = ctx.site.llms;
    const where = r?.finalUrl || `${ctx.site.origin}/llms.txt`;
    const fixMissing =
      "Publish a plain-text /llms.txt: a '# Site name' heading, a one-line summary, and markdown links to your pricing, docs, FAQ and contact pages.";
    if (!r || !r.ok) return outcome("fail", [`${where}: ${describe(r)}`], fixMissing);
    if (looksLikeHtml(r))
      return outcome("fail", [`${where}: HTTP ${r.status} but served HTML (${r.contentType ?? "no content-type"}) — likely a soft 404`], fixMissing);

    const lines = r.body.split(/\r?\n/);
    const first = lines.find((l) => l.trim() !== "")?.trim() ?? "";
    const hasH1 = first.startsWith("# ");
    const links = [...r.body.matchAll(LINK)].map((m) => m[1]!);
    const roles = new Set<string>();
    for (const href of links) {
      const p = pathOf(href, ctx.site.origin);
      if (!p) continue;
      for (const role of ROLES) if (KEY_PAGES.find((k) => k.role === role)!.path.test(p)) roles.add(role);
    }
    const ev = [
      `${where}: HTTP 200, ${r.bytes} bytes`,
      hasH1 ? `H1: "${first}"` : `first line is not a '# ' heading: "${first.slice(0, 60)}"`,
      `${links.length} markdown link(s); key pages linked: ${roles.size ? [...roles].join(", ") : "none"}`,
    ];
    if (hasH1 && links.length > 0 && roles.size >= 2) return outcome("pass", ev);
    const missing = [
      !hasH1 && "start the file with a '# Site name' heading",
      links.length === 0 && "add markdown links like [Pricing](https://example.com/pricing)",
      roles.size < 2 && `link at least two of your pricing, docs, FAQ and contact pages (found ${roles.size})`,
    ].filter(Boolean);
    return outcome("partial", ev, `Improve /llms.txt: ${missing.join("; ")}.`);
  },
};
