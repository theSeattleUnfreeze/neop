# PC spike: Knots-chain node plus DATUM gateway

Brief for an agent that builds and runs the first step of the phone gateway work on a PC. The output is one script, one report, and a pass or fail answer to a short list of compatibility questions. Facts below were read from upstream releases and source on 2026-12-16. Items marked **unverified** have not been run.

## Scope

This is the **Knots chain** (Blake2b) only. Mining and DATUM are the community test stack and are outside `neopd` ([AGENTS.md](../AGENTS.md)). The script drives upstream binaries. It does not reimplement Blake2b PoW, v2 header hashing, getblocktemplate, or Stratum.

The question the spike answers: does the pinned Knots release and the Convoy DATUM gateway work together, on Testnet4, with the settings a phone will later use? The Knots node is a LAN host set up by a documented process ([Setting up the LAN Knots node](#setting-up-the-lan-knots-node)), and the spike exercises that process too. Later steps (a pruned export verified against it, then an Android runtime) depend on the answer and are not part of this spike.

### No node on the PC

**The PC runs no `bitcoind`.** Knots runs on a host on the LAN, and the spike reaches it from the PC over the LAN. The spike does not download Knots, start a node, sync a chain, or build a datadir on the PC. The only processes it starts are the DATUM gateway and, optionally, one SSH tunnel.

Installing and syncing that LAN node is its own documented step, with its own script that runs **on the LAN host**: [Setting up the LAN Knots node](#setting-up-the-lan-knots-node). The spike consumes the result.

Consequences, all deliberate:

- No Knots download, checksum, or signature phase in the spike. The node version is whatever the LAN node reports, compared with the pin.
- No sync phase in the spike. The node must already be synced. The spike does not wait for it and does not change it.
- No regtest smoke mode. Regtest needs a local `bitcoind`. The script's own logic is tested against a stub RPC server instead (see [Acceptance](#acceptance)).
- `blocknotify` is a node-side setting and the spike does not edit the node. The gateway polls instead (see [Gateway configuration](#gateway-configuration)).

### Node flavor: the user picks, this pass is Knots only

The phone node will be either **Knots** or **Core**, and the user chooses. The choice is an input from the start, so later passes do not have to retrofit it:

- Both scripts take `--node knots|core`. Default `knots`.
- In this pass only `knots` is implemented. `--node core` exits at once with code `64` and a message that the Core flavor is not built yet. It does not fall back to Knots and does not look up a Core node.
- Everything flavor-specific is named by flavor in the scripts and the report: the node-interface record (below), the stack-file entry it reads, the gateway choice, and the expected node version. Nothing assumes Knots outside those places.
- The Core pass is open, not decided here. In particular, the official OCEAN gateway does not work on the Knots chain; whether it is the right gateway for the Core chain is a question for that pass.

### Why Testnet4

Testnet4 is a scope choice, not a technical limit, and speed is only part of it:

- **Repo rule.** neop validates consensus and wallet behavior on Testnet4 before any mainnet claim ([AGENTS.md](../AGENTS.md), [testnet4.md](testnet4.md)). This is the first step of new work, so it goes first.
- **Cost.** A Testnet4 node syncs in a fraction of the time of a mainnet node, and the setup process below gets exercised end to end instead of waiting days. The Testnet4 chain also has live blocks to poll, which phase 10 needs.
- **Blast radius.** The only existing synced Knots node on the LAN is the mainnet one that feeds Fulcrum. A new, disposable Testnet4 node can be stopped, wiped, or re-pinned without touching it.

Mainnet is later, explicit, and separate. The spike has no mainnet switch, and the script refuses a node whose `chain` is not `testnet4`.

## Node interface: neop already knows it

The spike needs one thing from the user's setup: how to reach their node. Call that the **node interface**:

```text
flavor:   knots | core
rpc_url:  loopback URL the gateway and script call (the end of the tunnel)
link:     optional: ssh_target, identity_file   (only if the script holds the tunnel)
```

It carries no secret. There is no RPC password and no cookie path in it. The cookie stays on the node host behind the proxy (see [Reaching the node over the LAN](#reaching-the-node-over-the-lan)).

This work lives inside neop, and neop already records where the Knots node is. So the bootstrap **does not prompt** when neop has the answer. Resolution order, first hit wins, mirroring how Scoop loads its stack ([`scoop/src/lib/stack/config.ts`](../scoop/src/lib/stack/config.ts)):

1. **Flags.** `--rpc-url`, `--ssh`, `--identity`. An explicit flag always wins and skips everything below.
2. **neop stack file.** `--stack-file`, else `SCOOP_STACK_CONFIG`, else `~/.neop/stack.json`. For `--node knots` read two entries by `id`:
   - `knots-node`: `endpoint` is the RPC URL. In neop this is the loopback end of the tunnel.
   - `knots-link`: `startosHost` and `identityFile`, used for `--ssh` only when nothing already answers on the endpoint.
3. **Environment.** `KNOTS_RPC_URL`, the same variable Scoop uses when no stack file has a value.
4. **Saved answers.** `$SPIKE_DIR/node-interface.json`, written by step 5 on an earlier run.
5. **Ask the user.** Only when steps 1 to 4 yield no Knots RPC URL. That covers both "neop has no Knots node" and "this runs outside neop".

Rules for the stack file:

- It is sensitive ([scoop.md](scoop.md): do not commit `~/.neop/stack.json`). It can hold `rpcUser`, `rpcPassword`, `cookieFile`, and identity paths. The helper reads only the fields named above, drops everything else on load, never prints them, and never copies them into the report, the gateway config, or the saved answers. Strip a leading UTF-8 BOM before parsing, as Scoop does.
- **Read-only.** The spike never writes the stack file. Registering a node with neop is Scoop's job (its Stack page).
- A missing file, an unreadable file, bad JSON, or an empty `endpoint` all mean "neop has no Knots node". They are not errors. Fall through to the next step, and say in the report which source won.
- An `endpoint` that is not loopback (for example a direct LAN RPC URL) is refused by the loopback rule below. The spike does not use `rpcUser` or `rpcPassword` to get around that. It says to point at the loopback end of the tunnel, or to use the `knots-link` entry.

When the spike has to ask (step 5):

- Only on an interactive terminal. With no TTY, or with `--no-prompt`, print the flags that would have answered it and exit `64`. No hanging in a pipeline.
- Ask for the flavor (Knots now; Core listed as not available yet), the loopback RPC URL (default `http://127.0.0.1:15081`), and, optionally, an SSH target and identity file if the script should hold the tunnel. Never ask for an RPC password or a cookie. If the user has no node yet, point them at [Setting up the LAN Knots node](#setting-up-the-lan-knots-node) and stop.
- Validate the answers (loopback rule, URL parses) before using them, then offer to save them to `$SPIKE_DIR/node-interface.json` (mode 600, work directory, never in the repo and never in `~/.neop`).

The Android node bootstrap later follows the same contract: neop knows the node, so no prompt; otherwise it collects the node interface itself. This spike's resolver is the reference for that.

## Prerequisite: a Testnet4 Knots on the LAN

The spike needs a synced **Testnet4** Knots node on a LAN host, reachable through the loopback proxy below. It is the node the [node interface](#node-interface-neop-already-knows-it) points at. If it does not exist yet, build it with [Setting up the LAN Knots node](#setting-up-the-lan-knots-node). It does not go on the PC.

The script reads `chain` from the node and stops with a clear message if it is anything other than `testnet4`. The StartOS Knots node the other neop docs and scripts use (cookie under `.../bitcoind/data/main/`) is a mainnet node, and a `knots-node` stack entry normally points at it. That is a FAIL naming the chain, not something to work around.

## Setting up the LAN Knots node

One documented, repeatable process: install a Knots release, pin its version, and sync it to Testnet4. It is a separate script because two things need it: this spike, and the pruned export in [Later steps](#later-steps-context-only), which needs a Knots process that is not on the PC.

Deliverables for this part:

- `scripts/knots-node-setup.sh`: bash 3.2 compatible, Linux and macOS hosts. **Run it on the LAN host, never on the PC.** It is the only script in this work that downloads or starts `bitcoind`.
- `scripts/KNOTS-NODE-SETUP.md`: a short usage page next to it. It must carry the steps below, with placeholders only (`LAN_NODE_HOST`, never a real name or address).

Which LAN host is the maintainer's call. The brief needs only that it is Linux or macOS, has the disk for a Testnet4 chain, and is reachable by SSH from the PC. Do not pick one for them, and do not use the StartOS host: it is a package-managed appliance, and this process installs a tarball.

```text
scripts/knots-node-setup.sh install [--latest | --version TAG] [--node knots]
scripts/knots-node-setup.sh start
scripts/knots-node-setup.sh sync [--sync-timeout SECS]
scripts/knots-node-setup.sh proxy start|stop
scripts/knots-node-setup.sh status
scripts/knots-node-setup.sh stop
scripts/knots-node-setup.sh scratch --datadir PATH     # later step only, see below
```

**Pinning is explicit.** The script carries a pinned release (`v29.5.1.knots20260508`, published 2026-11-21) and an expected SHA-256 for each asset. A normal run installs the pin and nothing else, so two runs produce the same node.

`install --latest` is the one deliberate way to move the pin:

1. Resolve the newest release of `bitcoinknots/bitcoin`, skipping drafts and prereleases, and print it next to the current pin.
2. Download the asset for the host triple (`x86_64-linux-gnu`, `aarch64-linux-gnu`, `arm64-apple-darwin`, `x86_64-apple-darwin`) and `SHA256SUMS`, `SHA256SUMS.asc` from the same release.
3. Verify. The asset hash must match its `SHA256SUMS` line (a mismatch stops the install). If `gpg` is installed, also run `gpg --verify` on the sums file. A good signature from an unknown key is a WARN that names the key fingerprint, not a PASS. No `gpg` is a WARN.
4. Install under `$NODE_DIR/bin`, run `bitcoind -version`, and record the tag and asset hash in `$NODE_DIR/pin.json`.
5. Print the exact lines to paste into the script's pin constants. **It never edits the repo**, and it never moves the pin silently. The pin change then goes through a normal PR.

After `--latest`, the installed version and `pin.json` agree, and later runs reuse that pin. `status` reports the installed version, the pin in the script, and whether they match. `KNOTS_TAG` overrides the pin by environment variable and the report says so.

**Node configuration.** Written to `$NODE_DIR/bitcoin.conf` with mode 600. The chain flag `-testnet4` goes on the command line. This pass has no flag to select another chain.

```text
server=1
listen=0
rpcbind=127.0.0.1
rpcallowip=127.0.0.1
rpcport=<NODE_RPC_PORT>
port=<NODE_P2P_PORT>
blockmaxweight=785000
coinstatsindex=1
```

- `blockmaxweight=785000` is the gateway README's recommendation, so the node is ready for the gateway. Knots defaults for everything else. No `txindex`, no `prune` (pruning is its own gated step).
- `coinstatsindex=1` costs disk and indexing time, and exists so a pruned copy can later be compared with this node at a given height. Drop it with `--no-coinstatsindex` if the copy will be compared at the tip only.
- RPC stays on loopback on the LAN host. It is never opened to the LAN (no `rpcbind` or `rpcallowip` beyond loopback). The PC reaches it only through the proxy and SSH tunnel below.
- Defaults: `NODE_DIR=$HOME/.neop-knots-testnet4`, RPC `48342`, P2P `48343`. Reject a `NODE_DIR` containing whitespace. Check the ports are free first.

**Sync.** `sync` starts `bitcoind -daemon` and polls every 15 seconds, printing height, header height, and progress. It is synced when `blocks` equals `headers`, `headers` is greater than zero, and the height has not changed for two consecutive polls. Do not rely on `initialblockdownload`, because a quiet test chain can leave it set. Loading the block index returns error `-28`, so keep polling for up to two minutes. The sync is resumable: re-running reuses the datadir. A timeout writes what it has and exits `2`.

**Proxy.** `proxy start` runs the existing [`scripts/startos-rpc-auth-proxy.py`](../scripts/startos-rpc-auth-proxy.py) on the LAN host, bound to its loopback only, with `--cookie $NODE_DIR/testnet4/.cookie --upstream 127.0.0.1:<NODE_RPC_PORT> --listen 127.0.0.1:15081`. It reuses the proxy as is. The cookie stays on the LAN host, and the proxy re-reads it on every connection, so a node restart does not need a proxy restart. Check the exact cookie path with `status`, since the chain subdirectory name for Testnet4 is **unverified** for Knots 29.5.1.

**When it is done,** `status` prints the node interface the PC needs, with placeholders for anything host-specific, for example:

```text
node interface (copy to the PC):
  flavor: knots
  link:   ssh -N -L 127.0.0.1:15081:127.0.0.1:15081 USER@LAN_NODE_HOST
  rpc_url: http://127.0.0.1:15081
```

On the PC the user registers that in neop (the Stack page writes the `knots-node` and `knots-link` entries), or passes the same values as flags. The setup script never writes `~/.neop/stack.json`: it runs on a different machine.

Rules:

- **No wallet material.** No wallet is created. No wallet RPC is called. The setup script touches no mainnet data.
- **Only stop what this script started**, tracked by a pidfile in `$NODE_DIR`.
- **Redaction.** `status` and every report replace `$HOME` with `~` and never print the cookie, the SSH target, or an address.
- `bash -n` and `shellcheck` clean, like the spike script.

The spike's [Acceptance](#acceptance) runs this process end to end first, then runs the spike against the node it produced. That is how the setup path is exercised and not just written down.

## Reaching the node over the LAN

RPC to the node never crosses the LAN directly, and no RPC secret is stored on the PC. The path is the one already proven for Fulcrum in [fulcrum-roundtrip.md](benchmarks/fulcrum-roundtrip.md):

```text
datum_gateway / script (PC)
  -> http://127.0.0.1:15081          PC loopback, end of an SSH -L tunnel
  -> ssh to LAN_NODE_HOST
  -> 127.0.0.1:15081 on LAN_NODE_HOST  scripts/startos-rpc-auth-proxy.py
  -> node RPC                         proxy injects the node cookie
```

The proxy runs on the node host, listens on that host's loopback only, and reads the cookie there. The cookie never leaves the node host. Any user name and password the PC sends are discarded and replaced. The spike therefore uses the literal placeholder `neop` for both. They are not credentials.

Rules:

- **The RPC URL must be loopback.** The script refuses any `--rpc-url` whose host is not `127.0.0.1`, `::1`, or `localhost`. There is no override. Do not open the node's RPC to the LAN (`rpcbind`, `rpcallowip`) for this spike, and do not copy `.cookie` to the PC.
- **The spike does not deploy or change anything on the node host.** The proxy must already be running (see below). The script checks that the URL answers and stops with the fix if not.
- **Read-only RPC.** The script and the helper allow only these methods: `getblockchaininfo`, `getnetworkinfo`, `getblockcount`, `getmempoolinfo`, `getblocktemplate`, `validateaddress`. Never wallet RPCs, `submitblock`, `generate*`, `stop`, or anything else. The gateway itself calls `submitblock` only if a miner finds a block, and no miner is attached.
- **Do not stop or restart the node.** If it is the StartOS node, it is the operator's always-on tip and also feeds Fulcrum.
- **Go easy on the node.** It queues RPC work behind a syncing Fulcrum, so use long timeouts (60 seconds per call) and treat HTTP 503 and RPC error `-28` as "busy, retry", not as failure. Do not run the spike while Fulcrum is re-syncing.

### Link options

Pick one. All of them end at a loopback port on the PC.

| Where the script runs | How the tunnel is held |
|-----------------------|------------------------|
| Linux or macOS | `--ssh USER@LAN_NODE_HOST --identity ~/.ssh/KEY`: the script opens `ssh -N -L 127.0.0.1:15081:127.0.0.1:15081` for the run and closes it on exit. Only a tunnel this run started is closed. |
| Windows, script in WSL | Use `--ssh` from inside WSL (the key must be readable in WSL). A tunnel held by Windows on `127.0.0.1` is **not visible from WSL2** with default NAT networking. **Unverified**; mirrored networking may change that. |
| Existing watchdog | If [`scripts/startos-knots-link.ps1`](../scripts/startos-knots-link.ps1) or another tunnel already holds the port, omit `--ssh`. The script uses what answers on `--rpc-url`. That watchdog also deploys and repairs the proxy on the node host, so prefer it when the proxy is not yet running. |

Do not point two tunnels at the same local port. Use `--rpc-port` to move the script's tunnel if the watchdog owns 15081.

Setup checklist, with placeholders only (never commit real hostnames or addresses):

1. On the node host: the proxy is listening on `127.0.0.1:15081` and its `--upstream` points at the Testnet4 node's RPC. For a node built by `scripts/knots-node-setup.sh`, `proxy start` does this. The default in the proxy script is the StartOS mainnet package; any other setup passes the right `--cookie` and `--upstream`.
2. On the PC: a tunnel from `127.0.0.1:15081` to the node host's `127.0.0.1:15081`.
3. Check it: a `getblockcount` through `http://127.0.0.1:15081` returns a number.

Prefer the node host's LAN IP over a `*.local` name if mDNS fails ([hosting.md](hosting.md)).

## Deliverables

- `scripts/datum-spike.sh`: bash 3.2 compatible (macOS default shell), Linux and macOS only. On Windows use WSL.
- `scripts/datum-spike-rpc.py`: a small `python3` helper (standard library only) that resolves the node interface, makes the allow-listed RPC calls, and checks the template. The shell script calls it. This is the part that reads the stack file and talks to the node, so it is the part with tests.
- `tests/test_datum_spike_rpc.py`: runs the helper against a stub JSON-RPC HTTP server and fixture stack files in the test process. The stub is a test double, not a node.
- `scripts/DATUM-SPIKE.md`: a short usage page next to the script, like `scripts/BROADCAST-WAVE.md`. It must carry the LAN setup above.
- `scripts/knots-node-setup.sh` and `scripts/KNOTS-NODE-SETUP.md`: the node setup process, see [Setting up the LAN Knots node](#setting-up-the-lan-knots-node).
- No other files. Do not add a Dockerfile, a service unit, or an Android project.

## Pinned inputs

| Item | Value |
|------|-------|
| Expected node | Knots `v29.5.1.knots20260508` (published 2026-11-21), the pin in `scripts/knots-node-setup.sh`, as reported by `getnetworkinfo` `subversion`. A different version is a WARN that names both, not a failure. The spike does not install or upgrade it. Moving the pin is `knots-node-setup.sh install --latest`, see above. |
| Gateway repo | `https://github.com/CONVOYMining/datum_gateway` |
| Gateway tag | `v0.5.0beta` (published 2026-10-10), commit `69c61a95cb941c35138c30b8d738e789ad8cdac1` |

The gateway release has no binary assets. Clone with git and build. Do not use the "Source code" downloads. After checkout, compare `git rev-parse HEAD` with the pinned commit and fail if they differ. Both pins are overridable by environment variable (`KNOTS_EXPECTED`, `GATEWAY_REF`). An override of `GATEWAY_REF` skips the commit comparison and says so in the report.

The official OCEAN gateway (`OCEAN-xyz/datum_gateway`) does **not** work on the Knots chain. Do not use it.

Gateway build dependencies: `cmake`, `pkgconf`, `libcurl`, `jansson`, `libsodium`, `libmicrohttpd`. On macOS also `argp-standalone` and `epoll-shim`. The script checks for them, prints the install command for the host, and exits. It never installs anything.

## Rules for the script

- **No wallet material.** The gateway only builds templates in this spike. No miner is attached, so no block is found and the payout address never receives anything. Use the public BIP-173 test vector `tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx` as the payout address. Check it first with the node's `validateaddress`. If the node rejects it, stop and report. Do not create a wallet, and never call a wallet RPC on the operator's node.
- **No RPC secret on the PC.** RPC auth is the proxy on the node host. The gateway config carries the placeholder `neop` and no cookie path. No RPC password is generated, stored, or printed.
- **Loopback only on the PC.** The RPC URL is loopback (see above). The gateway uses `listen_addr` `127.0.0.1` for both Stratum and the API. The tunnel binds `127.0.0.1`.
- **Work directory outside the repo.** Default `$HOME/.neop-datum-spike` (override with `SPIKE_DIR`). Reject a path that contains whitespace. The gateway checkout, build, logs, config, and the report live there. Nothing from it is committed.
- **Own ports.** Defaults: tunnel and RPC `15081` (`--rpc-port`), Stratum `23334`, API `7152`. Check that each is free before starting, except the RPC port when no `--ssh` was given and something already answers there. Exit with a clear message if a port is taken. Override with `SPIKE_STRATUM_PORT`, `SPIKE_API_PORT`.
- **Cleanup.** Stop the gateway, and the tunnel if this run started it, on exit, on Ctrl-C, and on failure, unless `--keep-running` is given. Only stop processes this run started. Never touch the node.
- **Redaction.** The report replaces `$HOME` with `~` and never contains the SSH target, a hostname, or an IP. Gateway logs are never printed whole.

## CLI

```text
scripts/datum-spike.sh [run] [--node knots|core] [--stack-file PATH] [--no-prompt]
    [--rpc-url URL] [--rpc-port PORT] [--ssh USER@LAN_NODE_HOST --identity KEY]
    [--block-wait SECS] [--keep-running]
scripts/datum-spike.sh stop
scripts/datum-spike.sh clean
```

`run` is the default. `--node` defaults to `knots`; `core` exits `64` in this pass. The node interface comes from [Node interface: neop already knows it](#node-interface-neop-already-knows-it): flags first, then the stack file, then `KNOTS_RPC_URL`, then saved answers, then a prompt. With nothing set, the default RPC URL offered is `http://127.0.0.1:15081`. The RPC URL must be loopback. `--ssh` and `--identity` start the tunnel; without them the script expects a live link. `clean` removes `SPIKE_DIR` after confirming nothing from it is running. Default `--block-wait` is `1500`; `0` skips the end-to-end new-block wait. There is no `--regtest` and no `--sync-timeout`.

## Phases

Each phase records PASS, FAIL, WARN, or SKIP with one line of detail in the report.

1. **Preflight.** Required tools (`curl`, `git`, `python3`, `cmake`, and `ssh` when `--ssh` is used), gateway libraries via `pkg-config --exists libcurl jansson libsodium libmicrohttpd`, free ports, free disk space on the work directory's filesystem. Then resolve the node interface (flavor, RPC URL, optional tunnel) in the documented order and record which source won. Refuse `--node core` and a non-loopback RPC URL. Prompt only if no source answered and a terminal is attached.
2. **Link.** With `--ssh`, start the tunnel and wait up to 30 seconds for the local port to listen. Without it, say the link is external. Then poll `getblockcount` through `--rpc-url` for up to two minutes, treating `-28` and HTTP 503 as busy. If it never answers, FAIL with the three-step checklist from [Reaching the node over the LAN](#reaching-the-node-over-the-lan).
3. **Node identity.** `getblockchaininfo` and `getnetworkinfo`. Require `chain` `testnet4` (FAIL otherwise, naming the chain). Record `subversion`; WARN if it is not Knots or differs from the expected version. Record `blocks`, `headers`, `verificationprogress`, `initialblockdownload`, `size_on_disk`, and `connections`. If `blocks` is not equal to `headers` or `initialblockdownload` is true, the node is not synced: write the report so far and exit `2`. The spike does not wait.
4. **Gateway build.** Clone, check out the pin, build with `cmake . && make` (the upstream instructions). Find the `datum_gateway` binary and run `datum_gateway --help` once to prove it links. Record the commit.
5. **Template compatibility.** Call `getblocktemplate` with `{"rules":["segwit","blake2b"]}`. This is exactly what the gateway sends. Check the fields in the next section. Also call it with `{"rules":["segwit"]}` and record which of `blake2b` or `!blake2b` appears in each answer, as information only. A `getblocktemplate` error such as "not connected" or "initial sync" is a FAIL that quotes the error.
6. **Gateway start.** Write the gateway config (mode 600), start `datum_gateway -c CONFIG` with output to `$SPIKE_DIR/gateway.log`, and wait up to 60 seconds for the dashboard to answer HTTP 200 on `/`.
7. **Template reaches the gateway.** Wait up to 60 seconds for a log line `Updating standard stratum job for block N` or `Updating priority stratum job for block N`. N must equal the template height from phase 5. Fail with the matching error line if the log contains `GBT does not support the blake2b rule` or `Could not generate output script for pool addr`.
8. **NOTIFY endpoint.** Count `NEW NETWORK BLOCK NOTIFICATION RECEIVED` lines, run `curl -fsS http://127.0.0.1:API_PORT/NOTIFY`, and expect HTTP 200 and the count to rise within five seconds. The gateway will later log a warning that no new block appeared after 16 attempts. That is expected here and is not a failure.
9. **Stratum subscribe.** Open a TCP connection to the Stratum port, send `{"id":1,"method":"mining.subscribe","params":["spike"]}` followed by a newline, and expect a JSON reply with a `result`. Do not send `mining.authorize`. A failure here is a WARN.
10. **New block by polling.** The node's `blocknotify` is not ours to set, so this phase proves the gateway notices a block through its polling fallback. Wait up to `--block-wait` seconds for a new `NEW NETWORK BLOCK: <hash> (<height>)` line in the gateway log with a height above phase 5. Seen is PASS. None within the wait is SKIP with the reason. Record the delay. Whether the polling fallback logs that exact line is **unverified**; if it logs something else, record the line and WARN.
11. **Footprint.** Record the resident memory of `datum_gateway` (`ps -o rss=`), and from the node `size_on_disk` and `getmempoolinfo` `usage`. Node RSS and datadir size on disk are not measured because the node is not on this machine. The phone sizing for the node comes from the later pruned-export step.
12. **Report and stop.** Write `$SPIKE_DIR/report.txt`, print it, and stop the gateway (and the tunnel, if started here) unless `--keep-running` was given.

Exit codes: `0` when every required phase passed (phases 2 to 8), `1` when any FAIL, `2` when the run was incomplete (node not synced, or interrupted). WARN and SKIP do not change the exit code.

## Gateway configuration

Written to `$SPIKE_DIR/gateway.json`, mode 600. Keys read from `src/datum_conf.c` at the pinned commit:

```json
{
  "bitcoind": {
    "rpcurl": "http://127.0.0.1:<RPC_PORT>",
    "rpcuser": "neop",
    "rpcpassword": "neop",
    "notify_fallback": true
  },
  "stratum": { "listen_addr": "127.0.0.1", "listen_port": 23334 },
  "mining": {
    "pool_address": "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
    "coinbase_tag_primary": "neop-spike",
    "coinbase_tag_secondary": "neop-spike"
  },
  "api": { "listen_addr": "127.0.0.1", "listen_port": 7152, "admin_password": "", "modify_conf": false },
  "logger": { "log_to_console": true, "log_to_file": false, "log_level_console": 2 },
  "datum": { "pool_host": "", "pooled_mining_only": false }
}
```

Notes:

- `rpcuser` and `rpcpassword` are the placeholder `neop`; the proxy on the node host replaces them with the cookie. Whether the gateway starts without a cookie file when `rpcuser` and `rpcpassword` are set is **unverified**; confirm in `src/datum_conf.c` at the pin and in the first run.
- `notify_fallback` is **true**. The node's `blocknotify` cannot call a gateway on the PC, and the spike does not edit the node. The gateway then polls the node for new templates. Check the poll interval key in `src/datum_conf.c` at the pin (the README names `work_update_seconds`) and record the value in the report. **Unverified.**
- `pool_host` defaults to a Convoy server. Setting it to `""` with `pooled_mining_only` false is the solo mode with no pool connection. An empty host with `pooled_mining_only` true is a startup error.
- The API is disabled unless `api.listen_port` is non-zero. The `/NOTIFY` route lives on that port.

## What the gateway needs from `getblocktemplate`

The gateway requests `{"rules":["segwit","blake2b"]}`. It rejects the template with `GBT does not support the blake2b rule` unless the `rules` array contains `blake2b`. A leading `!` is stripped before the comparison, so both `blake2b` and `!blake2b` pass. It also errors when any of these fields is missing, so phase 5 checks them all:

`height`, `coinbasevalue`, `mintime`, `sigoplimit`, `curtime`, `sizelimit`, `weightlimit`, `version`, `bits`, `previousblockhash`, `target`, `default_witness_commitment`, `transactions`.

A template with more than 16383 transactions is rejected by the gateway. Record `len(transactions)`.

The gateway README recommends `blockmaxweight=785000` on the node so a pool's generation transaction fits. That is a node-side setting and the spike does not change the operator's node. Record `weightlimit` and the sum of the transactions' `weight`, and WARN when the sum is above `785000`. A WARN here means the node needs that setting before the phone is paired with it, and says nothing about compatibility.

Parse JSON with `python3`. Do not add `jq` as a dependency.

## Gateway facts for the checks

- Address decoding accepts only addresses starting with `bc` or `tb`. It picks the human-readable part from those two letters, so a regtest `bcrt1...` address fails to decode. That is read from `addr_2_output_script` in `src/datum_utils.c`. **Unverified at runtime.** It is one more reason the spike uses the `tb1` payout address on Testnet4 only.
- Log lines the checks match, all from `src/datum_blocktemplates.c`: `NEW NETWORK BLOCK NOTIFICATION RECEIVED`, `NEW NETWORK BLOCK: <hash> (<height>)`, `Updating standard stratum job for block N`, `Updating priority stratum job for block N`, and the two error strings in phase 7. The dashboard routes include `/`, `/clients`, `/config`, `/threads` and `/NOTIFY`.
- The gateway has a Testnet shortcut (`/testnet_fastforward` route and a difficulty and time override in `src/datum_blocktemplates.c`). The spike never calls that route. If a Testnet4 template ever looks odd, check that code first.
- Runtime requirement from its README: about 1 GB of RAM plus 1 GB per 1000 Stratum clients, and a 64-bit CPU. Anything else, including arm64 Linux and Android, is "at your own risk".

## Report format

Plain text, no secrets, no hostnames or addresses, and no gateway log dump:

```text
datum-spike report
mode: testnet4 over LAN (no local node)

host: <uname -sm>
flavor: knots   node interface from: flags | neop stack file | KNOTS_RPC_URL | saved answers | prompt
node: <subversion>   expected: <version>   match: yes|no
link: tunnel started by script | external
gateway: <tag> <commit>   pin check: ok|overridden   poll_interval: <s|unknown>
chain: <chain>   height: <n>   headers: <n>   initialblockdownload: <bool>   peers: <n>
gbt: rules=<list>   height=<n>   transactions=<n>   tx_weight=<n>   weightlimit=<n>   missing_fields=<none|list>
phase results:
  one line each, PASS/FAIL/WARN/SKIP with detail
footprint: gateway rss=<MiB>   node size_on_disk=<MiB>   mempool usage=<MiB>
timings: build=<s> total=<s>
```

## Acceptance

- `datum-spike.sh` and `knots-node-setup.sh` pass `bash -n` and `shellcheck` with no errors.
- `python3 -m unittest discover -s tests` passes, including the new test. Helper cases: accepts a good template; rejects a missing field, a chain other than `testnet4`, a non-loopback URL, and a method outside the allow-list; treats HTTP 503 and `-28` as busy. Node-interface cases: stack file with a `knots-node` endpoint wins over `KNOTS_RPC_URL` and no prompt is issued; missing file, bad JSON, BOM, and empty endpoint all fall through; `rpcPassword` and `cookieFile` values in the fixture never appear in the helper's output; `--node core` exits `64`; no TTY and no source exits `64`. No `bitcoind` is started to run any of it.
- **Setup first.** On the LAN host, `knots-node-setup.sh install`, `sync`, and `proxy start` reach a synced Testnet4 node, and `status` prints the node interface. Run `install --latest` once and record whether the newest release matches the pin. If it does not, that is a finding for the maintainer, and the pin does not move in this PR.
- **Then the spike.** From the PC, against that node, the run reaches phase 8 with exit 0, or the report names the failing phase with the gateway or node error line. A failure is a useful result. Do not work around it by editing upstream code. Report which upstream project owns the fix.
- Phase 10 is PASS or SKIP with a reason. It is not required.
- Confirm in the first run that no `bitcoind` process exists on the PC, and that nothing on the LAN host changed except the setup script's own `$NODE_DIR`.
- Hand back `report.txt`. The report is what the next step is planned from.

## Open questions this spike should settle

- Does the Knots version on the LAN node return a template the Convoy `v0.5.0beta` gateway accepts? The gateway README gives no Knots version pairing.
- Does the gateway's polling fallback pick up a new block on Testnet4, and after how long? The node's real `blocknotify` path is **not** exercised by this spike. It has to be tested later with a node on the same host as the gateway (the phone case).
- Does the gateway start with placeholder RPC credentials and no cookie file?
- How much memory does the gateway use at the tip? A phone has far less than a PC. The node's footprint is a later-step number.
- Is the Knots-chain tip on Testnet4 live (recent blocks, enough peers)? A stale tip limits phases 7 and 10 and changes what can be tested on the phone later.
- Does the setup process hold up on a clean LAN host: the Testnet4 cookie path, the `-testnet4` flag, and `coinstatsindex` on Knots 29.5.1? Each is marked **unverified** above.
- How long does a Testnet4 sync take on the LAN host, and how much disk does it use? The report from `knots-node-setup.sh sync` records both.
- Is the newest Knots release the same as the pin? (`install --latest`.)

## Later steps (context only)

Recorded so the spike script leaves room for them. They are separate PRs.

- **A pruned export, cloned from the LAN node, not built on the PC.** Copy only `blocks/` and `chainstate/` from the node host with [`scripts/neop-rsync`](../scripts/neop-rsync) over SSH, one `--src` per directory. Never copy the datadir root: that would bring `wallets/`, `.cookie`, `bitcoin.conf`, `settings.json`, and `peers.dat`. The copy is only consistent if the node is stopped. Do the first pass on the Testnet4 node from this spike, which is disposable and feeds nothing. Stopping the mainnet node while it feeds Fulcrum has wedged StartOS before ([fulcrum-roundtrip.md](benchmarks/fulcrum-roundtrip.md)), so that comes later, with a bandwidth cap and no overlapping Fulcrum sync. The export carries a manifest and excludes wallets and credentials.
- **Verify the pruned copy against the LAN node.** The LAN node is the reference. A Knots process still has to open the copy to produce numbers to compare, so there is one more node process, and it does not run on the PC. `knots-node-setup.sh scratch --datadir PATH` starts a throwaway Knots on the LAN host: loopback RPC on its own port, `-connect=0 -listen=0 -dnsseed=0`, no wallet, stopped on exit. It refuses the live `$NODE_DIR` and any path that contains a `wallets` directory. The gate:
  - `getblockchaininfo` on the copy reports `pruned: true`, and its tip hash equals the reference's `getblockhash` at that height;
  - `verifychain` passes on the copy;
  - the copy's `gettxoutsetinfo` equals the reference's at the same height. A historical height needs `coinstatsindex` on the reference, which the setup config enables, and a `muhash` query, because `hash_serialized_3` is a tip-only query. **Unverified on Knots 29.5.1.**
  The comparison reads the reference over its RPC through the same loopback proxy. The copy never goes back to the reference.
- An Android runtime for the node and the gateway, developed separately. That is where `blocknotify` and the gateway share a host and the polling fallback is no longer needed.
