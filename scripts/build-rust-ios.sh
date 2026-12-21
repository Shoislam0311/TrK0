#!/usr/bin/env bash
# Build the TrK0 Rust UniFFI static library for iOS and assemble a universal
# XCFramework. Intended for macOS (local or CI).
#
# Requires:
#   - Rust targets: aarch64-apple-ios, aarch64-apple-ios-sim, x86_64-apple-ios
#   - Xcode command-line tools (xcodebuild -create-xcframework)
#
# Usage: scripts/build-rust-ios.sh [debug|release]
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROFILE="${1:-release}"
TARGET_DIR="$ROOT_DIR/target"
OUT_DIR="$ROOT_DIR/apps/mobile/modules/trk0-core/ios/Trk0CoreRust"
LIB_NAME="libtrk0_uniffi.a"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "error: iOS builds require macOS/Xcode" >&2
  exit 1
fi

cd "$ROOT_DIR"
for target in aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios; do
  if [[ "$PROFILE" == "release" ]]; then
    cargo build -p trk0-uniffi --target "$target" --release
  else
    cargo build -p trk0-uniffi --target "$target"
  fi
done

PROFILE_DIR="$PROFILE"
[[ "$PROFILE" == "debug" ]] && PROFILE_DIR="debug"

DEVICE_LIB="$TARGET_DIR/aarch64-apple-ios/$PROFILE_DIR/$LIB_NAME"
SIM_ARM_LIB="$TARGET_DIR/aarch64-apple-ios-sim/$PROFILE_DIR/$LIB_NAME"
SIM_X86_LIB="$TARGET_DIR/x86_64-apple-ios/$PROFILE_DIR/$LIB_NAME"

mkdir -p "$OUT_DIR"
# Combine simulator slices into one fat simulator library.
lipo -create "$SIM_ARM_LIB" "$SIM_X86_LIB" -output "$TARGET_DIR/trk0_uniffi_sim_universal.a" 2>/dev/null || \
  cp "$SIM_ARM_LIB" "$TARGET_DIR/trk0_uniffi_sim_universal.a"

rm -rf "$OUT_DIR/Trk0CoreRust.xcframework"
xcodebuild -create-xcframework \
  -library "$DEVICE_LIB" \
  -library "$TARGET_DIR/trk0_uniffi_sim_universal.a" \
  -output "$OUT_DIR/Trk0CoreRust.xcframework"

echo "iOS XCFramework written to $OUT_DIR/Trk0CoreRust.xcframework"
