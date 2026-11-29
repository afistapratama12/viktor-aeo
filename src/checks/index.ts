/** All 12 checks, in CHECKS order (src/constants.ts). Owner: Full-stack engineer. Spec: docs/CHECKS.md. */
import type { CheckDef } from "../types.js";
import { contact } from "./contact.js";
import { docsFaq } from "./docs-faq.js";
import { freshnessAuthor } from "./freshness-author.js";
import { httpsCanonical } from "./https-canonical.js";
import { jsonLd } from "./json-ld.js";
import { landmarks } from "./landmarks.js";
import { llmsTxt } from "./llms-txt.js";
import { metaOg } from "./meta-og.js";
import { noJsContent } from "./no-js-content.js";
import { pricingNextStep } from "./pricing-next-step.js";
import { robotsAi } from "./robots-ai.js";
import { sitemap } from "./sitemap.js";

export const checks: CheckDef[] = [
  llmsTxt,
  robotsAi,
  sitemap,
  landmarks,
  jsonLd,
  metaOg,
  noJsContent,
  pricingNextStep,
  docsFaq,
  contact,
  httpsCanonical,
  freshnessAuthor,
];
