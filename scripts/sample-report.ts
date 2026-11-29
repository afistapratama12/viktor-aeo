/**
 * Regenerates examples/sample-report.html from examples/sample-report.json with the real renderer.
 *   npm run sample
 * Owner: Lead engineer.
 */
import fs from "node:fs";
import path from "node:path";
import { renderHtml } from "../src/report/render.js";
import type { Report } from "../src/types.js";

const dir = path.resolve(import.meta.dirname, "..", "examples");
const report = JSON.parse(fs.readFileSync(path.join(dir, "sample-report.json"), "utf8")) as Report;
fs.writeFileSync(path.join(dir, "sample-report.html"), renderHtml(report));
console.log(`Wrote ${path.join(dir, "sample-report.html")} (${report.score}/100 ${report.grade})`);
