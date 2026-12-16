# Mac spike: local Testnet4 Knots node plus DATUM gateway

Brief for an agent that builds and runs the first step of the phone gateway work on the maintainer's Mac. The output is two scripts, one report, and a pass or fail answer to a short list of compatibility questions. Facts below were read from upstream releases and source on 2026-12-16. Items marked **unverified** have not been run.

## Scope

This is the **Knots chain** (Blake2b) only. Mining and DATUM are the community test stack and are outside `neopd` ([AGENTS.md](../AGENTS.md)). The scripts drive upstream binaries. They do not reimplement Blake2b PoW, v2 header hashing, getblocktemplate, or Stratum.

The question the spike answers: does a pinned Knots release and the Convoy DATUM gateway work together, on Testnet4, with the settings a phone will later use? To answer it the spike also exercises a documented node setup process (install, pin, sync), because the same process is needed again for the pruned export in [Later steps](#later-steps-context-only). Those later steps and the Android runtime are not part of this spike.

### Where it runs: the Mac, all of it

Everything runs on one machine, the maintainer's Mac: the Testnet4 Knots node, the DATUM gateway, and the scripts. neop runs on the user's computer, so the node setup runs there too.

- The Testnet4 node is a **new, disposable node on the Mac**. This deliberately overrides the earlier rule "no separate Knots node on this machine", for Testnet4 only. The synced mainnet Knots node on the LAN stays untouched, and the spike never talks to it.
- The node and the gateway share a host, so RPC is loopback with a local cookie file, and the node's real `blocknotify` can be tested. That is the phone case.
- **macOS first.** Both scripts are bash 3.2 compatible (the macOS default shell). Windows (a `.ps1` pair, like `scoop.sh` and `scoop.ps1`) is a later pass. Linux is not a goal here; do not add Linux-only code, and do not claim Linux works.
- **Check the macOS version first.** [hosting.md](hosting.md) lists a Mac on macOS 12 (Monterey) as "thin". Recent Bitcoin Core releases dropped macOS 12, and whether Knots 29.5.1 still runs on it is **unverified**. If `bitcoind -version` will not start, stop and report. The fallback is the Linux binary inside Colima, which is a separate decision and not this pass.
- Apple silicon or Intel: the setup script picks `arm64-apple-darwin` or `x86_64-apple-darwin` from `uname -m`.

### Node flavor: the user picks, this pass is Knots only

The phone node will be either **Knots** or **Core**, and the user chooses. The choice is an input from the start, so later passes do not have to retrofit it:

- Both scripts take `--node knots|core`. Default `knots`.
- In this pass only `knots` is implemented. `--node core` exits at once with code `64` and a message that the Core flavor is not built yet. It does not fall back to Knots and does not look up a Core node.
- Everything flavor-specific is named by flavor in the scripts and the report: the node-interface record, the stack-file entry it reads, the gateway choice, and the expected node version. Nothing assumes Knots outside those places.
- The Core pass is open, not decided here. In particular, the official OCEAN gateway does not work on the Knots chain; whether it is the right gateway for the Core chain is a question for that pass.

### Why Testnet4

Testnet4 is a scope choice, not a technical limit, and speed is only part of it:

- **Repo rule.** neop validates consensus and wallet behavior on Testnet4 before any mainnet claim ([AGENTS.md](../AGENTS.md), [testnet4.md](testnet4.md)). This is the first step of new work, so it goes first.
- **Cost.** A Testnet4 node syncs in a fraction of the time of a mainnet node and uses far less disk, so the setup process gets exercised end to end on a laptop instead of waiting days. The chain also has live blocks, which the `blocknotify` test needs.
- **Blast radius.** A disposable local node can be stopped, wiped, or re-pinned without touching the mainnet node that feeds Fulcrum.

Mainnet is later, explicit, and separate. The scripts have no mainnet switch, and the spike refuses a node whose `chain` is not `testnet4`.

## Node interface: neop already knows it

The spike needs one thing from the user's setup: how to reach their node. Call that the **node interface**:

```text
flavor:       knots | core
rpc_url:      loopback URL the gateway and script call
cookie_file:  path of the node's RPC cookie (local node), or empty when a proxy supplies auth
```

It carries no secret: a cookie *path* is recorded, never its contents. This is the record the Android node bootstrap needs later too.

neop already records where the user's Knots node is, so the bootstrap **does not prompt** when neop has the answer. Resolution order, first hit wins, mirroring how Scoop loads its stack ([`scoop/src/lib/stack/config.ts`](../scoop/src/lib/stack/config.ts)):

1. **Flags.** `--rpc-url` and `--cookie-file`, or `--local`, which means "the node `knots-node-setup.sh` set up on this Mac" and reads `$NODE_DIR/node-interface.json`. An explicit flag always wins and skips everything below.
2. **neop stack file.** `--stack-file`, else `SCOOP_STACK_CONFIG`, else `~/.neop/stack.json`. For `--node knots` read the entry with `id` `knots-node`: `endpoint` is the RPC URL and `cookieFile` is the cookie path, if set.
3. **Environment.** `KNOTS_RPC_URL`, the same variable Scoop uses when no stack file has a value.
4. **Saved answers.** `$SPIKE_DIR/node-interface.json`, written by step 5 on an earlier run.
5. **Ask the user.** Only when steps 1 to 4 yield no Knots RPC URL. That covers both "neop has no Knots node" and "this runs outside neop".

The stack file's `knots-node` is normally the user's mainnet LAN node. The spike requires `testnet4`, so against such a stack file it stops with a FAIL that names the chain and says to pass `--local`. This is expected: the spike reads `getblockchaininfo` from that node to find out, which is a read-only call, and nothing else.

Rules for the stack file:

- It is sensitive ([scoop.md](scoop.md): do not commit `~/.neop/stack.json`). It can hold `rpcUser`, `rpcPassword`, `cookieFile`, and identity paths. The helper reads only the two fields named above, drops everything else on load, never prints them, and never copies them into the report, the gateway config, or the saved answers. Strip a leading UTF-8 BOM before parsing, as Scoop does.
- **Read-only.** The scripts never write the stack file. Registering a node with neop is Scoop's job (its Stack page). The setup script does not overwrite a `knots-node` entry that already points at the mainnet node.
- A missing file, an unreadable file, bad JSON, or an empty `endpoint` all mean "neop has no Knots node". They are not errors. Fall through to the next step, and say in the report which source won.
- An `endpoint` that is not loopback is refused (see Rules). The spike does not use `rpcUser` or `rpcPassword` to get around that.

When the spike has to ask (step 5):

- Only on an interactive terminal. With no TTY, or with `--no-prompt`, print the flags that would have answered it and exit `64`. No hanging in a pipeline.
- Ask for the flavor (Knots now; Core listed as not available yet), the loopback RPC URL (default `http://127.0.0.1:48342`), and the cookie file path. Never ask for an RPC password. If the user has no node yet, point them at [Setting up the Knots node](#setting-up-the-knots-node) and stop.
- Validate the answers (loopback rule, URL parses, cookie file exists) before using them, then offer to save them to `$SPIKE_DIR/node-interface.json` (mode 600, work directory, never in the repo and never in `~/.neop`).

The Android node bootstrap later follows the same contract: neop knows the node, so no prompt; otherwise it collects the node interface itself. This resolver is the reference for that.

## Setting up the Knots node

One documented, repeatable process: install a Knots release, pin its version, and sync it to Testnet4. It is a separate script because the pruned export later needs it again.

Deliverables for this part:

- `scripts/knots-node-setup.sh`: bash 3.2 compatible, macOS. It is the only script in this work that downloads or starts `bitcoind`.
- `scripts/KNOTS-NODE-SETUP.md`: a short usage page next to it, carrying the steps below.

```text
scripts/knots-node-setup.sh install [--latest | --version TAG] [--node knots]
scripts/knots-node-setup.sh start
scripts/knots-node-setup.sh sync [--sync-timeout SECS]
scripts/knots-node-setup.sh status
scripts/knots-node-setup.sh stop
scripts/knots-node-setup.sh scratch --datadir PATH     # later step only, see below
```

**Pinning is explicit.** The script carries a pinned release (`v29.5.1.knots20260508`, published 2026-11-21) and an expected SHA-256 for each asset. A normal run installs the pin and nothing else, so two runs produce the same node.

`install --latest` is the one deliberate way to move the pin:

1. Resolve the newest release of `bitcoinknots/bitcoin`, skipping drafts and prereleases, and print it next to the current pin.
2. Download the asset for the host (`arm64-apple-darwin` or `x86_64-apple-darwin`) and `SHA256SUMS`, `SHA256SUMS.asc` from the same release.
3. Verify. The asset hash must match its `SHA256SUMS` line (a mismatch stops the install). If `gpg` is installed, also run `gpg --verify` on the sums file. A good signature from an unknown key is a WARN that names the key fingerprint, not a PASS. No `gpg` is a WARN. Use `shasum -a 256` (macOS has no `sha256sum`).
4. Install under `$NODE_DIR/bin`, run `bitcoind -version`, and record the tag and asset hash in `$NODE_DIR/pin.json`. A file fetched with `curl` carries no quarantine flag; if macOS blocks the binary anyway, say so and stop rather than clearing flags silently. **Unverified.**
5. Print the exact lines to paste into the script's pin constants. **It never edits the repo**, and it never moves the pin silently. The pin change then goes through a normal PR.

After `--latest`, the installed version and `pin.json` agree, and later runs reuse that pin. `status` reports the installed version, the pin in the script, and whether they match. `KNOTS_TAG` overrides the pin by environment variable and the report says so.

**Node configuration.** Written to `$NODE_DIR/bitcoin.conf` with mode 600. The chain flag `-testnet4` goes on the command line. This pass has no flag to select another chain.

```text
server=1
listen=0
rpcbind=127.0.0.1
rpcallowip=127.0.0.1
rpcport=48342
port=48343
blockmaxweight=785000
coinstatsindex=1
blocknotify=<NODE_DIR>/blocknotify.sh %s
```

- `blockmaxweight=785000` is the gateway README's recommendation, so the node is ready for the gateway. Knots defaults for everything else. No `txindex`, no `prune` (pruning is its own gated step).
- `coinstatsindex=1` costs disk and indexing time, and exists so a pruned copy can later be compared with this node at a given height. Drop it with `--no-coinstatsindex` if the copy will be compared at the tip only.
- RPC is loopback only. Auth is the node cookie in `$NODE_DIR/testnet4/.cookie`; the subdirectory name for Testnet4 is **unverified** for Knots 29.5.1, so `status` prints the real path. No RPC password is generated, stored, or printed.
- `blocknotify.sh` is written by the setup script. It appends a UTC timestamp to `$NODE_DIR/blocknotify.marker`, then makes a best-effort call to the gateway's `/NOTIFY` on `http://127.0.0.1:7152` with a 5 second timeout. It ignores a refused connection, so it is harmless while no gateway runs. The spike's gateway uses port `7152` by default, so the two agree.
- Defaults: `NODE_DIR=$HOME/.neop-knots-testnet4`, RPC `48342`, P2P `48343`. Reject a `NODE_DIR` containing whitespace. Check the ports are free first. Keep the datadir on the Mac's internal disk or any volume the user names with `NODE_DIR`; Testnet4 is small.

**Sync.** `sync` starts `bitcoind -daemon` and polls every 15 seconds, printing height, header height, and progress. It is synced when `blocks` equals `headers`, `headers` is greater than zero, and the height has not changed for two consecutive polls. Do not rely on `initialblockdownload`, because a quiet test chain can leave it set. Loading the block index returns error `-28`, so keep polling for up to two minutes. The sync is resumable: re-running reuses the datadir. A timeout writes what it has and exits `2`. It records the time taken and the disk used.

**When it is done,** `status` prints the node interface and writes it to `$NODE_DIR/node-interface.json` (mode 600), which is what `--local` reads. For example:

```text
node interface:
  flavor: knots   rpc_url: http://127.0.0.1:48342   cookie_file: ~/.neop-knots-testnet4/testnet4/.cookie
```

Rules:

- **No wallet material.** No wallet is created. No wallet RPC is called. The script touches no mainnet data.
- **Only stop what this script started**, tracked by a pidfile in `$NODE_DIR`. It never touches another `bitcoind` on the machine.
- **Redaction.** `status` and every report replace `$HOME` with `~` and never print the cookie contents.
- `bash -n` and `shellcheck` clean.

## Using a LAN node instead

Supported through the node interface, not exercised by this spike. If the user's neop points at a Knots node on another machine, the RPC URL is still loopback: the end of an SSH tunnel to a loopback proxy on the node host that injects the node cookie ([`scripts/startos-rpc-auth-proxy.py`](../scripts/startos-rpc-auth-proxy.py), proven for Fulcrum in [fulcrum-roundtrip.md](benchmarks/fulcrum-roundtrip.md)). [`scripts/startos-knots-link.ps1`](../scripts/startos-knots-link.ps1) holds that tunnel on Windows. The spike script does not open the tunnel or deploy the proxy, and no RPC secret ever crosses the LAN or lands on this machine.

Against a remote node the spike runs in **polling mode**: it cannot see the node's `blocknotify`, so phase 10 is SKIP and node RSS is not measured. Everything else is the same. It still requires `chain` to be `testnet4`.

Do not open a node's RPC to the LAN (`rpcbind`, `rpcallowip`) for this, and do not copy a `.cookie` file between machines. Use a `LAN_NODE_HOST` placeholder in anything committed, and prefer a LAN IP over a `*.local` name if mDNS fails ([hosting.md](hosting.md)).

## Deliverables

- `scripts/knots-node-setup.sh` and `scripts/KNOTS-NODE-SETUP.md`: see [Setting up the Knots node](#setting-up-the-knots-node).
- `scripts/datum-spike.sh`: bash 3.2 compatible (macOS default shell).
- `scripts/datum-spike-rpc.py`: a small `python3` helper (standard library only) that resolves the node interface, makes the allow-listed RPC calls, and checks the template. The shell script calls it. This is the part that reads the stack file and talks to the node, so it is the part with tests.
- `tests/test_datum_spike_rpc.py`: runs the helper against a stub JSON-RPC HTTP server and fixture stack files in the test process. The stub is a test double, not a node.
- `scripts/DATUM-SPIKE.md`: a short usage page next to the script, like `scripts/BROADCAST-WAVE.md`.
- No other files. Do not add a Dockerfile, a service unit, or an Android project.

## Pinned inputs

| Item | Value |
|------|-------|
| Node | Knots `v29.5.1.knots20260508` (published 2026-11-21), the pin in `scripts/knots-node-setup.sh`. The spike compares `getnetworkinfo` `subversion` with it. A different version is a WARN that names both, not a failure. The spike does not install or upgrade it. Moving the pin is `knots-node-setup.sh install --latest`. |
| Gateway repo | `https://github.com/CONVOYMining/datum_gateway` |
| Gateway tag | `v0.5.0beta` (published 2026-10-10), commit `69c61a95cb941c35138c30b8d738e789ad8cdac1` |

The gateway release has no binary assets. Clone with git and build. Do not use the "Source code" downloads. After checkout, compare `git rev-parse HEAD` with the pinned commit and fail if they differ. The gateway pin is overridable by `GATEWAY_REF`. An override skips the commit comparison and says so in the report.

The official OCEAN gateway (`OCEAN-xyz/datum_gateway`) does **not** work on the Knots chain. Do not use it.

Gateway build dependencies: `cmake`, `pkgconf`, `libcurl`, `jansson`, `libsodium`, `libmicrohttpd`, and on macOS also `argp-standalone` and `epoll-shim` (for example from Homebrew). The script checks for them, prints the install command, and exits. It never installs anything. The gateway README treats anything other than 64-bit Linux as "at your own risk", so macOS is the riskiest part of this spike. A build failure on macOS is a legitimate finding: record the compiler error, say which upstream project owns the fix, and do not patch upstream code.

## Rules for the script

- **No wallet material.** The gateway only builds templates in this spike. No miner is attached, so no block is found and the payout address never receives anything. Use the public BIP-173 test vector `tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx` as the payout address. Check it first with the node's `validateaddress`. If the node rejects it, stop and report. Do not create a wallet, and never call a wallet RPC.
- **Read-only RPC.** The script and the helper allow only these methods: `getblockchaininfo`, `getnetworkinfo`, `getblockcount`, `getmempoolinfo`, `getblocktemplate`, `validateaddress`. Never wallet RPCs, `submitblock`, `generate*`, `stop`, or anything else. The gateway itself calls `submitblock` only if a miner finds a block, and no miner is attached.
- **Auth is the cookie file.** The helper reads the cookie in-process to authenticate, and the gateway reads it through `bitcoind.rpccookiefile`. The cookie contents are never printed, logged, copied, or written to the report or any config. No RPC password is generated or stored.
- **The RPC URL must be loopback.** The script refuses any URL whose host is not `127.0.0.1`, `::1`, or `localhost`. There is no override. The gateway uses `listen_addr` `127.0.0.1` for both Stratum and the API.
- **Work directory outside the repo.** Default `$HOME/.neop-datum-spike` (override with `SPIKE_DIR`). Reject a path that contains whitespace. The gateway checkout, build, logs, config, and the report live there. Nothing from it is committed.
- **Own ports.** Defaults: node RPC `48342`, Stratum `23334`, API `7152`. Check that the Stratum and API ports are free before starting. Exit with a clear message if one is taken. Override with `SPIKE_STRATUM_PORT`, `SPIKE_API_PORT`. If the API port changes, the setup script's `blocknotify.sh` must be told (`status` prints how), or phase 10 will SKIP.
- **Cleanup.** Stop the gateway on exit, on Ctrl-C, and on failure, unless `--keep-running` is given. Only stop processes this run started. The spike never stops or restarts the node. That is `knots-node-setup.sh stop`.
- **Redaction.** The report replaces `$HOME` with `~`. Gateway logs are never printed whole.

## CLI

```text
scripts/datum-spike.sh [run] [--node knots|core] [--local] [--stack-file PATH] [--no-prompt]
    [--rpc-url URL] [--cookie-file PATH] [--block-wait SECS] [--keep-running]
scripts/datum-spike.sh stop
scripts/datum-spike.sh clean
```

`run` is the default. `--node` defaults to `knots`; `core` exits `64` in this pass. The node interface comes from [Node interface: neop already knows it](#node-interface-neop-already-knows-it). `--local` means the node set up by `knots-node-setup.sh`. `clean` removes `SPIKE_DIR` after confirming nothing from it is running. Default `--block-wait` is `1500`; `0` skips the new-block wait. There is no `--regtest` and no `--sync-timeout`: the node must already be synced, and the spike does not wait for it.

## Phases

Each phase records PASS, FAIL, WARN, or SKIP with one line of detail in the report.

1. **Preflight.** Required tools (`curl`, `git`, `python3`, `cmake`), gateway libraries via `pkg-config --exists libcurl jansson libsodium libmicrohttpd`, free ports, free disk space on the work directory's filesystem. Then resolve the node interface (flavor, RPC URL, cookie file) in the documented order and record which source won. Refuse `--node core` and a non-loopback RPC URL. Prompt only if no source answered and a terminal is attached.
2. **Node reachable.** Poll `getblockcount` through the RPC URL for up to two minutes, treating `-28` and HTTP 503 as busy. If it never answers, FAIL and say whether the node looks stopped (`knots-node-setup.sh status`, `start`) or the URL or cookie is wrong.
3. **Node identity.** `getblockchaininfo` and `getnetworkinfo`. Require `chain` `testnet4` (FAIL otherwise, naming the chain and the source that supplied the URL, and suggesting `--local`). Record `subversion`; WARN if it is not Knots or differs from the pin. Record `blocks`, `headers`, `verificationprogress`, `initialblockdownload`, `size_on_disk`, and `connections`. If `blocks` is not equal to `headers` or `initialblockdownload` is true, the node is not synced: write the report so far and exit `2`, telling the user to run `knots-node-setup.sh sync`. The spike does not wait.
4. **Gateway build.** Clone, check out the pin, build with `cmake . && make` (the upstream instructions). Find the `datum_gateway` binary and run `datum_gateway --help` once to prove it links. Record the commit.
5. **Template compatibility.** Call `getblocktemplate` with `{"rules":["segwit","blake2b"]}`. This is exactly what the gateway sends. Check the fields in the next section. Also call it with `{"rules":["segwit"]}` and record which of `blake2b` or `!blake2b` appears in each answer, as information only. A `getblocktemplate` error such as "not connected" or "initial sync" is a FAIL that quotes the error.
6. **Gateway start.** Write the gateway config (mode 600), start `datum_gateway -c CONFIG` with output to `$SPIKE_DIR/gateway.log`, and wait up to 60 seconds for the dashboard to answer HTTP 200 on `/`.
7. **Template reaches the gateway.** Wait up to 60 seconds for a log line `Updating standard stratum job for block N` or `Updating priority stratum job for block N`. N must equal the template height from phase 5. Fail with the matching error line if the log contains `GBT does not support the blake2b rule` or `Could not generate output script for pool addr`.
8. **NOTIFY endpoint.** Count `NEW NETWORK BLOCK NOTIFICATION RECEIVED` lines, run `curl -fsS http://127.0.0.1:API_PORT/NOTIFY`, and expect HTTP 200 and the count to rise within five seconds. The gateway will later log a warning that no new block appeared after 16 attempts. That is expected here and is not a failure.
9. **Stratum subscribe.** Open a TCP connection to the Stratum port, send `{"id":1,"method":"mining.subscribe","params":["spike"]}` followed by a newline, and expect a JSON reply with a `result`. Do not send `mining.authorize`. A failure here is a WARN.
10. **blocknotify end to end.** The node's `blocknotify.sh` appends to `$NODE_DIR/blocknotify.marker` and calls the gateway's `/NOTIFY`. Wait up to `--block-wait` seconds for the marker to gain a line after the gateway started, then for a new `NEW NETWORK BLOCK: <hash> (<height>)` line in the gateway log with a height above phase 5. Both seen is PASS, and the delay is recorded. No block within the wait is SKIP with the reason. In polling mode (remote node) this phase is SKIP. Whether `blocknotify` fires on Testnet4 while the node is caught up is **unverified**.
11. **Footprint.** Record the resident memory of `bitcoind` and `datum_gateway` (`ps -o rss=`) and the datadir size (`du -sk`). In polling mode, record the gateway only, plus `size_on_disk` from the node. The phone sizing in later steps depends on these numbers.
12. **Report and stop.** Write `$SPIKE_DIR/report.txt`, print it, and stop the gateway unless `--keep-running` was given. The node keeps running.

Exit codes: `0` when every required phase passed (phases 2 to 8), `1` when any FAIL, `2` when the run was incomplete (node not synced, or interrupted), `64` for a usage error (`--node core`, no node interface and no TTY). WARN and SKIP do not change the exit code.

## Gateway configuration

Written to `$SPIKE_DIR/gateway.json`, mode 600. Keys read from `src/datum_conf.c` at the pinned commit:

```json
{
  "bitcoind": {
    "rpccookiefile": "<node cookie file>",
    "rpcurl": "http://127.0.0.1:48342",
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

Notes:

- `notify_fallback` is **false** because the node's `blocknotify` is configured and the node is local. In polling mode (remote node) set it to `true`, give the gateway placeholder `rpcuser` and `rpcpassword` of `neop` instead of a cookie file (the proxy replaces them), and record the poll interval key from `src/datum_conf.c` at the pin (the README names `work_update_seconds`). Whether the gateway starts that way is **unverified**.
- `pool_host` defaults to a Convoy server. Setting it to `""` with `pooled_mining_only` false is the solo mode with no pool connection. An empty host with `pooled_mining_only` true is a startup error.
- The API is disabled unless `api.listen_port` is non-zero. The `/NOTIFY` route lives on that port.
- The cookie path depends on the chain: `<NODE_DIR>/testnet4/.cookie` (**unverified** directory name, see the setup section).

## What the gateway needs from `getblocktemplate`

The gateway requests `{"rules":["segwit","blake2b"]}`. It rejects the template with `GBT does not support the blake2b rule` unless the `rules` array contains `blake2b`. A leading `!` is stripped before the comparison, so both `blake2b` and `!blake2b` pass. It also errors when any of these fields is missing, so phase 5 checks them all:

`height`, `coinbasevalue`, `mintime`, `sigoplimit`, `curtime`, `sizelimit`, `weightlimit`, `version`, `bits`, `previousblockhash`, `target`, `default_witness_commitment`, `transactions`.

A template with more than 16383 transactions is rejected by the gateway. Record `len(transactions)`.

The gateway README recommends `blockmaxweight=785000` on the node so a pool's generation transaction fits, and the setup script sets it. Record `weightlimit` and the sum of the transactions' `weight`, and WARN when the sum is above `785000`. On a node the setup script did not build, that WARN means the node needs the setting before the phone is paired with it, and says nothing about compatibility.

Parse JSON with `python3`. Do not add `jq` as a dependency.

## Gateway facts for the checks

- Address decoding accepts only addresses starting with `bc` or `tb`. It picks the human-readable part from those two letters, so a regtest `bcrt1...` address fails to decode. That is read from `addr_2_output_script` in `src/datum_utils.c`. **Unverified at runtime.** It is one more reason the spike uses the `tb1` payout address on Testnet4 only.
- Log lines the checks match, all from `src/datum_blocktemplates.c`: `NEW NETWORK BLOCK NOTIFICATION RECEIVED`, `NEW NETWORK BLOCK: <hash> (<height>)`, `Updating standard stratum job for block N`, `Updating priority stratum job for block N`, and the two error strings in phase 7. The dashboard routes include `/`, `/clients`, `/config`, `/threads` and `/NOTIFY`.
- The gateway has a Testnet shortcut (`/testnet_fastforward` route and a difficulty and time override in `src/datum_blocktemplates.c`). The spike never calls that route. If a Testnet4 template ever looks odd, check that code first.
- Runtime requirement from its README: about 1 GB of RAM plus 1 GB per 1000 Stratum clients, and a 64-bit CPU. Anything else, including macOS, arm64 Linux, and Android, is "at your own risk".

## Report format

Plain text, no secrets, and no gateway log dump:

```text
datum-spike report
mode: testnet4, local node on this Mac | testnet4, remote node (polling mode)

host: <uname -sm>   macOS: <sw_vers -productVersion>
flavor: knots   node interface from: flags | neop stack file | KNOTS_RPC_URL | saved answers | prompt
node: <subversion>   pin: <version>   match: yes|no
gateway: <tag> <commit>   pin check: ok|overridden   notify: blocknotify|polling (poll_interval: <s|unknown>)
chain: <chain>   height: <n>   headers: <n>   initialblockdownload: <bool>   peers: <n>
gbt: rules=<list>   height=<n>   transactions=<n>   tx_weight=<n>   weightlimit=<n>   missing_fields=<none|list>
phase results:
  one line each, PASS/FAIL/WARN/SKIP with detail
footprint: bitcoind rss=<MiB>   gateway rss=<MiB>   datadir=<MiB>
timings: build=<s> total=<s>
```

`knots-node-setup.sh` writes its own small report for the sync (version, pin match, asset hash check result, time to sync, disk used).

## Acceptance

- `datum-spike.sh` and `knots-node-setup.sh` pass `bash -n` and `shellcheck` with no errors, and run under macOS's bash 3.2.
- `python3 -m unittest discover -s tests` passes, including the new test. Helper cases: accepts a good template; rejects a missing field, a chain other than `testnet4`, a non-loopback URL, and a method outside the allow-list; treats HTTP 503 and `-28` as busy. Node-interface cases: stack file with a `knots-node` endpoint wins over `KNOTS_RPC_URL` and no prompt is issued; missing file, bad JSON, BOM, and empty endpoint all fall through; `rpcPassword` and cookie contents in the fixture never appear in the helper's output; a stack file pointing at a non-testnet4 chain yields the `--local` hint; `--node core` exits `64`; no TTY and no source exits `64`. No `bitcoind` is started to run any of it.
- **Setup first, on the Mac.** `knots-node-setup.sh install`, `sync`, and `status` reach a synced Testnet4 node and write `node-interface.json`. Run `install --latest` once and record whether the newest release matches the pin. If it does not, that is a finding for the maintainer, and the pin does not move in this PR.
- **Then the spike, on the Mac.** With `--local`, the run reaches phase 8 with exit 0, or the report names the failing phase with the gateway or node error line. A failure is a useful result. Do not work around it by editing upstream code. Report which upstream project owns the fix.
- Phase 10 is PASS or SKIP with a reason. It is not required.
- Confirm that the only `bitcoind` on the machine afterward is the one the setup script started, and that nothing on the LAN was contacted.
- Hand back both reports. They are what the next step is planned from.

## Open questions this spike should settle

- Does the Knots version Testnet4 gives us return a template the Convoy `v0.5.0beta` gateway accepts? The gateway README gives no Knots version pairing.
- Does the gateway build and run on macOS at all (`argp-standalone`, `epoll-shim`)? It is outside the README's supported platforms.
- Does Knots 29.5.1 run on this Mac's macOS version?
- Does `blocknotify` fire on Testnet4, and after how long? It is expected not to fire during initial block download. **Unverified.**
- How much memory do the node and the gateway use at the tip? A phone has far less than a Mac.
- Is the Knots-chain tip on Testnet4 live (recent blocks, enough peers)? A stale tip limits phases 7 and 10 and changes what can be tested on the phone later.
- Does the setup process hold up on a clean Mac: the Testnet4 cookie path, the `-testnet4` flag, and `coinstatsindex` on Knots 29.5.1? Each is marked **unverified** above.
- How long does a Testnet4 sync take on this Mac, and how much disk does it use?
- Is the newest Knots release the same as the pin? (`install --latest`.)

## Later steps (context only)

Recorded so the scripts leave room for them. They are separate PRs.

- **A pruned export, cloned from a node, not built by hand.** The first pass is Testnet4: stop the local node, copy only `blocks/` and `chainstate/` to a scratch directory, prune that copy, and leave the original alone. The mainnet pass comes later and clones from the LAN node with [`scripts/neop-rsync`](../scripts/neop-rsync) over SSH, one `--src` per directory. Never copy a datadir root: that would bring `wallets/`, `.cookie`, `bitcoin.conf`, `settings.json`, and `peers.dat`. A mainnet copy is only consistent if the node is stopped, and stopping it while it feeds Fulcrum has wedged StartOS before ([fulcrum-roundtrip.md](benchmarks/fulcrum-roundtrip.md)), so use a bandwidth cap and do not overlap a Fulcrum sync. The export carries a manifest and excludes wallets and credentials.
- **Verify the pruned copy against a reference node.** The reference is the running node: the local Testnet4 node first, the LAN node later (reached through the node interface). A Knots process still has to open the copy to produce numbers to compare. `knots-node-setup.sh scratch --datadir PATH` starts a throwaway Knots: loopback RPC on its own port, `-connect=0 -listen=0 -dnsseed=0`, no wallet, stopped on exit. It refuses the live `$NODE_DIR` and any path that contains a `wallets` directory. The gate:
  - `getblockchaininfo` on the copy reports `pruned: true`, and its tip hash equals the reference's `getblockhash` at that height;
  - `verifychain` passes on the copy;
  - the copy's `gettxoutsetinfo` equals the reference's at the same height. A historical height needs `coinstatsindex` on the reference, which the setup config enables, and a `muhash` query, because `hash_serialized_3` is a tip-only query. **Unverified on Knots 29.5.1.**

  The copy never goes back to the reference.
- **Windows.** A `.ps1` version of both scripts, after the macOS pass settles the contracts.
- An Android runtime for the node and the gateway, developed separately. It follows the node-interface contract above.
