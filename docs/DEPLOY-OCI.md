# Deploying USMS to an OCI server (with your existing nginx + subdomain)

## Staging vs production in one minute

| | Staging | Production |
|---|---|---|
| What | A practice copy of the app | The real app the school uses |
| Data | Fake / test data | Real students, real fees |
| When it updates | Automatically, every merge to `main` | Only when you create a release tag (`v0.1.0`) and approve it |
| Who uses it | You and testers | Staff and parents |

You try every change on staging first. If it looks right, you promote the **exact same build** to production. A bug in staging hurts nobody.

**Right now you only need staging.** There is no real school data yet. Point your subdomain at staging, and add production later (step 8), when the school starts using it. Both can live on the same OCI server.

---

## 1. Check the server (SSH in as your usual user)

```bash
uname -m        # aarch64 = ARM (Ampere), x86_64 = Intel/AMD — both are supported
free -h         # need ≥ 2 GB RAM free for Postgres + API (the 1 GB "micro" shape is too small)
df -h /         # need ≥ 10 GB free
```

## 2. Install Docker and create a deploy user

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo useradd -m -s /bin/bash deploy
sudo usermod -aG docker deploy
sudo install -d -o deploy -g deploy -m 700 /opt/usms
```

## 3. Make an SSH key just for GitHub deployments (on your laptop)

```bash
ssh-keygen -t ed25519 -f ~/.ssh/usms_deploy -C usms-deploy -N ""
cat ~/.ssh/usms_deploy.pub          # copy this line
```

Then, on the server, paste that line in for the deploy user:

```bash
sudo -u deploy mkdir -p /home/deploy/.ssh
sudo -u deploy nano /home/deploy/.ssh/authorized_keys     # paste, save
sudo chmod 600 /home/deploy/.ssh/authorized_keys
```

Check it from your laptop: `ssh -i ~/.ssh/usms_deploy deploy@<SERVER_IP> docker ps` should print an empty table.

## 4. Create the server's secret settings file

```bash
sudo -u deploy nano /opt/usms/.env
```

Paste the following (it's the same as `deploy/.env.production.example`) and fill in the blanks:

```ini
COMPOSE_PROJECT_NAME=usms-staging
WEB_PORT=8080
COMPOSE_PROFILES=

DOMAIN=usms.yourdomain.com
PUBLIC_ORIGIN=https://usms.yourdomain.com

POSTGRES_DB=eakpusta_usms
POSTGRES_USER=usms
POSTGRES_PASSWORD=<run: openssl rand -base64 32>
JWT_SECRET=<run: openssl rand -base64 48>

LOG_LEVEL=info
ENABLE_API_DOCS=false
SCHOOL_NAME=EakPusta Gurukul

SEED_ADMIN_EMAIL=you@yourdomain.com
SEED_ADMIN_PASSWORD=<a long password, ≥ 10 chars>
```

Then lock it down: `sudo chmod 600 /opt/usms/.env`. This file never goes to GitHub.

- `PUBLIC_ORIGIN` must exactly match the address in the browser: `https://`, no trailing slash. Sign-in fails with "origin not allowed" otherwise.
- If port 8080 is already used by another app on the server, pick another, such as 8090. Use the same number in step 5.

## 5. Point your nginx subdomain at USMS

You already have nginx and the subdomain's DNS. Add a site using the repo's template, `deploy/nginx-site.conf.example`:

```bash
sudo nano /etc/nginx/sites-available/usms     # paste the template, replace usms.example.school + 8080
sudo ln -s /etc/nginx/sites-available/usms /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d usms.yourdomain.com   # HTTPS (skip if your subdomain already has a certificate)
```

If the subdomain already has a `server { }` block for another app, replace its `location` blocks with the two from the template instead of adding a second site.

> **OCI firewall gotcha:** port 80/443 must be open in **both** places: the VCN *Security List* (OCI console), **and** the server's own iptables. Ubuntu images on OCI block them by default. Since your nginx already serves the subdomain this is probably done. If not:
> `sudo iptables -I INPUT 6 -p tcp -m multiport --dports 80,443 -j ACCEPT && sudo netfilter-persistent save`

## 6. Tell GitHub how to reach the server

Repo → **Settings → Environments → New environment** → name it `staging`. Inside it, add:

**Environment secrets**

| Name | Value |
|---|---|
| `DEPLOY_HOST` | your server's public IP |
| `DEPLOY_USER` | `deploy` |
| `DEPLOY_SSH_KEY` | whole contents of `~/.ssh/usms_deploy` (the private key, *not* `.pub`) |
| `DEPLOY_KNOWN_HOSTS` | output of `ssh-keyscan -H <SERVER_IP>` run on your laptop |
| `GHCR_PULL_TOKEN` | GitHub → Settings → Developer settings → Personal access tokens (classic) → scope **`read:packages`** only |

**Environment variables**

| Name | Value |
|---|---|
| `PUBLIC_URL` | `https://usms.yourdomain.com` |
| `DEPLOY_APP_DIR` | `/opt/usms` |

The token must come from an account that can see the `Eakpustak` org's packages.

## 7. Deploy

1. Open the PR for `feat/platform-phase-0` and wait for CI to go green. CI builds the Docker images for the first time.
2. Merge it into `main`.
3. Watch **Actions → Build and Deploy USMS**. Expect 15–30 min on the first run: ARM images are built under emulation, and later runs are cached.
4. Create the first admin, once:

   ```bash
   ssh deploy@<SERVER_IP>
   cd /opt/usms
   docker compose -f docker-compose.prod.yml --env-file .env exec api ./node_modules/.bin/tsx prisma/seed/index.ts
   ```

   Then delete the two `SEED_ADMIN_*` lines from `.env`.
5. Open `https://usms.yourdomain.com` and sign in.

From now on, every merge to `main` updates staging by itself.

**Something broke?**
- `docker compose -f docker-compose.prod.yml --env-file .env logs api --tail 100` shows what went wrong.
- `./rollback.sh` puts the previous version back.
- A deploy whose health check fails rolls itself back automatically.

## 8. Later: adding production (when the school goes live)

You can use the same server. Give production its own folder, port, subdomain and database:

1. `sudo install -d -o deploy -g deploy -m 700 /opt/usms-prod`, then create `/opt/usms-prod/.env` as in step 4. Change these:
   - `COMPOSE_PROJECT_NAME=usms-production`
   - `WEB_PORT=8081`
   - the new subdomain in `DOMAIN` and `PUBLIC_ORIGIN`
   - **new** passwords and secret
2. Add an nginx site for the new subdomain pointing at `127.0.0.1:8081`, then run `certbot`.
3. In GitHub, create environment `production`:
   - Use the same secrets.
   - Set `DEPLOY_APP_DIR=/opt/usms-prod` and set its `PUBLIC_URL`.
   - Tick **Required reviewers** and add yourself.
4. To release whatever is currently on staging:

   ```bash
   git checkout main && git pull
   git tag v0.1.0 && git push origin v0.1.0
   ```

   GitHub waits for your approval, then deploys. Production deploys are blocked Mon–Sat 07:00–15:00 IST (school hours). To ship an urgent fix anyway, use **Actions → Run workflow → hotfix**.

When real data arrives, also set up off-server backups (DEVOPS.md §6). The automatic pre-deploy backups stay on the same machine.
