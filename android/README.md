# neop Android node spike

A small Android app that shows the state of a Knots node (Knots chain, Blake2b-sia) and receives a pruned datadir export made on a PC. First spike of the "validate on PC, run pruned on the phone" plan.

**This version is a viewer and an importer. It does not run a node yet.**

| It does | It does not |
| --- | --- |
| Read a Knots node over JSON-RPC (LAN or loopback): chain tip, sync progress, pruning, peers, network, mempool, uptime | Run Knots on the phone (next step, see below) |
| Receive a pruned export zip and verify every file against its manifest before keeping anything | Validate the chain itself. The export is only as trustworthy as the Knots run that made it, and the phone re-verifies after Knots is on board |
| Keep the RPC password in `EncryptedSharedPreferences` | Hold a wallet, keys, or seeds |
| Refuse non-LAN `http://` endpoints and refuse unrelated files in an export | Run DATUM or any mining software |

Testnet4 only. The allowed-chain list is `AppConfig.ALLOWED_CHAINS`; mainnet is a deliberate later change.

## Build and test

Needs JDK 17 and the Android SDK (platform 37.2, build-tools). Tested with the Homebrew `openjdk@17` and `android-commandlinetools`.

```bash
cd android
echo "sdk.dir=/path/to/android-sdk" > local.properties   # not committed
JAVA_HOME=/path/to/jdk17 ./gradlew testDebugUnitTest assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Unit tests are JVM-only: host policy, RPC client (against a local HTTP server), snapshot parsing, export manifest and importer, formatting.

## Pointing it at a node

On the node (Knots, testnet4), in `bitcoin.conf`:

```
testnet4=1
server=1
rpcuser=...            # or use rpcauth
rpcpassword=...
rpcbind=0.0.0.0        # LAN only; firewall it
rpcallowip=192.168.0.0/16
```

In the app: Settings, URL `http://<pc-lan-ip>:48332`, user, password. RPC is plain HTTP, so the app only allows `http://` to loopback, `.local`, RFC 1918, link-local and CGNAT addresses. Anything else needs `https://`. Hostnames are never resolved to decide; a public name over `http://` is refused.

Or scan it: Scoop's **Stack** page has a **Pair the phone** panel that shows the address and login as a QR. In the app use Settings, Scan QR (or Scan QR on the empty Node tab). The camera app also works: the code is a `neop://pair?v=1&url=…&user=…&pass=…` link. A scan or link only fills the form; check the address and tap Save and connect. The scanner is ZXing (`zxing-android-embedded`), not Google Play services. See [docs/scoop.md](../docs/scoop.md#pair-the-phone-qr) for what the code carries and why to hide it after use.

For a lost-phone limit, make the phone its own read-only login: `rpcauth=…` plus `rpcwhitelist=<user>:getblockchaininfo,getnetworkinfo,getpeerinfo,getmempoolinfo,uptime` and `rpcwhitelistdefault=0` on the node.

No node handy: `python3 tools/mock_node.py` serves synthetic data (user and password `neop`). From the Android emulator use `http://10.0.2.2:48332`.

## Export format (schema 1)

The contract for the future pruned-export script (step 2 of the plan, see `docs/phone-datum-spike.md`).

A zip, written to a seekable file (not a pipe):

- First entry: `manifest.json`.
- Every other entry: `datadir/blocks/**` or `datadir/chainstate/**`, and listed in the manifest.

```json
{
  "schema": 1,
  "chain": "testnet4",
  "knots_version": "v29.5.1.knots20260508",
  "tip": { "height": 169000, "hash": "<64 lowercase hex>" },
  "prune_height": 168000,
  "utxo_hash": "<hash_serialized_3 from gettxoutsetinfo, 64 lowercase hex>",
  "files": [ { "path": "blocks/blk00000.dat", "size": 123, "sha256": "<64 lowercase hex>" } ]
}
```

The importer refuses: a wrong chain; a missing, late or malformed manifest; any path outside `blocks/` and `chainstate/` (wallets, `bitcoin.conf`, `.cookie`, `settings.json`, `..`, absolute paths); files not in the manifest; manifest files that are missing; size or SHA-256 mismatches; and too little free space. Extraction goes to a `.partial` directory that is deleted on any failure or cancel, then renamed once complete.

`tools/make_test_export.py` writes a synthetic zip (random bytes, not a datadir) to exercise the checks; `--corrupt` makes one that must be refused.

Getting a zip onto the phone: the "Choose export zip" button (system file picker), or

```bash
adb push export.zip /storage/emulated/0/Android/data/app.neop.node/files/import/
```

then "Look for pushed files". A verified export lands in the app's private `files/node/staging/<chain>-<height>-<tip8>/datadir`.

## Next

1. `LocalKnotsBackend`: run Knots on the phone (aarch64 binary through Termux/proot, or an NDK cross-compile) against a staged datadir, and point the existing dashboard at `127.0.0.1`. `NodeBackend` is the seam.
2. Re-verify on the phone after Knots loads the datadir (`verifychain`, `gettxoutsetinfo` against the manifest `utxo_hash`).
3. LAN catch-up: feed blocks from a PC node over RPC (`getblock` then `submitblock`) when the export is behind the tip.
4. DATUM gateway, after the PC spike in `docs/phone-datum-spike.md` settles its pins.
