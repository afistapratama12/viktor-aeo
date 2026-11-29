/** no-js-content (7) — docs/CHECKS.md § Structure. */
import { PRICE_PATTERN } from "../constants.js";
import type { AuditContext, CheckDef } from "../types.js";
import { EMAIL_PATTERN, htmlPages, isOkHtml, label, linksWithScheme, outcome, pageByRole, visibleText } from "./util.js";

const MOUNTS = "#root, #app, #__next, [data-reactroot]";

export function emptyMount(doc: Document): string | null {
  for (const el of Array.from(doc.querySelectorAll(MOUNTS))) {
    if (el.children.length === 0 && (el.textContent ?? "").trim() === "") {
      const id = el.getAttribute("id");
      return id ? `#${id}` : "[data-reactroot]";
    }
  }
  return null;
}

export function hasContactChannel(doc: Document): boolean {
  return linksWithScheme(doc, "mailto:", "tel:").length > 0 || EMAIL_PATTERN.test(visibleText(doc));
}

export function keyContentFound(ctx: AuditContext): boolean {
  return htmlPages(ctx).some((p) => PRICE_PATTERN.test(visibleText(p.document)) || hasContactChannel(p.document));
}

export const noJsContent: CheckDef = {
  id: "no-js-content",
  run(ctx) {
    const text = visibleText(ctx.home.document);
    const mount = emptyMount(ctx.home.document);
    const shell = text.length < 100 || (mount !== null && text.length < 400);
    const ev = [`home: ${text.length} chars of visible text without JavaScript${mount ? `, empty ${mount} element` : ""}`];
    if (shell)
      return outcome(
        "fail",
        [...ev, "looks like a client-rendered app shell — agents that don't run JavaScript see an empty page"],
        "Render the main content on the server (SSR or static generation) so the HTML itself contains your product description, prices and contact details.",
      );
    const pricing = pageByRole(ctx, "pricing");
    let priceOk: boolean;
    if (isOkHtml(pricing)) {
      priceOk = PRICE_PATTERN.test(visibleText(pricing.document));
      ev.push(`${label(pricing)}: ${priceOk ? "price text present in static HTML" : "no price text in static HTML (rendered by JavaScript?)"}`);
    } else {
      priceOk = keyContentFound(ctx);
      ev.push(priceOk ? "price or contact details present in static HTML" : "no price or contact details in static HTML");
    }
    if (text.length >= 400 && priceOk) return outcome("pass", ev);
    return outcome(
      "partial",
      ev,
      text.length < 400
        ? "Put more of the home page content (what you offer, for whom, prices) into the server-rendered HTML; it has very little text without JavaScript."
        : "Server-render your prices (and contact details) instead of injecting them with JavaScript, so agents that read raw HTML can see them.",
    );
  },
};
