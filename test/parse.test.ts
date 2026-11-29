import { describe, expect, it } from "vitest";
import { parseDocument } from "../src/parse.js";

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

  it("keeps head metadata of full documents", () => {
    expect(parseDocument("<html><head><title>T</title></head><body></body></html>").querySelector("title")?.textContent).toBe("T");
  });
});
