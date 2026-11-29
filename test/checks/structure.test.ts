import { describe, expect, it } from "vitest";
import { jsonLd } from "../../src/checks/json-ld.js";
import { landmarks } from "../../src/checks/landmarks.js";
import { metaOg } from "../../src/checks/meta-og.js";
import { noJsContent } from "../../src/checks/no-js-content.js";
import { visibleText } from "../../src/checks/util.js";
import { parseDocument } from "../../src/parse.js";
import { GOOD_BODY, LONG, ctx, html, type PageInput } from "./helpers.js";

const one = (body: string, head = "") => ctx({ pages: [{ role: "home", path: "/", html: html(body, head) }] });

describe("visibleText", () => {
  it("drops script/style/noscript/template/svg and collapses whitespace without mutating", () => {
    const doc = parseDocument(html(`<p>a\n  b</p><script>x()</script><style>p{}</style><noscript>n</noscript><template>t</template><svg><text>s</text></svg><p>c</p>`));
    expect(visibleText(doc)).toBe("a b c");
    expect(doc.querySelector("script")).not.toBeNull();
  });
  it("is empty for a document without body content", () => expect(visibleText(parseDocument(""))).toBe(""));
  it("does not throw on a non-HTML body", () => expect(visibleText(parseDocument("%PDF-1.4"))).toBe(""));
});

describe("landmarks", () => {
  it("passes with header, nav, main and one h1", () => expect(landmarks.run(one(GOOD_BODY)).status).toBe("pass"));
  it("accepts ARIA roles", () =>
    expect(landmarks.run(one(`<div role="banner"></div><div role="navigation"></div><div role="main"><h1>x</h1></div>`)).status).toBe("pass"));
  it("partial when half the landmarks are missing; reports two h1s", () => {
    const o = landmarks.run(one(`<nav></nav><main><h1>a</h1><h1>b</h1></main>`));
    expect(o.status).toBe("partial");
    expect(o.evidence.join(" ")).toMatch(/one h1 \(found 2\)/);
  });
  it("fails on a bare app shell", () => expect(landmarks.run(one(`<div id="root"></div>`)).status).toBe("fail"));
  it("averages over HTML pages and ignores failed pages", () => {
    const c = ctx({
      pages: [
        { role: "home", path: "/", html: html(GOOD_BODY) },
        { role: "pricing", path: "/pricing", html: "", status: 404 },
      ],
    });
    expect(landmarks.run(c).status).toBe("pass");
  });
});

describe("json-ld", () => {
  const ld = (s: string) => `<script type="application/ld+json">${s}</script>`;
  it("passes with schema.org context and a useful type in @graph", () =>
    expect(jsonLd.run(one("", ld(`{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"A"}]}`))).status).toBe("pass"));
  it("accepts top-level arrays and @type arrays", () =>
    expect(jsonLd.run(one("", ld(`[{"@context":"https://schema.org","@type":["Thing","Product"]}]`))).status).toBe("pass"));
  it("partial when a block is invalid JSON", () => {
    const o = jsonLd.run(one("", ld(`{"@context":"https://schema.org","@type":"Organization"}`) + ld(`{"@type": "Product",}`)));
    expect(o.status).toBe("partial");
    expect(o.evidence.join(" ")).toMatch(/invalid JSON/);
  });
  it("partial without @context", () => expect(jsonLd.run(one("", ld(`{"@type":"Organization"}`))).status).toBe("partial"));
  it("partial without a useful type", () => expect(jsonLd.run(one("", ld(`{"@context":"https://schema.org","@type":"BreadcrumbList"}`))).status).toBe("partial"));
  it("partial when only an empty block exists", () => expect(jsonLd.run(one("", ld(""))).status).toBe("partial"));
  it("fails without JSON-LD", () => expect(jsonLd.run(one(GOOD_BODY, `<script type="application/json">{}</script>`)).status).toBe("fail"));
});

describe("meta-og", () => {
  const head = (t: string, d: string, og = true) =>
    `<title>${t}</title><meta name="description" content="${d}">` + (og ? `<meta property="og:title" content="${t}"><meta property="og:description" content="${d}">` : "");
  const pages = (...ps: [string, string, string, boolean?][]): PageInput[] =>
    ps.map(([path, t, d, og], i) => ({ role: i === 0 ? "home" : "docs", path, html: html("", head(t, d, og ?? true)) }));

  it("passes with unique, complete metadata", () => expect(metaOg.run(ctx({ pages: pages(["/", "A", "a"], ["/docs", "B", "b"]) })).status).toBe("pass"));
  it("partial when OG is missing", () => {
    const o = metaOg.run(ctx({ pages: pages(["/", "A", "a", false]) }));
    expect(o.status).toBe("partial");
    expect(o.evidence[0]).toMatch(/og:title, og:description/);
  });
  it("partial on duplicate title", () => {
    const o = metaOg.run(ctx({ pages: pages(["/", "A", "a"], ["/docs", "A", "b"]) }));
    expect(o.status).toBe("partial");
    expect(o.evidence.join(" ")).toMatch(/duplicate title/);
  });
  it("fails when home lacks a description", () => expect(metaOg.run(one("", "<title>A</title>")).status).toBe("fail"));
  it("fails when home lacks a title", () => expect(metaOg.run(one("", `<meta name="description" content="x">`)).status).toBe("fail"));
});

describe("no-js-content", () => {
  it("passes with server-rendered text and prices on the pricing page", () => {
    const c = ctx({
      pages: [
        { role: "home", path: "/", html: html(GOOD_BODY) },
        { role: "pricing", path: "/pricing", html: html("<p>Pro $12/mo</p>") },
      ],
    });
    expect(noJsContent.run(c).status).toBe("pass");
  });
  it("passes without a pricing page when a contact channel exists", () =>
    expect(noJsContent.run(one(`<p>${LONG}</p><a href="mailto:hi@acme.test">mail</a>`)).status).toBe("pass"));
  it("partial when prices are injected by JavaScript", () => {
    const c = ctx({
      pages: [
        { role: "home", path: "/", html: html(GOOD_BODY) },
        { role: "pricing", path: "/pricing", html: html(`<div id="t"></div><script>t.innerHTML="$19/mo"</script>`) },
      ],
    });
    const o = noJsContent.run(c);
    expect(o.status).toBe("partial");
    expect(o.fix).toMatch(/Server-render your prices/);
  });
  it("partial with 100–399 chars of home text", () => expect(noJsContent.run(one(`<p>${"word ".repeat(40)} $5</p>`)).status).toBe("partial"));
  it("fails on an empty #root shell", () => {
    const o = noJsContent.run(one(`<div id="root"></div><a href="/contact">Contact</a>`));
    expect(o.status).toBe("fail");
    expect(o.evidence[0]).toMatch(/empty #root/);
  });
  it("fails on an empty #__next with some text (< 400)", () => expect(noJsContent.run(one(`<div id="__next"></div><p>${"x ".repeat(100)}</p>`)).status).toBe("fail"));
  it("an empty #app does not count when there is plenty of text", () =>
    expect(noJsContent.run(one(`<div id="app"></div><p>${LONG}</p><a href="tel:+1555">call</a>`)).status).toBe("pass"));
});
