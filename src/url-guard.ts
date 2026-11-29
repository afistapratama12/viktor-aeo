/**
 * URL guard (SSRF protection). Owner: Full-stack engineer. Spec: docs/WEB.md § Security.
 *
 * `assertAuditableUrl` validates user input up front (nice 400 errors).
 * `src/fetch.ts` re-checks every hop at connect time with `guardedLookup`, so redirects and
 * DNS rebinding can't reach a private address either.
 */
import dns from "node:dns";
import net from "node:net";

export const URL_GUARD_STUB = false;
export const MAX_URL_LENGTH = 2048;

/** 400-class rejection; `code` goes into the API error body. Message is shown to the user as-is. */
export class UrlRejectedError extends Error {
  constructor(
    public readonly code: "invalid_url" | "blocked_url",
    message: string,
  ) {
    super(message);
    this.name = "UrlRejectedError";
  }
}

export interface ResolvedAddress {
  address: string;
  family: number;
}
/** All addresses for a hostname (dns.lookup semantics, so /etc/hosts counts). Injectable for tests. */
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;
export const systemResolver: Resolver = (hostname) => dns.promises.lookup(hostname, { all: true, verbatim: true });

/* ------------------------------------------------------------------ */
/* Address classification                                               */
/* ------------------------------------------------------------------ */

const BLOCKED = new net.BlockList();
// IPv4: "this network", private, CGNAT, loopback, link-local (incl. 169.254.169.254 metadata),
// IETF protocol assignments, TEST-NETs, benchmarking, multicast + reserved + broadcast.
for (const [a, p] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  BLOCKED.addSubnet(a, p, "ipv4"); // also matches IPv4-mapped IPv6 (::ffff:a.b.c.d)
// IPv6: unspecified/loopback/IPv4-compatible (::/96), discard, documentation, ULA, link-local, site-local, multicast.
for (const [a, p] of [
  ["::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const)
  BLOCKED.addSubnet(a, p, "ipv6");

/** Expands an IPv6 literal to 8 16-bit groups, or null. */
function ipv6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0]!;
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const o = v4[1]!.split(".").map(Number);
    s = s.slice(0, -v4[1]!.length) + `${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`;
  }
  const [head, tail] = s.split("::") as [string, string | undefined];
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail !== "" ? tail.split(":") : [];
  const fill = tail !== undefined ? 8 - h.length - t.length : 0;
  const groups = [...h, ...Array(Math.max(0, fill)).fill("0"), ...t].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

const v4From = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** True for loopback, private, link-local/metadata, CGNAT, 0/8, multicast, ULA, and IPv6 forms embedding those. */
export function isPrivateAddress(ip: string): boolean {
  const addr = ip.replace(/^\[|\]$/g, "");
  const fam = net.isIP(addr);
  if (fam === 4) return BLOCKED.check(addr, "ipv4");
  if (fam !== 6) return false;
  if (BLOCKED.check(addr, "ipv6")) return true;
  const g = ipv6Groups(addr);
  if (!g) return true; // unparseable literal: refuse
  // IPv4-mapped (::ffff:0:0/96) — BlockList covers it, but be explicit.
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return BLOCKED.check(v4From(g[6]!, g[7]!), "ipv4");
  // NAT64 (64:ff9b::/96) and 6to4 (2002::/16) embed an IPv4 address.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return BLOCKED.check(v4From(g[6]!, g[7]!), "ipv4");
  if (g[0] === 0x2002) return BLOCKED.check(v4From(g[1]!, g[2]!), "ipv4");
  return false;
}

/** Hostnames that are local by name, before any DNS. */
export function isBlockedHostname(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h === "") return true;
  return net.isIP(h) !== 0 && isPrivateAddress(h);
}

/** Throws UrlRejectedError("blocked_url") if the host is local by name or any resolved address is private. */
export async function assertPublicHost(hostname: string, resolve: Resolver = systemResolver): Promise<void> {
  const h = hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (isBlockedHostname(h)) throw new UrlRejectedError("blocked_url", `${h} is a local or private address — only public sites can be audited.`);
  if (net.isIP(h)) return;
  let addrs: ResolvedAddress[];
  try {
    addrs = await resolve(h);
  } catch {
    return; // not resolvable: the fetch fails with a clear "could not reach" (502), nothing private was reached
  }
  const bad = addrs.find((a) => isPrivateAddress(a.address));
  if (bad) throw new UrlRejectedError("blocked_url", `${h} resolves to a private address (${bad.address}) — only public sites can be audited.`);
}

/**
 * `lookup` for http.request: resolves, then refuses private addresses at connect time.
 * Literal IPs never reach `lookup`, so callers must also check `isBlockedHostname` before connecting.
 */
export function guardedLookup(resolve: Resolver = systemResolver, isBlocked: (ip: string) => boolean = isPrivateAddress): net.LookupFunction {
  return ((hostname: string, options: dns.LookupOptions, cb: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void) => {
    resolve(hostname).then(
      (addrs) => {
        const fam = typeof options === "object" && options?.family ? Number(options.family) : 0;
        const usable = fam === 4 || fam === 6 ? addrs.filter((a) => a.family === fam) : addrs;
        const bad = usable.find((a) => isBlocked(a.address));
        if (bad) return cb(Object.assign(new Error(`blocked: ${hostname} resolves to private address ${bad.address}`), { code: "EBLOCKED" }), "", 0);
        if (usable.length === 0) return cb(Object.assign(new Error(`no address for ${hostname}`), { code: "ENOTFOUND" }), "", 0);
        if (typeof options === "object" && options?.all) return cb(null, usable as dns.LookupAddress[]);
        cb(null, usable[0]!.address, usable[0]!.family);
      },
      (err: NodeJS.ErrnoException) => cb(err, "", 0),
    );
  }) as unknown as net.LookupFunction;
}

/* ------------------------------------------------------------------ */
/* User input                                                           */
/* ------------------------------------------------------------------ */

export interface GuardOptions {
  allowPrivate?: boolean;
  /** Injected for tests; defaults to dns.lookup(all). */
  resolve?: Resolver;
}

/** Normalizes and validates a user-supplied URL. Throws UrlRejectedError. */
export async function assertAuditableUrl(input: string, opts: GuardOptions = {}): Promise<URL> {
  const raw = String(input ?? "").trim();
  if (!raw) throw new UrlRejectedError("invalid_url", "Enter a URL to audit, e.g. https://example.com");
  if (raw.length > MAX_URL_LENGTH) throw new UrlRejectedError("invalid_url", `URL is too long (${raw.length} characters, max ${MAX_URL_LENGTH}).`);
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new UrlRejectedError("invalid_url", `Not a valid URL: ${raw.slice(0, 200)}`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new UrlRejectedError("invalid_url", "Only http and https URLs can be audited.");
  if (u.username || u.password) throw new UrlRejectedError("invalid_url", "URLs with a username or password can't be audited — remove the 'user:pass@' part.");
  if (u.href.length > MAX_URL_LENGTH) throw new UrlRejectedError("invalid_url", `URL is too long (max ${MAX_URL_LENGTH} characters).`);
  if (opts.allowPrivate) return u;
  if (u.port !== "" && u.port !== "80" && u.port !== "443")
    throw new UrlRejectedError("blocked_url", `Port ${u.port} is not allowed — only public sites on ports 80 and 443 can be audited.`);
  await assertPublicHost(u.hostname, opts.resolve);
  return u;
}
