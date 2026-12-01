#!/usr/bin/env bash
# Monta NightShift.app a partir do binário de release e gera o .zip.
# Uso (no Mac, dentro de native/): ./macos/bundle.sh
set -euo pipefail
cd "$(dirname "$0")/.."
TARGET="${TARGET:-aarch64-apple-darwin}"
BIN="target/$TARGET/release/night_shift"
OUT="dist"
APP="$OUT/NightShift.app"

rm -rf "$OUT"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/night_shift"
cp macos/Info.plist "$APP/Contents/Info.plist"
# Assinatura local (ad hoc): basta para rodar no Apple Silicon.
# A assinatura com Developer ID e o reconhecimento da Apple ficam para a etapa da Steam.
codesign --force --deep --sign - "$APP"
ditto -c -k --keepParent "$APP" "$OUT/NightShift-macos-arm64.zip"
echo "Pronto: $OUT/NightShift-macos-arm64.zip"
