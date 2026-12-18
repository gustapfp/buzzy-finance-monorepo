# API (`@buzzy-finance/api`)

Operating manual for coding agents working on the Buzzy Finance API.
Read the root `CLAUDE.md` first, then this. Follow it over your own defaults.

## Goal

Make the smallest correct change that solves the requested task, in a way that passes `pnpm test`, `pnpm lint:eslint:check` and `pnpm lint:prettier:check`.

## Commands

Run these from `apps/api`, or from the repo root as `pnpm --filter @buzzy-finance/api <script>`.

| Task                      | Command                                             |
| ------------------------- | --------------------------------------------------- |
| Run dev API               | `pnpm dev`                                          |
| Run the full e2e suite    | `pnpm test`                                         |
| Watch tests               | `pnpm watch`                                        |
| Type-check / build        | `pnpm build`                                        |
| Lint                      | `pnpm lint:eslint:check`                            |
| Format / check format     | `pnpm lint:prettier` / `pnpm lint:prettier:check`   |
| New migration             | `pnpm migrate:create <name>`                        |
| Apply / revert migrations | `pnpm migrate:up` / `pnpm migrate:down`             |
| Docker services           | `pnpm compose:up` / `compose:stop` / `compose:down` |

`pnpm test` boots Docker, starts the API with `.env.development`, and runs Jest
with `--runInBand`. It needs Docker running. If you cannot run it, say so — do
not claim tests passed. Each test drops the `public` schema, so a test run
clears the development database.

## Build & run

- `pnpm build` is two steps: `tsc` compiles to `dist/`, then `tsc-alias` rewrites
  the `api/*` and `infra/*` path aliases into relative paths. **Both must run.**
  They are chained with `&&`, so a type error leaves `dist/` holding unresolvable
  `require("infra/...")` specifiers and `pnpm start` crashes at load. A build is
  only finished when `tsc-alias` has run.
- Emit is CommonJS: `module` is `NodeNext` and `package.json` has no
  `"type": "module"`. Do not add one without checking the whole toolchain.
- `rootDir` is the repo root and `include` is `./**/*`, so `dist/` mirrors the
  repo layout — the entrypoint is `dist/app/api/server.js`, which is what
  `pnpm start` runs. Tests are type-checked by the build too; a type error in a
  test helper fails the build.
- `dist/` is gitignored and disposable. Never edit or commit it. If its layout
  looks wrong, `rm -rf dist` and rebuild rather than reasoning about stale output.
- Dev does not use the build at all — `pnpm dev` runs the TypeScript directly via
  `tsx watch`. A change can work in dev and still break `pnpm build`, so run the
  build before calling a change done.
- CI runs `pnpm build` **before** the e2e suite. A type error fails the PR at the
  first step, no matter how the tests behave.
- Node: the root `.nvmrc` pins `lts/jod` (22). CI and `apps/api/Dockerfile` use
  the same major.
- Production runs the build from `apps/api/Dockerfile`, not `tsx`. The compiled
  migrations sit next to `.d.ts` and `.map` files, which `MIGRATIONS_CONFIG.ignorePattern`
  skips; keep that pattern if you touch the migrations config.

## Defaults

- Stay within the requested scope. One feature or fix per change.
- Prefer the simplest working fix over a rewrite.
- A new endpoint is a new `app/api/v1/<feature>/` folder mounted in
  `app/api/v1/index.ts`. File roles and request handling are in
  `.claude/rules/api/api-layering.md` at the repo root.
- Do not edit unrelated files because they could be improved.
- Do not add dependencies without asking; prefer the stdlib or what is installed.
- Do not invent endpoints, env vars, config keys, or test results.
- Ask before destructive or irreversible actions (dropping tables, editing an
  already-applied migration, `compose:down -v`, rewriting git history).

## File-scoped rules

Coding conventions that only matter for certain files live in `.claude/rules/api/` at the repo root. They load when a matching file is in context. Do not restate them here.

| Rule                | Applies to                                                   |
| ------------------- | ------------------------------------------------------------ |
| `api-layering.md`   | `apps/api/app/api/**/*.ts`                                   |
| `sql-and-errors.md` | API `consts.ts` / `model.ts`, `apps/api/app/infra/errors/**` |
| `migrations.md`     | `apps/api/app/infra/migrations/**/*.ts`                      |
| `tests.md`          | `apps/api/app/tests/**/*.ts`                                 |
| `typescript.md`     | `apps/api/**/*.ts`                                           |

