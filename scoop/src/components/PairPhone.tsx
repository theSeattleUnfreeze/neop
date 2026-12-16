"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const LOCAL = { "content-type": "application/json", "x-scoop-local": "1" };
const QR_SHOWN_MS = 120_000;

type PairInfo = {
  url: string;
  candidates: string[];
  problem: string | null;
  user: string;
  hasCredentials: boolean;
  reachable: boolean | null;
  svg: string | null;
};

async function ask(body: { url?: string; qr?: boolean }): Promise<PairInfo> {
  const res = await fetch("/api/stack/pair", {
    method: "POST",
    cache: "no-store",
    headers: LOCAL,
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "could not prepare the pairing code");
  return json as PairInfo;
}

/** Knots node address and login as a QR for the neop Android app. Shown on request, hidden after two minutes. */
export function PairPhone() {
  const [info, setInfo] = useState<PairInfo | null>(null);
  const [url, setUrl] = useState("");
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
    setSvg(null);
  }, []);

  const refresh = useCallback(async (next?: string) => {
    setBusy(true);
    setError(null);
    try {
      const got = await ask(next ? { url: next } : {});
      setInfo(got);
      setUrl((current) => next ?? (current || got.url));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [refresh]);

  const show = async () => {
    setBusy(true);
    setError(null);
    try {
      const got = await ask({ url, qr: true });
      setInfo(got);
      if (!got.svg) throw new Error(got.problem ?? "No QR: the node login is not in the stack file.");
      setSvg(got.svg);
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setSvg(null), QR_SHOWN_MS);
    } catch (err) {
      setSvg(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const canShow = !!info && info.hasCredentials && !info.problem && !busy;

  return (
    <section className="scoop-panel stack-pair">
      <div className="section-head">
        <h2>Pair the phone</h2>
      </div>
      <p className="muted">
        Shows the Knots node address and RPC login as a QR for the neop Android app (Settings, Scan
        QR). Anyone who sees the code can call that node&apos;s RPC, so scan it and hide it. It
        hides itself after two minutes.
      </p>
      {error ? <p className="banner bad">{error}</p> : null}
      <label className="field">
        <span>Address the phone will use</span>
        <input
          value={url}
          placeholder="http://192.168.1.20:48332"
          onChange={(e) => {
            setUrl(e.target.value);
            hide();
          }}
          onBlur={() => void refresh(url.trim() || undefined)}
          spellCheck={false}
        />
      </label>
      {info && info.candidates.length > 1 ? (
        <p className="muted">
          This PC is also at:{" "}
          {info.candidates
            .filter((candidate) => candidate !== url)
            .map((candidate) => (
              <button
                key={candidate}
                type="button"
                className="scoop-btn"
                onClick={() => {
                  hide();
                  setUrl(candidate);
                  void refresh(candidate);
                }}
              >
                {candidate}
              </button>
            ))}
        </p>
      ) : null}
      {info?.problem ? <p className="banner warn">{info.problem}</p> : null}
      {info && !info.problem && info.reachable === false ? (
        <p className="banner warn">
          Nothing answered at that address from this PC. The phone will not reach it either. Knots
          needs <span className="mono">rpcbind</span> / <span className="mono">rpcallowip</span> for
          the LAN, and a Docker publish of <span className="mono">0.0.0.0</span> rather than{" "}
          <span className="mono">127.0.0.1</span>.
        </p>
      ) : null}
      {info && !info.hasCredentials ? (
        <p className="banner warn">
          No RPC login for the Knots node. Add the RPC user and password, or a cookie file, under
          All service paths.
        </p>
      ) : null}
      {info?.hasCredentials ? (
        <p className="muted">
          Login user: <span className="mono">{info.user}</span>. The password goes into the code
          only.
        </p>
      ) : null}
      {svg ? (
        <div className="pair-qr">
          <img
            alt="Pairing QR code for the neop app"
            width={288}
            height={288}
            style={{ background: "#fff", borderRadius: 8, display: "block" }}
            src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
          />
          <button type="button" className="scoop-btn" onClick={hide}>
            Hide
          </button>
        </div>
      ) : (
        <button type="button" className="scoop-btn" onClick={() => void show()} disabled={!canShow}>
          Show QR
        </button>
      )}
    </section>
  );
}
