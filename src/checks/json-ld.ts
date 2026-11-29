/** json-ld (8) — docs/CHECKS.md § Structure. */
import { USEFUL_LD_TYPES } from "../constants.js";
import type { CheckDef } from "../types.js";
import { allLdBlocks, label, outcome } from "./util.js";

const USEFUL = new Set<string>(USEFUL_LD_TYPES);
const bare = (t: string) => t.replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, "");

export const jsonLd: CheckDef = {
  id: "json-ld",
  run(ctx) {
    const blocks = allLdBlocks(ctx);
    if (blocks.length === 0)
      return outcome(
        "fail",
        ["no <script type=\"application/ld+json\"> on any fetched page"],
        "Add a JSON-LD block with \"@context\": \"https://schema.org\" describing your Organization/WebSite and main Product or SoftwareApplication (with offers).",
      );
    const bad = blocks.filter((b) => !b.ok);
    const good = blocks.filter((b) => b.ok);
    const types = [...new Set(good.flatMap((b) => b.types.map(bare)))];
    const useful = types.filter((t) => USEFUL.has(t));
    const strong = good.some((b) => b.hasSchemaContext && b.types.some((t) => USEFUL.has(bare(t))));
    const ev = [
      `${blocks.length} JSON-LD block(s) on ${new Set(blocks.map((b) => b.page)).size} page(s); ${bad.length} invalid`,
      `types: ${types.length ? types.slice(0, 8).join(", ") : "none"}`,
      ...bad.slice(0, 2).map((b) => `${label(b.page)}: invalid JSON: ${JSON.stringify(b.raw.slice(0, 50))}`),
    ];
    if (strong && bad.length === 0) return outcome("pass", ev);
    const todo = [
      bad.length > 0 && "fix the JSON-LD blocks that do not parse (validate them with a JSON linter)",
      !good.some((b) => b.hasSchemaContext) && "add \"@context\": \"https://schema.org\"",
      useful.length === 0 && `use a schema.org type agents understand, such as ${USEFUL_LD_TYPES.slice(0, 5).join(", ")}`,
    ].filter(Boolean);
    if (todo.length === 0) todo.push("put a useful @type and a schema.org @context in the same block");
    return outcome("partial", ev, `Structured data needs work: ${todo.join("; ")}.`);
  },
};
