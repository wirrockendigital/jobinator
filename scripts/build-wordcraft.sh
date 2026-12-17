#!/bin/sh
# Builds the WordCraft web editor into vendor/wordcraft/ (git-ignored). See docs/wordcraft.md.
# Needs git, Rust 1.95 with the wasm32-unknown-unknown target, trunk 0.22.2, brotli and gzip.
# Sources and build cache go to WORDCRAFT_WORK (default ~/.cache/jobinator-wordcraft, several GB).
set -eu

WORDCRAFT_REV=5adda4bedb4d694ef7475ecd4266eabd926b36f9
CRAFT_LIBS_REV=823197fcff9ec689f6e09abca9d6976f64f06f84

root=$(cd "$(dirname "$0")/.." && pwd)
work=${WORDCRAFT_WORK:-$HOME/.cache/jobinator-wordcraft}
out=${WORDCRAFT_OUT:-$root/vendor/wordcraft}
patch=$root/patches/wordcraft-german-dictionary.patch

for tool in git cargo trunk brotli gzip; do
  command -v "$tool" >/dev/null || { echo "build-wordcraft: '$tool' is missing" >&2; exit 1; }
done

# checkout <folder> <repository> <commit>: that commit, unmodified (untracked build output stays)
checkout() {
  [ -d "$1/.git" ] || git init -q "$1"
  git -C "$1" fetch -q --depth 1 "$2" "$3"
  git -C "$1" checkout -q --force "$3"
}

mkdir -p "$work"
checkout "$work/wordcraft" https://github.com/storytold/wordcraft "$WORDCRAFT_REV"
checkout "$work/craft-libs" https://github.com/storytold/craft-libs "$CRAFT_LIBS_REV"
# One patch for both repositories: crates/proof belongs to craft-libs.
git -C "$work/wordcraft" apply --exclude='crates/proof/*' "$patch"
git -C "$work/craft-libs" apply --include='crates/proof/*' "$patch"

rm -rf "$work/dist"
# Optimise for size: upstream's level 3 makes so much code that wasm-bindgen needs over 10 GB of memory.
export CARGO_PROFILE_RELEASE_OPT_LEVEL="${CARGO_PROFILE_RELEASE_OPT_LEVEL:-z}"
(cd "$work/wordcraft/apps/wordcraft-web" && trunk build --release --dist "$work/dist")

rm -rf "$out"
mkdir -p "$out/licenses/craft-libs"
cp -R "$work/dist/." "$out/"
for f in LICENSE-MIT LICENSE-APACHE NOTICE ATTRIBUTION.md; do cp "$work/wordcraft/$f" "$out/licenses/"; done
for f in "$work"/craft-libs/LICENSE* "$work"/craft-libs/NOTICE* "$work"/craft-libs/ATTRIBUTION*; do
  [ ! -f "$f" ] || cp "$f" "$out/licenses/craft-libs/"
done
{
  echo "This build of WordCraft was changed by Jobinator (German spelling dictionary support)."
  echo "Sources: github.com/storytold/wordcraft $WORDCRAFT_REV, github.com/storytold/craft-libs $CRAFT_LIBS_REV."
  echo "Changed files (the full change is patches/wordcraft-german-dictionary.patch in Jobinator):"
  git -C "$work/wordcraft" diff --name-only | sed 's/^/  wordcraft: /'
  git -C "$work/craft-libs" diff --name-only | sed 's/^/  craft-libs: /'
} > "$out/licenses/CHANGES.txt"

# The server sends these instead of the plain files when the browser accepts them.
find "$out" -type f \( -name '*.wasm' -o -name '*.js' \) | while read -r f; do
  brotli -f -k -q 9 "$f"
  gzip -f -k -9 "$f"
done
du -sh "$out"
