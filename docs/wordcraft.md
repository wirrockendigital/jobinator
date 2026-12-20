# Embedding WordCraft (web build)

Verified with [storytold/wordcraft](https://github.com/storytold/wordcraft) release `v0.21.0` (alpha), host contract
version `1`. Re-check this page when the pinned release (`RELEASE` in `server/wordcraft.js`) changes.

## Install at run time (not shipped)

Jobinator does not ship or build the editor. Settings → Editing documents ("WordCraft laden") downloads the official
`wordcraft-web-<version>.zip` (44 MB) from the GitHub release, checks it against `SHA256SUMS.txt` of the same release
and unpacks it into `<data>/addons/wordcraft/` (with a `version` file). A file that does not match is deleted and
nothing is installed. `.wasm` and `.js` get `.br` and `.gz` copies (2 and 4 seconds). The server serves
`/wordcraft/` from that folder and recomputes the CSP hashes of `index.html` after each install, so no restart is
needed. "Check for updates" asks the GitHub API for the latest release; "Update" installs that one the same way.

- The zip holds one folder `wordcraft-web-<version>/` with `index.html`, `wordcraft-web-<hash>.js`,
  `wordcraft-web-<hash>_bg.wasm` (127 MB raw, 32 MB brotli), `snippets/`, an `.ico`, licences and `HOSTING.md`.
- The PDF converter is separate: `wordcraft-cli` from the same release, in the Docker image (Linux build) and in the
  Mac app (`desktop/dist.js`, macOS build thinned to arm64).

## Ways to edit (one is the default)

`<data>/editor.json` keeps this installation's default way (`wordcraft`, `app` or `download`) and the Mac app. It is
not in the database, so the sync does not carry it to another device. Every "Edit" button (`web/src/OpenDoc.vue`)
opens the default way at once, with small icon buttons for the other ways that work here; only when no way works
yet does a dialog ask. "In an app on this Mac" only exists in the Mac app (see `docs/desktop.md`).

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
  `execute('text.insert', { text })`, `execute('font.missing', {})`, `execute('review.issues', {})`, `docInspect()`, `commands()`.
- Autosave: two seconds after `dirty: true`, Jobinator calls `execute('file.save', {})`; WordCraft answers with
  `wordcraft:save` like a click on Save. For an application document the first save makes a new version
  (`source=editor`) and the next saves replace that version while it is the newest, so autosave does not pile up versions.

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

## German spelling (not available)

The official web build proofs English (and Polish) only and has no way to load a dictionary, so the editor in
Jobinator has no German spell check for now. `patches/wordcraft-german-dictionary.patch` is a tested change for
upstream (2 crates, about 60 lines), no longer built by Jobinator:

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

- WordCraft and craft-libs: MIT or Apache-2.0. The downloaded editor keeps the release's `LICENSE-MIT`/`LICENSE-APACHE`,
  `NOTICE`, `ATTRIBUTION.md`; the Mac app ships them beside `wordcraft-cli`.
- The ArtCraft name and logos are trademarks and not covered by those licences (`docs/brand/`).
- Rust dependencies compiled into the wasm have their own licences; not audited yet.
- Added fonts are OFL: ship their licence files. Do not rename them to trademarked names.
