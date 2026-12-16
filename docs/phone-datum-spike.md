# PC spike: Knots-chain node plus DATUM gateway

Brief for an agent that builds and runs the first step of the phone gateway work on a PC. The output is one script, one report, and a pass or fail answer to a short list of compatibility questions. Facts below were read from upstream releases and source on 2026-12-16. Items marked **unverified** have not been run.

## Scope

This is the **Knots chain** (Blake2b) only. Mining and DATUM are the community test stack and are outside `neopd` ([AGENTS.md](../AGENTS.md)). The script drives upstream binaries. It does not reimplement Blake2b PoW, v2 header hashing, getblocktemplate, or Stratum.

The question the spike answers: does the Knots release the operator already runs and the Convoy DATUM gateway work together, on Testnet4, with the settings a phone will later use? Later steps (a pruned export that Knots verifies, then an Android runtime) depend on that answer and are not part of this spike.

### No node on the PC

**The PC runs no `bitcoind`.** The operator already has a Knots node on the LAN (StartOS, see [hosting.md](hosting.md)). The spike reaches that node over the LAN. It does not download Knots, start a second node, sync a chain, or build a datadir on the PC. The only processes the spike starts are the DATUM gateway and, optionally, one SSH tunnel.

Consequences, all deliberate:

- No Knots download, checksum, or signature phase. The node version is whatever the LAN node reports.
- No sync phase. The node must already be synced. The spike does not wait for it and does not change it.
- No regtest smoke mode. Regtest needs a local `bitcoind`. The script's own logic is tested against a stub RPC server instead (see [Acceptance](#acceptance)).
- `blocknotify` is a node-side setting and the spike does not edit the operator's node. The gateway polls instead (see [Gateway configuration](#gateway-configuration)).

