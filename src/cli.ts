#!/usr/bin/env node
/** CLI: viktor-aeo <url> [--out ./report] [--json-only] [--quiet]. Owner: Lead engineer. */
import fs from "node:fs";
import path from "node:path";
import { audit } from "./audit.js";
import { AuditError } from "./fetch.js";
import { renderHtml } from "./report/render.js";
import { TOOL_NAME, TOOL_SLUG, TOOL_VERSION } from "./constants.js";

const HELP = `${TOOL_NAME} ${TOOL_VERSION}
Static audit of how well a public website works for AI agents.

Usage:
  ${TOOL_SLUG} <url> [--out <dir>] [--json-only] [--quiet]

Options:
  --out <dir>    Output directory (default ./report). Writes report.json and report.html.
  --json-only    Skip report.html.
  --quiet        Only print the score line.
  -h, --help     Show this help.
  -v, --version  Show version.

Exit codes: 0 ok · 1 unexpected error · 2 bad arguments · 3 site could not be audited (unreachable, 403/429/5xx).`;

export async function main(argv: string[]): Promise<number> {
  let url: string | undefined;
  let out = "report";
  let jsonOnly = false;
  let quiet = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-h" || a === "--help") return (console.log(HELP), 0);
    if (a === "-v" || a === "--version") return (console.log(TOOL_VERSION), 0);
    if (a === "--out") {
      const v = argv[++i];
      if (!v) return (console.error("✗ --out needs a directory"), 2);
      out = v;
    } else if (a === "--json-only") jsonOnly = true;
    else if (a === "--quiet") quiet = true;
    else if (a.startsWith("-")) return (console.error(`✗ Unknown option ${a}\n\n${HELP}`), 2);
    else if (!url) url = a;
    else return (console.error("✗ Only one URL per run."), 2);
  }
  if (!url) return (console.error(HELP), 2);
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    new URL(url);
  } catch {
    console.error(`✗ Not a valid URL: ${url}`);
    return 2;
  }

  try {
    const report = await audit(url, { allowPrivate: true }); // CLI runs on the owner's machine
    const dir = path.resolve(out);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2) + "\n");
    if (!jsonOnly) fs.writeFileSync(path.join(dir, "report.html"), renderHtml(report));

    console.log(`${report.score}/100  grade ${report.grade}  ${report.finalUrl}`);
    if (!quiet) {
      for (const c of report.categories) console.log(`  ${c.label.padEnd(16)} ${c.possible ? `${c.earned} / ${c.possible}` : "n/a"}`);
      const issues = report.checks.filter((c) => c.status === "fail" || c.status === "partial");
      if (issues.length) {
        console.log("\nTop issues:");
        for (const c of [...issues].sort((a, b) => b.weight - b.earned - (a.weight - a.earned)).slice(0, 5))
          console.log(`  [${c.severity}] ${c.title} — ${c.status}`);
      }
      for (const w of report.meta.warnings) console.log(`  ⚠ ${w}`);
      console.log(`\nWrote ${path.join(dir, "report.json")}${jsonOnly ? "" : ` and report.html`} (${report.meta.durationMs} ms)`);
    }
    return 0;
  } catch (e) {
    if (e instanceof AuditError) {
      console.error(`✗ ${e.message}`);
      return 3;
    }
    console.error(`✗ Unexpected error: ${e instanceof Error ? e.stack : String(e)}`);
    return 1;
  }
}

const isEntry = process.argv[1] && /cli\.(ts|js)$/.test(process.argv[1]);
if (isEntry) main(process.argv.slice(2)).then((code) => process.exit(code));
