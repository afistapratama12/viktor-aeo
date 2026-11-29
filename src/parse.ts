/** HTML parsing (linkedom). Owner: Lead engineer. */
import { parseHTML } from "linkedom";
import type { PageSnapshot, ParsedPage } from "./types.js";

const EMPTY = "<!doctype html><html><head></head><body></body></html>";

/**
 * Always returns a Document with documentElement, head and body.
 * linkedom leaves `body` null/throwing for fragments ("<p>x</p>") and non-HTML ("%PDF…", JSON),
 * so fragments are wrapped and anything without a tag is treated as empty.
 */
export function parseDocument(html: string): Document {
  const src = html?.trim() ?? "";
  if (!src || !/<[a-z!]/i.test(src.slice(0, 2000))) return parseHTML(EMPTY).document as unknown as Document;
  const wrapped = /<html[\s>]/i.test(src) ? src : `<!doctype html><html><head></head><body>${src}</body></html>`;
  let doc = parseHTML(wrapped).document as unknown as Document;
  try {
    if (!doc.documentElement || !doc.body) doc = parseHTML(EMPTY).document as unknown as Document;
  } catch {
    doc = parseHTML(EMPTY).document as unknown as Document;
  }
  return doc;
}

export function isHtml(page: Pick<PageSnapshot, "contentType" | "body">): boolean {
  if (page.contentType) return /html|xml\+xhtml/i.test(page.contentType);
  return /<html|<!doctype html/i.test(page.body.slice(0, 1000));
}

export function parsePage(page: PageSnapshot): ParsedPage {
  return { ...page, document: parseDocument(page.ok && isHtml(page) ? page.body : "") };
}
