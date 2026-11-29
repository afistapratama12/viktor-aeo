# Check & fetch spec (v1)

Owner: Lead engineer. This file is the contract between `src/fetch.ts`, `src/checks/*`, the fixtures and the tests.
If a rule is unclear or wrong, message the Lead — don't change it silently.

Shared patterns live in `src/constants.ts` (`KEY_PAGES`, `AI_CRAWLERS`, `PRICE_PATTERN`, `CTA_PATTERN`, `ARCHIVE_PATTERN`, `USEFUL_LD_TYPES`). Use them; don't redefine.

General rules for every check:

- Pure function of `AuditContext` → `{ status, evidence, fix }`. No network, no `Date.now()` (use `ctx.now`).
- `evidence`: 1–5 short factual lines with the URL/value found, e.g. `robots.txt: GPTBot → Disallow: /`.
- `fix`: one or two plain-English sentences the site owner can act on without reading this code. Empty for pass/na.
- "Visible text" = `body.textContent` after removing `script, style, noscript, template, svg`, whitespace collapsed.
- "Same-origin" = same `origin` as `ctx.site.origin`.
- Never throw on odd input (missing body, non-HTML, invalid XML/JSON) — downgrade the status instead.

## Fetch (`src/fetch.ts`)

1. GET the input URL (follow redirects, max 5). Timeout `REQUEST_TIMEOUT_MS`, body capped at `MAX_BODY_BYTES`, header `user-agent: USER_AGENT`.
2. If home fails, throw `AuditError` with a clear message and stop:
   - network/DNS/timeout → `Could not reach <url>: <reason>`
   - 403 → `<url> returned 403 Forbidden — the site blocks automated requests. Nothing to audit.`
   - 429 → `<url> returned 429 Too Many Requests — rate limited. Try again later (Retry-After: <v>).` **No retry.**
   - other non-2xx or non-HTML → `<url> returned <status> …`
3. `origin` = origin of the final home URL. `isLocal` via `isLocalHost()`.
4. Key pages: from home `a[href]`, resolve URLs, keep same-origin, drop `#fragment`-only and non-http(s). For each role in `KEY_PAGES` order (pricing, docs, faq, contact, about) take the **first** link whose pathname matches `path` or link text matches `text`, skipping URLs already chosen and the home URL itself. Stop at `MAX_PAGES` total including home. Fetch them with concurrency ≤ 3. Failed key pages stay in `pages` (with their status) and add a warning.
5. robots: `GET /robots.txt`. Sitemap: first same-origin `Sitemap:` line in robots, else `GET /sitemap.xml`. llms: `GET /llms.txt`. Store whatever comes back (404 is a valid result, not an error).
6. Total requests per audit ≤ 8. No retries anywhere.

## Checks

Weights/titles are in `CHECKS` (constants.ts). Status rules:

### Discoverability

**`llms-txt` (5)** — `/llms.txt`
- pass: 200, not HTML (content-type not `text/html` and body doesn't start with `<`), first non-empty line starts with `# `, contains ≥ 1 markdown link `[..](..)`, and links to ≥ 2 distinct key roles among pricing/docs/faq/contact (match link URL path with `KEY_PAGES[role].path`).
- partial: 200 text file but missing the H1, links, or < 2 key roles.
- fail: missing (non-200) or HTML (soft 404).

**`robots-ai` (10)** — `/robots.txt`, for each of `AI_CRAWLERS`
- Pick the group whose `User-agent` matches the token (case-insensitive); else the `*` group. A crawler is **blocked** if that group has `Disallow: /` and no `Allow: /` (exact root).
- pass: none blocked; also pass when robots.txt is 404 (evidence: "no robots.txt — all crawlers allowed").
- partial: some but not all blocked.
- fail: all blocked (including via `User-agent: *` + `Disallow: /`), or robots.txt returned 5xx (RFC 9309: treat as full disallow).
- evidence lists each blocked crawler.

**`sitemap` (10)**
- Parse `<loc>` values (urlset or sitemapindex; regex is fine). Valid = 200 + at least one `<loc>`.
- pass: valid, home URL (origin + `/`, trailing slash-insensitive) is listed, ≥ 1 URL matching a `KEY_PAGES` path, and < 50% of URLs match `ARCHIVE_PATTERN`.
- partial: valid but missing home or key pages, or ≥ 50% archive URLs, or it's a sitemapindex (we don't follow child sitemaps in v1).
- fail: missing, non-200, or no `<loc>`.

