# Mac app

Jobinator in its own window, with its own data, without Docker and without a password. Apple silicon only.

## Build

Needs Node 24 on the Mac.

```sh
npm install
npm --prefix desktop install
npm --prefix desktop run dist   # desktop/dist/Jobinator-darwin-arm64/Jobinator.app and a .zip
```

The document editor is included only if `vendor/wordcraft` was built before (`scripts/build-wordcraft.sh`). PDF files need WordCraft.app (or `WORDCRAFT_CLI`), AI drafts need a signed-in Claude Code or a LiteLLM server. `npm --prefix desktop start` runs the app from the repository after `npm run build`.

## Open it

The app has no developer signature. A copy you built yourself opens directly. A downloaded one is blocked the first time: right-click → Open; on macOS 15 and later open it once, then System Settings → Privacy & Security → Open Anyway.

## Data

`~/Library/Application Support/Jobinator Desktop` (database, files, `secret.key`, log-in cookie of the window). `JOBINATOR_DATA` overrides it. It is separate from the Docker app, which uses its own folder.

The window signs itself in with a random token made at each start. The server listens on 127.0.0.1 only, on port 8744 (so the bookmark button keeps working), or on a free port if that one is taken. Anyone who can use your Mac account can use the app.

To use the same data as the Docker app, pair the two under Settings → Sync (Einstellungen → Abgleich).
