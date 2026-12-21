#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SRC=$(dirname "$(ls "$ROOT"/*/metadata.json)")
UUID=$(sed -n 's/.*"uuid": *"\([^"]*\)".*/\1/p' "$SRC/metadata.json")
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

glib-compile-schemas "$SRC/schemas"
mkdir -p "$(dirname "$DEST")"
ln -sfn "$SRC" "$DEST"
# `gnome-extensions enable` fails until the running shell has seen the extension (next login).
ENABLED=$(gsettings get org.gnome.shell enabled-extensions)
if [[ $ENABLED != *"'$UUID'"* ]]; then
    if [[ $ENABLED == "@as []" || $ENABLED == "[]" ]]; then
        gsettings set org.gnome.shell enabled-extensions "['$UUID']"
    else
        gsettings set org.gnome.shell enabled-extensions "${ENABLED%]}, '$UUID']"
    fi
fi

echo "Installed $UUID -> $DEST"
echo "Log out and back in (Wayland can't reload GNOME Shell), then run:"
echo "  gnome-extensions prefs $UUID   # set your PIN and timeout"
