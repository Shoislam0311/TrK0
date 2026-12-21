#!/usr/bin/env bash
# Build the TrK0 Rust UniFFI library for Android ABIs and place the .so files
# under the React Native Expo module's jniLibs directory.
#
# Intended for CI (GitHub Actions) rather than low-end dev machines.
#
# Requires:
#   - Rust targets for the selected Android ABIs
#   - cargo-ndk:    cargo install cargo-ndk --locked
#   - ANDROID_NDK_HOME or ANDROID_HOME/ndk/<version>
#
# Usage: scripts/build-rust-android.sh [debug|release] [abi ...]
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROFILE="${1:-release}"
shift || true
ABIS=("$@")
if [[ ${#ABIS[@]} -eq 0 ]]; then
  ABIS=(arm64-v8a x86_64)
fi
OUT_DIR="$ROOT_DIR/apps/mobile/modules/trk0-core/android/src/main/jniLibs"

if ! command -v cargo-ndk >/dev/null 2>&1; then
  echo "error: cargo-ndk not found. Install with: cargo install cargo-ndk --locked" >&2
  exit 1
fi

if [[ -z "${ANDROID_NDK_HOME:-}" && -z "${ANDROID_NDK_ROOT:-}" && -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  echo "error: set ANDROID_NDK_HOME or ANDROID_HOME (with an installed NDK)" >&2
  exit 1
fi

cd "$ROOT_DIR"
# cargo-ndk options come first; everything after `build` is passed to cargo.
ndk_args=(-o "$OUT_DIR" --platform 24)
for abi in "${ABIS[@]}"; do
  ndk_args+=(-t "$abi")
done
cargo_args=(build -p trk0-uniffi)
if [[ "$PROFILE" == "release" ]]; then
  cargo_args+=(--release)
fi

cargo ndk "${ndk_args[@]}" "${cargo_args[@]}"
echo "Android Rust libraries written to $OUT_DIR"
