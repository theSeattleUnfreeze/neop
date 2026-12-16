#!/usr/bin/env python3
"""Write a small synthetic export zip in the format the app imports.

    python3 android/tools/make_test_export.py out.zip [--corrupt]

The contents are junk bytes, not a real datadir: this exercises the importer's
manifest, size and SHA-256 checks only. --corrupt flips a byte in one file after
the manifest is computed, so the import must be refused.

Format (schema 1): manifest.json is the FIRST zip entry; every other entry is
datadir/blocks/** or datadir/chainstate/** and is listed in the manifest with
its size and SHA-256. Write the zip to a seekable file, not a pipe.
"""
import argparse
import hashlib
import json
import os
import zipfile


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--corrupt", action="store_true")
    a = ap.parse_args()

    files = {
        "blocks/blk00000.dat": os.urandom(300_000),
        "blocks/rev00000.dat": os.urandom(50_000),
        "blocks/index/000005.ldb": os.urandom(20_000),
        "chainstate/000007.ldb": os.urandom(400_000),
        "chainstate/CURRENT": b"MANIFEST-000008\n",
    }
    manifest = {
        "schema": 1,
        "chain": "testnet4",
        "knots_version": "v29.5.1.knots20260508",
        "created": "2026-12-16T00:00:00Z",
        "tip": {"height": 169000, "hash": "00000000" + "ab" * 28},
        "prune_height": 168000,
        "utxo_hash": "cd" * 32,
        "files": [
            {"path": p, "size": len(b), "sha256": hashlib.sha256(b).hexdigest()}
            for p, b in files.items()
        ],
    }
    if a.corrupt:
        b = bytearray(files["blocks/blk00000.dat"])
        b[100] ^= 0xFF
        files["blocks/blk00000.dat"] = bytes(b)
    with zipfile.ZipFile(a.out, "w", zipfile.ZIP_STORED) as z:
        z.writestr("manifest.json", json.dumps(manifest, indent=2))
        for p, b in files.items():
            z.writestr("datadir/" + p, b)
    print(f"wrote {a.out}")


if __name__ == "__main__":
    main()
