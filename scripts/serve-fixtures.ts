/**
 * Static server for fixtures/<name>/ — one origin per fixture so robots.txt etc. sit at the root.
 * `{{ORIGIN}}` in served text is replaced with the server origin. Owner: Lead engineer.
 *   npm run serve:fixtures            # good :4101, medium :4102, bad :4103
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";

const ROOT = path.resolve(import.meta.dirname, "..", "fixtures");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
};

function resolveFile(dir: string, urlPath: string): string | null {
  const clean = path.normalize(decodeURIComponent(urlPath.split("?")[0]!)).replace(/^(\.\.[/\\])+/, "");
  const base = path.join(dir, clean);
  if (!base.startsWith(dir)) return null;
  for (const f of [base, `${base}.html`, path.join(base, "index.html")]) {
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  return null;
}

export function serveFixture(name: string, port = 0): Promise<{ origin: string; close: () => Promise<void> }> {
  const dir = path.join(ROOT, name);
  if (!fs.existsSync(dir)) throw new Error(`No fixture ${name}`);
  const server = http.createServer((req, res) => {
    const file = resolveFile(dir, req.url ?? "/");
    const origin = `http://${req.headers.host}`;
    if (!file) {
      res.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end("<!doctype html><title>Not found</title><h1>404</h1>");
      return;
    }
    const type = TYPES[path.extname(file)] ?? "application/octet-stream";
    const body = /^(text|application\/(xml|json))/.test(type) ? fs.readFileSync(file, "utf8").replaceAll("{{ORIGIN}}", origin) : fs.readFileSync(file);
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(body);
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () => {
      const { port: p } = server.address() as AddressInfo;
      resolve({ origin: `http://localhost:${p}`, close: () => new Promise((r) => server.close(() => r())) });
    }),
  );
}

if (process.argv[1] && /serve-fixtures\.(ts|js)$/.test(process.argv[1])) {
  const names = ["good", "medium", "bad"];
  for (const [i, n] of names.entries()) {
    const { origin } = await serveFixture(n, 4101 + i);
    console.log(`${n.padEnd(7)} ${origin}`);
  }
  console.log("Ctrl+C to stop.");
}
