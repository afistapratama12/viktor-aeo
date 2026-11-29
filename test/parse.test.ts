import { describe, expect, it } from "vitest";
import { parseDocument } from "../src/parse.js";
import { visibleText } from "../src/checks/util.js";

describe("parseDocument", () => {
  it.each([
    ["full document", "<!doctype html><html><head><title>T</title></head><body><h1>Hi</h1></body></html>", "Hi"],
    ["fragment", "<h1>Hi</h1><p>x</p>", "Hix"],
    ["PDF served as HTML", "%PDF-1.7 binary…", ""],
    ["JSON served as HTML", '{"a":1}', ""],
    ["empty", "", ""],
  ])("%s → usable document", (_n, html, text) => {
    const d = parseDocument(html);
    expect(d.documentElement).toBeTruthy();
    expect(d.body).toBeTruthy();
    expect(d.head).toBeTruthy();
    expect((d.body.textContent ?? "").replace(/\s+/g, "")).toBe(text);
  });

  it("regression: element between </head> and <body> (react.dev pattern) keeps the real body", () => {
    const d = parseDocument(
      '<!DOCTYPE html><html><head><title>t</title></head><script>var a=1</script><body><main><h1>Hello</h1><p>real content here</p></main></body></html>',
    );
    expect(d.querySelectorAll("body")).toHaveLength(1);
    expect(d.body).toBe(d.querySelector("body"));
    expect(d.body.querySelector("main h1")?.textContent).toBe("Hello");
    expect(d.body.textContent).toContain("real content here");
    expect(d.head.querySelector("script")).toBeTruthy();
    expect(d.querySelectorAll("body")).toHaveLength(1); // still one after using the getter
    expect(visibleText(d)).toMatch(/Hello\s*real content here/); // what no-js-content, price and contact detection use
  });

  it("regression: several stray nodes and text between </head> and <body>", () => {
    const d = parseDocument("<html><head></head><script>1</script><noscript>x</noscript><link rel=x><body><p>ok</p></body></html>");
    expect(d.querySelectorAll("body")).toHaveLength(1);
    expect(d.body.textContent).toBe("ok");
  });

  it("keeps head metadata of full documents", () => {
    expect(parseDocument("<html><head><title>T</title></head><body></body></html>").querySelector("title")?.textContent).toBe("T");
  });
});
