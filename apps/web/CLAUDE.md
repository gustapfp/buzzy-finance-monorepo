# Web app (`@buzzy-finance/web`)

Next.js 16 App Router, React 19, Tailwind 4, i18next (`locales/en`, `locales/pt`). Design system: `docs/DESIGN/DESING.md` (tokens live in `app/globals.css`). Figtree is self-hosted from `app/fonts`, so builds need no network.

A page is built only from a prototype on the Claude Design canvas that the owner validated, always with the `frontend-design` skill and following `DESING.md`: see `.claude/rules/web/pages.md`.

UI primitives are shadcn/ui components in `components/ui` (config in `components.json`, imports via `@/`). They are already restyled to DESING.md (pill buttons, 48px fields, 24px cards with no shadow); add new ones with the shadcn CLI or MCP and restyle them the same way instead of hand-rolling controls.

## Commands (from this folder, or `pnpm --filter @buzzy-finance/web <script>` from the root)

| Task          | Command                                         |
| ------------- | ----------------------------------------------- |
| Dev server    | `pnpm dev` (waits for the API on :8080 first)   |
| Build         | `pnpm build`                                    |
| Unit/UI tests | `pnpm test` (Jest + Testing Library, `tests/`)  |
| Lint / format | `pnpm lint:eslint:check` / `pnpm lint:prettier` |

`tests/` mirrors the app's folders: the test of `app/login/page.tsx` lives in `tests/app/login/`, the test of `components/shared/SessionGate/routes.ts` in `tests/components/shared/SessionGate/`. Shared test helpers live in `tests/support/` and are imported as `@/tests/support/...`.

## Talking to the API

- Call the API with relative URLs (`fetch("/api/v1/user")`). `next.config.mjs` rewrites `/api/*` to `SERVICE_URL` in dev; in production Caddy routes `/api/*` straight to the API container. Same origin is what keeps the `SameSite=Strict` session cookie working.
- Do not create route handlers under `app/api`: in production they are unreachable, because `/api/*` never reaches Next.
- Flows that cross the browser, web and API belong in the Playwright suite in `/e2e`, not in Jest.

## Build

`output: "standalone"` with `outputFileTracingRoot` at the repo root, so the server lands at `.next/standalone/apps/web/server.js`. `apps/web/Dockerfile` copies `.next/static` and `public` next to it. A build that passes locally must also pass `docker build -f apps/web/Dockerfile .` from the root.
