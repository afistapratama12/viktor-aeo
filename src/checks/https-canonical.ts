/** https-canonical (8) — docs/CHECKS.md § Trust. */
import type { CheckDef } from "../types.js";
import { attr, htmlPages, label, outcome } from "./util.js";

const MIXED = "img[src], script[src], iframe[src], source[src], link[href]";

export function mixedContent(doc: Document): string[] {
  const out: string[] = [];
  for (const el of Array.from(doc.querySelectorAll(MIXED))) {
    const tag = el.tagName.toLowerCase();
    if (tag === "link" && !attr(el, "rel").toLowerCase().split(/\s+/).includes("stylesheet")) continue;
    const v = attr(el, tag === "link" ? "href" : "src");
    if (/^http:\/\//i.test(v)) out.push(`${tag} ${v}`);
  }
  return out;
}

export const httpsCanonical: CheckDef = {
  id: "https-canonical",
  run(ctx) {
    if (ctx.site.isLocal) return outcome("na", ["localhost — HTTPS not applicable"]);
    const final = ctx.home.finalUrl;
    if (!/^https:/i.test(final))
      return outcome("fail", [`home served over plain HTTP: ${final}`], "Serve the site over HTTPS and redirect every http:// URL to https:// with a 301.");
    const ev: string[] = [];
    const mixed: string[] = [];
    let canonOk = true;
    for (const p of htmlPages(ctx)) {
      for (const m of mixedContent(p.document)) mixed.push(`${label(p)}: insecure ${m}`);
      const link = Array.from(p.document.querySelectorAll("link[rel][href]")).find((l) => attr(l, "rel").toLowerCase().split(/\s+/).includes("canonical"));
      const href = attr(link, "href");
      if (!href) {
        canonOk = false;
        ev.push(`${label(p)}: no link rel=canonical`);
      } else if (!/^https?:\/\//i.test(href)) {
        canonOk = false;
        ev.push(`${label(p)}: canonical is relative: ${href}`);
      } else if (new URL(href).origin !== ctx.site.origin) {
        canonOk = false;
        ev.push(`${label(p)}: canonical points to another origin: ${href}`);
      }
    }
    if (canonOk && mixed.length === 0) return outcome("pass", [`HTTPS: ${final}`, "every page has an absolute same-origin canonical; no mixed content"]);
    const todo = [
      mixed.length > 0 && "load every image, script, iframe and stylesheet over https://",
      !canonOk && "add <link rel=\"canonical\" href=\"https://…\"> with the absolute same-origin URL to every page",
    ].filter(Boolean);
    return outcome("partial", [...mixed.slice(0, 2), ...ev], `${todo.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()));
  },
};
