/** landmarks (8) — docs/CHECKS.md § Structure. */
import type { CheckDef } from "../types.js";
import { htmlPages, label, outcome } from "./util.js";

export function landmarkGaps(doc: Document): string[] {
  const missing: string[] = [];
  if (!doc.querySelector("header, [role=banner]")) missing.push("header");
  if (!doc.querySelector("nav, [role=navigation]")) missing.push("nav");
  if (!doc.querySelector("main, [role=main]")) missing.push("main");
  const h1 = doc.querySelectorAll("h1").length;
  if (h1 !== 1) missing.push(h1 === 0 ? "h1" : `one h1 (found ${h1})`);
  return missing;
}

export const landmarks: CheckDef = {
  id: "landmarks",
  run(ctx) {
    const pages = htmlPages(ctx);
    if (pages.length === 0) return outcome("fail", ["no HTML page could be analysed"], "Serve your pages as HTML with header, nav, main and one h1.");
    let sum = 0;
    const ev: string[] = [];
    for (const p of pages) {
      const gaps = landmarkGaps(p.document);
      sum += (4 - gaps.length) / 4;
      if (gaps.length) ev.push(`${label(p)}: missing ${gaps.join(", ")}`);
    }
    const avg = sum / pages.length;
    ev.unshift(`${Math.round(avg * 100)}% of landmarks present across ${pages.length} page(s)`);
    if (avg >= 0.9) return outcome("pass", ev);
    const fix =
      "Wrap the site header in <header>, menus in <nav>, the page content in <main>, and give every page exactly one <h1>, so agents can find the main content and skip chrome.";
    return outcome(avg >= 0.5 ? "partial" : "fail", ev, fix);
  },
};
