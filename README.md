# Jobinator

Self-hosted job search assistant for one person: find openings, rate them, draft applications, keep track of everything.

**AI drafts it. You send it.**

Status: early development.

## Fixed lines

- **Only a human sends and accepts.** No AI, API key, webhook or plugin can send an application or take over a suggestion.
- **The AI has no tools.** What it produces (a draft, a score, a preparation) is a suggestion. Text from job ads, mails and web pages is passed to it as data.
- **Credentials are encrypted.** Mail passwords, the Shlink key, webhook secrets and the CalDAV/CardDAV password are encrypted with a key file in the data folder; your login password is hashed. The TOTP secret and the LiteLLM key are protected by file permissions only, so keep the data folder private.
- **The mailbox is the application address only.** The app is not meant to read your private inbox.
- **Job portals are read only if you switch that on, per portal** (not built yet; off by default). Until then portal jobs arrive through their alert mails.

## Screenshots

All data shown is fictional.

| Today | Pipeline |
|---|---|
| ![Today](docs/screenshots/today.png) | ![Pipeline](docs/screenshots/pipeline.png) |
| **Application path** | **Job radar** |
| ![Application](docs/screenshots/application.png) | ![Radar](docs/screenshots/radar.png) |
| **Calendar** | **Sending with checklist** |
| ![Calendar](docs/screenshots/interviews.png) | ![Sending](docs/screenshots/studio.png) |

<img src="docs/screenshots/phone-today.png" width="260" alt="Today on a phone"> <img src="docs/demo/demo-mappe-1.png" width="260" alt="First page of an application folder">

## How an application flows

1. **Job**: a posting, a find on the radar or an initiative target becomes an application.
2. **Documents**: cover letter and CV are drafted per application and checked by you.
3. **Folder**: the application folder is frozen as a PDF once every field is filled.
4. **Send**: you send it from the app with a click, or mark it as sent by hand.
5. **Reply**: a reply mail is filed with its application.
6. **Interview**: an appointment moves the application on.
7. **Result**: offer, acceptance or rejection.

The **next step** card at the top of each application says what to do now. **Today** is a worklist of what is due.

The status moves forward by itself: a finished folder becomes *ready*, a sent application becomes *sent* with a follow-up in 7 days, a reply mail becomes *reply*, and an appointment becomes *interview*. Automatic receipts (out-of-office, auto-replies) do not count as a reply.

## Modules

Each one can be switched on or off in Settings.

| Module | What it does |
|---|---|
| `verwaltung` | Applications with today view, pipeline, table, month/week calendar, follow-ups, evidence list, statistics and spreadsheet import. |
| `stimme` | Your profile, evidence, writing style, photo and signature. |
| `studio` | Word templates, cover letters and CVs per application, attachments and the PDF application folder. |
| `postfach` | Mail for the application address: send by click, assign replies, or import `.eml` files. |
| `radar` | Search profiles and one inbox of found jobs, merged and scored with reasons. |
| `quellen` | Job suggestions from career sites, the German Federal Employment Agency and alert mails. |
| `browser` | Opens a public page in an isolated browser and suggests it as a job. |
| `scout` | Suggests companies in a region for unsolicited applications. |
| `initiativ` | Target companies, from research to the application. |
| `links` | Your own short links per application (Shlink) and their clicks. |
| `gespraeche` | Interviews with preparation, notes and calendar files. |
| `dav` | One-way sync of appointments, tasks and follow-ups to a CalDAV calendar, and of contacts to a CardDAV address book (e.g. Synology). |
| `automation` | Signed webhooks, for example to n8n. |
| `abgleich` | Sync between this server and a paired desktop app; conflicts are kept and can be restored. |

## Run locally

Needs Node 24.

```sh
npm install
npm run build   # web app
npm start       # http://127.0.0.1:8743
```

| Variable | Default |
|---|---|
| `JOBINATOR_DATA` | macOS: `~/Library/Application Support/Jobinator`, else `./data` |
| `PORT` | `8743` |
| `HOST` | `127.0.0.1` |
| `WORDCRAFT_CLI` | `wordcraft-cli` from WordCraft.app on macOS, else on `PATH` (the Docker image and the Mac app bring their own): turns Word files into PDF for the application folder |

## Mac app

An unsigned desktop app with its own window and data can be built from the repository: [docs/desktop.md](docs/desktop.md).

## Run with Docker

```sh
JOBINATOR_HOST_DATA="$HOME/jobinator-data" docker compose up -d --build
```

`compose.yaml` starts the app on 127.0.0.1:8743 and a browser side container that sits on an internal network and reaches public pages only through the app's filtering proxy. That isolation needs Docker Engine 28 or newer. Backups, NAS and phone access: [docs/deploy.md](docs/deploy.md).

## First setup

The first start writes a one-time setup code to `setup-code` in the data folder (or set `JOBINATOR_SETUP_CODE`). Open the app, enter the code, choose a password and confirm with a TOTP code from an authenticator app. The file is removed afterwards.

## Demo

Fill a **new, empty** data folder with fictional data, then start the app on it and set it up as above:

```sh
export JOBINATOR_DATA="$(mktemp -d)" PORT=8750
npm run seed
npm start       # http://127.0.0.1:8750
```

Without `JOBINATOR_DATA` the seed writes into your real data folder. It refuses a database that already has your own data (applications, companies, profile, evidence or a mail account).

## Mail

- **Application address:** a mailbox used only for applications, connected by IMAP and SMTP. You send from the app with a click; replies are filed with their application.
- **No mail access:** send from your own mail program, mark the application as sent, and import replies as `.eml` files.

## Connections

All optional, set up in Settings.

- **AI:** your own signed-in Claude Code (`claude -p`, no tools), or any OpenAI-compatible endpoint such as a LiteLLM proxy. Personal data only goes to a provider you allowed.
- **Web search:** your own SearXNG instance; DuckDuckGo can be switched on as a fallback.
- **Short links:** your own Shlink.
- **Calendar and contacts:** your own CalDAV/CardDAV server (Settings → Calendar & contacts). Jobinator writes every 5 minutes and never reads changes back. The server certificate must be valid.
  - Synology: CalDAV address `https://<nas>:<port>/caldav/<user>/`, address book in Synology Contacts.
- **n8n:** signed webhooks, see [docs/n8n/README.md](docs/n8n/README.md) (German).

## API and agents

The REST API is at `/api/v1` with `Authorization: Bearer <key>` (keys are made in Settings). The OpenAPI document is at `/api/openapi.json` (needs a login or a key).

`npm run mcp` starts an MCP server (stdio, [mcp/](mcp/server.mjs)) that talks to a running Jobinator: set `JOBINATOR_URL` (default `http://127.0.0.1:8743`) and `JOBINATOR_API_KEY`. It has no send tool. A plugin for Hydor is in [hydor-plugin/](hydor-plugin/README.md).

## Security

- The app listens on 127.0.0.1 only. Never expose it without HTTPS in front; set the app address to the `https` address so the session cookie is `Secure`.
- API keys cannot send, and cannot read your photo or signature.
- Back up the whole data folder (database, files, `secret.key`, `ai-litellm-key`). `npm run backup` copies all of it, keys included, so keep backups as private as the data folder.

## Development

```sh
npm test
npm run build
npm --prefix web run dev   # with `npm start` running
```

Spreadsheet import from the command line: `npm run import -- applications.xlsx` (or a `.csv`; columns are found by their header names; importing the same file again adds nothing twice).

## License

AGPL-3.0, see [LICENSE](LICENSE).
