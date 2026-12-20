# Running Jobinator

## On this computer (Docker Desktop)

```sh
JOBINATOR_HOST_DATA="$HOME/Library/Application Support/Jobinator" docker compose up -d --build
```

Open http://127.0.0.1:8743. The port is bound to 127.0.0.1 only. Read the one-time setup code from `setup-code` in the configured data folder.

Backup while running (written to `<data>/backups`):

```sh
docker exec jobinator npm run -s backup
```

Only run one Jobinator at a time on the same data folder.

The image contains the Sand templates, the fonts and `wordcraft-cli` (WordCraft 0.21.0 for Linux, arm64 or amd64, checked by SHA256) for the PDF folders. The browser editor (WordCraft) with German spelling is in the image only if `scripts/build-wordcraft.sh` ran before `docker build` (it puts `vendor/wordcraft-web-de.zip` there); Settings → Editing documents then installs it into `<data>/addons/wordcraft` without a download. Otherwise it downloads the official release (no German spelling) and checks it against the published checksum; the container needs internet access to github.com for that. Without either, editing works by download and upload.

## On a NAS behind Traefik (later)

`deploy/nas/compose.yaml` is the stack for Dockhand (name `02-apps-jobinator`).

1. Build the image for the NAS's platform, e.g. `docker buildx build --platform linux/amd64 -t jobinator:latest .`, and load it on the NAS (or push it to your registry).
2. DNS: an A or CNAME record for your domain pointing at the Traefik host.
3. Read from the running Traefik: the Docker network it watches, the HTTPS entrypoint and the certificate resolver. Set `TRAEFIK_NETWORK`, `TRAEFIK_ENTRYPOINT`, `TRAEFIK_CERTRESOLVER` and `JOBINATOR_DOMAIN` in the stack environment. Do not change Traefik itself.
4. Deploy the stack, read the setup code from `setup-code` in the configured data folder, sign in, then set the app address in Settings to `https://<your domain>` (this turns on secure cookies).
5. Check: the login page loads over HTTPS with a valid certificate, and `/api/v1/modules` answers 401 without signing in.

Claude Code is built into the image. Sign in once inside the container: `docker exec -it jobinator claude`.

## Browser-Dienst

Der Nebencontainer öffnet öffentliche Seiten für Bildschirmfotos und Stellenvorschläge. Bei einem Playwright-Update müssen das Browser-Image, `playwright-core` in `package.json` und die Playwright-Version im `build` des Dienstes `browser` in `compose.yaml` zur selben Version passen. Der Dienst veröffentlicht keinen eigenen Port. JavaScript der geöffneten Seite läuft im Nebencontainer und WebSockets sind gesperrt.

In der lokalen Compose-Datei hängt der Browser ausschließlich am internen Docker-Netz `browser_net` und erreicht öffentliche Seiten über den unveröffentlichten App-Proxy auf Port 8744. Der Proxy lässt nur die Zielports 80 und 443 zu, blockiert Jobportale und verbindet sich mit einer geprüften öffentlichen IP-Adresse, auch nach Weiterleitungen.

## Phone and iPad via Tailscale

The app stays on 127.0.0.1; Tailscale Serve puts HTTPS in front of it, reachable only from your own tailnet. Finish the first setup on the computer before you do this.

1. On the computer running Jobinator: `tailscale serve --bg --https=8443 http://127.0.0.1:8743` (Tailscale asks once to enable HTTPS certificates if needed). `tailscale serve status` shows the address, `https://<computer>.<tailnet>.ts.net:8443`.
2. In Jobinator, Settings → App address: enter that address and save. The session cookie is now `Secure`: sign in through this address (some browsers, Safari among them, no longer keep the login on `http://127.0.0.1`).
3. On the phone or iPad (Tailscale app on, same tailnet) open the address, sign in, then Share → "Add to Home Screen".

Undo: `tailscale serve --https=8443 off`, and clear the app address. Do **not** use `tailscale funnel`: it would put the app on the public internet.
