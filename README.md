# Jobinator

Self-hosted job search assistant: find openings, rate them, draft applications, track everything.

**AI drafts it. You send it.** Nothing is ever sent without a human click. There is no send function yet.

Status: early development. Stage 1 works: applications, pipeline, table, calendar, follow-ups, evidence list, statistics, spreadsheet import, REST API.

## Run

Needs Node 24.

```sh
npm install
npm run build   # web app
npm start       # http://127.0.0.1:8743
```

The first start writes the one-time setup code to `setup-code` in the data folder (or use `JOBINATOR_SETUP_CODE`). Setup asks for it, a password and a TOTP code from an authenticator app. Jobinator removes the file when setup is confirmed.

| Variable | Default |
|---|---|
| `JOBINATOR_DATA` | macOS: `~/Library/Application Support/Jobinator`, else `./data` |
| `PORT` | `8743` |
| `HOST` | `127.0.0.1` |
| `WORDCRAFT_CLI` | `wordcraft-cli` from WordCraft.app on macOS, else on `PATH`: turns Word files into PDF for the application folder |

Do not expose it without HTTPS in front. Once the app address setting starts with `https`, the session cookie is `Secure`.

API: `/api/v1`, with `Authorization: Bearer <key>` (keys are made in Settings). The OpenAPI document is at `/api/openapi.json` (needs login or a key). Sending is refused for API keys.

`npm run seed` adds fictional demo data to an empty database.

## MCP server

`npm run mcp` starts a stdio MCP server for agents (`mcp/server.mjs`). It talks to a running Jobinator over the API: set `JOBINATOR_URL` (default `http://127.0.0.1:8743`) and `JOBINATOR_API_KEY`. It has no send tool. For Hydor there is a plugin in [hydor-plugin/](hydor-plugin/README.md).

## AI

Settings → AI. Providers: your own signed-in Claude Code (`claude -p`, no tools), or any OpenAI-compatible endpoint such as a LiteLLM proxy (URL ending in `/v1`, key, model). Personal data only goes to a provider you allowed. The key is stored in `ai-litellm-key` in the data folder, not in the database.

Stimme & Profil: the signature is stored encrypted with `secret.key` from the data folder. Photo and signature are for the browser only: API keys (agents, MCP) get 403. `npm run backup` copies only the database: back up the whole data folder (files, `secret.key`, `ai-litellm-key`).

## Test

```sh
npm test
```

For web development run `npm start` and `npm --prefix web run dev`.

## Import

```sh
npm run import -- applications.xlsx
```

or upload the file under Settings → Import. Columns are found by their header names (company is required; e.g. job, date, address, email, contact, phone, source, status, notes); other columns go into the notes. Importing the same file again adds nothing twice; a row edited in the sheet is added as a new application.

## License

AGPL-3.0, see [LICENSE](LICENSE).
## Run with Docker

See [docs/deploy.md](docs/deploy.md).
