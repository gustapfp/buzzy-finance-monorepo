# Web app (`@buzzy-finance/web`)

Next.js 16 App Router, React 19, Tailwind 4, i18next (`locales/en`, `locales/pt`). Design notes are in `.docs/UI/DESIGN.md`.

## Commands (from this folder, or `pnpm --filter @buzzy-finance/web <script>` from the root)

| Task          | Command                                         |
| ------------- | ----------------------------------------------- |
| Dev server    | `pnpm dev` (waits for the API on :8080 first)   |
| Build         | `pnpm build`                                    |
| Unit/UI tests | `pnpm test` (Jest + Testing Library, `tests/`)  |
| Lint / format | `pnpm lint:eslint:check` / `pnpm lint:prettier` |

## Talking to the API

- Call the API with relative URLs (`fetch("/api/v1/user")`). `next.config.mjs` rewrites `/api/*` to `SERVICE_URL` in dev; in production Caddy routes `/api/*` straight to the API container. Same origin is what keeps the `SameSite=Strict` session cookie working.
- Do not create route handlers under `app/api`: in production they are unreachable, because `/api/*` never reaches Next.
- Flows that cross the browser, web and API belong in the Playwright suite in `/e2e`, not in Jest.

## Build

`output: "standalone"` with `outputFileTracingRoot` at the repo root, so the server lands at `.next/standalone/apps/web/server.js`. `apps/web/Dockerfile` copies `.next/static` and `public` next to it. A build that passes locally must also pass `docker build -f apps/web/Dockerfile .` from the root.
