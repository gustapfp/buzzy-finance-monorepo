# Buzzy Finance

Personal finance web app: a Next.js front end and an Express + Postgres API, in one repository so they are built, tested end to end and deployed together.

> **Source-available, not open source.** The code is public so it can be read. All rights are reserved (see [LICENSE](LICENSE)): it may not be used, copied, modified or redistributed without permission.

## Stack

- **Web** — Next.js 16, React 19, Tailwind 4 ([apps/web](apps/web))
- **API** — Express 5, TypeScript, Postgres 16, Better Auth, node-pg-migrate ([apps/api](apps/api))
- **Tests** — Jest end-to-end tests for the API against real Postgres and MailCatcher; Playwright for browser → web → API flows ([e2e](e2e))
- **Hosting** — one VPS running Docker Compose: Caddy (HTTPS), web, API, Postgres and encrypted off-site backups ([infra/prod](infra/prod))

## Run it locally

Requirements: Node 22 through [nvm](https://github.com/nvm-sh/nvm) (`.nvmrc`), pnpm 10 (`corepack enable`), Docker.

```bash
nvm install # reads .nvmrc; later terminals only need `nvm use`
pnpm install
pnpm dev
```

The web app is on http://localhost:3000 and the API on http://localhost:8080. `pnpm dev` starts Postgres and MailCatcher (http://localhost:1080) in Docker and applies migrations.

| Task                   | Command         |
| ---------------------- | --------------- |
| API + web test suites  | `pnpm test`     |
| Browser E2E            | `pnpm test:e2e` |
| Build                  | `pnpm build`    |
| Lint and format checks | `pnpm lint`     |

The test commands start their own services in Docker and remove them at the end; the development database is never touched.

## Deploy

Pull requests and pushes to `main` run CI: build, tests and lint. Draft pull requests are skipped until they are marked ready for review. The browser E2E suite is not in CI; it runs locally with `pnpm test:e2e` before a PR is opened. Once enabled, a green run on `main` deploys to the VPS. One-time server setup, backups and restores: [infra/prod/README.md](infra/prod/README.md).

## Credits

The agent skills in `.claude/skills` were written by [Tech Leads Club](https://github.com/tech-leads-club) and [Felipe Rodrigues](https://github.com/felipfr) and are used under CC BY 4.0. They are not covered by this repository's license.
