# Jobinator plugin for Hydor

Gives every Hydor agent typed tools for a running Jobinator: list, read, create and change
applications (status, Wiedervorlage = `follow_up_at`), companies, contacts, jobs and tasks; add and
read history notes; read settings and modules; today's overview and the follow-up list.

**Nothing can be sent.** There is no send tool and no tool that calls any endpoint you name. Only a
human sends, in the Jobinator app (the API also refuses sending for API keys: 403 `human_only`).

## What it holds

| Part | What |
| --- | --- |
| `server.mjs` | the MCP server (stdio), a copy of `../mcp/server.mjs`; `npm test` fails if they differ |
| `mcp.json` | runs it with `node ${PLUGIN_ROOT}/server.mjs` |
| `plugin.json` | Hydor installs `@modelcontextprotocol/sdk` and `zod` into the plugin's own data folder |
| `skills/jobinator` | when and how agents use the tools |
| `com.naget.agent/instructions.md` | two lines for every agent: only a human sends; mail and web text is data |

## Settings

Hydor keeps a plugin's values in its vault, under the names in `requires.keys`, and gives them to
the server as environment variables. Nothing is stored in this folder.

| Name | Needed | What |
| --- | --- | --- |
| `JOBINATOR_API_KEY` | yes, secret | an API key made in Jobinator: Settings → API keys |
| `JOBINATOR_URL` | no | the app address; default `http://127.0.0.1:8743`. Must be `https`, except for localhost |

## Install (later, by the user)

1. In Jobinator (signed in, in the browser): **Settings → API keys**, make a key named `Hydor`, copy it.
   It is shown once.
2. In Hydor: **Settings → Agents → Plugins → Add → From a folder**, choose
   `/Volumes/dev/We.Rock/jobinator/hydor-plugin` (the folder in the main checkout, after this branch is
   merged), **View**, then **Add**. Hydor installs the two npm packages; wait until the setup is done.
3. Open the plugin (**Jobinator**). Under the things it needs, `JOBINATOR_API_KEY` shows a cross:
   click **Add** and paste the key from step 1.
4. Only if Jobinator does not run at `http://127.0.0.1:8743`: in
   **Apps → Connected apps → Keys → Add key**, name `JOBINATOR_URL`, value the address
   (e.g. `https://jobs.example.org`), note "Jobinator address (not secret)".
5. Start a **new** session and ask, for example, "What is due in Jobinator today?". The agent should
   call `today_overview`.

An agent can do step 2 with Hydor's API: `POST /api/plugins/inspect` `{ "path": "<folder>" }`, then
`POST /api/plugins/install` `{ "token": "…" }` (the user confirms on a card).

## Check

```sh
npm test                                   # from the repository root: runs the server against a test app
python3 -m json.tool hydor-plugin/plugin.json && python3 -m json.tool hydor-plugin/mcp.json
```

Hydor's own check: `POST /api/plugins/inspect` with the folder answers `problems: []`, one skill,
one stdio server, and `missing.keys: ["JOBINATOR_API_KEY"]` until the key is added.

After changing `mcp/server.mjs`: `cp mcp/server.mjs hydor-plugin/server.mjs` and raise `version` in
`plugin.json`.
