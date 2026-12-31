# Buzzy Finance

Monorepo for the Buzzy Finance web app and its API. This is the one operating manual for both apps; follow it over your own defaults. Make the smallest correct change that solves the task, in a way that passes the app's tests, ESLint and Prettier.

## Layout

| Path         | What it is                                                                           |
| ------------ | ------------------------------------------------------------------------------------ |
| `apps/api`   | Express 5 + TypeScript REST API, Postgres, Better Auth                               |
| `apps/web`   | Next.js 16 (App Router), React 19, Tailwind 4, i18next (`locales/en`, `locales/pt`)  |
| `e2e`        | Playwright tests that drive a real browser through web → api → Postgres              |
| `infra/prod` | Production stack for the VPS: compose, Caddy, backups, `pull-deploy.sh`, `deploy.sh` |
| `docs`       | Roadmap and design documents, and the longer-lived project context                   |

## Commands

From the repo root:

| Task                         | Command                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| Install                      | `pnpm install`                                                                                         |
| Run API + web in dev         | `pnpm dev` (API on :8080, web on :3000)                                                                |
| Build everything             | `pnpm build`                                                                                           |
| API + web test suites        | `pnpm test`                                                                                            |
| Browser E2E                  | `pnpm test:e2e`                                                                                        |
| Lint and format check        | `pnpm lint`                                                                                            |
| Run one app's script         | `pnpm --filter @buzzy-finance/api <script>` (or `@buzzy-finance/web`)                                  |
| Postgres port already in use | `POSTGRES_PORT=5433 DATABASE_URL=postgres://buzzy:buzzyfinance@localhost:5433/localhost_db pnpm <cmd>` |

Inside an app folder:

| Task                      | API (`apps/api`)                                    | Web (`apps/web`)                                |
| ------------------------- | --------------------------------------------------- | ----------------------------------------------- |
| Dev server                | `pnpm dev`                                          | `pnpm dev` (waits for the API on :8080 first)   |
| Tests                     | `pnpm test` (integration) / `pnpm watch`            | `pnpm test` (Jest + Testing Library)            |
| Build / type-check        | `pnpm build`                                        | `pnpm build`                                    |
| Lint / format             | `pnpm lint:eslint:check` / `pnpm lint:prettier`     | `pnpm lint:eslint:check` / `pnpm lint:prettier` |
| New migration             | `pnpm migrate:create <name>`                        |                                                 |
| Apply / revert migrations | `pnpm migrate:up` / `pnpm migrate:down`             |                                                 |
| Docker services           | `pnpm compose:up` / `compose:stop` / `compose:down` |                                                 |

pnpm only (`packageManager` pins the version). Never use npm, yarn or bun, and never hand-edit `pnpm-lock.yaml`.
Node is the version in `.nvmrc` (22), managed with nvm; CI and both Dockerfiles use the same. Run `nvm install` once per machine and `nvm use` in each new terminal. An agent's shell may start on another version: check `node -v`, and when it is not 22, start each command with `. ~/.nvm/nvm.sh && nvm use &&`. If 22 is not installed, say so instead of testing on another version.

## How the pieces talk

- The browser only ever talks to one origin. In production Caddy sends `/api/*` to the API and everything else to the web app. In dev and E2E, `apps/web/next.config.mjs` rewrites `/api/*` to `SERVICE_URL`. Same origin is what keeps the `SameSite=Strict` session cookie working.
- The web app calls the API with relative URLs (`fetch("/api/v1/user")`).
- Do not create Next route handlers under `app/api`: in production they are unreachable, because `/api/*` never reaches Next.

## Tests

`pnpm test`, `pnpm watch` and `pnpm test:e2e` each start their own Postgres, MailCatcher and servers on free ports and remove them at the end, pass or fail (`scripts/with-test-services.mjs`). They never touch the dev database or a running `pnpm dev`, and runs in different worktrees do not meet. To run part of the API suite, from `apps/api`: `node ../../scripts/with-test-services.mjs concurrently -k --success command-1 "tsx --import ./app/tests/fakes/googleTokenEndpoint.mjs --import ./app/tests/fakes/pluggyApi.mjs --env-file=.env.development app/api/server.ts" "jest --runInBand api/users/"`.

