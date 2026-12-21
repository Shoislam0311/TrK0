#!/usr/bin/env bash
# Generate Kotlin and Swift bindings for the TrK0 UniFFI library.
#
# Usage: scripts/gen-bindings.sh <path-to-libtrk0_uniffi.so|.dylib> <out-root>
# Bindings land in:
#   <out-root>/kotlin/uniffi/...
#   <out-root>/swift/...
#
# Runs through `cargo run -p trk0-uniffi --bin uniffi-bindgen` (cloud CI or a
# machine that is allowed to compile). Do not run on the low-end owner laptop.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIB_PATH="${1:?usage: gen-bindings.sh <library> <out-root>}"
OUT_ROOT="${2:?usage: gen-bindings.sh <library> <out-root>}"
# Make paths absolute before changing directory.
LIB_PATH="$(cd "$(dirname "$LIB_PATH")" && pwd)/$(basename "$LIB_PATH")"
mkdir -p "$OUT_ROOT/kotlin" "$OUT_ROOT/swift"
OUT_ROOT="$(cd "$OUT_ROOT" && pwd)"

cd "$ROOT_DIR"
cargo run -p trk0-uniffi --bin uniffi-bindgen -- generate \
  --library "$LIB_PATH" --language kotlin --out-dir "$OUT_ROOT/kotlin"
cargo run -p trk0-uniffi --bin uniffi-bindgen -- generate \
  --library "$LIB_PATH" --language swift --out-dir "$OUT_ROOT/swift"
echo "Bindings written under $OUT_ROOT"
