// Checks every bridge request passes before it reaches a route: the Host it
// was sent to, the page it came from, its token, and (for file bytes) the
// byte range it asks for.

import {createHash, timingSafeEqual} from "node:crypto";

const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * The request was addressed to this bridge on the loopback interface. A page
 * on another site that rebinds its DNS name to 127.0.0.1 still sends its own
 * name as Host, so it is refused. During development Vite proxies with its
 * own Host (localhost:1420), so any loopback port is accepted there.
 */
export function hostAllowed(host: string | undefined, port: number, dev: boolean): boolean {
  if (!host) return false;
  const match = /^(\[[0-9a-f:.]+\]|[^:]+)(?::(\d+))?$/iu.exec(host.trim());
  if (!match) return false;
  const name = match[1]!.toLowerCase();
  if (!loopbackHosts.has(name)) return false;
  if (dev) return true;
  return match[2] !== undefined && Number(match[2]) === port;
}

/**
 * Which pages may call the bridge. The desktop app's own page only:
 * tauri://localhost (macOS, Linux) or http(s)://tauri.localhost (Windows),
 * plus the exact origins in PRISMATIX_DEV_ORIGINS (a development build of
 * the app sets it to its Vite address). A development bridge (--dev, for a
 * browser session) also takes any loopback page, as Vite runs on varying
 * ports. Never a page served on a port where the bridge itself serves a game
 * (ship.serveWeb): that page is the game's, and the game is the project's code.
 */
export interface OriginPolicy {
  dev: boolean;
  /** Exact origins also allowed (PRISMATIX_DEV_ORIGINS). */
  extra: readonly string[];
  /** Ports the bridge serves games on now. */
  servedPorts: () => Iterable<number>;
}

const tauriOrigin = /^(?:tauri:\/\/localhost|https?:\/\/tauri\.localhost)$/u;
const loopbackOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)$/u;

let policy: OriginPolicy = {dev: false, extra: [], servedPorts: () => []};

/** Sets the policy for this bridge (server.ts, once). */
export function configureOrigins(next: OriginPolicy) {
  policy = next;
}

export function devOriginsFrom(value: string | undefined): string[] {
  return (value ?? "").split(",").map((item) => item.trim().replace(/\/+$/u, "")).filter(Boolean);
}

export function studioOriginAllowed(origin: string | undefined, rules: OriginPolicy = policy): boolean {
  if (origin === undefined) return false;
  const loopback = loopbackOrigin.exec(origin);
  if (loopback && [...rules.servedPorts()].includes(Number(loopback[1]))) return false;
  if (tauriOrigin.test(origin)) return true;
  if (rules.extra.includes(origin)) return true;
  return rules.dev && loopback !== null;
}

/**
 * A request that changes something may come from the Studio's page or from no
 * page at all (a tool on this machine); never from another site and never
 * from an opaque origin such as an extension's sandboxed frame (`null`).
 */
export function originAllowedForChange(origin: string | undefined, rules: OriginPolicy = policy): boolean {
  return origin === undefined || studioOriginAllowed(origin, rules);
}

/** Compares a presented token with the session's without leaking, through timing, how much of it matched. */
export function tokensEqual(presented: unknown, expected: string): boolean {
  if (typeof presented !== "string") return false;
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b) && presented.length === expected.length;
}

export type RangeAnswer =
  | {kind: "full"}
  | {kind: "partial"; start: number; end: number}
  | {kind: "unsatisfiable"};

/**
 * A single byte range (RFC 7233 / RFC 9110 §14) for a file of `size` bytes:
 * `bytes=a-b`, `bytes=a-` or a suffix `bytes=-n` (the last n bytes). The end
 * is clamped to the file. A start past the end of the file, a first byte
 * after the last, or an empty suffix is unsatisfiable (416). A header that is
 * not a byte range, or asks for several, is ignored and the whole file sent.
 */
export function parseRange(header: string | undefined, size: number): RangeAnswer {
  if (header === undefined) return {kind: "full"};
  const match = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/iu.exec(header);
  if (!match) return {kind: "full"};
  const [, first, last] = match as unknown as [string, string, string];
  if (first === "" && last === "") return {kind: "full"};
  if (first === "") {
    const length = Number(last);
    if (length === 0 || size === 0) return {kind: "unsatisfiable"};
    return {kind: "partial", start: Math.max(0, size - length), end: size - 1};
  }
  const start = Number(first);
  if (start >= size) return {kind: "unsatisfiable"};
  if (last === "") return {kind: "partial", start, end: size - 1};
  // Digits only, so this is a number (or Infinity for an absurdly long one).
  const end = Number(last);
  if (end < start) return {kind: "unsatisfiable"};
  return {kind: "partial", start, end: Math.min(end, size - 1)};
}