The spike never touches mainnet. Testnet4 is required (see [Prerequisite](#prerequisite-a-testnet4-knots-on-the-lan)).

## Prerequisite: a Testnet4 Knots on the LAN

The spike needs a synced **Testnet4** Knots node on the LAN, reachable through the loopback proxy below. The script reads `chain` from the node and stops with a clear message if it is anything other than `testnet4`.

The StartOS Knots node that the other neop docs and scripts use (cookie under `.../bitcoind/data/main/`) is a **mainnet** node. The spike must not use it: the brief hard-codes Testnet4, and a mainnet template would need a real payout address, which is wallet material that does not belong in this spike. If the only Knots node on the LAN is the mainnet one, stop and ask the maintainer for a Testnet4 Knots (a second StartOS package instance, or the Testnet4 compose in `docker-compose.testnet4.yml` on a Linux host on the LAN, with the same loopback proxy in front of its RPC). Do not start one on the PC.

## Reaching the node over the LAN

RPC to the node never crosses the LAN directly, and no RPC secret is stored on the PC. The path is the one already proven for Fulcrum in [fulcrum-roundtrip.md](benchmarks/fulcrum-roundtrip.md):

```text
datum_gateway / script (PC)
  -> http://127.0.0.1:15081          PC loopback, end of an SSH -L tunnel
  -> ssh to STARTOS_HOST
  -> 127.0.0.1:15081 on STARTOS_HOST  scripts/startos-rpc-auth-proxy.py
  -> node RPC                         proxy injects the node cookie
```

The proxy runs on the node host, listens on that host's loopback only, and reads the cookie there. The cookie never leaves the node host. Any user name and password the PC sends are discarded and replaced. The spike therefore uses the literal placeholder `neop` for both. They are not credentials.

Rules:

- **The RPC URL must be loopback.** The script refuses any `--rpc-url` whose host is not `127.0.0.1`, `::1`, or `localhost`. There is no override. Do not open the node's RPC to the LAN (`rpcbind`, `rpcallowip`) for this spike, and do not copy `.cookie` to the PC.
- **The spike does not deploy or change anything on the node host.** The proxy must already be running (see below). The script checks that the URL answers and stops with the fix if not.
- **Read-only RPC.** The script and the helper allow only these methods: `getblockchaininfo`, `getnetworkinfo`, `getblockcount`, `getmempoolinfo`, `getblocktemplate`, `validateaddress`. Never wallet RPCs, `submitblock`, `generate*`, `stop`, or anything else. The gateway itself calls `submitblock` only if a miner finds a block, and no miner is attached.
- **Do not stop or restart the node or its StartOS package.** The node is the operator's always-on tip and also feeds Fulcrum.
- **Go easy on the node.** It queues RPC work behind a syncing Fulcrum, so use long timeouts (60 seconds per call) and treat HTTP 503 and RPC error `-28` as "busy, retry", not as failure. Do not run the spike while Fulcrum is re-syncing.

### Link options

Pick one. All of them end at a loopback port on the PC.

| Where the script runs | How the tunnel is held |
|-----------------------|------------------------|
| Linux or macOS | `--ssh start9@STARTOS_HOST --identity ~/.ssh/KEY`: the script opens `ssh -N -L 127.0.0.1:15081:127.0.0.1:15081` for the run and closes it on exit. Only a tunnel this run started is closed. |
| Windows, script in WSL | Use `--ssh` from inside WSL (the key must be readable in WSL). A tunnel held by Windows on `127.0.0.1` is **not visible from WSL2** with default NAT networking. **Unverified**; mirrored networking may change that. |
| Existing watchdog | If [`scripts/startos-knots-link.ps1`](../scripts/startos-knots-link.ps1) or another tunnel already holds the port, omit `--ssh`. The script uses what answers on `--rpc-url`. That watchdog also deploys and repairs the proxy on the node host, so prefer it when the proxy is not yet running. |

Do not point two tunnels at the same local port. Use `--rpc-port` to move the script's tunnel if the watchdog owns 15081.

Setup checklist, with placeholders only (never commit real hostnames or addresses):

1. On the node host: the proxy is listening on `127.0.0.1:15081` and its `--upstream` points at the Testnet4 node's RPC. The default in the proxy script is the mainnet package; pass the right `--cookie` and `--upstream`.
2. On the PC: a tunnel from `127.0.0.1:15081` to the node host's `127.0.0.1:15081`.
3. Check it: a `getblockcount` through `http://127.0.0.1:15081` returns a number.

Prefer the node host's LAN IP over a `*.local` name if mDNS fails ([hosting.md](hosting.md)).

## Deliverables

- `scripts/datum-spike.sh`: bash 3.2 compatible (macOS default shell), Linux and macOS only. On Windows use WSL.
- `scripts/datum-spike-rpc.py`: a small `python3` helper (standard library only) that makes the allow-listed RPC calls and checks the template. The shell script calls it. This is the part that talks to the node, so it is the part with tests.
- `tests/test_datum_spike_rpc.py`: runs the helper against a stub JSON-RPC HTTP server in the test process. The stub is a test double, not a node.
- `scripts/DATUM-SPIKE.md`: a short usage page next to the script, like `scripts/BROADCAST-WAVE.md`. It must carry the LAN setup above.
- No other files. Do not add a Dockerfile, a service unit, or an Android project.

## Pinned inputs

| Item | Value |
|------|-------|
| Expected node | Knots `v29.5.1.knots20260508` (published 2026-11-21), as reported by `getnetworkinfo` `subversion`. A different version is a WARN that names both, not a failure. The script does not install or upgrade it. |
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
scripts/datum-spike.sh [run] [--rpc-url URL] [--rpc-port PORT]
    [--ssh USER@STARTOS_HOST --identity KEY] [--block-wait SECS] [--keep-running]
scripts/datum-spike.sh stop
scripts/datum-spike.sh clean
```

`run` is the default. `--rpc-url` defaults to `http://127.0.0.1:15081` and must be loopback. `--ssh` and `--identity` start the tunnel; without them the script expects a live link. `clean` removes `SPIKE_DIR` after confirming nothing from it is running. Default `--block-wait` is `1500`; `0` skips the end-to-end new-block wait. There is no `--regtest` and no `--sync-timeout`.

## Phases

Each phase records PASS, FAIL, WARN, or SKIP with one line of detail in the report.

1. **Preflight.** Required tools (`curl`, `git`, `python3`, `cmake`, and `ssh` when `--ssh` is used), gateway libraries via `pkg-config --exists libcurl jansson libsodium libmicrohttpd`, free ports, free disk space on the work directory's filesystem. Refuse a non-loopback `--rpc-url`.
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

- The script passes `bash -n` and `shellcheck` with no errors.
- `python3 -m unittest discover -s tests` passes, including the new test: the helper accepts a good template, rejects a missing field, a chain other than `testnet4`, a non-loopback URL, and a method outside the allow-list, and treats HTTP 503 and `-28` as busy. No `bitcoind` is started to run it.
- Against the LAN Testnet4 node, the run reaches phase 8 with exit 0, or the report names the failing phase with the gateway or node error line. A failure is a useful result. Do not work around it by editing upstream code. Report which upstream project owns the fix.
- Phase 10 is PASS or SKIP with a reason. It is not required.
- Confirm in the first run that nothing was changed on the node host and no `bitcoind` process exists on the PC.
- Hand back `report.txt`. The report is what the next step is planned from.

## Open questions this spike should settle

- Does the Knots version on the LAN node return a template the Convoy `v0.5.0beta` gateway accepts? The gateway README gives no Knots version pairing.
- Does the gateway's polling fallback pick up a new block on Testnet4, and after how long? The node's real `blocknotify` path is **not** exercised by this spike. It has to be tested later with a node on the same host as the gateway (the phone case).
- Does the gateway start with placeholder RPC credentials and no cookie file?
- How much memory does the gateway use at the tip? A phone has far less than a PC. The node's footprint is a later-step number.
- Is the Knots-chain tip on Testnet4 live (recent blocks, enough peers)? A stale tip limits phases 7 and 10 and changes what can be tested on the phone later.
- Is a Testnet4 Knots available on the LAN? See [Prerequisite](#prerequisite-a-testnet4-knots-on-the-lan).

## Later steps (context only)

Recorded so the spike script leaves room for them. They are separate PRs.

- **A pruned export, cloned from the LAN node, not built on the PC.** Copy only `blocks/` and `chainstate/` from the node host with [`scripts/neop-rsync`](../scripts/neop-rsync) over SSH, one `--src` per directory. Never copy the datadir root: that would bring `wallets/`, `.cookie`, `bitcoin.conf`, `settings.json`, and `peers.dat`. The copy is only consistent if the node is stopped (`--startos-package`), and stopping the production node while it feeds Fulcrum has wedged StartOS before ([fulcrum-roundtrip.md](benchmarks/fulcrum-roundtrip.md)). Use a bandwidth cap and do not overlap a Fulcrum sync. The export carries a manifest and excludes wallets and credentials.
- **Pruning and verification need a Knots process, and this PC does not get one.** Pruning the copy, then gating the result on Knots verification (`verifychain`, a pruned `getblockchaininfo` with the same tip as the source, and a matching `gettxoutsetinfo` UTXO hash), means running Knots against the copy. Where that runs is a maintainer decision, to be settled in that PR before any code: on the LAN node host against a scratch copy, on another LAN host the maintainer names, or here with explicit approval.
- An Android runtime for the node and the gateway, developed separately. That is where `blocknotify` and the gateway share a host and the polling fallback is no longer needed.
