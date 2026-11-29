/** robots-ai (10) — docs/CHECKS.md § Discoverability. RFC 9309 group matching, simplified. */
import { AI_CRAWLERS } from "../constants.js";
import type { CheckDef } from "../types.js";
import { describe, outcome } from "./util.js";

export interface RobotsGroup {
  agents: string[]; // lower-cased
  rules: { type: "allow" | "disallow"; path: string }[];
}

export function parseRobots(body: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let cur: RobotsGroup | null = null;
  let lastWasAgent = false;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [] };
        groups.push(cur);
      }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (key === "allow" || key === "disallow") {
      if (cur) cur.rules.push({ type: key, path: value });
      lastWasAgent = false;
    } else {
      lastWasAgent = false; // sitemap, crawl-delay, … don't end a group but do end the agent list
    }
  }
  return groups;
}

/** Rules for one crawler: all groups naming it (merged), else all `*` groups. Null when nothing applies. */
export function groupFor(groups: RobotsGroup[], token: string): { matched: string; rules: RobotsGroup["rules"] } | null {
  const t = token.toLowerCase();
  const named = groups.filter((g) => g.agents.some((a) => a === t || a.split("/")[0] === t));
  if (named.length) return { matched: token, rules: named.flatMap((g) => g.rules) };
  const star = groups.filter((g) => g.agents.includes("*"));
  if (star.length) return { matched: "*", rules: star.flatMap((g) => g.rules) };
  return null;
}

export const isBlocked = (rules: RobotsGroup["rules"]) =>
  rules.some((r) => r.type === "disallow" && r.path === "/") && !rules.some((r) => r.type === "allow" && r.path === "/");

export const robotsAi: CheckDef = {
  id: "robots-ai",
  run(ctx) {
    const r = ctx.site.robots;
    const where = r?.finalUrl || `${ctx.site.origin}/robots.txt`;
    if (!r) return outcome("pass", ["robots.txt not requested — all crawlers allowed"]);
    if (r.status >= 500 || r.status === 0)
      return outcome(
        "fail",
        [`${where}: ${describe(r)} — crawlers must treat this as "disallow everything" (RFC 9309)`],
        "Make /robots.txt return 200 (or 404 if you have no rules). A server error or timeout tells every crawler, including AI agents, to stay away.",
      );
    if (!r.ok) return outcome("pass", [`no robots.txt (${describe(r)}) — all crawlers allowed`]);

    const groups = parseRobots(r.body);
    const blocked: string[] = [];
    for (const token of AI_CRAWLERS) {
      const g = groupFor(groups, token);
      if (g && isBlocked(g.rules)) blocked.push(g.matched === "*" ? `${token} (via User-agent: *)` : token);
    }
    const lines = blocked.map((b) => `robots.txt: ${b} → Disallow: /`);
    if (blocked.length === 0) return outcome("pass", [`${where}: none of ${AI_CRAWLERS.join(", ")} is blocked`]);
    const fix =
      "Remove 'Disallow: /' for the AI crawlers you want to reach your content (GPTBot, ClaudeBot, PerplexityBot, Google-Extended), or add 'Allow: /' to their groups. Block only private paths.";
    if (blocked.length === AI_CRAWLERS.length) return outcome("fail", [`${where}: all ${AI_CRAWLERS.length} AI crawlers blocked`, ...lines], fix);
    return outcome("partial", [...lines, `${AI_CRAWLERS.length - blocked.length} of ${AI_CRAWLERS.length} AI crawlers allowed`], fix);
  },
};
