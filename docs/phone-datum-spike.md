# PC spike: Knots-chain node plus DATUM gateway

Brief for an agent that builds and runs the first step of the phone gateway work on a PC. The output is one script, one report, and a pass or fail answer to a short list of compatibility questions. Facts below were read from upstream releases and source on 2026-12-16. Items marked **unverified** have not been run.

## Scope

This is the **Knots chain** (Blake2b) only. Mining and DATUM are the community test stack and are outside `neopd` ([AGENTS.md](../AGENTS.md)). The script drives upstream binaries. It does not reimplement Blake2b PoW, v2 header hashing, getblocktemplate, or Stratum.

The question the spike answers: do the latest Knots release and the Convoy DATUM gateway work together, on a PC, on Testnet4, with the settings a phone will later use? Later steps (a pruned export that Knots verifies, then an Android runtime) depend on that answer and are not part of this spike.

The spike never touches mainnet. Testnet4 is hardcoded. The only other mode is regtest, for a quick smoke run.

## Deliverables

- `scripts/datum-spike.sh`: bash 3.2 compatible (macOS default shell), Linux and macOS only. On Windows use WSL.
- `scripts/DATUM-SPIKE.md`: a short usage page next to it, like `scripts/BROADCAST-WAVE.md`.
- No other files. Do not add a Dockerfile, a service unit, or an Android project.

## Pinned inputs

| Item | Value |
|------|-------|
| Knots release | `v29.5.1.knots20260508` (published 2026-11-21) |
| Knots asset | `bitcoin-29.5.1.knots20260508-<triple>.tar.gz` from the release page of `bitcoinknots/bitcoin` |
| Triples | `x86_64-linux-gnu`, `aarch64-linux-gnu`, `arm64-apple-darwin`, `x86_64-apple-darwin` |
| Checksums | `SHA256SUMS` and `SHA256SUMS.asc` in the same release |
| Gateway repo | `https://github.com/CONVOYMining/datum_gateway` |
| Gateway tag | `v0.5.0beta` (published 2026-10-10), commit `69c61a95cb941c35138c30b8d738e789ad8cdac1` |

The gateway release has no binary assets. Clone with git and build. Do not use the "Source code" downloads. After checkout, compare `git rev-parse HEAD` with the pinned commit and fail if they differ. Both pins are overridable by environment variable (`KNOTS_TAG`, `GATEWAY_REF`). An override skips the commit comparison and says so in the report.

The official OCEAN gateway (`OCEAN-xyz/datum_gateway`) does **not** work on the Knots chain. Do not use it.

Gateway build dependencies: `cmake`, `pkgconf`, `libcurl`, `jansson`, `libsodium`, `libmicrohttpd`. On macOS also `argp-standalone` and `epoll-shim`. The script checks for them, prints the install command for the host, and exits. It never installs anything.

## Rules for the script

- **No wallet material.** The gateway only builds templates in this spike. No miner is attached, so no block is found and the payout address never receives anything. Use the public BIP-173 test vector `tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx` as the payout address. Check it first with the node's `validateaddress`. If the node rejects it, stop and report. Do not create a wallet.
- **RPC auth by cookie.** The node writes `.cookie` in its datadir. The gateway reads it through `bitcoind.rpccookiefile`. No RPC password is generated, stored, or printed.
- **Loopback only.** The node uses `listen=0`, `rpcbind=127.0.0.1`, `rpcallowip=127.0.0.1`. The gateway uses `listen_addr` `127.0.0.1` for both Stratum and the API.
- **Work directory outside the repo.** Default `$HOME/.neop-datum-spike` (override with `SPIKE_DIR`). Reject a path that contains whitespace. Binaries, the datadir, logs, config, and the report live there. Nothing from it is committed.
- **Own ports.** Defaults: node RPC `48342`, node P2P `48343`, Stratum `23334`, API `7152`. Check that each is free before starting and exit with a clear message if not. Override with `SPIKE_RPC_PORT`, `SPIKE_P2P_PORT`, `SPIKE_STRATUM_PORT`, `SPIKE_API_PORT`.
- **Cleanup.** Stop the gateway and the node on exit, on Ctrl-C, and on failure, unless `--keep-running` is given. Only stop processes this run started.
- **Resumable.** Re-running reuses the datadir, so an interrupted Testnet4 sync continues.
- **Redaction.** The report replaces `$HOME` with `~`. Gateway logs are never printed whole.

