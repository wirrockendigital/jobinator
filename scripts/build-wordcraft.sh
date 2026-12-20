#!/bin/sh
# Builds the WordCraft web editor with German spelling (patches/wordcraft-german-dictionary.patch, until Storytold
# takes the change) and copies it to vendor/wordcraft-web-de.zip and .sha256, where desktop/dist.js and the
# Dockerfile pick it up. See docs/wordcraft.md.
#
# The result is cached outside the repository, per WordCraft version and patch, so only the first run builds
# (about 10 minutes, several GB in the cache's work/ folder, removed afterwards).
# Needs git, curl, zip, iconv, Rust 1.95 or newer with the wasm32-unknown-unknown target, and trunk, e.g.:
#   rustup toolchain install 1.96.1 --target wasm32-unknown-unknown && cargo +1.96.1 install trunk --locked
#   RUSTUP_TOOLCHAIN=1.96.1 scripts/build-wordcraft.sh
set -eu

VERSION=0.21.0
WORDCRAFT_REV=261c6192c03d90fe6de6ca2ccd4beae37f865159   # tag v0.21.0
CRAFT_LIBS_REV=21804e1e7e523b7d17d6ad6b80d401eee3e14320  # the craft-libs rev in its Cargo.toml
CRAFT_FONTS_REV=b076417b5880bd4154bd22f00695b1d28c6bea83 # the fonts its release workflow embeds; craft-i18n: its craft-i18n.rev
# LibreOffice de_DE_frami (GPL-2.0 or GPL-3.0), converted to UTF-8 and put into the package as dict/de-DE.*
DICT_URL=https://raw.githubusercontent.com/LibreOffice/dictionaries/79195b017e6d70151337856c59e7d13d311d6630/de
AFF_SHA256=646bf3333ac69c23e9d794533ee5241d6f755c359e8fe10a648f87613743d594
DIC_SHA256=4ca3c958b0e5545910999bc246f668840bf8ede3df8e5e6790d05edd5a586c38

root=$(cd "$(dirname "$0")/.." && pwd)
patch=$root/patches/wordcraft-german-dictionary.patch
cache=${WORDCRAFT_CACHE:-$HOME/Library/Caches/jobinator/wordcraft}
out=$cache/$VERSION-$(cat "$patch" "$0" | shasum -a 256 | cut -c1-12) # a changed patch or script builds again
zip=$out/wordcraft-web-$VERSION-de.zip
work=$cache/work

publish() {
  mkdir -p "$root/vendor"
  cp "$zip" "$root/vendor/wordcraft-web-de.zip"
  cp "$zip.sha256" "$root/vendor/wordcraft-web-de.zip.sha256" # the line names the version: wordcraft-web-<version>-de.zip
  echo "$zip"
}
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }

if [ -f "$zip.sha256" ] && [ "$(sha "$zip")" = "$(cut -d' ' -f1 "$zip.sha256")" ]; then
  publish
  exit 0
fi

for tool in git curl zip iconv cargo trunk; do
  command -v "$tool" >/dev/null || { echo "build-wordcraft: '$tool' is missing (see the top of this script)" >&2; exit 1; }
done
if command -v rustup >/dev/null && ! rustup target list --installed | grep -q '^wasm32-unknown-unknown$'; then
  echo "build-wordcraft: the Rust target wasm32-unknown-unknown is missing: rustup target add wasm32-unknown-unknown" >&2
  exit 1
fi

# checkout <folder> <repository> <commit>: that commit, unmodified (build output stays for a retry)
checkout() {
  [ -d "$1/.git" ] || git init -q "$1"
  git -C "$1" fetch -q --depth 1 "$2" "$3"
  git -C "$1" checkout -q --force "$3"
}
mkdir -p "$work"
checkout "$work/wordcraft" https://github.com/storytold/wordcraft "$WORDCRAFT_REV"
checkout "$work/craft-libs" https://github.com/storytold/craft-libs "$CRAFT_LIBS_REV"
checkout "$work/craft-fonts" https://github.com/storytold/craft-fonts "$CRAFT_FONTS_REV"
checkout "$work/craft-i18n" https://github.com/storytold/craft-i18n "$(tr -d '[:space:]' < "$work/wordcraft/craft-i18n.rev")"
# One patch for both repositories: crates/proof belongs to craft-libs.
git -C "$work/wordcraft" apply --exclude='crates/proof/*' "$patch"
git -C "$work/craft-libs" apply --include='crates/proof/*' "$patch"

# As the official release: embedded fonts, translations and Language data (hyphenation, English spelling).
export CRAFT_FONTS_DIR="$work/craft-fonts" CRAFT_FONTS_REQUIRED=1 CRAFT_I18N_DIR="$work/craft-i18n" CRAFT_I18N_REQUIRED=1
site=$work/wordcraft/dist/web
rm -rf "$site"
(cd "$work/wordcraft/apps/wordcraft-web" && trunk build --release)

mkdir -p "$site/dict"
for f in de_DE_frami.aff:"$AFF_SHA256":de-DE.aff de_DE_frami.dic:"$DIC_SHA256":de-DE.dic \
  README_de_DE_frami.txt::README_de_DE_frami.txt COPYING_GPLv2::COPYING_GPLv2 COPYING_GPLv3::COPYING_GPLv3; do
  from=${f%%:*} rest=${f#*:}
  want=${rest%%:*} to=${rest#*:}
  curl -fsSL "$DICT_URL/$from" -o "$work/$from"
  [ -z "$want" ] || [ "$(sha "$work/$from")" = "$want" ] || { echo "build-wordcraft: $from has unexpected content" >&2; exit 1; }
  # The sources are ISO 8859-1, WordCraft reads UTF-8.
  iconv -f ISO-8859-1 -t UTF-8 "$work/$from" | sed 's/^SET ISO8859-1/SET UTF-8/' > "$site/dict/$to"
done
{
  echo "This build of WordCraft $VERSION was changed by Jobinator: German spelling with a dictionary in dict/."
  echo "Sources: github.com/storytold/wordcraft $WORDCRAFT_REV, github.com/storytold/craft-libs $CRAFT_LIBS_REV."
  echo "The change is patches/wordcraft-german-dictionary.patch in Jobinator. Changed files:"
  git -C "$work/wordcraft" diff --name-only | sed 's/^/  wordcraft: /'
  git -C "$work/craft-libs" diff --name-only | sed 's/^/  craft-libs: /'
  echo "dict/: LibreOffice de_DE_frami (GPL v2 or v3, see dict/README_de_DE_frami.txt and dict/COPYING_*), converted to UTF-8."
  echo "Its source: $DICT_URL"
} > "$site/CHANGES.txt"

# Upstream's own packaging: the same zip layout, licences and font licences as the official release.
DIST="$work/release" WORDCRAFT_VERSION="$VERSION" "$work/wordcraft/packaging/web/package.sh" --skip-build
mkdir -p "$out"
mv "$work/release/wordcraft-web-$VERSION.zip" "$zip"
echo "$(sha "$zip")  $(basename "$zip")" > "$zip.sha256"
rm -rf "$work"
publish
