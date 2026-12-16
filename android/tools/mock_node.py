#!/usr/bin/env python3
"""Fake bitcoind JSON-RPC endpoint for exercising the Android app without a node.

    python3 android/tools/mock_node.py [--port 48332] [--user neop] [--password neop]

Answers the five calls the dashboard batches (getblockchaininfo, getnetworkinfo,
getpeerinfo, getmempoolinfo, uptime) with synthetic testnet4 data and a tip that
advances so the polling UI visibly moves. Binds loopback by default; from the
Android emulator reach it at http://10.0.2.2:<port>. Use --bind 0.0.0.0 for a
real device on the same LAN. Not a node: it validates nothing.
"""
import argparse
import base64
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

START = time.time()


def tip():
    return 169_000 + int((time.time() - START) / 10)


def handle(method):
    h = tip()
    if method == "getblockchaininfo":
        return {
            "chain": "testnet4",
            "blocks": h,
            "headers": h + 2,
            "bestblockhash": f"{h:064x}",
            "difficulty": 1_234_567.89,
            "time": int(time.time()) - 42,
            "mediantime": int(time.time()) - 900,
            "verificationprogress": 0.99981,
            "initialblockdownload": False,
            "size_on_disk": 1_043_000_000,
            "pruned": True,
            "pruneheight": h - 600,
            "warnings": ["MOCK NODE: synthetic data"],
        }
    if method == "getnetworkinfo":
        return {
            "version": 290501,
            "subversion": "/Satoshi:29.5.1/Knots:20260508/",
            "protocolversion": 70016,
            "networkactive": True,
            "connections": 4,
            "connections_in": 1,
            "connections_out": 3,
            "warnings": "",
        }
    if method == "getpeerinfo":
        return [
            {
                "id": i,
                "addr": addr,
                "network": net,
                "subver": "/Satoshi:29.5.1/Knots:20260508/",
                "inbound": inbound,
                "connection_type": ctype,
                "pingtime": 0.012 * (i + 1),
                "bytessent": 1_000_000 * (i + 1),
                "bytesrecv": 2_500_000 * (i + 1),
                "synced_headers": h + 2,
                "synced_blocks": h,
            }
            for i, (addr, net, inbound, ctype) in enumerate(
                [
                    ("192.168.1.10:48333", "ipv4", False, "outbound-full-relay"),
                    ("[2001:db8::7]:48333", "ipv6", False, "outbound-full-relay"),
                    ("abcdefghij234567.onion:48333", "onion", False, "block-relay-only"),
                    ("192.168.1.50:51234", "ipv4", True, "inbound"),
                ]
            )
        ]
    if method == "getmempoolinfo":
        return {
            "loaded": True,
            "size": 17,
            "bytes": 5400,
            "usage": 61000,
            "maxmempool": 300_000_000,
            "mempoolminfee": 0.00001,
        }
    if method == "uptime":
        return int(time.time() - START) + 3 * 86400
    raise KeyError(method)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        want = "Basic " + base64.b64encode(f"{self.server.creds}".encode()).decode()
        if self.headers.get("Authorization") != want:
            self.send_response(401)
            self.end_headers()
            return
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        calls = body if isinstance(body, list) else [body]
        out = []
        for c in calls:
            try:
                out.append({"id": c.get("id"), "result": handle(c["method"]), "error": None})
            except KeyError:
                out.append({"id": c.get("id"), "result": None, "error": {"code": -32601, "message": "Method not found"}})
        raw = json.dumps(out if isinstance(body, list) else out[0]).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--bind", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=48332)
    ap.add_argument("--user", default="neop")
    ap.add_argument("--password", default="neop")
    a = ap.parse_args()
    srv = ThreadingHTTPServer((a.bind, a.port), Handler)
    srv.creds = f"{a.user}:{a.password}"
    print(f"mock node on http://{a.bind}:{a.port} (user {a.user})")
    srv.serve_forever()