### Structure

**`landmarks` (8)** — every fetched HTML page
- Per page 4 points: `header` or `[role=banner]`; `nav` or `[role=navigation]`; `main` or `[role=main]`; exactly one `h1`.
- Average fraction over pages: ≥ 0.9 pass, ≥ 0.5 partial, else fail. Evidence: per page which are missing.

**`json-ld` (8)** — all pages, `script[type="application/ld+json"]`
- Collect `@type` values (also inside `@graph`, arrays allowed).
- pass: ≥ 1 block parses, has `@context` containing `schema.org`, ≥ 1 type in `USEFUL_LD_TYPES`, and no block fails to parse.
- partial: blocks exist but some don't parse, or no useful type, or no `@context`.
- fail: no JSON-LD.

**`meta-og` (7)** — all pages
- pass: every page has non-empty `title`, `meta[name=description]`, `meta[property="og:title"]`, `meta[property="og:description"]`; titles unique across pages and descriptions unique across pages.
- partial: home has title + description but something else is missing or duplicated.
- fail: home missing title or description.

**`no-js-content` (7)** — static HTML
- Shell signal: visible text of home < 100 chars, **or** an empty `#root`, `#app`, `#__next` or `[data-reactroot]` element while visible text < 400.
- Key content found = price text (`PRICE_PATTERN`) on any page **or** a contact channel (`mailto:`, `tel:`, or an email address in visible text) on any page.
- pass: home visible text ≥ 400 chars, no shell signal, and the pricing page (if fetched) contains `PRICE_PATTERN`; if no pricing page was fetched, key content found anywhere.
- partial: no shell signal but the pricing page has no price text, or home text 100–399 chars.
- fail: shell signal.

### Actionability

