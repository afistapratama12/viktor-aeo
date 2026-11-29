/** contact (10) — docs/CHECKS.md § Actionability. */
import type { CheckDef } from "../types.js";
import { EMAIL_PATTERN, attr, htmlPages, label, linksWithScheme, outcome, pageByRole, visibleText } from "./util.js";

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
    if (cp) return outcome("partial", [`contact page ${cp.finalUrl || cp.url} linked, but no mailto:, tel:, form or email address found`], fix);
    return outcome("fail", ["no contact page link and no mailto:/tel: link on any fetched page"], fix);
  },
};