## CLI

```text
scripts/datum-spike.sh [run] [--regtest] [--sync-timeout SECS] [--block-wait SECS] [--keep-running]
scripts/datum-spike.sh stop
scripts/datum-spike.sh clean
```

`run` is the default. `clean` removes `SPIKE_DIR` after confirming nothing from it is running. Defaults: `--sync-timeout 21600`, `--block-wait 1500`. `--block-wait 0` skips the end-to-end blocknotify wait. `--regtest` runs the same checks on a throwaway regtest chain (see below).

## Phases

Each phase records PASS, FAIL, WARN, or SKIP with one line of detail in the report.

1. **Preflight.** Host triple, required tools (`curl`, `tar`, `git`, `python3`, a SHA-256 tool, `cmake`), gateway libraries via `pkg-config --exists libcurl jansson libsodium libmicrohttpd`, free ports, free disk space on the work directory's filesystem.
2. **Knots binary.** Download the asset, `SHA256SUMS`, and `SHA256SUMS.asc` into `$SPIKE_DIR/downloads`. Compare the asset hash with its `SHA256SUMS` line. If `gpg` is installed, also run `gpg --verify` on the sums file. A good signature from an unknown key is a WARN that names the key fingerprint, not a PASS. No `gpg` is a WARN. A hash mismatch is a FAIL. Extract, find `bin/bitcoind` and `bin/bitcoin-cli`, and run `bitcoind -version`. Record the version line.
3. **Gateway build.** Clone, check out the pin, build with `cmake . && make` (the upstream instructions). Find the `datum_gateway` binary and run `datum_gateway --help` once to prove it links. Record the commit.
4. **Node start.** Write the node config with mode 600. See below. Start `bitcoind -daemon`, then poll `getblockchaininfo` until RPC answers. Loading the block index returns error `-28`, so keep polling for up to two minutes. Record `chain`.
5. **Sync.** Poll every 15 seconds and print height, header height, and progress. The node counts as synced when `blocks` equals `headers`, `headers` is greater than zero, and the height has not changed for two consecutive polls. Do not rely on `initialblockdownload`, because a quiet test chain can leave it set. Record both values. If the timeout passes, write the report so far and exit 2.
6. **Template compatibility.** Call `getblocktemplate` with `{"rules":["segwit","blake2b"]}`. This is exactly what the gateway sends. Check the fields in the next section. Also call it with `{"rules":["segwit"]}` and record which of `blake2b` or `!blake2b` appears in each answer, as information only.
7. **Gateway start.** Write the gateway config (mode 600), start `datum_gateway -c CONFIG` with output to `$SPIKE_DIR/gateway.log`, and wait up to 60 seconds for the dashboard to answer HTTP 200 on `/`.
8. **Template reaches the gateway.** Wait up to 60 seconds for a log line `Updating standard stratum job for block N` or `Updating priority stratum job for block N`. N must equal the template height from phase 6. Fail with the matching error line if the log contains `GBT does not support the blake2b rule` or `Could not generate output script for pool addr`.
9. **NOTIFY endpoint.** Count `NEW NETWORK BLOCK NOTIFICATION RECEIVED` lines, run `curl -fsS http://127.0.0.1:API_PORT/NOTIFY`, and expect HTTP 200 and the count to rise within five seconds. The gateway will later log a warning that no new block appeared after 16 attempts. That is expected here and is not a failure.
10. **Stratum subscribe.** Open a TCP connection to the Stratum port, send `{"id":1,"method":"mining.subscribe","params":["spike"]}` followed by a newline, and expect a JSON reply with a `result`. Do not send `mining.authorize`. A failure here is a WARN.
11. **blocknotify end to end.** The node config's `blocknotify` runs `$SPIKE_DIR/notify.sh %s`. That helper appends a UTC timestamp to `$SPIKE_DIR/blocknotify.marker` and then calls the gateway's `/NOTIFY` with a 5 second timeout. Wait up to `--block-wait` seconds for the marker to gain a line, then for a new `NEW NETWORK BLOCK: <hash> (<height>)` line in the gateway log. Both seen is PASS. No block within the wait is SKIP with the reason. In regtest mode this phase mines a block with `generatetoaddress` and is deterministic.
12. **Footprint.** Record the resident memory of `bitcoind` and `datum_gateway` (`ps -o rss=`) and the datadir size (`du -sk`). The phone sizing in later steps depends on these numbers.
13. **Report and stop.** Write `$SPIKE_DIR/report.txt`, print it, and stop both processes unless `--keep-running` was given.

