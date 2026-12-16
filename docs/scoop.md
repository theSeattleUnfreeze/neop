# Scoop

Optional **read-only** dual-tip wallet UI for Neapolitan (`neop`). Catalogs which coins exist on
**Core**, **Knots**, or **both**; shows movement per tip; surfaces likely **Spills** and
**replay receives**; organizes wallet locations and split to-dos on a self-hosted dashboard.

Scoop does **not** sign, broadcast, or speak Electrum to wallets. It watches your Core and Knots
Electrum servers (`FULCRUM_URL` / `SHULCRUM_URL`) and stores results in local Postgres.

**Lightning channels** are not migrated by Scoop. Operators should follow the external standard:

- [chrisguida Lightning on BLAKE2b master plan](https://gist.github.com/chrisguida/819e2725927e49934a583184b222bc71)
- In-repo digest: [lightning.md](lightning.md)

Wallet UTXO split doctrine (taint first; OP_RETURN RDTS garnish only): [replay.md](replay.md).
Outpoint catalog, mixed addresses, and the Coldcard multisig exit: [coin-control.md](coin-control.md).

Default **testnet4** examples use `:15001` / `:15011`. For **mainnet** presets (self-hosted Linux
`50001`/`50002`, StartOS dynamic SSL, Umbrel), see [electrum.md](electrum.md#hosting-presets-scoop--wallets).

## Self-hosted privacy (non-negotiable)

Scoop sits next to your own Core / Knots engines — same trust boundary as Sparrow/Shrike → your node.

Wallet files, seeds, xprvs, xpubs, descriptors, addresses, and master fingerprints stay on this machine. That is the default for humans and for coding agents. Nobody should have to repeat it in a prompt.

- **Operator-owned runtime** — no SaaS, no hosted Scoop, no telemetry
- **Default bind `127.0.0.1:3847`** — do not expose without auth (v1 has none)
- **Local Electrum only** — `FULCRUM_URL` / `SHULCRUM_URL` point at your Fulcrum / Shulcrum. Do not retarget them at a public server while a real wallet is loaded
- **No private keys** — notes may describe wallet locations; keep them on this host
- **No exfiltration** — do not send wallet material to hosted APIs, block explorers, issue trackers, pull requests, commits, logs, or chat. A format check may report the file type and whether a public key was found. It does not print the key, the addresses, or the seed
- Postgres holds xpubs/scripthashes/notes — treat the DB as sensitive. Do not commit it or `~/.neop/stack.json`
- **Backup** — the catalog is that database, not the browser. `/backup` downloads a password-encrypted file (scrypt + AES-256-GCM) and can restore it. The password is not stored. Keep the file and the password.

### Install matrix

| Platform | Path |
|----------|------|
| Linux / macOS | **pnpm** in `scoop/` |
| Windows | **Docker Compose** (`docker-compose.scoop.yml --profile scoop`) |
| Any | Docker optional (Postgres + Scoop; Electrum on host) |

```bash
# Unix / macOS (preferred)
cd scoop && cp .env.example .env && pnpm install && pnpm test && pnpm run db:migrate && pnpm run dev
# http://127.0.0.1:3847

# Windows / Docker
docker compose -f docker-compose.scoop.yml --profile scoop up --build
# UI + Postgres on loopback only
```

### Who starts what

The browser has no shell. A Start button on **Stack** (`/stack`) or the dashboard is a POST to
`http://127.0.0.1:3847/api/stack/service` with the header `x-scoop-local: 1`. The Host must be
loopback, so a page loaded from somewhere else cannot call it. The Scoop process, running as you
on this PC, then starts:

| Service | What the Scoop process runs |
|---------|-----------------------------|
| Core node | `bitcoind -datadir=…` from the path in the stack file |
| Core Fulcrum | `docker start` of the named container, or `docker run` if it does not exist yet |
| Knots RPC tunnel | the local PowerShell script named in the stack file |

Knots and Knots Fulcrum on another machine have no Start button. Scoop does not open SSH because
a page asked. That only works when Scoop itself is the host process (`scoop.cmd`, `./scripts/scoop.sh`,
or `pnpm run dev`). The Scoop Docker container cannot start host bitcoind.

### One command

From the repo root, `scoop.cmd` on Windows or `./scripts/scoop.sh` on Unix:

1. Starts the `postgres-scoop` container when nothing is listening on `127.0.0.1:5432`.
   From WSL, `docker` has to be the Docker Desktop integration for that distro. If it is only
   the “command not found in this WSL distro” stub, the script tries `docker.exe` and, if that
   also fails, keeps going. The same script uses `pnpm` or `npm` from the shell, and otherwise
   the Windows `npm` beside `npm.cmd`. `scoop.cmd` is the PowerShell path when WSL has no Node.
2. Runs `pnpm run stack:up` (or npm). That reads `SCOOP_STACK_CONFIG` or `~/.neop/stack.json`.
   For each service whose port is closed it starts Core, Core Fulcrum, and a filled-in tunnel
   the same way the page would. A service with no URL is left alone, so a second bitcoind is not
   started blind. For a remote service it runs that service's `remoteStart`
   line in a shell on this PC. A typical line is `ssh`. The command is not printed.
3. Starts Scoop at http://127.0.0.1:3847 and opens that page.

If one service fails, Scoop still opens. The dashboard can offer Core again. `remoteStart` is
edited on the Stack page for Knots and Knots Fulcrum and is stored only in the local stack file.

```json
"remoteStart": "ssh -i IDENTITY startos@STARTOS_HOST echo start-knots"
```

`stack:up` leaves a remote service alone when `remoteStart` is empty. The page never runs that line.

## Threat model

- xpubs / descriptors / addresses are sensitive. Default bind: **`127.0.0.1:3847`**.
- Do not expose Scoop on a public interface without auth (v1 has no auth).
- No private keys are stored.
- Organizer notes/reminders can name physical wallet locations — localhost-only default.

## Env

See [`scoop/.env.example`](../scoop/.env.example):

| Variable | Purpose |
|----------|---------|
| `SCOOP_DATABASE_URL` | Postgres (required for dashboard / wallets / tasks / notifications) |
| `FULCRUM_URL` | Core Electrum (`tcp://` or `ssl://`) |
| `SHULCRUM_URL` | Knots Electrum — pin [privkeyio Fulcrum v2.1.2-blake-3](https://github.com/privkeyio/Fulcrum/releases/tag/v2.1.2-blake-3) or Shulcrum (`tcp://` or `ssl://`) |
| `SCOOP_BIND` | Host/port for the Next server |
| `SCOOP_ELECTRUM_TLS_INSECURE` | `1` (default in compose) to accept StartOS self-signed Electrum TLS; `0` to verify CA |
| `SCOOP_STACK_CONFIG` | Optional path to `stack.json` (default `~/.neop/stack.json`). The dashboard probes these endpoints |
| `CORE_RPC_URL` / `CORE_COOKIE` | Core node RPC and cookie file, used when `stack.json` is absent |
| `KNOTS_RPC_URL` | Knots RPC through the local tunnel, when one is configured |

### StartOS / Umbrel / Linux examples

```bash
# Self-hosted Linux Fulcrum defaults (one process per tip / host)
FULCRUM_URL=tcp://127.0.0.1:50001
SHULCRUM_URL=ssl://127.0.0.1:50002

# StartOS Knots Fulcrum — copy Electrum (SSL) from Interfaces; use LAN IP if *.local fails
SHULCRUM_URL=ssl://192.168.0.13:49436
SCOOP_ELECTRUM_TLS_INSECURE=1
# StartOS Bitcoin Knots RPC LAN is commonly :57747 (not Electrum)

# Umbrel — paste host/port from the Fulcrum / Electrum app UI
```

## Stack status

The dashboard probes Core RPC, Core Fulcrum, Knots Fulcrum, and the Knots RPC tunnel. A catalog is ready when both Electrum servers answer and each Fulcrum is within a few blocks of its own node. Core tip vs Knots tip is not compared — the hard fork makes that gap expected. Paths and start/stop live on **Stack** (`/stack`), which reads `SCOOP_STACK_CONFIG`.

Knots on StartOS is observed from here. Scoop does not stop that host.

## Pair the phone (QR)

The **Pair the phone** panel on **Stack** shows a QR for the [Android app](../android/README.md): the Knots node's RPC address and login, so the phone does not need them typed in. The app reads it with its own camera scanner, or the phone's camera app opens it as a `neop://pair` link. Either way it only fills the app's Settings form. Connecting takes a tap on Save.

- The address comes from the Knots node URL in the stack file. A loopback host (`127.0.0.1`) becomes this PC's LAN address, since the phone cannot reach the PC's loopback. If the PC has several, pick one or type it. Scoop checks from this PC that something answers there and says so when nothing does.
- The login comes from `rpcUser` / `rpcPassword` in the stack file, or the node's cookie file. **The QR carries the password.** Anyone who sees or photographs it can call that node's RPC. It is shown on request and hides after two minutes.
- The password is only inside the QR image. The API response (`POST /api/stack/pair`, local-only, `no-store`) never contains it, and nothing logs it.
- The app refuses plain `http://` to anything but LAN, loopback, `.local`, link-local and CGNAT addresses. Scoop flags those before it draws a code.
- To limit what a lost phone can do, give the phone its own `rpcauth` login with `rpcwhitelist` for `getblockchaininfo,getnetworkinfo,getpeerinfo,getmempoolinfo,uptime` (add `rpcwhitelistdefault=0`), and put that login in the stack file for the QR, or type the address by hand.

Link format (v1): `neop://pair?v=1&url=<url>&user=<user>&pass=<password>`, each value URL-encoded.

## Linking a Sparrow (or Shrike) wallet

A **wallet** in Scoop is an xpub plus derivation path (a collection of addresses). An
**account** can later group several wallets. Coins live at addresses; we watch those
addresses on both tips.

### Least lift: copy the account xpub

**File → Export Wallet → Sparrow** writes a `.mv.db` file. That is Sparrow's H2 database, the same
file you copy when you move a wallet to another Sparrow. Scoop does not read it. The database is a
page store of Java records, not the JSON wallet text Scoop parses, and it can hold the seed.

Use the account public key instead:

1. In **Sparrow** or **Shrike**, open the wallet.
2. Open the account **Settings** tab.
3. Copy the **Extended Public Key** (`zpub` / `ypub` / `xpub`). If a derivation path is shown, copy
   that too.
4. Scoop → **Wallets** → **+ Add a wallet** (the form is already open if you have none yet).
5. Choose **Entire wallet**, paste the key, and paste the path if you copied one.

The same steps are on that Scoop form. Parsing and storage stay on this machine.

An older **JSON** wallet, or an **encrypted Sparrow file** (SPRW1, often with no extension), can
still be opened with the file control. **File → Export Wallet → Electrum** is that kind of file:
Scoop reads the account key from it. Electrum names the path `derivation` and the fingerprint
`root_fingerprint`, which Scoop does not copy. A `zpub` or `ypub` still follows its usual account
path. For any other prefix, paste the derivation path from the file. The password field is only for
an encrypted Sparrow file. Scoop keeps the account xpub and drops the seed. A `.mv.db` dropped on
that control is rejected with the Settings steps above.
6. Scoop checks the first **50** receive addresses. If none have history, it asks you to raise
   that count (large gap) or double-check the key.
7. Add wallet. Scoop syncs Electrum automatically and opens the wallet as an address table.

**Viewing coins:** open the wallet. Filter chips **All / Core / Knots / Spills** hide rows; they are not separate pages.

Shrike only talks to **Knots** Electrum (`SHULCRUM_URL`). Scoop also queries **Core** Fulcrum (`FULCRUM_URL`). If Core Fulcrum is down or still indexing, the Core column can be empty while Knots (and Shrike) show a balance. That does not mean the xpub is invalid.

Scoop treats the key as Sparrow’s **account-level** xpub and watches receive addresses
`0/0` … `0/N-1` (default N=50). Optional: watch change `1/i`, or override path. The receive
count lives under **Advanced settings**.

| Key prefix | Default assumption |
|------------|--------------------|
| `zpub` / `vpub` | Native segwit `m/84'/…` |
| `ypub` / `upub` | Nested segwit `m/49'/…` |
| `xpub` / `tpub` | Auto-detect: probe the first ~8 addresses as native / taproot / nested / legacy on your Electrum tips; if none hit, default native segwit |

**Path override** (e.g. `m/86'/0'/0'` for taproot) forces address type when the prefix is ambiguous or wrong for your wallet.

Never paste a seed or xprv.

### Advanced: one address

Paste a Bitcoin address (`bc1q…` / `3…` / `1…`). Scoop converts it to the Electrum
scripthash internally. A 64-hex scripthash still works if you already have one.

### Manual (notes only)

Source **Notes only**: name the wallet, put the xpub in **Notes**, enter approximate
balances. No Electrum sync until you link an xpub or addresses.

## Import validation harness

Throwaway-wallet tests live under `scoop/src/lib/harness/`. They expand an xpub, optionally
**discover** address type against a **mock Electrum ledger**, then assert gap + split-coin
presence (`core_only` / `knots_only` / `both`).

The BIP39 `abandon … about` mnemonic is enough: tests never talk to a live node. Fund
mock addresses with `ledger.fundBoth` / `fundCoreOnly` / `fundKnotsOnly`.

```bash
cd scoop && pnpm test
# or only the harness:
pnpm test:harness
```

| Piece | Role |
|-------|------|
| `throwawayWallets.ts` | Fixtures (start with BIP84 native segwit). Add nested/legacy/taproot mnemonics here. |
| `mockTips.ts` | In-memory Core/Knots balances & history per address |
| `validateImport.ts` | parse → discover → expand → catalog rows |

To add your throwaway wallet: append a fixture with `id`, `scriptKind`, `mnemonic` (or
`extendedKey`), and `accountPath`, then fund addresses on a `MockTipLedger` in a test.

Colors: Core = chocolate brown; Knots = pink; Both = cream (contrast adjusts for light/dark).

## Replay receive vs spill vs core-bound

| Signal | Meaning |
|--------|---------|
| **Replay receive** | Same outpoint **unspent** on Core and Knots — inbound payment replayed; split before spend |
| **Spill** | Same lineage **spent** on both tips — dual-effect spend |
| **Core-bound ok** | Core spent, Knots still unspent — expected after a Core-side split (taint or temporary OP_RETURN garnish under RDTS) |

Notifications are **in-app only** (on sync / page load). No email or push in v1.

## Status

Organizer schema, dashboard, tasks, and replay-receive detection ship under `scoop/`.
Postgres is required. Open a wallet to see one row per outpoint, grouped under the address. A mixed group is not replay risk. Replay is the outpoint unspent on both tips.
