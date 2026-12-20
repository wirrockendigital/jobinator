# Mac app

Jobinator in its own window, with its own data, without Docker and without a password. Apple silicon only.

## Build

Needs Node 24 on the Mac.

```sh
npm install
npm --prefix desktop install
npm --prefix desktop run dist   # desktop/dist/Jobinator-darwin-arm64/Jobinator.app and a .zip
```

The build downloads `wordcraft-cli` (WordCraft 0.21.0, macOS) from the official release, checks it against the release's `SHA256SUMS.txt`, keeps only the arm64 part (`lipo -thin`) and puts it into the app as the PDF converter (`WORDCRAFT_CLI`). It also runs `scripts/build-wordcraft.sh` (cached after the first build, see `docs/wordcraft.md`) and puts `vendor/wordcraft-web-de.zip` with its `.sha256` into the app (`WORDCRAFT_WEB_ZIP`): Settings → Editing documents installs the editor from it, with German spelling and without a download. Without it (a warning during the build) the app downloads the official editor, without German spelling. AI drafts need a signed-in Claude Code or a LiteLLM server. `npm --prefix desktop start` runs the app from the repository after `npm run build`.

## Open it

The app has no developer signature. A copy you built yourself opens directly. A downloaded one is blocked the first time: right-click → Open; on macOS 15 and later open it once, then System Settings → Privacy & Security → Open Anyway.

## Data

`~/Library/Application Support/Jobinator Desktop` (database, files, `secret.key`, log-in cookie of the window). `JOBINATOR_DATA` overrides it. It is separate from the Docker app, which uses its own folder.

The window signs itself in with a random token made at each start. The server listens on 127.0.0.1 only, on port 8744 (so the bookmark button keeps working), or on a free port if that one is taken. Anyone who can use your Mac account can use the app.

To use the same data as the Docker app, pair the two under Settings → Sync (Einstellungen → Abgleich).

## Editing in Word or WordCraft.app

Only in the Mac app: Settings → Editing documents → "With an app on this Mac" (Microsoft Word or WordCraft.app, found in `/Applications`). "Edit" writes the file to `<data>/open/<file id>/`, opens it with `open -a`, and takes over every save there: a template is replaced, an application document gets one new version for the session. "Done" takes over a last save and removes the work copy. The default way and the chosen app are kept in `<data>/editor.json`, not in the database, so the sync does not carry them to another device.
