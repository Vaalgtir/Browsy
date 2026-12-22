#!/bin/sh
# Compile Browsy.app depuis origin/main et publie la release GitHub correspondante, depuis ce Mac.
# (Les runners macOS hébergés de GitHub restent parfois 15 min et plus en file d'attente.)
#
# Le build se fait dans un clone temporaire d'origin/main : l'arbre de travail local n'est ni lu ni modifié.
# La publication déclenche le workflow CI (événement release), qui redéploie le site vitrine.
#
# DRY_RUN=1 npm run release : tout sauf la publication ; les fichiers restent dans le dossier affiché.
set -eu
cd "$(dirname "$0")/.."
ROOT=$(pwd)

gh auth status > /dev/null 2>&1 || { echo "gh n'est pas connecté : lancer « gh auth login »." >&2; exit 1; }

git fetch --quiet origin main
SHA=$(git rev-parse origin/main)
VERSION=$(git show "$SHA:package.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).version))')
echo "origin/main : $SHA — version $VERSION"

if gh release view "v$VERSION" > /dev/null 2>&1; then
  echo "La release v$VERSION existe déjà : rien à publier (passer d'abord package.json à la version suivante)." >&2
  exit 1
fi

TMP=$(mktemp -d "${TMPDIR:-/tmp}/browsy-release.XXXXXX")
if [ "${DRY_RUN:-}" = 1 ]; then
  echo "Dossier de travail : $TMP"
else
  trap 'rm -rf "$TMP"' EXIT
fi

git clone --quiet --no-checkout "$ROOT" "$TMP/src"
git -C "$TMP/src" checkout --quiet --detach "$SHA"
cd "$TMP/src"

# Échoue si CHANGELOG.md n'a pas de section « ## [x.y.z] — date » non vide pour cette version.
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/changelog-notes.ts "$VERSION" > "$TMP/notes.md"

npm ci --no-audit --no-fund
npm run typecheck
npm test
npm run package

OUT="$TMP/release"
mkdir "$OUT"
ditto -c -k --norsrc --noextattr --keepParent dist/mac-arm64/Browsy.app "$OUT/Browsy-mac-arm64.zip"
cp "$OUT/Browsy-mac-arm64.zip" "$OUT/Browsy-$VERSION-mac-arm64.zip"
(cd "$OUT" && for f in *.zip; do shasum -a 256 "$f" > "$f.sha256"; done)
cp CHANGELOG.md "$OUT/CHANGELOG.md"

if [ "${DRY_RUN:-}" = 1 ]; then
  echo "DRY_RUN : release v$VERSION prête dans $OUT, non publiée."
  ls -l "$OUT"
  exit 0
fi

gh release create "v$VERSION" "$OUT"/* --repo Vaalgtir/Browsy --title "Browsy $VERSION" --notes-file "$TMP/notes.md" --target "$SHA"
echo "Release v$VERSION publiée : le site se redéploie via la CI."
