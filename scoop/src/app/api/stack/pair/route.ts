import { NextResponse } from "next/server";
import { localOnly } from "@/lib/api/localOnly";
import { credentials } from "@/lib/broadcast/nodeRpc";
import { loadStackConfig, serviceById } from "@/lib/stack/config";
import {
  buildPairingLink,
  lanAddresses,
  phoneEndpoint,
  phoneUrlProblem,
  probeReachable,
  qrSvg,
} from "@/lib/stack/pairing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Pairing QR for the Android app. POST because the answer can hold the node
 * login. The login is only ever inside the SVG: the JSON never carries the
 * password, and nothing here logs it.
 */
export async function POST(req: Request) {
  const denied = localOnly(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { url?: unknown; qr?: unknown } | null;
  try {
    const svc = serviceById(loadStackConfig(), "knots-node");
    const endpoint = svc.endpoint.trim();
    if (!endpoint) {
      return NextResponse.json(
        { error: "Set the Knots RPC URL on the Stack page first." },
        { status: 400, headers: NO_STORE }
      );
    }
    const lans = lanAddresses();
    const candidates = [...new Set(lans.map((lan) => phoneEndpoint(endpoint, lan.address)).filter(Boolean))];
    const asked = typeof body?.url === "string" ? body.url.trim() : "";
    const url = asked || candidates[0] || phoneEndpoint(endpoint, "");
    const problem = url ? phoneUrlProblem(url) : "No LAN address found on this PC. Type the node address.";
    const creds = credentials(svc.cookieFile, svc.rpcUser, svc.rpcPassword);
    const reachable = url && !problem ? await probeReachable(url) : null;
    const wantQr = body?.qr === true;
    const svg = wantQr && url && !problem && creds ? qrSvg(buildPairingLink({ url, user: creds.user, password: creds.password })) : null;
    return NextResponse.json(
      {
        url,
        candidates,
        problem,
        user: creds?.user ?? "",
        hasCredentials: !!creds,
        reachable,
        svg,
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}
