/**
 * Regenerates examples/sample-report.html and web/example-report.html from examples/sample-report.json with the real renderer.
 *   npm run sample
 * Owner: Lead engineer.
 */
import fs from "node:fs";
import path from "node:path";
import { renderHtml } from "../src/report/render.js";
import type { Report } from "../src/types.js";

const dir = path.resolve(import.meta.dirname, "..", "examples");
const report = JSON.parse(fs.readFileSync(path.join(dir, "sample-report.json"), "utf8")) as Report;
const html = renderHtml(report);
fs.writeFileSync(path.join(dir, "sample-report.html"), html);
// The idle page previews the same sample (test/web-page.test.ts checks they stay equal).
fs.writeFileSync(path.resolve(dir, "..", "web", "example-report.html"), html);
console.log(`Wrote examples/sample-report.html and web/example-report.html (${report.score}/100 ${report.grade})`);
