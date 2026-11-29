/**
 * Demo: serve the 3 fixtures, audit each, write examples/fixtures/<name>/report.{json,html}.
 *   npm run demo
 * Owner: Lead engineer.
 */
import fs from "node:fs";
import path from "node:path";
import { audit } from "../src/audit.js";
import { renderHtml } from "../src/report/render.js";
import { serveFixture } from "./serve-fixtures.js";

const outRoot = path.resolve(import.meta.dirname, "..", "examples", "fixtures");
const rows: string[] = [];
for (const name of ["good", "medium", "bad"]) {
  const srv = await serveFixture(name);
  try {
    const report = await audit(srv.origin + "/", { allowPrivate: true });
    // Stable output for the repo: hide the random port.
    const stable = JSON.parse(JSON.stringify(report).replaceAll(srv.origin, `http://${name}.fixture.localhost`));
    const dir = path.join(outRoot, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(stable, null, 2) + "\n");
    fs.writeFileSync(path.join(dir, "report.html"), renderHtml(stable));
    const cats = report.categories.map((c) => `${c.label} ${c.possible ? `${c.earned}/${c.possible}` : "n/a"}`).join(" · ");
    rows.push(`${name.padEnd(7)} ${String(report.score).padStart(3)}/100  ${report.grade}   ${cats}`);
  } finally {
    await srv.close();
  }
}
console.log(rows.join("\n"));
console.log(`\nReports: ${outRoot}/<good|medium|bad>/report.html`);
