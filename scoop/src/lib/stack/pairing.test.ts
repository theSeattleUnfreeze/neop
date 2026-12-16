import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPairingLink,
  isCgnatIPv4,
  isLoopbackHost,
  isPrivateLanIPv4,
  lanAddresses,
  phoneEndpoint,
  phoneUrlProblem,
  qrSvg,
} from "./pairing.ts";

describe("pairing addresses", () => {
  it("knows LAN, CGNAT and loopback ranges", () => {
    for (const ip of ["10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.20"]) assert.ok(isPrivateLanIPv4(ip), ip);
    for (const ip of ["172.32.0.1", "8.8.8.8", "192.169.0.1", "300.1.1.1", "10.0.0", "x"]) assert.ok(!isPrivateLanIPv4(ip), ip);
    assert.ok(isCgnatIPv4("100.64.0.1") && isCgnatIPv4("100.127.255.255"));
    assert.ok(!isCgnatIPv4("100.63.0.1") && !isCgnatIPv4("100.128.0.1"));
    for (const h of ["127.0.0.1", "127.8.8.8", "localhost", "::1", "[::1]", "0.0.0.0"]) assert.ok(isLoopbackHost(h), h);
    assert.ok(!isLoopbackHost("192.168.1.1"));
  });

  it("lists only external private IPv4 addresses, LAN before CGNAT", () => {
    const entry = (address: string, family: "IPv4" | "IPv6", internal = false) =>
      ({ address, family, internal, netmask: "", mac: "", cidr: null }) as never;
    const list = lanAddresses({
      lo0: [entry("127.0.0.1", "IPv4", true)],
      utun3: [entry("100.101.102.103", "IPv4")],
      en0: [entry("fe80::1", "IPv6"), entry("192.168.1.20", "IPv4")],
      docker0: [entry("172.17.0.1", "IPv4")],
      wan: [entry("203.0.113.9", "IPv4")],
    });
    assert.deepEqual(
      list.map((l) => l.address),
      ["172.17.0.1", "192.168.1.20", "100.101.102.103"]
    );
    assert.equal(list[1].iface, "en0");
  });

  it("swaps a loopback node host for the LAN address and keeps the rest", () => {
    assert.equal(phoneEndpoint("http://127.0.0.1:48332", "192.168.1.20"), "http://192.168.1.20:48332");
    assert.equal(phoneEndpoint("http://localhost:48332/wallet/x?y=1", "192.168.1.20"), "http://192.168.1.20:48332");
    assert.equal(phoneEndpoint("http://user:pw@127.0.0.1:48332", "10.0.0.2"), "http://10.0.0.2:48332");
    assert.equal(phoneEndpoint("http://startos.local:57747", "192.168.1.20"), "http://startos.local:57747");
    assert.equal(phoneEndpoint("https://node.example.com", "192.168.1.20"), "https://node.example.com:443");
    assert.equal(phoneEndpoint("http://127.0.0.1:48332", ""), "");
    assert.equal(phoneEndpoint("not a url", "192.168.1.20"), "");
    assert.equal(phoneEndpoint("ftp://127.0.0.1:1", "192.168.1.20"), "");
  });

  it("flags what the phone app would refuse", () => {
    assert.equal(phoneUrlProblem("http://192.168.1.20:48332"), null);
    assert.equal(phoneUrlProblem("http://node.local:48332"), null);
    assert.equal(phoneUrlProblem("http://100.101.1.1:48332"), null);
    assert.equal(phoneUrlProblem("https://node.example.com:443"), null);
    for (const bad of [
      "http://127.0.0.1:48332",
      "http://192.168.1.20",
      "http://user:pw@192.168.1.20:48332",
      "http://8.8.8.8:48332",
      "http://node.example.com:48332",
      "ftp://192.168.1.20:21",
      "192.168.1.20:48332",
      "",
    ]) {
      assert.ok(phoneUrlProblem(bad), bad);
    }
  });
});

describe("pairing link", () => {
  it("round-trips awkward characters through the query string", () => {
    const link = buildPairingLink({ url: "http://192.168.1.20:48332", user: "__cookie__", password: "a b&c=d+e/é%" });
    assert.ok(link.startsWith("neop://pair?v=1&"));
    const q = new URL(link.replace("neop://", "http://")).searchParams;
    assert.equal(q.get("v"), "1");
    assert.equal(q.get("url"), "http://192.168.1.20:48332");
    assert.equal(q.get("user"), "__cookie__");
    assert.equal(q.get("pass"), "a b&c=d+e/é%");
  });
});

describe("qr svg", () => {
  it("draws a square code with a quiet zone and is deterministic", () => {
    const text = buildPairingLink({ url: "http://192.168.1.20:48332", user: "__cookie__", password: "0".repeat(64) });
    const a = qrSvg(text);
    assert.equal(a, qrSvg(text));
    const m = /viewBox="0 0 (\d+) (\d+)"/.exec(a);
    assert.ok(m && m[1] === m[2]);
    const size = Number(m[1]);
    assert.ok(size >= 29 + 8 && size <= 57 + 8, `unexpected size ${size}`);
    assert.match(a, /^<svg [^>]*>.*<\/svg>$/);
    assert.ok(!a.includes("0000000000000000"), "payload is not echoed as text");
  });
});
