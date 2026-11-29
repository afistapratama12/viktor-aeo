/**
 * Vercel Functions entry (Web-standard `export default { fetch }`). Owner: Full-stack engineer. Spec: docs/WEB.md.
 * The api/*.js files only re-export this module's default from ../dist/vercel.js.
 *
 * Public mode is hard-wired: allowLocal is always false and nothing (env, header, query) can turn it on.
 * Limits are per function instance (Fluid compute): ≤ 2 audits in flight, PUBLIC_RATE_LIMIT per client IP,
 * 30 s whole-audit deadline, 2 KB body.
 */
import { createHandler, PUBLIC_RATE_LIMIT, type Handle, type HandlerOptions } from "./handler.js";

/** Client IP on Vercel: first `x-forwarded-for` value, else `x-real-ip`. Undefined when neither is usable. */
export function clientIpFrom(headers: Headers): string | undefined {
  const xff = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff) return xff.slice(0, 64);
  const real = headers.get("x-real-ip")?.trim();
  return real ? real.slice(0, 64) : undefined;
}

/** Test seams only; there is deliberately no way to pass allowLocal. */
export type VercelSeams = Pick<HandlerOptions, "auditFn" | "resolve" | "now" | "rateLimit">;

export function createVercelHandler(seams: VercelSeams = {}): { fetch(request: Request): Promise<Response> } {
  const handle: Handle = createHandler({
    rateLimit: PUBLIC_RATE_LIMIT,
    ...seams,
    allowLocal: false, // hard-wired, last so nothing above can override it
    maxInFlight: 2,
    auditTimeoutMs: 30_000,
    maxBodyBytes: 2048,
  });
  return { fetch: (request: Request) => handle(request, { clientIp: clientIpFrom(request.headers) }) };
}

export default createVercelHandler();