- **API** (`apps/api`): integration tests that send real HTTP requests to a real server and Postgres. `pnpm test` runs `jest --runInBand` against its own API, with fakes of Google's token endpoint and of Pluggy. It needs Docker running; if you cannot run it, say so.
- **Web** (`apps/web`): Jest + Testing Library against faked API responses. `tests/` mirrors the app's folders: the test of `app/login/page.tsx` lives in `tests/app/login/`, the test of `components/shared/SessionGate/routes.ts` in `tests/components/shared/SessionGate/`. Shared helpers live in `tests/support/` and are imported as `@/tests/support/...`.
- **E2E** (`e2e`): flows that cross the browser, web and API belong here, not in Jest. CI does not run them: `pnpm test:e2e` runs once, locally, before a pull request is opened (see Git). It drives a production build of the web app and an API with the fake of Google's token endpoint. No test reaches the real Google.

## API

- A new endpoint is a new `app/api/v1/<feature>/` folder mounted in `app/api/v1/index.ts`. File roles and request handling are in `.claude/rules/api/api-layering.md`.
- `pnpm build` is two steps: `tsc` compiles to `dist/`, then `tsc-alias` rewrites the `api/*` and `infra/*` path aliases into relative paths. **Both must run.** They are chained with `&&`, so a type error leaves `dist/` holding unresolvable `require("infra/...")` specifiers and `pnpm start` crashes at load. A build is only finished when `tsc-alias` has run.
- Emit is CommonJS: `module` is `NodeNext` and `package.json` has no `"type": "module"`. Do not add one without checking the whole toolchain.
- `rootDir` is the repo root and `include` is `./**/*`, so `dist/` mirrors the repo layout: the entrypoint is `dist/app/api/server.js`, which is what `pnpm start` runs. Tests are type-checked by the build too; a type error in a test helper fails the build.
- `dist/` is gitignored and disposable. Never edit or commit it. If its layout looks wrong, `rm -rf dist` and rebuild rather than reasoning about stale output.
- `pnpm dev` runs the TypeScript directly via `tsx watch`, so a change can work in dev and still break `pnpm build`. Run the build before calling a change done; CI runs it before the tests.
- Production runs the build from `apps/api/Dockerfile`, not `tsx`. The compiled migrations sit next to `.d.ts` and `.map` files, which `MIGRATIONS_CONFIG.ignorePattern` skips; keep that pattern if you touch the migrations config.
- `POST /api/v1/migrations` has no auth. In production Caddy answers 404 for it and only `infra/prod/deploy.sh` calls it, from inside the container. Do not expose it some other way.
- `POST /api/v1/invitations` has no session either, and it is the only way a `users` row is meant to be created. It refuses, in its own code, anything that came through a proxy: it answers 404 unless the TCP peer is loopback and the request has no `Forwarded`, `Via` or `X-Forwarded-*` header (Caddy's 404 is a second layer). Only `infra/prod/invite.sh` calls it in production, from inside the container. A test or E2E flow that needs a user invites it first on the API's own port (`inviteUser` in `apps/api/app/tests/v1/api/utils.ts`, `http://localhost:8080` in E2E), never through the web origin.
- Every request that did not come straight from the API's own machine (`isDirectRequest`) counts towards 120 per minute per client address, in memory, over all routes (`apps/api/app/api/requestLimit/`); over it the API answers 429 with `Retry-After`. The address is the last one in `X-Forwarded-For`, which Caddy overwrites: adding `trusted_proxies` or another proxy in front means revisiting `clientAddress`. A test that sends a forwarding header is counted, so give it its own `X-Forwarded-For` address.

## Web

- Design system: `docs/DESIGN/DESING.md`, with its tokens in `app/globals.css`. Figtree is self-hosted from `app/fonts`, so builds need no network.
- **All UI is built with the `frontend-design` skill**, from a prototype on the Claude Design canvas that the owner validated, following `DESING.md`: see `.claude/rules/web/building-ui.md`.
- UI primitives are shadcn/ui components in `components/ui` (config in `components.json`, imports via `@/`), already restyled to `DESING.md` (pill buttons, 48px fields, 24px cards with no shadow). Add new ones with the shadcn CLI or MCP and restyle them the same way instead of hand-rolling controls.
- `output: "standalone"` with `outputFileTracingRoot` at the repo root, so the server lands at `.next/standalone/apps/web/server.js`. `apps/web/Dockerfile` copies `.next/static` and `public` next to it. A build that passes locally must also pass `docker build -f apps/web/Dockerfile .` from the root.

## File-scoped rules

Conventions that only matter for certain files live in `.claude/rules/` and load when a matching file is in context. Do not restate them here.

| Rule                    | Applies to                                                   |
| ----------------------- | ------------------------------------------------------------ |
| `api/api-layering.md`   | `apps/api/app/api/**/*.ts`                                   |
| `api/sql-and-errors.md` | API `consts.ts` / `model.ts`, `apps/api/app/infra/errors/**` |
| `api/infra-modules.md`  | `apps/api/app/infra/**/*.ts`                                 |
| `api/migrations.md`     | `apps/api/app/infra/migrations/**/*.ts`                      |
| `api/tests.md`          | `apps/api/app/tests/**/*.ts`                                 |
| `api/typescript.md`     | `apps/api/**/*.ts`                                           |
| `web/building-ui.md`    | `apps/web/app/**`, `apps/web/components/**`                  |
| `docs.md`               | `docs/**`                                                    |

## Environment

- Each app has a committed `.env.development` with local-only values (in the API: Docker Postgres, MailCatcher, a dev-only auth secret), so CI and a fresh clone run without any secret. Never put a real secret in any committed file.
- `apps/api/.env.development.local` (gitignored, optional; template: `apps/api/.env.development.local.example`) holds real dev values that must not be committed, such as the Google OAuth client. Only the API's `pnpm dev` reads it, after `.env.development`, so its values win; the test scripts never read it.
- Exported shell values win over the env files.
- Production values live only in `infra/prod/.env` on the VPS (template: `infra/prod/.env.example`); `infra/prod/compose.yaml` maps them into the containers.
- API keys in use: `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_SSL` (set `false` when Postgres is on the same private network), `DATABASE_URL`, `NODE_ENV`, `BASE_URL`, `WEBAPP_URL`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (the Google OAuth client; redirect URI `{BASE_URL}/api/auth/callback/google`), `PLUGGY_ENCRYPTION_KEY` (the base64 of 32 bytes; encrypts Pluggy client secrets, and the API refuses to start without a valid one), `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_SENDER`, `LOG_LEVEL`. Tests also read `APP_SECRET`, `EMAIL_HTTP_HOST`, `EMAIL_HTTP_PORT`.
- `PORT` is the port the API listens on, `8080` when unset. Only the test scripts set it. Production leaves it unset because Caddy proxies to `api:8080`.
- Web keys in use: `SERVICE_URL` (where Next rewrites `/api/*`).
- Ask before adding a new env var. Then list it here, and in `infra/prod/.env.example` and `infra/prod/compose.yaml` when production reads it.
- Never print, commit, or send secret values.

## Deploy

Every pull request that is not a draft and every push to `main` runs CI (`.github/workflows/ci.yaml`): for each app build → tests → Prettier → ESLint. A draft pull request skips the jobs until it is marked ready for review. The browser E2E suite is not in CI. A change is not done until those would pass. Once `DEPLOY_ENABLED` is set, a green run on `main` builds both images, pushes them to GHCR and moves the `production` branch to that release. The VPS checks that branch every 2 minutes and installs it (`infra/prod/pull-deploy.sh`, then `deploy.sh`), so a green run means published, not yet installed. CI never connects to the VPS. Setup and operations: `infra/prod/README.md`.

## Git

- Conventional Commits (`feat:`, `fix:`, `chore:`, ...), enforced by commitlint on `commit-msg`.
- The hooks live in `.husky/`. `pre-commit` runs every test suite and linter; do not use `--no-verify`.
- Work on a branch, never directly on `main`. Commit or push only when asked. A new branch or worktree starts from `origin/main` after `git fetch origin`, and its PR targets `main`. Use another base only when the work needs commits that are not on `main` yet, checked with `git log origin/main..<branch>`. Branch names in use: `M2I29-google-login` (ticket id + slug) and `feat/landing-and-login`.
- **A pull request opens only after E2E passed.** Commit everything, run `pnpm test:e2e` from the root, and open the PR on that same commit. A passing run is recorded for the commit and its uncommitted changes (`scripts/e2e-gate.sh`); any later commit or edit needs a new run. The hook `.claude/hooks/require-e2e.sh` refuses `gh pr create` and the GitHub MCP tool until then. Say in the PR description that E2E passed.

### Several sessions on one branch

- One session, the orchestrator, commits and opens the pull request. With the owner's go-ahead to commit, it commits each piece of work once it has checked it, before the next session starts on the same worktree. The others leave their work uncommitted and say so.
- Start each session with the worktree's absolute path as its `cwd`: by default it opens in the main checkout.
- Edit files one call at a time, not many in one script, so a blocked edit stops only itself. When a session is blocked, the orchestrator puts the exact action to the owner as its closing question.

## Rules that apply everywhere

- The code is public but not open source: `LICENSE` reserves all rights and every `package.json` says `UNLICENSED`. Do not add an open-source license or change that without the owner asking.
- Agent tooling is Claude only: rules in `.claude/rules/`, skills in `.claude/skills/`. Keep agent instructions in this file; do not add `.cursor/` or `AGENTS.md`.

## Working style

- **Ask, never assume.** If the request is ambiguous, underspecified, or open to more than one reading, stop and ask before writing code. A wrong assumption delivered confidently costs far more than one clarifying question.
- Refine the idea with the user first: restate the task in concrete terms, propose the shape of the solution, and get agreement before implementing.
- Surface any assumption you could not avoid at the moment you make it, not buried in the diff.
- Stay within the requested scope, one feature or fix per change. Prefer the simplest working fix over a rewrite. Keep requested work and opportunistic cleanup in separate changes.
- Keep diffs small and reviewable; explain what changed and why, in plain language.
- Do not add dependencies without asking; prefer the stdlib or what is installed. Do not invent endpoints, env vars, config keys, or test results.
- When two reasonable paths have different product consequences, present the trade-off instead of silently picking one.

## Uncertainty

- Say "I found the bug" only when you verified it; otherwise call it a theory. Prefer "I need to verify X" over guessing.
- Claim a command ran or passed only when it did. State uncertainty plainly rather than behind polished wording.

## Escalation: ask first

- Changing or removing a public API contract (route path, status code, response body), and always call the change out.
- Editing an applied migration, dropping a column or table, any data-destructive SQL, `compose:down -v`, or rewriting git history.
- Touching auth, permissions (`apps/api/app/infra/auth/authorization.ts`), session cookies, or password hashing.
- Adding a dependency, a build step, or a new top-level directory.
- A task that turns into a refactor, a redesign, or a schema migration that was not requested.
- Anything that would make a test suite slower or non-deterministic.

## Memory

- Longer-lived project context lives in `docs/` (roadmap and design documents). Keep it updated rather than scattering notes.
- If a session ends mid-task, write down where it stopped and what comes next instead of leaving the branch to be re-derived.
- Treat decisions the user has already made in this repo as constraints: do not re-propose a rejected approach later in the session.