Exit codes: `0` when every required phase passed (phases 2 to 9), `1` when any FAIL, `2` when the run was incomplete (sync timeout or interrupted). WARN and SKIP do not change the exit code.

## Node configuration

Written to `$SPIKE_DIR/node/bitcoin.conf`, mode 600. The chain flag goes on the command line: `-testnet4`, or `-regtest` in smoke mode. Settings under the matching section header:

```text
server=1
listen=0
rpcbind=127.0.0.1
rpcallowip=127.0.0.1
rpcport=<SPIKE_RPC_PORT>
port=<SPIKE_P2P_PORT>
blockmaxweight=785000
maxmempool=1000
blocknotify=<SPIKE_DIR>/notify.sh %s
```

`blockmaxweight=785000` reserves block space for the pool's generation transaction. It is the value the gateway README recommends. Use Knots defaults for everything else. Do not enable `txindex`. Do not set `prune` in this spike. Pruning is step 2 and has its own verification gate.

## Gateway configuration

Written to `$SPIKE_DIR/gateway.json`, mode 600. Keys read from `src/datum_conf.c` at the pinned commit:

```json
{
  "bitcoind": {
    "rpccookiefile": "<node datadir>/<chain>/.cookie",
    "rpcurl": "http://127.0.0.1:<SPIKE_RPC_PORT>",
    "notify_fallback": false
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

Notes from the source:

- `pool_host` defaults to a Convoy server. Setting it to `""` with `pooled_mining_only` false is the solo mode with no pool connection. An empty host with `pooled_mining_only` true is a startup error.
- The API is disabled unless `api.listen_port` is non-zero. The `/NOTIFY` route lives on that port.
- Set `notify_fallback` to false because `blocknotify` is configured.
- The cookie path depends on the chain: `<datadir>/testnet4/.cookie` or `<datadir>/regtest/.cookie`.

## What the gateway needs from `getblocktemplate`

The gateway requests `{"rules":["segwit","blake2b"]}`. It rejects the template with `GBT does not support the blake2b rule` unless the `rules` array contains `blake2b`. A leading `!` is stripped before the comparison, so both `blake2b` and `!blake2b` pass. It also errors when any of these fields is missing, so phase 6 checks them all:

`height`, `coinbasevalue`, `mintime`, `sigoplimit`, `curtime`, `sizelimit`, `weightlimit`, `version`, `bits`, `previousblockhash`, `target`, `default_witness_commitment`, `transactions`.

A template with more than 16383 transactions is rejected by the gateway. Record `len(transactions)`.

The reservation setting matters too: with the default block weight a pool's generation transaction may not fit.

Parse JSON with `python3`. Do not add `jq` as a dependency.

## Gateway facts for the checks

- Address decoding accepts only addresses starting with `bc` or `tb`. It picks the human-readable part from those two letters, so a regtest `bcrt1...` address fails to decode. In smoke mode use the same `tb1` payout address for the gateway and a node-wallet `bcrt1...` address only for `generatetoaddress`. That is read from `addr_2_output_script` in `src/datum_utils.c`. **Unverified at runtime.**
- Log lines the checks match, all from `src/datum_blocktemplates.c`: `NEW NETWORK BLOCK NOTIFICATION RECEIVED`, `NEW NETWORK BLOCK: <hash> (<height>)`, `Updating standard stratum job for block N`, `Updating priority stratum job for block N`, and the two error strings in phase 8. The dashboard routes include `/`, `/clients`, `/config`, `/threads` and `/NOTIFY`.
- The gateway has a Testnet shortcut (`/testnet_fastforward` route and a difficulty and time override in `src/datum_blocktemplates.c`). The spike never calls that route. If a Testnet4 template ever looks odd, check that code first.
- Runtime requirement from its README: about 1 GB of RAM plus 1 GB per 1000 Stratum clients, and a 64-bit CPU. Anything else, including arm64 Linux and Android, is "at your own risk".

## Regtest smoke mode

`--regtest` exists so the script can be tested in minutes instead of waiting for a Testnet4 sync. It runs the same phases against a regtest chain.

- Start Knots with `-regtest`. Activate the fork early with `-testactivationheight=blake2b@<N>` (the flag named in [testnet4.md](testnet4.md)). Pick a small `N`, such as 20. **Unverified that Knots 29.5.1 still accepts the flag and the name `blake2b`.** Check with `bitcoind -help-debug`.
- Create a throwaway wallet, mine past `N` plus a few blocks with `generatetoaddress`, then continue with phase 6.
- Phase 5 is skipped. Phase 11 mines one more block and waits at most 30 seconds.
- The report says `mode: regtest`. A regtest PASS proves the script and the gateway wiring. It does not prove Testnet4 behaviour.

## Report format

Plain text, no secrets and no gateway log dump:

```text
datum-spike report
mode: testnet4 | regtest
host: <triple>
knots: <version line>   asset sha256: <hash>   signature: good|unknown-key|none
gateway: <tag> <commit>   pin check: ok|overridden
chain: <chain>   height: <n>   headers: <n>   initialblockdownload: <bool>
gbt: rules=<list>   height=<n>   transactions=<n>   missing_fields=<none|list>
phase results: one line each, PASS/FAIL/WARN/SKIP with detail
footprint: bitcoind rss=<MiB> gateway rss=<MiB> datadir=<MiB>
timings: sync=<s> build=<s> total=<s>
```

## Acceptance

- The script passes `bash -n` and `shellcheck` with no errors.
- `--regtest` reaches exit 0 on a clean work directory on the PC.
- Testnet4 reaches phase 9 with exit 0, or the report names the failing phase with the gateway or node error line. A failure is a useful result. Do not work around it by editing upstream code. Report which upstream project owns the fix.
- Phase 11 on Testnet4 is PASS or SKIP with a reason. It is not required.
- Hand back `report.txt` for both modes. The report is what the next step is planned from.

## Open questions this spike should settle

- Does Knots 29.5.1 return a template the Convoy `v0.5.0beta` gateway accepts? The gateway README gives no Knots version pairing.
- Does `blocknotify` fire on Testnet4, and after how long? It is expected not to fire during initial block download. **Unverified.**
- How much memory do the node and the gateway use at the tip? A phone has far less than a PC.
- Is the Knots-chain tip on Testnet4 live (recent blocks, enough peers)? A stale tip limits phases 9 and 11 and changes what can be tested on the phone later.

## Later steps (context only)

Recorded so the spike script leaves room for them. They are separate PRs.

- A pruned export, built on a PC that may run a full node: copy the datadir to a scratch directory, prune it with Knots, and gate the result on Knots verification (`verifychain`, a pruned `getblockchaininfo` with the same tip as the source, and a matching `gettxoutsetinfo` UTXO hash). The export carries a manifest and excludes wallets and credentials.
- An Android runtime for the node and the gateway, developed separately.