## Environment

- `.env.development` is committed on purpose: it holds local-only values (Docker
  Postgres, MailCatcher, a dev-only auth secret) so CI and a fresh clone run
  without any secret. Never put a real secret in it.
- `.env.development.local` (gitignored, optional) holds real dev values that must
  not be committed, such as the Google OAuth client. Only `pnpm dev` reads it, after
  `.env.development`, so its values win; `pnpm test` and `pnpm watch` never read it.
- Production values live only in `infra/prod/.env` on the VPS (template:
  `infra/prod/.env.example`); `infra/prod/compose.yaml` maps them into the container.
- Keys in use: `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`,
  `POSTGRES_PASSWORD`, `POSTGRES_SSL` (set `false` when Postgres is on the same
  private network), `DATABASE_URL`, `NODE_ENV`, `BASE_URL`, `WEBAPP_URL`,
  `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (the Google
  OAuth client; redirect URI `{BASE_URL}/api/auth/callback/google`), `SMTP_HOST`,
  `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_SENDER`, `LOG_LEVEL`. Tests also read `APP_SECRET`, `EMAIL_HTTP_HOST`,
  `EMAIL_HTTP_PORT`.
- If port 5432 is taken locally, export `POSTGRES_PORT` and a matching
  `DATABASE_URL`; exported values win over the env file.
- Never print, commit, or send secret values. If a task needs a new env var, add
  it to the list here and to `infra/prod/.env.example` and `infra/prod/compose.yaml`.

## Git

- Conventional Commits, enforced by commitlint on `commit-msg`
  (`feat:`, `fix:`, `chore:`, ...).
- The hooks live in the repo-root `.husky/`. `pre-commit` runs every test suite
  and linter. Do not use `--no-verify`.
- Branch naming in use: `M2I27-user-model-and-user-migration` (ticket id + slug).
- Work on a branch, never commit directly to `main`. Commit or push only when asked.
- CI (`.github/workflows/ci.yaml` at the root) runs build → integration tests →
  prettier → eslint for this app, plus the browser E2E suite, on every PR. A
  change is not done until those would pass.
- `POST /api/v1/migrations` has no auth. In production Caddy answers 404 for it
  and only `infra/prod/deploy.sh` calls it, from inside the container. Do not
  expose it some other way.

## Working style

- **Never assume — ask.** If the request is ambiguous, underspecified, or open to
  more than one reading, stop and ask before writing code. A wrong assumption
  delivered confidently costs far more than one clarifying question.
- Elaborate and refine the idea with the user first: restate the task in concrete
  terms, propose the shape of the solution, and get agreement before implementing.
- Surface any assumption you could not avoid, at the moment you make it — do not
  bury it in the diff.
- Keep diffs small and reviewable; explain what changed and why, in plain language.
- Stop and ask if the task turns into a refactor, a redesign, or a schema migration
  that was not requested.

## Uncertainty

- Say "I found the bug" only when you verified it. Otherwise say it is a theory.
- Prefer "I need to verify X" over guessing.
- When two reasonable paths exist with different product consequences, present
  the trade-off instead of silently picking one.

## Escalation — ask first

- Changing or removing a public API contract (route path, status code, response body).
- Editing an applied migration, dropping a column/table, or any data-destructive SQL.
- Touching auth, permissions (`app/infra/auth/authorization.ts`), session cookies,
  or password hashing.
- Adding a dependency, a build step, or a new top-level directory.
- Anything that would make the e2e suite slower or non-deterministic.

## Memory

- Longer-lived project context lives in `docs/` at the repo root (roadmap and
  design documents). Keep it updated rather than scattering notes.
- If a session ends mid-task, write down where it stopped and what comes next
  instead of leaving the branch to be re-derived.
- Treat decisions the user has already made in this repo as constraints, not
  suggestions — do not re-propose a rejected approach later in the session.

## Guardrails

- Never hide uncertainty behind polished wording.
- Never claim a command ran or passed if it did not.
- Never change a public contract without calling it out.
- Never mix requested work with opportunistic cleanup.
