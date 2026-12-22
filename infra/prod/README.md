# Production on a VPS

One server runs everything with Docker Compose:

| Service    | Does                                                                        |
| ---------- | --------------------------------------------------------------------------- |
| `caddy`    | HTTPS with automatic certificates; `/api/*` → api, everything else → web    |
| `web`      | Next.js standalone server (image from GHCR)                                 |
| `api`      | Express API (image from GHCR)                                               |
| `postgres` | Postgres 16, data in the `postgres_data` volume                             |
| `backup`   | Nightly `pg_dump`, encrypted with your passphrase, uploaded to an S3 bucket |

CI builds the images, copies this folder to the server and runs `deploy.sh`, which pulls the new images, restarts what changed, waits for the API, applies migrations and reloads Caddy, so a changed `caddy/Caddyfile` applies on every deploy. Compose mounts only the `caddy/` folder into Caddy, never the folder that holds `.env`. Caddy answers 404 to `/api/v1/migrations` and `/api/v1/invitations`, so only `deploy.sh` and `invite.sh` reach those endpoints, from inside the api container; the invite route also refuses, in the API's own code, anything that came through a proxy. Caddy also answers 404 to `POST /api/v1/user`: production has no password sign-up, and the API refuses it there as well.

A 1 GB VPS is enough for a handful of users: nothing is built on the server except the small backup image.

## One-time setup

### 1. Server

Install Docker Engine with the Compose plugin, open ports 80 and 443, then create a user for deploys:

```bash
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo mkdir -p /opt/buzzy-finance && sudo chown deploy:deploy /opt/buzzy-finance
```

Membership of the `docker` group is equivalent to root on that machine. Keep this key for deploys only.

### 2. Deploy key

On your own computer:

```bash
ssh-keygen -t ed25519 -f buzzy-deploy -N "" -C "github-actions-deploy"
```

Append `buzzy-deploy.pub` to `/home/deploy/.ssh/authorized_keys` on the server. Then record the server's host key, so CI refuses to talk to anything else:

```bash
ssh-keyscan -H your.server.ip
```

### 3. Domain

Point an `A` (and `AAAA`, if the server has IPv6) record for your domain at the server, and the same for `www.` your domain. Caddy requests both certificates on first start and redirects `www` to the bare domain.

### 4. Backup bucket (free)

Backups go to Cloudflare R2, which gives 10 GB-month of Standard storage free; a database this size uses a few MB per backup. `backup.sh` deletes backups older than `BACKUP_KEEP_DAYS` itself, so the bucket needs no lifecycle rule.

1. In the Cloudflare dashboard, open **R2** and create a bucket with the **Standard** storage class (the free tier does not cover Infrequent Access). R2 buckets are private unless you turn on public access; leave it off.
2. Under **Manage API tokens**, create a token with **Object Read & Write**, applied to that bucket only. Copy the Access Key ID and the Secret Access Key from the confirmation page: the secret is shown once.
3. Note the S3 endpoint from the R2 Overview page, `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. These go in `BACKUP_S3_ENDPOINT`, `BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY`; `BACKUP_S3_REGION` stays `auto`.

### 5. `.env` on the server

```bash
scp infra/prod/.env.example deploy@your.server.ip:/opt/buzzy-finance/.env
ssh deploy@your.server.ip
chmod 600 /opt/buzzy-finance/.env && nano /opt/buzzy-finance/.env
```

Fill in every value. `openssl rand -hex 24` makes a good database password, `openssl rand -base64 32` a good auth secret. Save `BACKUP_PASSPHRASE` in your password manager as well: without it the backups cannot be decrypted, and it must not exist only on the server you are backing up.

Production has no password sign-up: an invited person signs in with Google (see "Invite a person"). The `SMTP_*` and `EMAIL_SENDER` values are still read by the API, which sends an activation link only to an account that has a password.

### 6. GitHub

In the repository settings:

- **Secrets** (repository, or the `production` environment): `VPS_HOST`, `VPS_USER` (`deploy`), `VPS_SSH_KEY` (the contents of the private key `buzzy-deploy`), `VPS_KNOWN_HOSTS` (the `ssh-keyscan` output).
- **Variables**: `DEPLOY_ENABLED` = `true`. Optional: `DEPLOY_PATH` (default `/opt/buzzy-finance`), `VPS_PORT` (default `22`).

The next push to `main` deploys. Deploys only run on pushes to `main`, never on pull requests, so code from a fork never sees these secrets.

## Operations

Run these on the server in `/opt/buzzy-finance`.

| Task                          | Command                                                                                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status                        | `docker compose ps`                                                                                                                                |
| Logs                          | `docker compose logs -f api` (or `web`, `caddy`, `backup`)                                                                                         |
| Back up now                   | `docker compose run --rm backup backup.sh`                                                                                                         |
| List backups                  | `docker compose run --rm backup restore.sh`                                                                                                        |
| Roll back to an earlier build | `API_IMAGE=…:<sha> WEB_IMAGE=…:<sha> ./deploy.sh` (needs `docker login ghcr.io` with a token that can read packages, while the images are private) |

### Invite a person

Only an invited email can get into Buzzy. Invite it from the server:

```bash
./invite.sh person@example.com
```

It prints one line, the status and the API's answer:

- `201 {"username":"…","email":"…"}`: the invitation exists. Tell the person to sign in with Google using exactly that address; a Google account with another address is refused.
- `422 {…}`: nothing changed, because that email already has an account or an invitation (compared without regard to case), or it is not a valid email.

To check from your own computer that neither sign-up path is public, both must answer `404`:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://your.domain/api/v1/user
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://your.domain/api/v1/invitations
```

### Check that a backup restores

Do this once after setup and then every month or so. It restores the newest backup into a scratch database and leaves the live one alone:

```bash
docker compose exec postgres sh -c 'createdb -U "$POSTGRES_USER" restore_check'
docker compose run --rm backup restore.sh latest restore_check
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d restore_check -c "select count(*) from users"'
docker compose exec postgres sh -c 'dropdb -U "$POSTGRES_USER" restore_check'
```

### Restore after losing data

This replaces the live tables with the backup's.

```bash
docker compose stop api
docker compose run --rm backup restore.sh                      # pick a backup name
docker compose run --rm backup restore.sh <backup-name>        # restores into POSTGRES_DB
docker compose start api
```

On a brand-new server, do the one-time setup, deploy once, then restore.
