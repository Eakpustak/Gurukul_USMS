# Deploy to OCI

Every push to `main` runs CI, builds the images, and deploys them to your OCI server (`.github/workflows/deploy.yml`). Your server's nginx forwards your subdomain to the app.

## 1. Server (once)

SSH into the server and run:

```bash
curl -fsSL https://get.docker.com | sudo sh        # skip if Docker is already installed
sudo usermod -aG docker $USER                      # then log out and back in
sudo install -d -o $USER -m 700 /opt/usms
cp /path/to/repo/deploy/.env.production.example /opt/usms/.env   # or paste it with nano
nano /opt/usms/.env                                # fill in every value
chmod 600 /opt/usms/.env
```

The server needs at least 2 GB of free RAM (`free -h`).

## 2. nginx (once)

Add this to the `server { }` block of your subdomain, then run `sudo nginx -t && sudo systemctl reload nginx`. The full file is in `deploy/nginx-site.conf.example`.

```nginx
location /api/v1/stream {            # live updates
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Connection '';
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_buffering off;
    proxy_read_timeout 1h;
}
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

## 3. GitHub (once)

Repo → **Settings → Secrets and variables → Actions**:

| Secret            | Value                                                |
| ----------------- | ---------------------------------------------------- |
| `OCI_HOST`        | server IP                                            |
| `OCI_USER`        | the SSH user (e.g. `ubuntu`)                         |
| `OCI_SSH_KEY`     | private key that can SSH into the server             |
| `GHCR_PULL_TOKEN` | Personal access token (classic) with `read:packages` |

Optional variable: `OCI_APP_DIR` (default `/opt/usms`).

## 4. Deploy

Merge to `main`, then watch the **Actions** tab. The first run is slow (ARM images).

Create the first admin, once:

```bash
cd /opt/usms
docker compose -f docker-compose.prod.yml --env-file .env exec api ./node_modules/.bin/tsx prisma/seed/index.ts
```

Then delete the `SEED_ADMIN_*` lines from `.env`.

Add a platform console operator (EakPustak staff who add and suspend schools at `/platform`, ADR-025). Running it again for the same email gives a new temporary password and unlocks the account:

```bash
docker compose -f docker-compose.prod.yml --env-file .env exec api ./node_modules/.bin/tsx apps/api/src/scripts/platform-operator.ts you@eakpustak.in "Your Name"
```

The authenticator secret and the SMTP password / SMS token saved under **Services** are sealed with `SECRETS_KEY`, so set it before using either. Email, SMS and Google settings saved in the console replace the `.env` ones (`SMTP_*`, `SMS_*`, `GOOGLE_CLIENT_ID`), which stay as the fallback.

## If something breaks

| What you need                   | Command, run in `/opt/usms`                                                     |
| ------------------------------- | ------------------------------------------------------------------------------- |
| See what went wrong             | `docker compose -f docker-compose.prod.yml --env-file .env logs api --tail 100` |
| Go back to the previous version | `./rollback.sh`                                                                 |

`deploy.sh` backs up the database before each deploy, into `backups/`. If the new version doesn't come up healthy, it puts the old one back by itself.
