#!/usr/bin/env bash
# Cria o atalho do Night Shift no menu de aplicativos (com o ícone).
# Rode uma vez, de dentro da pasta do jogo: ./criar-atalho.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$APPS"
cat > "$APPS/night-shift.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Night Shift
Exec="$DIR/NightShift"
Path=$DIR
Icon=$DIR/NightShift.png
Terminal=false
Categories=Game;ActionGame;
StartupWMClass=night_shift
DESKTOP
echo "Atalho criado em $APPS/night-shift.desktop"