**`pricing-next-step` (10)**
- pass: a pricing page was found **and** `PRICE_PATTERN` matches its visible text (or the home's).
- partial: pricing page found (even if it failed) but no price text in static HTML, **or** no pricing page but a CTA (`CTA_PATTERN`) in a link/button on home, **or** no pricing page but `PRICE_PATTERN` matches the home's visible text (single-page sites).
- fail: neither.

**`docs-faq` (10)**
- pass: a docs or faq page was fetched (200) and it has ≥ 2 `h2`/`h3` with an `id` (or a `FAQPage` JSON-LD block on it).
- partial: docs/faq link found but the page failed, or headings exist without ids.
- fail: no docs/faq/help link on home.

**`contact` (10)**
- Machine-readable channel = `a[href^="mailto:"]`, `a[href^="tel:"]`, a `form` on the contact page, or an email address in a contact page's visible text.
- pass: a machine-readable channel on any fetched page.
- partial: a contact page link exists but no machine-readable channel.
- fail: neither.

### Trust

**`https-canonical` (8)**
- If `ctx.site.isLocal` → **na** (evidence: "localhost — HTTPS not applicable").
- pass: final home URL is https, no mixed content (`http://` in `img/script/iframe[src]`, `link[rel=stylesheet][href]`, `source[src]`), and every page has an absolute `link[rel=canonical]` on the same origin.
- partial: https but canonical missing/cross-origin on some pages, or mixed content.
- fail: final URL is http.

**`freshness-author` (7)** — all pages
- Date signal: `time[datetime]`, `meta[property="article:modified_time"|"article:published_time"]`, JSON-LD `dateModified`/`datePublished`, or a `Last-Modified` header on home. Use the newest parseable date. "Fresh" = within 24 months of `ctx.now`.
- Author/org signal: `meta[name=author]`, JSON-LD `author`/`publisher`, or JSON-LD `@type` Organization with `name`, or `a[rel=author]`.
- Interstitial: `dialog[open]` or an element with `aria-modal="true"` not hidden → counts against.
- pass: fresh date + author/org, no interstitial.
- partial: only one of the two, a date older than 24 months, or an interstitial.
- fail: neither.

## Resolved ambiguities (v1, agreed Lead ↔ Full-stack)

1. A redirect chain counts as one logical request toward the 8-request budget (max 5 hops, manual follow).
2. `allowPrivate`: only `true` allows local/private targets; `undefined` and `false` block (secure default). It's checked on literal IPs, DNS results and every redirect hop.
3. robots.txt status 0 (timeout/network) = unreachable → treated like 5xx → `robots-ai` fail. Other 4xx = allow all (same as 404).
4. `pricing-next-step`: "pricing page found" includes one that failed (→ partial); pass needs the pricing page at 200 with price text. A single-page site with price text on home = partial (see above).
5. `no-js-content`: home ≥ 400 chars, no shell, no pricing page, no price/contact anywhere → partial. A pricing page that returned non-200 is treated as not fetched.
6. `json-ld`: types come from top-level entities and `@graph` items (not nested). Pass needs one block with a schema.org `@context` plus a useful type, and zero invalid blocks; an empty ld+json script counts as invalid.
7. `freshness-author`: dates more than 1 day after `ctx.now` are ignored; the 24-month cutoff uses calendar months (UTC). Hidden interstitials (hidden, aria-hidden, inline display:none/visibility:hidden on the element or an ancestor) don't count.
8. `meta-og`, `landmarks`, `json-ld` judge only pages that returned 200 + HTML; failed key pages are ignored there.

## Strict N/A for non-commercial and documentation sites (v1.1, user decision)

- `pricing-next-step` is **na** only when BOTH hold. (a) No commercial signal: no pricing key page (including a failed one), no `CTA_PATTERN` link/button on home, and no JSON-LD Offer/AggregateOffer/Product/SoftwareApplication on any fetched page (nested included). Price text on home alone is not a commercial signal. (b) A non-commercial signal: TLD .gov/.edu/.mil/.go.id/.ac.id (or .gov.xx/.edu.xx/.ac.xx), JSON-LD GovernmentOrganization/EducationalOrganization/NGO, JSON-LD Blog/BlogPosting, or ≥ 50% dated URLs in a sitemap urlset. Evidence states the reason.
- `docs-faq`: when no docs/faq page is in `pages` and the site itself is documentation (host starts with docs./developer./developers./help./support., or home has a top-level/@graph TechArticle), home is evaluated as the docs page with the usual heading-anchor rule. Headings are never used to detect a docs site.
- For the na gate only, a home CTA counts as commercial when its href is on the same registrable domain or it is a `<button>`/form submit; off-site links (e.g. "Sponsor & subscribe" → GitHub Sponsors) don't block na. When a non-commercial signal exists but na is not given, the evidence says what blocked it.
- Known limitations (accepted for v1): sites with no detectable non-commercial signal still get the commercial rules, e.g. a `.org` documentation site (developer.mozilla.org) or a blog without a sitemap or Blog JSON-LD (overreacted.io). Sitemap indexes are not followed (notion.com).

## Fixtures (`fixtures/good|medium|bad`, owner Lead)

Served by `scripts/serve-fixtures.ts` on localhost (so `https-canonical` is N/A; possible = 92). `{{ORIGIN}}` in any served text file is replaced with the server origin. Expected results the checks must reproduce:

| Check | good | medium | bad |
|---|---|---|---|
| llms-txt | pass | fail (404) | fail |
| robots-ai | pass | partial (GPTBot, ClaudeBot blocked) | pass (no robots.txt) |
| sitemap | pass | partial (home + archive/tag URLs only) | fail |
| landmarks | pass | pass | fail |
| json-ld | pass | pass | fail |
| meta-og | pass | partial (no OG, duplicate title) | partial (no OG) |
| no-js-content | pass | partial (prices rendered by JS) | fail (empty #root) |
| pricing-next-step | pass | partial | fail |
| docs-faq | pass | partial (headings without ids) | fail |
| contact | pass | pass (mailto) | partial (contact link only) |
| https-canonical | na | na | na |
| freshness-author | pass | partial (author, no date) | fail |
| **score** | **100** | **≈ 61 (C)** | **≈ 20 (F)** |

Targets from the brief: good ≥ 80, medium 55–75, bad ≤ 50, good > medium > bad.
