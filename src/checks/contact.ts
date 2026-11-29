/** contact (10) — docs/CHECKS.md § Actionability. */
import type { AuditContext, CheckDef } from "../types.js";
import { pathMatches, registrableDomain, textMatches } from "./key-pages.js";
import { EMAIL_PATTERN, attr, htmlPages, label, linksWithScheme, outcome, pageByRole, visibleText } from "./util.js";

/**
 * Menu-like contact links (whole-label text or a contact path) on fetched pages that point to another origin
 * of the same registrable domain, e.g. docs.stripe.com → support.stripe.com. Not fetched.
 */
export function sameSiteContactLinks(ctx: AuditContext): string[] {
  let site: string;
  try {
    site = registrableDomain(new URL(ctx.site.origin).hostname);
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const p of htmlPages(ctx)) {
    for (const a of Array.from(p.document.querySelectorAll("a[href]"))) {
      let u: URL;
      try {
        u = new URL(attr(a, "href"), p.finalUrl || ctx.site.origin);
      } catch {
        continue;
      }
      if ((u.protocol !== "http:" && u.protocol !== "https:") || u.origin === ctx.site.origin) continue;
      if (registrableDomain(u.hostname) !== site) continue;
      const text = (a.textContent ?? "").trim() || attr(a, "aria-label");
      if (!textMatches("contact", text) && !pathMatches("contact", u.pathname)) continue;
      u.hash = "";
      if (!found.includes(u.href)) found.push(u.href);
    }
  }
  return found;
}

export const contact: CheckDef = {
  id: "contact",
  run(ctx) {
    for (const p of htmlPages(ctx)) {
      const link = linksWithScheme(p.document, "mailto:", "tel:")[0];
      if (link) return outcome("pass", [`${label(p)}: ${attr(link, "href").split("?")[0]}`]);
    }
    const cp = pageByRole(ctx, "contact");
    const cpHtml = cp && htmlPages(ctx).includes(cp) ? cp : undefined;
    if (cpHtml) {
      if (cpHtml.document.querySelector("form")) return outcome("pass", [`${label(cpHtml)}: contact form`]);
      const email = EMAIL_PATTERN.exec(visibleText(cpHtml.document));
      if (email) return outcome("pass", [`${label(cpHtml)}: email address ${email[0]}`]);
    }
    const fix =
      "Add a mailto: or tel: link (or a contact form) to your contact page and footer, so agents can hand users a real way to reach you.";
    const sister = sameSiteContactLinks(ctx);
    const host = new URL(ctx.site.origin).hostname;
    const sisterEv = sister.slice(0, 3).map((u) => `contact link to ${u} (${new URL(u).hostname === host ? "same host, other scheme or port" : "other subdomain"}, not fetched)`);
    if (cp) return outcome("partial", [`contact page ${cp.finalUrl || cp.url} linked, but no mailto:, tel:, form or email address found`, ...sisterEv], fix);
    if (sister.length)
      return outcome(
        "partial",
        sisterEv,
        `Contact options live on another part of your site (${new URL(sister[0]!).hostname}). Also put a mailto: or tel: link, or a link to a contact page, on ${host} itself, so agents reading this site find a direct channel.`,
      );
    return outcome("fail", ["no contact page link and no mailto:/tel: link on any fetched page"], fix);
  },
};
