# Embedding WordCraft (web build)

Verified with [storytold/wordcraft](https://github.com/storytold/wordcraft) commit `5adda4b` (app version 0.21.0, alpha),
host contract version `1`. Re-check this page when the pinned commit changes.

## Build

- Rust 1.95 with the `wasm32-unknown-unknown` target, and [Trunk](https://trunkrs.dev) (0.22.2 used; it fetches
  wasm-bindgen and wasm-opt itself).
- `cd apps/wordcraft-web && trunk build --release`, output in `dist/web/`. About 6 minutes on a 10-core Mac.
- Artifacts: `index.html`, `wordcraft-web-<hash>.js`, `wordcraft-web-<hash>_bg.wasm`, `snippets/`, an `.ico`.
  Copy the whole folder.
- Size: 113 MB on disk; the wasm is 118 MB raw, 40 MB gzip, 23 MB brotli. Serve it pre-compressed and cache it
  (file names are hashed).

## Serving

- Same origin as the host page (scheme, host and port). With another origin there is no bridge, and WordCraft
  behaves as a normal standalone app.
- `.wasm` as `application/wasm`. `index.html` has an inline module script, so a CSP must allow it (hash or nonce)
  and `'wasm-unsafe-eval'`. Framing must be allowed for the same origin.
- Needs WebGPU or WebGL2 in the browser (`?webgl` forces WebGL2).

## Embedding

```html
<iframe src="/wordcraft/index.html?host=parent&author=Display%20Name"></iframe>
```

All messages are plain objects over `postMessage`. Check `event.source` and `event.origin`.

| `type` | Direction | Fields | Meaning |
|---|---|---|---|
| `wordcraft:ready` | app → host | `version`, `appVersion`, `file: false` | Listening; send the document now |
| `wordcraft:open` | host → app | `name`, `bytes` (ArrayBuffer) | Open a document (limit 512 MiB) |
| `wordcraft:dirty` | app → host | `dirty` | Unsaved changes appeared or went away |
| `wordcraft:save` | app → host | `name`, `bytes`, `saveAs` | Store this file. Also used for PDF/PNG export |
| `wordcraft:failed` | app → host | `error` | The app could not start |

There is no "saved" reply in this contract version, and no "status" message beyond `ready`, `dirty`, `failed`.

- **One document per iframe.** A second `open` replaces the current document; unsaved edits in the first one were
  gone in the test, without a prompt. Save before switching, or load a new iframe.
- The app turns its own leave-page guard off in host mode: the host must guard using `dirty`.
- `save` with a `.pdf` name is an export, not the document. Decide by `name`, not only by `saveAs`.
- The host can drive the editor through `iframe.contentWindow.wordcraft` (same origin):
  `execute('file.save', {})`, `execute('file.exportPdf', {})`, `execute('view.pageWidth', {})`,
  `execute('font.missing', {})`, `execute('review.issues', {})`, `docInspect()`, `commands()`.

## Fonts

The web build cannot use system fonts (except through the browser's Local Font Access prompt). It ships Inter,
Source Sans 3, Source Serif 4 and JetBrains Mono; a missing Georgia, Helvetica Light or Lato falls back to these.

No code change is needed to add fonts: before setting the iframe `src`, the host writes TTF files into IndexedDB
database `wordcraft` (version 1), object store `fonts`, key = file name, value = `Uint8Array`. This is an internal
format, not a public API.

Fonts are matched by family name. Tested free replacements (all OFL):

| Template font | Replacement | Note |
|---|---|---|
| Lato | Lato | Same font; renders like the reference |
| Georgia | [Gelasio](https://github.com/SorkinType/Gelasio) | Same character widths; taller default line height |
| Helvetica Light | Roboto Light (static instance, weight 300) | 97 % of the width, similar line height |

Gelasio and Roboto Light are not substituted automatically for Georgia and Helvetica Light: the templates have to
name them (tested with a modified copy). For user documents that name Georgia, WordCraft's substitution list
(`crates/fonts/src/word.rs`) would need an entry.

## German spelling (needs a patch)

Upstream, the web build proofs English only and has no way to load a dictionary. A tested local patch
(2 crates, about 60 lines):

- `craft-proof` (from [storytold/craft-libs](https://github.com/storytold/craft-libs), rev `823197f`):
  `install_dictionary_text(tag, aff, dic)`, 22 added lines in `lib.rs` and `pack_lang.rs`.
- `wordcraft-web`: URL parameter `?dict=de-DE` fetches `dict/de-DE.aff` and `dict/de-DE.dic` next to the app,
  36 lines in `web.rs`, plus the dependency and `web-sys` feature in `Cargo.toml`.
- The workspace `Cargo.toml` needs `[patch."https://github.com/storytold/craft-libs"]` pointing to the patched
  crate, so Jobinator would carry a fork until upstream takes the change.

The files must be UTF-8. [LibreOffice `de_DE_frami`](https://github.com/LibreOffice/dictionaries/tree/master/de)
is ISO 8859-1: convert with `iconv` and change its `SET` line. About 4.4 MB.

Words are checked according to the document's language tag. Autocorrect was not tested.

## iPad (simulation only)

Playwright WebKit with the iPad profile: tap places the caret, typing works, double tap selects, a pointer drag
selects, the title bar save icon saves. Default zoom is 160 %, wider than the screen: run `view.pageWidth` after
opening. Not tested: on-screen keyboard, finger scrolling and finger drag selection, a real device.

## Licences

- WordCraft and craft-libs: MIT or Apache-2.0. Ship `LICENSE-MIT`/`LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md`
  with the build, and state that files were changed if patched (Apache-2.0).
- The ArtCraft name and logos are trademarks and not covered by those licences (`docs/brand/`).
- Rust dependencies compiled into the wasm have their own licences; not audited yet.
- The German dictionary is GPL-2.0/3.0: download at install time, do not commit or bundle it in the image.
- Added fonts are OFL: ship their licence files. Do not rename them to trademarked names.
