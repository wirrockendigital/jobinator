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

## On a NAS behind Traefik (later)

`deploy/nas/compose.yaml` is the stack for Dockhand (name `02-apps-jobinator`).

1. Build and load the image on the NAS (or push it to your registry): `docker build -t jobinator:latest .`
2. DNS: an A or CNAME record for your domain pointing at the Traefik host.
3. Read from the running Traefik: the Docker network it watches, the HTTPS entrypoint and the certificate resolver. Set `TRAEFIK_NETWORK`, `TRAEFIK_ENTRYPOINT`, `TRAEFIK_CERTRESOLVER` and `JOBINATOR_DOMAIN` in the stack environment. Do not change Traefik itself.
4. Deploy the stack, read the setup code from `setup-code` in the configured data folder, sign in, then set the app address in Settings to `https://<your domain>` (this turns on secure cookies).
5. Check: the login page loads over HTTPS with a valid certificate, and `/api/v1/modules` answers 401 without signing in.

Claude Code is built into the image. Sign in once inside the container: `docker exec -it jobinator claude`.
