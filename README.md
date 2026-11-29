# viktor-AEO

**Lighthouse for AI agents.** One command audits a public website and tells you how well an AI agent (Claude, ChatGPT, Perplexity, Cursor…) can find, understand, trust and act on it, with a 0–100 score, a grade, and a concrete fix for every finding.

**Live demo:** [viktor-aeo.vercel.app](https://viktor-aeo.vercel.app) (public mode; up to 10 audits per minute per visitor).

> **What it is and isn't.** viktor-AEO is a *static* auditor: it reads public HTML, headers, `robots.txt`, `sitemap.xml` and `llms.txt` and checks them against 12 rules. It does **not** run or simulate an AI agent, does not render JavaScript, and a good score does **not** guarantee that any agent will succeed on your site or cite it.

```console
$ npm run audit -- http://localhost:4102/ --out report     # the "medium" fixture
61/100  grade C  http://localhost:4102/
  Discoverability  10 / 25
  Structure        23 / 30
  Actionability    20 / 30
  Trust            3.5 / 7

Top issues:
  [warn] llms.txt exists and lists key pages — fail
  [warn] robots.txt does not block AI crawlers — partial
  [warn] sitemap.xml lists important pages — partial
  [warn] Pricing or a clear next step is public — partial
  [warn] Docs/FAQ have stable, deep-linkable URLs — partial

Wrote report/report.json and report.html (21 ms)
```

After `npm run build`, the same command is available as the `viktor-aeo` binary.

v1 is **static**. It fetches up to 5 public pages plus `robots.txt`, `sitemap.xml` and `llms.txt`, parses the HTML, and runs 12 weighted checks. No LLM, no browser, no login, no API keys, no cost.

## Run

Requires Node.js 22+. Nothing to sign up for: no API keys, no LLM, no database.

```bash
git clone https://github.com/afistapratama12/viktor-aeo.git
cd viktor-aeo
npm install
npm run audit -- https://your-site.dev --out report   # → report/report.json + report/report.html
npm test                                              # unit + e2e on fixtures
npm run demo                                          # audit the 3 fixtures → examples/fixtures/*/report.html
npm run serve:fixtures                                # good :4101 · medium :4102 · bad :4103
npm run build && node dist/cli.js --help              # compiled CLI (bin: viktor-aeo)
```

### Web UI

```bash
npm run dev          # http://127.0.0.1:4100: enter a URL, press Audit
npm run dev:local    # same, but also allows localhost/private targets (to audit the fixtures)
```

The page calls `POST /api/audit { url }`, which runs the same core as the CLI and returns `{ report, html }`, so the web and CLI results are identical (this is tested). In public mode the server blocks localhost, private and cloud-metadata addresses, including after redirects. API contract and security rules: [docs/WEB.md](docs/WEB.md).

Exit codes: `0` ok · `1` unexpected error · `2` bad arguments · `3` the site can't be audited (unreachable, 403, 429, 5xx). The tool never retries a blocked request.

## What it checks

| Category | Check | Points |
|---|---|---|
| Discoverability (25) | `llms.txt` exists and links key pages | 5 |
| | `robots.txt` doesn't block GPTBot, ClaudeBot, PerplexityBot, Google-Extended | 10 |
| | `sitemap.xml` lists important pages (not just archives) | 10 |
| Structure (30) | Semantic landmarks: header, nav, main, one h1 | 8 |
| | Valid JSON-LD (Organization, Product, FAQPage, Article…) | 8 |
| | Unique title, meta description, Open Graph | 7 |
| | Key content (prices, contact) present without JavaScript | 7 |
| Actionability (30) | Pricing or a clear next step is public | 10 |
| | Docs/FAQ with deep-linkable headings | 10 |
| | Contact/support is machine-findable (mailto, tel, form) | 10 |
| Trust (15) | HTTPS + canonical, no mixed content | 8 |
| | Freshness date + author/organization | 7 |

Scoring: pass = 1, partial = 0.5, fail = 0; N/A checks leave the denominator. Grade A ≥ 90 · B 75–89 · C 60–74 · D 40–59 · F < 40. Exact rules: [docs/CHECKS.md](docs/CHECKS.md).

## Architecture

```mermaid
flowchart LR
  URL --> F[fetch.ts<br/>home + ≤4 key pages<br/>robots · sitemap · llms]
  F --> P[parse.ts<br/>linkedom]
  P --> C[checks/*<br/>12 pure functions]
  C --> S[scoring.ts<br/>weights · grade · severity]
  S --> R[(report.json)]
  R --> H[report/render.ts<br/>self-contained HTML]
  CLI[cli.ts] --> F
  W[web/ + server.ts<br/>POST /api/audit] --> F
```

- `src/types.ts`: the report contract shared by every layer.
- `src/checks/*`: pure functions of an `AuditContext`, deterministic (`now` is injected) and unit-tested with inline HTML.
- `fixtures/good|medium|bad`: three static sites, served locally, with expected results per check (see the table in docs/CHECKS.md).

## Deploy (Vercel)

The live demo runs on Vercel Functions with the same core as the CLI: `vercel.json` builds `dist/` with our own `tsc`, serves `web/` statically, and exposes `api/audit.js`, `api/health.js` and `api/report.js` (with a `/report` rewrite). Public mode is hard-wired there, so localhost, private, link-local/metadata and non-80/443 targets are always refused, including after redirects and DNS resolution. Limits per function instance: 2 audits in flight, 10 audits per IP per minute, 30 s per audit. Details: [docs/WEB.md](docs/WEB.md#vercel-deployment).

## Limits (v1)

- Static HTML only: content rendered by JavaScript counts as missing. That's deliberate, because many agents fetch without a browser. JS rendering is v2.
- One domain, max 5 pages, public pages only. No login, checkout or forms are submitted.
- On `localhost`, the HTTPS check is N/A.
- No agent simulation: viktor-AEO never runs an LLM or acts like an agent; it only checks static signals that agents tend to rely on.
- The checks are proxies for agent behaviour. A high score is **not** a guarantee that an agent will succeed on the site, or that it will be cited or used by any AI product.
- Not a security audit and not an SEO ranking tool.

## Demo

| Fixture | Score | Grade | What it shows |
|---|---|---|---|
| `fixtures/good` | 100 | A | llms.txt, open robots, full sitemap, JSON-LD, static prices, deep-linkable docs/FAQ, mailto + form |
| `fixtures/medium` | 61 | C | GPTBot/ClaudeBot blocked, archive-only sitemap, prices injected by JS, FAQ headings without ids |
| `fixtures/bad` | 20 | F | empty `#root` SPA shell, no structured data, no pricing/docs, contact link only |

On localhost the HTTPS check is N/A, so these scores are out of 92 possible points.

- `npm run demo` writes `examples/fixtures/<name>/report.{json,html}`.
- `npm run sample` regenerates `examples/sample-report.html` from `examples/sample-report.json` (a realistic 61/C report).
- Production screenshots: [desktop](examples/screenshots/web-prod-desktop.png) · [360 px](examples/screenshots/web-prod-360.png)
- Screenshots: [web result](examples/screenshots/web-result-desktop.png) · [web at 360 px](examples/screenshots/web-result-360.png) · [web idle](examples/screenshots/web-idle-desktop.png) · [error state](examples/screenshots/web-error-desktop.png) · [report desktop](examples/screenshots/desktop-1280.png) · [report 360 px](examples/screenshots/mobile-360.png) · [print PDF](examples/screenshots/print.pdf)

To try the web UI on the fixtures: run `npm run serve:fixtures` in one terminal and `npm run dev:local` in another, then open http://127.0.0.1:4100 and audit `http://localhost:4101/` (good), `:4102` (medium) or `:4103` (bad).

## Tests

`npm test` runs unit tests for fetch and all 12 checks, plus scoring, parsing, the report renderer and the web page. It also runs end-to-end audits of the 3 fixtures (every check against the expected table in docs/CHECKS.md, plus the score targets), a CLI ↔ web API parity test, and API security tests (SSRF blocking, input limits). CI runs typecheck, test and build on Node 22 and 24.

## License

MIT
