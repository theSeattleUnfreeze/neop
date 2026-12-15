import Link from "next/link";
import { createDb } from "@/lib/db/client";
import { loadTxDetail, parseTxid, type TxParty, type TxTipView } from "@/lib/organizer/txDetail";

function sats(value: string | null): string {
  if (value == null) return "unknown";
  return `${BigInt(value).toLocaleString()} sats`;
}

function PartyList({ title, rows }: { title: string; rows: TxParty[] }) {
  if (!rows.length) return null;
  return (
    <div className="tx-block">
      <h3>{title}</h3>
      <ul className="tx-parties">
        {rows.map((row) => (
          <li key={`${title}-${row.vout}`}>
            <span>{sats(row.valueSats)}</span>
            <span className="mono">{row.address ?? row.scriptLabel}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TipSection({ view }: { view: TxTipView }) {
  const verb =
    view.direction === "sent" ? "Sent" : view.direction === "received" ? "Received" : "Moved";
  return (
    <section className="scoop-panel tx-tip">
      <div className="section-head">
        <h2>{view.tip === "core" ? "Core" : "Knots"}</h2>
        {view.classificationLabel ? (
          <span className={view.classification === "replayed" ? "flag spill" : "flag"}>
            {view.classificationLabel}
          </span>
        ) : (
          <span className="flag">Receive</span>
        )}
      </div>
      <p className="tx-amount">
        {verb} <strong>{sats(view.amountSats)}</strong>
      </p>
      {view.classificationDetail ? <p className="muted">{view.classificationDetail}</p> : null}
      {view.direction !== "received" ? (
        <p>
          Fee{" "}
          <strong>{view.feeSats == null ? "unknown" : sats(view.feeSats)}</strong>
          {view.feeSats == null ? (
            <span className="muted"> — Scoop is missing an input value or an output.</span>
          ) : null}
        </p>
      ) : null}
      <PartyList title="Recipient" rows={view.recipients} />
      <PartyList title="Change" rows={view.change} />
      <PartyList title="OP_RETURN" rows={view.garnish} />
      {view.inputs.length ? (
        <div className="tx-block">
          <h3>Spent coins</h3>
          <ul className="tx-parties">
            {view.inputs.map((input) => (
              <li key={`${input.prevTxid}:${input.prevVout}`}>
                <span>{sats(input.valueSats)}</span>
                <span className="mono">
                  {input.prevTxid}:{input.prevVout}
                  {input.address ? ` · ${input.address}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export default async function TxPage({
  params,
  searchParams,
}: {
  params: Promise<{ txid: string }>;
  searchParams: Promise<{ account?: string; tip?: string }>;
}) {
  const { txid: raw } = await params;
  const query = await searchParams;
  const txid = parseTxid(raw);
  const accountId = Number(query.account);
  const focusTip = query.tip === "core" || query.tip === "knots" ? query.tip : null;
  const back =
    Number.isInteger(accountId) && accountId > 0 ? `/wallets/${accountId}` : "/wallets";

  if (!txid) {
    return (
      <section className="scoop-panel">
        <p className="banner bad">That transaction id is not 64 hex characters.</p>
        <p>
          <Link href="/wallets">← Wallets</Link>
        </p>
      </section>
    );
  }
  if (!process.env.SCOOP_DATABASE_URL) {
    return (
      <section className="scoop-panel">
        <p className="banner bad">SCOOP_DATABASE_URL required</p>
      </section>
    );
  }

  const detail = await loadTxDetail(createDb(), txid, focusTip);
  if (!detail) {
    return (
      <section className="scoop-panel">
        <p className="banner warn">Scoop has not recorded this transaction.</p>
        <p className="mono">{txid}</p>
        <p>
          <Link href={back}>← Back</Link>
        </p>
      </section>
    );
  }

  return (
    <div className="scoop-stack tx-page">
      <section className="scoop-panel">
        <p>
          <Link href={back}>← Back</Link>
        </p>
        <h2>Transaction</h2>
        <p className="mono tx-id">{detail.txid}</p>
        {detail.wallets.length ? (
          <p>
            Wallet{" "}
            {detail.wallets.map((wallet, index) => (
              <span key={wallet.id}>
                {index > 0 ? ", " : ""}
                <Link href={`/wallets/${wallet.id}`}>{wallet.label}</Link>
              </span>
            ))}
          </p>
        ) : (
          <p className="muted">No organizer wallet is linked to this transaction.</p>
        )}
      </section>
      {detail.tips.map((tip) => (
        <TipSection key={tip.tip} view={tip} />
      ))}
    </div>
  );
}
