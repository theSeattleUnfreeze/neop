/**
 * Pairing link for the neop Android app: the Knots node RPC address and login,
 * shown as a QR on the PC and read by the phone. Do not log the link, the
 * password, or the SVG. The link is built per request and never stored.
 */

import net from "node:net";
import os from "node:os";
import qrcode from "qrcode-generator";

export const PAIR_LINK_PREFIX = "neop://pair";

export type LanAddress = { iface: string; address: string };

function octets(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  return nums.every((n) => n >= 0 && n <= 255) ? nums : null;
}

/** 10/8, 172.16/12, 192.168/16: addresses a home or office LAN hands out. */
export function isPrivateLanIPv4(ip: string): boolean {
  const o = octets(ip);
  if (!o) return false;
  return o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168);
}

/** 100.64/10 carrier-grade NAT space, which Tailscale also uses. The app allows it. */
export function isCgnatIPv4(ip: string): boolean {
  const o = octets(ip);
  return !!o && o[0] === 100 && o[1] >= 64 && o[1] <= 127;
}

export function isLoopbackHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost" || h === "::1" || h === "::" || h === "0.0.0.0") return true;
  const o = octets(h);
  return !!o && o[0] === 127;
}

type Ifaces = ReturnType<typeof os.networkInterfaces>;

/** This PC's LAN IPv4 addresses, home-style ranges first, CGNAT last. */
export function lanAddresses(ifaces: Ifaces = os.networkInterfaces()): LanAddress[] {
  const found: LanAddress[] = [];
  for (const [iface, list] of Object.entries(ifaces)) {
    for (const entry of list ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      if (isPrivateLanIPv4(entry.address) || isCgnatIPv4(entry.address)) {
        found.push({ iface, address: entry.address });
      }
    }
  }
  const rank = (ip: string) => (isPrivateLanIPv4(ip) ? 0 : 1);
  return found.sort((a, b) => rank(a.address) - rank(b.address) || a.address.localeCompare(b.address));
}

/**
 * The address the phone should use for a node the PC reaches as `endpoint`.
 * A loopback host means "this PC", so it becomes the PC's LAN address. Anything
 * else is kept. Path, query and credentials in the URL are dropped.
 */
export function phoneEndpoint(endpoint: string, lanIp: string): string {
  let url: URL;
  try {
    url = new URL(endpoint.trim());
  } catch {
    return "";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "";
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  const host = isLoopbackHost(url.hostname) ? lanIp : url.hostname;
  if (!host) return "";
  const bracketed = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${url.protocol}//${bracketed}:${port}`;
}

/**
 * Why the phone app would refuse this address, or null. Mirrors the app's
 * RpcHostPolicy: https anywhere, plain http only to LAN-ish hosts.
 */
export function phoneUrlProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return "That is not a URL. Use a form like http://192.168.1.20:48332.";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "Use http:// or https://.";
  if (url.username || url.password) return "Leave the login out of the URL.";
  // URL drops a default port (https://host:443), but the app wants it written out.
  const authority = raw.trim().replace(/^[a-z]+:\/\//i, "").split(/[/?#]/)[0];
  if (!/:\d+$/.test(authority)) return "Add the RPC port to the URL.";
  if (url.protocol === "https:") return null;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isLoopbackHost(host)) return "127.0.0.1 is this PC. The phone needs the PC's LAN address.";
  if (isPrivateLanIPv4(host) || isCgnatIPv4(host) || host.endsWith(".local")) return null;
  if (octets(host)?.[0] === 169 && octets(host)?.[1] === 254) return null;
  if (host.includes(":") && /^(fe[89ab]|f[cd])/.test(host)) return null;
  return "The app only uses plain http:// to LAN addresses. Use a LAN IP or an https:// address.";
}

/** neop://pair?v=1&url=…&user=…&pass=… The app only prefills Settings from it. */
export function buildPairingLink(input: { url: string; user: string; password: string }): string {
  const q = new URLSearchParams();
  q.set("v", "1");
  q.set("url", input.url);
  q.set("user", input.user);
  q.set("pass", input.password);
  return `${PAIR_LINK_PREFIX}?${q.toString()}`;
}

/** Black on white SVG with a 4 module quiet zone, as a single path. */
export function qrSvg(text: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const margin = 4;
  let path = "";
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      if (qr.isDark(y, x)) path += `M${x + margin},${y + margin}h1v1h-1z`;
    }
  }
  const size = n + margin * 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`
  );
}

/** Quick check that something answers on the address, from this PC. LAN-ish hosts only. */
export function probeReachable(raw: string, timeoutMs = 2_000): Promise<boolean | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return Promise.resolve(null);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const lanish = isPrivateLanIPv4(host) || isCgnatIPv4(host) || isLoopbackHost(host) || host.endsWith(".local");
  if (!lanish) return Promise.resolve(null);
  const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}
