# Web interface spec (v1)

Owner: Lead engineer. The web UI and the CLI run **the same core** (`src/audit.ts` → `src/report/render.ts`).
Auditing the same URL through either path must give an identical `score`, `grade`, `categories` and `checks`.

```
npm run dev        → http://127.0.0.1:4100   (localhost/private targets blocked)
npm run dev:local  → same, with --allow-local (needed to audit the fixtures)
npm run build && npm start   → compiled server (dist/server.js), serves web/
```

No login, no DB, no API keys, no LLM. Binds to `127.0.0.1` by default (`HOST`/`PORT` env to change). Not deployed anywhere in v1.

## API (`src/server.ts`, owner Full-stack)

`POST /api/audit` — body `application/json` `{ "url": "https://example.com" }`, max 2 KB.

| Status | Body | When |
|---|---|---|
| 200 | `{ report: Report, html: string }` | `html` = `renderHtml(report)`, the same document the CLI writes |
| 400 | `{ error: "invalid_url", message }` | not JSON, missing url, bad syntax, non-http(s), credentials in URL, > 2048 chars |
| 400 | `{ error: "blocked_url", message }` | target is (or resolves to, or redirects to) a private/local address, or uses a port other than 80/443, and the server isn't `--allow-local` |
| 405 | `{ error: "method_not_allowed" }` | any method other than POST on `/api/audit` |
| 413 | `{ error: "too_large", message }` | body > 2 KB |
| 415 | `{ error: "unsupported_media_type", message }` | content-type isn't JSON |
| 429 | `{ error: "busy", message }` | 2 audits already in flight; rejected immediately, no queue |
| 429 | `{ error: "rate_limited", message, retryAfter }` + `Retry-After` | Vercel only: more than 10 audits per client IP per 60 s, per function instance |
| 502 | `{ error: "unreachable", message, status }` | `AuditError` from fetch (unreachable, 403, 429, 5xx); `message` as-is |
| 504 | `{ error: "timeout", message }` | whole audit > 30 s. The slot stays taken until the audit really ends, so at most 2 ever run; v1 has no cancellation (`AbortSignal`), the audit is bounded by per-request timeouts |
| 500 | `{ error: "internal", message }` | anything else; no stack traces in the body |

`GET /api/health` → `{ ok: true, name: "viktor-AEO", version }`. Other `GET` paths serve `web/` (path-traversal safe); `/` → `web/index.html`. Unknown → 404 JSON. Responses carry `cache-control: no-store`, `x-content-type-options: nosniff`, and a CSP on HTML: `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'` (put web JS in a file, not inline). Also `referrer-policy: no-referrer` and `cross-origin-opener-policy: same-origin`.

Optional no-JS path: `GET /report?url=…` returns `renderHtml(report)` directly as `text/html` (or a small HTML error page), so the form can work without JavaScript.

## Security (`src/url-guard.ts` + `src/fetch.ts`, owner Full-stack)

`assertAuditableUrl(input, { allowPrivate })`:
- Trim; add `https://` when the scheme is missing. Only `http:`/`https:`. Reject userinfo (`user:pass@`), length > 2048, and ports other than 80/443 unless `allowPrivate`.
- Unless `allowPrivate`: reject hostnames `localhost`, `*.localhost`, `*.local`, `*.internal`, and resolve DNS (`dns.lookup`, all addresses). Reject if **any** address is loopback (127/8, ::1), private (10/8, 172.16/12, 192.168/16, fc00::/7), link-local (169.254/16 incl. cloud metadata 169.254.169.254, fe80::/10), CGNAT 100.64/10, 0.0.0.0/8, multicast, or an IPv4-mapped IPv6 of these. Literal IPs are checked the same way.
- Implemented at connect time: `fetch.ts` uses `node:http/https` with a guarded DNS `lookup`, so the address that's checked is the address that's connected to (no DNS-rebinding gap). Each request uses a fresh connection.
- `fetchSite` must apply the same check to **every** request it makes, including each redirect hop (`redirect: "manual"`, max 5 hops) and key pages, because a public URL can redirect to `http://169.254.169.254/`. Pass `allowPrivate` through `FetchOptions`.
- Existing limits apply: ≤ 5 pages, ≤ 8 requests, 10 s per request, 2 MB body cap, no retries.

## Web page (`web/**`, owner Frontend)

- `web/index.html` + `web/app.js` (+ optional `web/styles.css`). Plain HTML/CSS/ES modules, no build step, no new dependencies, no external assets or fonts.
- A URL input with a label, an **Audit** button, inline validation, and Enter to submit.
- States:
  - idle: a short explainer of what is checked and the v1 limits
  - loading: the button is disabled with a "Fetching pages…" message (`aria-busy`, `role=status`)
  - error: the `message` from the API, with a retry hint for 429/502
  - success
- Success shows the server's `html` (the identical renderer) in an `<iframe sandbox srcdoc>` that fits its content height, with no scripts inside. Add buttons for **Print report** (prints the iframe), **Download report.json** and **Download report.html** (from a Blob), and **Audit another**.
- The URL is put in the query string (`?url=`) so a reload or a shared link re-runs the audit.
- Responsive at 360 px with no horizontal scroll, and print-friendly: printing the page prints the report, not the form.
- Keep `src/report/render.ts` the single report renderer. Don't re-implement the report in `web/`.

## Tests

- `test/web.test.ts` (Lead): parity between CLI/core and the API on all 3 fixtures, plus API error codes. The security cases are gated on `URL_GUARD_STUB === false`.
- Full-stack: `test/url-guard.test.ts` (IPv4/IPv6/mapped/metadata/hostname cases, using an injected resolver), plus server limit tests (413/415/429).
- Frontend: `test/web-page.test.ts` (the static checks: label, aria-live, no external URLs, no inline script under the CSP).

## Vercel deployment

- `vercel.json`: `buildCommand: npm run build` (our own `tsc` → `dist/`; Vercel's TypeScript builder doesn't support TypeScript 7), static `web/` as `outputDirectory`, functions `api/audit.js`, `api/health.js`, `api/report.js` (one-line re-exports of `dist/vercel.js`), rewrite `/report` → `/api/report`, `maxDuration` 60 s, security headers on every path.
- Public mode is hard-wired in `src/vercel.ts`: it never reads env, so `VIKTOR_AEO_ALLOW_LOCAL` has no effect there.
- Limits are per function instance (Fluid compute shares instances): ≤ 2 audits in flight, 10 audits / 60 s per client IP, 30 s audit deadline, 2 KB body. On the Hobby plan, exceeding usage limits pauses the deployment instead of billing.
