#!/bin/sh
# Installe ou met à jour Browsy (macOS, Apple Silicon) depuis la dernière release GitHub.
#   curl -fsSL https://browsy.doug-apes.fr/install.sh | sh
#
# - Si Browsy est déjà installé, il est remplacé au même endroit (/Applications, ~/Applications…).
# - Sinon : /Applications si le dossier est modifiable, ~/Applications autrement.
# - BROWSY_INSTALL_DIR=<dossier> force le dossier d'installation.
# - L'archive est vérifiée (SHA-256) ; téléchargée par curl, elle n'est pas mise en quarantaine par macOS.
set -eu

REPO="Vaalgtir/Browsy"
ZIP="Browsy-mac-arm64.zip"
BASE="https://github.com/$REPO/releases/latest/download"

say() { printf '\033[1m%s\033[0m\n' "$*"; }
fail() { printf 'Erreur : %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || fail "Browsy ne fonctionne que sur macOS."
[ "$(uname -m)" = arm64 ] || fail "Browsy est compilé pour Apple Silicon (M1 et suivants) uniquement."

# Où installer : là où Browsy se trouve déjà, sinon un dossier Applications modifiable.
if [ -n "${BROWSY_INSTALL_DIR:-}" ]; then
  DIR="$BROWSY_INSTALL_DIR"
else
  EXISTING=$(mdfind "kMDItemCFBundleIdentifier == 'app.browsy.browser'" 2>/dev/null | grep -v '/AppTranslocation/' | grep '\.app$' | head -n 1 || true)
  if [ -n "$EXISTING" ]; then
    DIR=$(dirname "$EXISTING")
  elif [ -d "/Applications/Browsy.app" ] || [ -w /Applications ]; then
    DIR=/Applications
  else
    DIR="$HOME/Applications"
  fi
fi
TARGET="$DIR/Browsy.app"
mkdir -p "$DIR"
[ -w "$DIR" ] || fail "$DIR n'est pas modifiable. Relance avec BROWSY_INSTALL_DIR=\"\$HOME/Applications\"."

TMP=$(mktemp -d -t browsy-install)
trap 'rm -rf "$TMP"' EXIT

say "Téléchargement de la dernière version de Browsy…"
curl -fL --progress-bar "$BASE/$ZIP" -o "$TMP/$ZIP"
curl -fsSL "$BASE/$ZIP.sha256" -o "$TMP/$ZIP.sha256"

EXPECTED=$(awk '{print $1}' "$TMP/$ZIP.sha256")
ACTUAL=$(shasum -a 256 "$TMP/$ZIP" | awk '{print $1}')
[ "$EXPECTED" = "$ACTUAL" ] || fail "empreinte SHA-256 différente de celle publiée : téléchargement corrompu."

ditto -x -k "$TMP/$ZIP" "$TMP/extrait"
[ -d "$TMP/extrait/Browsy.app" ] || fail "Browsy.app introuvable dans l'archive."
VERSION=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$TMP/extrait/Browsy.app/Contents/Info.plist")

if pgrep -xq Browsy; then
  say "Browsy est ouvert : il va être fermé pour la mise à jour."
  osascript -e 'tell application "Browsy" to quit' >/dev/null 2>&1 || true
  i=0
  while pgrep -xq Browsy && [ $i -lt 50 ]; do sleep 0.2; i=$((i + 1)); done
  pgrep -xq Browsy && fail "Browsy ne s'est pas fermé : quitte-le puis relance la commande."
fi

if [ -d "$TARGET" ]; then
  mv "$TARGET" "$TMP/ancienne-version.app"
fi
if ! mv "$TMP/extrait/Browsy.app" "$TARGET"; then
  [ -d "$TMP/ancienne-version.app" ] && mv "$TMP/ancienne-version.app" "$TARGET"
  fail "impossible d'écrire dans $DIR."
fi
xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true

say "Browsy $VERSION est installé dans $DIR."
printf 'Lance-le depuis le Launchpad, ou : open "%s"\n' "$TARGET"
printf 'Les mises à jour suivantes se font depuis l’application.\n'
