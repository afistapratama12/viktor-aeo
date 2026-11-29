/** pricing-next-step (10) — docs/CHECKS.md § Actionability. */
import { CTA_PATTERN, PRICE_PATTERN } from "../constants.js";
import type { AuditContext, CheckDef, CheckOutcome } from "../types.js";
import { commercialSignals, nonCommercialSignal } from "./site-profile.js";
import { attr, describe, isOkHtml, label, outcome, pageByRole, visibleText } from "./util.js";

/** Text of the first link/button on the page that matches CTA_PATTERN. */
export function findCta(doc: Document): string | null {
  for (const el of Array.from(doc.querySelectorAll("a, button, input[type=submit], input[type=button]"))) {
    const t = ((el.tagName.toUpperCase() === "INPUT" ? attr(el, "value") : el.textContent) ?? "").replace(/\s+/g, " ").trim();
    if (t && CTA_PATTERN.test(t)) return t;
  }
  return null;
}

const priceSnippet = (text: string) => {
  const m = PRICE_PATTERN.exec(text);
  return m ? text.slice(m.index, m.index + 40).trim() : "";
};

/** The regular pass/partial/fail rules (unchanged by the N/A gate). */
function scoreNormally(ctx: AuditContext): CheckOutcome {
  const pricing = pageByRole(ctx, "pricing");
  const homeText = visibleText(ctx.home.document);
  if (pricing) {
    const pText = isOkHtml(pricing) ? visibleText(pricing.document) : "";
    const where = PRICE_PATTERN.test(pText) ? { l: label(pricing), t: pText } : PRICE_PATTERN.test(homeText) ? { l: "home", t: homeText } : null;
    if (isOkHtml(pricing) && where) return outcome("pass", [`pricing page: ${pricing.finalUrl}`, `${where.l}: "${priceSnippet(where.t)}"`]);
    return outcome(
      "partial",
      [
        isOkHtml(pricing) ? `pricing page: ${pricing.finalUrl}` : `pricing page ${pricing.url}: ${describe(pricing)}`,
        "no price text (e.g. \"$19/mo\", \"Free plan\") in the static HTML of the pricing or home page",
      ],
      isOkHtml(pricing)
        ? "Show at least one concrete price or a free plan as plain text in the pricing page HTML (not only via JavaScript), so agents can quote it."
        : "Fix the pricing page so it loads (HTTP 200) and states at least one concrete price in plain HTML.",
    );
  }
  if (PRICE_PATTERN.test(homeText))
    return outcome(
      "partial",
      ["no pricing page linked from home", `home: "${priceSnippet(homeText)}"`],
      "Prices are on the home page only. Add a dedicated /pricing page linked from home that lists every plan and price, so agents can find and quote it directly.",
    );
  const cta = findCta(ctx.home.document);
  if (cta)
    return outcome("partial", ["no pricing page linked from home", `home CTA: "${cta}"`], "Link a public /pricing page from the home page with concrete prices, so agents can answer \"how much does it cost?\".");
  return outcome(
    "fail",
    ["no pricing page linked from home", "no call-to-action (sign up, get started, book a demo, contact sales) on home"],
    "Add a /pricing page linked from the home page with concrete prices, or at least a clear next step such as \"Get started\" or \"Book a demo\".",
  );
}

export const pricingNextStep: CheckDef = {
  id: "pricing-next-step",
  run(ctx) {
    const homeText = visibleText(ctx.home.document);
    // Strict N/A: no commercial signal at all AND a positive non-commercial/blog signal.
    const nc = nonCommercialSignal(ctx);
    const commercial = nc ? commercialSignals(ctx) : [];
    if (nc && commercial.length === 0) {
      const ev = [`${nc.kind} site (${nc.detail}, no offers or CTA) — pricing not applicable`];
      if (PRICE_PATTERN.test(homeText)) ev.push(`home quotes a price ("${priceSnippet(homeText)}") but has no pricing page, offer or CTA`);
      return outcome("na", ev);
    }
    // Scored normally; when the site looked non-commercial, say what kept pricing applicable.
    const why = nc ? [`${nc.kind === "blog" ? "blog-shaped" : "non-commercial"} site (${nc.detail}), but ${commercial[0]} — pricing still applies`] : [];
    const result = scoreNormally(ctx);
    return why.length ? outcome(result.status, [...result.evidence.slice(0, 4), ...why], result.fix) : result;
  },
};
