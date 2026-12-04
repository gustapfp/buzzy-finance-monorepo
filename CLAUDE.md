# Buzzy Finance

Monorepo for the Buzzy Finance web app and its API. Read this first, then the `CLAUDE.md` of the app you are changing.

## Layout

| Path            | What it is                                                                       |
| --------------- | -------------------------------------------------------------------------------- |
| `apps/api`      | Express 5 + TypeScript REST API, Postgres, Better Auth. See `apps/api/CLAUDE.md` |
| `apps/web`      | Next.js 16 (App Router) + Tailwind 4. See `apps/web/CLAUDE.md`                   |
| `e2e`           | Playwright tests that drive a real browser through web → api → Postgres          |
| `infra/prod`    | Production stack for the VPS: compose, Caddy, backups, `deploy.sh`               |
| `docs`          | Roadmap and design documents                                                     |
| `.claude/rules` | File-scoped conventions; they load when a matching file is in context            |

## Commands (from the repo root)

| Task                         | Command                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| Install                      | `pnpm install`                                                                                         |
| Run API + web in dev         | `pnpm dev` (API on :8080, web on :3000)                                                                |
| Build everything             | `pnpm build`                                                                                           |
| API + web test suites        | `pnpm test`                                                                                            |
| Browser E2E                  | `pnpm test:e2e`                                                                                        |
| Lint and format check        | `pnpm lint`                                                                                            |
| Run one app's script         | `pnpm --filter @buzzy-finance/api <script>`                                                            |
| Postgres port already in use | `POSTGRES_PORT=5433 DATABASE_URL=postgres://buzzy:buzzyfinance@localhost:5433/localhost_db pnpm <cmd>` |

pnpm only (`packageManager` pins the version). Never use npm, yarn or bun, and never hand-edit `pnpm-lock.yaml`.
Node is the version in `.nvmrc` (22); CI and the Docker images use the same.

## How the pieces talk

- The browser only ever talks to one origin. In production Caddy sends `/api/*` to the API and everything else to the web app. In dev and E2E, Next rewrites `/api/*` to `SERVICE_URL`. This is what lets the `SameSite=Strict` session cookie work, so do not add Next route handlers under `app/api`.
- `pnpm test` (API) and `pnpm test:e2e` both use the dev Postgres from `apps/api/app/infra/docker/docker-compose.yml`. The API suite drops the `public` schema, so running tests clears the dev database.

## Deploy

Every push to `main` runs CI; once `DEPLOY_ENABLED` is set, a green run builds both images, pushes them to GHCR and runs `infra/prod/deploy.sh` on the VPS. Setup and operations: `infra/prod/README.md`. Production secrets live only in `.env` on the VPS.

## Rules that apply everywhere

- `.env.development` files are committed on purpose and hold local-only values. Never put a real secret in any committed file; ask before adding a new env var and list it in the app's `CLAUDE.md` and `infra/prod/.env.example`.
- The code is public but not open source: `LICENSE` reserves all rights and every `package.json` says `UNLICENSED`. Do not add an open-source license or change that without the owner asking.
- Conventional Commits, enforced by commitlint. `pre-commit` runs the test suites and linters; do not use `--no-verify`.
- Work on a branch; commit or push only when asked.
- Agent tooling is Claude only: rules in `.claude/rules/`, skills in `.claude/skills/`. Do not add `.cursor/` or `AGENTS.md`.
