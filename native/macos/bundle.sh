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
cp icon/icon.icns "$APP/Contents/Resources/NightShift.icns"
# Versão do app = versão do Cargo.toml.
VERSION=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VERSION" "$APP/Contents/Info.plist"
# Assinatura local (ad hoc): basta para rodar no Apple Silicon.
# A assinatura com Developer ID e o reconhecimento da Apple ficam para a etapa da Steam.
codesign --force --deep --sign - "$APP"
ditto -c -k --keepParent "$APP" "$OUT/NightShift-macos-arm64.zip"

# .dmg: abre com dois cliques e mostra o app ao lado do atalho para Aplicativos.
STAGE="$OUT/dmg"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
# O hdiutil às vezes calcula o tamanho do disco curto demais ("No space left
# on device"); por isso o tamanho vai explícito, com folga.
SIZE_MB=$(( $(du -sm "$STAGE" | cut -f1) * 2 + 40 ))
hdiutil create -volname "Night Shift" -srcfolder "$STAGE" -size "${SIZE_MB}m" -ov -format UDZO "$OUT/NightShift-macos-arm64.dmg"
rm -rf "$STAGE"
echo "Pronto: $OUT/NightShift-macos-arm64.dmg e .zip"
