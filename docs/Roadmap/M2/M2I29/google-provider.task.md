# GoogleProvider

**Approved**: 2026-12-05 - user: "Approve, build it"

> Build this with **tlc-implement**. Every criterion becomes a check with a proof; nothing under
> the open questions is settled while building.

Slice 1 of 3 of [google-login.md](google-login.md) (M2I29). It applies D5 (Fixed paths). The next slice, GoogleReturn, mounts the routes that use this client.

## Problem

The API has no Google OAuth client. Better Auth is configured for email and password only, the API reads no Google credentials, and no environment has a place to keep them. GoogleReturn cannot start a trip to Google or exchange a code without them. The secret is also the first real third-party secret a developer needs on their own machine: the committed `apps/api/.env.development` must not hold it, and today the API scripts read that file alone.

When this ships, the API builds its Better Auth instance with a Google client in dev, CI and production. A developer keeps the real dev secret in a gitignored file, CI runs with placeholders, and a production deploy without the two values stops before the API starts.

## Shape

This reuses the existing `createAuth` in `apps/api/app/api/utils/auth.ts`, which already reads and checks `BETTER_AUTH_SECRET` and `BASE_URL`; the Google client goes in the same place, the same way. The one rule, refusing to build the auth instance without both values, runs in `createAuth`, which the suite reaches through any auth route.

1. The API scripts in `package.json` (exists) load the environment: `test` and `watch` read `.env.development` (exists) alone; `dev` also reads `.env.development.local` (door 2) after it, with Node's `--env-file-if-exists`
2. `createAuth` (exists) in `auth.ts` reads `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (door 1), throws when either is unset or empty, and registers Better Auth's Google provider with them
3. out: nothing new over HTTP. `auth.api.signInSocial` with provider `google` now returns a Google authorization URL whose `redirect_uri` is `{BASE_URL}/api/auth/callback/google` (door 3); GoogleReturn is its first caller
4. production: `compose.yaml` (exists) in `infra/prod` passes both values from the VPS `.env` into the API container, required

```mermaid
flowchart LR
  S["package.json scripts"] -->|1. all scripts| E1[".env.development"]
  S -->|1. dev only, if the file exists| E2[".env.development.local"]
  E1 --> A["createAuth"]
  E2 --> A
  C["compose.yaml"] -->|4. production, required| A
  A -->|2. GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET; 3. socialProviders.google| R["signInSocial"]
```

**Changes underneath**

| Front        | What changes                                                                                                                                                                                                         |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| domain       | nothing                                                                                                                                                                                                              |
| stored data  | nothing to migrate                                                                                                                                                                                                   |
| readers      | every route that calls `getAuth` now fails with 500 when the two values are missing, as with `BETTER_AUTH_SECRET` today; the browser E2E suite starts the API with `dev`, so it reads the local file when one exists |
| environments | the VPS `.env` must hold both values before this reaches a deploy, or `docker compose` refuses to start                                                                                                              |

Data: none - this reads configuration only.

## Surface

None - nothing consumed outside. No route is added or changed; GoogleReturn adds them.

## Landing

| One-way door                    | Literal shape                                                                                                                                                                    | Alternative rejected                                                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Variable names               | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; production `.env` and the Cloud Console values bind to them                                                                          | `BETTER_AUTH_GOOGLE_*`: the API does not prefix its other variables with the library name                                                                     |
| 2. Where a dev secret lives     | gitignored `apps/api/.env.development.local`, loaded after `.env.development` by `dev` only, with Node's `--env-file-if-exists` (later file wins, a shell export wins over both) | real values in `.env.development`: the repository forbids a real secret in a committed file. `dotenv` from code: it would also run in production and in tests |
| 3. Redirect URI given to Google | `{BASE_URL}/api/auth/callback/google`, from Better Auth's `baseURL` = `BASE_URL` and its default base path `/api/auth` (D5)                                                      | Better Auth's samples (`localhost:3000`, `BETTER_AUTH_URL`): they fail with `redirect_uri_mismatch`                                                           |

- Nothing else in this change is hard to reverse

## Criteria

### S1: the API builds its auth with a Google client in every environment (P1)

The API holds a Google client built from two variables, which dev reads from a gitignored file, CI from placeholders and production from the VPS `.env`.

**Acceptance Criteria**

1. The API SHALL register Better Auth's Google provider with `clientId` from `GOOGLE_CLIENT_ID`, `clientSecret` from `GOOGLE_CLIENT_SECRET`, and no `scope`, `prompt` or `accessType` option
   - `auth.api.signInSocial` with provider `google` and callback URL `/`, under `.env.development` → a URL on `accounts.google.com` with `client_id=placeholder-google-client-id`, `redirect_uri` equal to `BASE_URL` (`localhost:8080` over http in `.env.development`) followed by `/api/auth/callback/google`, and `scope` holding exactly `email`, `profile` and `openid`
2. IF `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is unset or empty THEN `getAuth` SHALL reject with an `Error` whose message names both variables, and `POST /api/v1/session/login` SHALL answer 500, as it does today without `BETTER_AUTH_SECRET`
   - both set → resolves; id set and secret `""` → rejects; secret set and id unset → rejects
3. WHEN `pnpm dev` starts the API and `apps/api/.env.development.local` exists THEN the API SHALL use its values over those in `.env.development`
   - `.local` sets `GOOGLE_CLIENT_ID=from-local` → the API reads `from-local`; no `.local` file → the API starts and reads `placeholder-google-client-id`; `GOOGLE_CLIENT_ID=from-shell` exported and `.local` present → `from-shell`
4. WHEN `pnpm test` or `pnpm watch` starts the API THEN the API SHALL read `.env.development` only
   - `.local` present with `GOOGLE_CLIENT_ID=from-local` → the API started by `pnpm test` reads `placeholder-google-client-id`
5. The committed `apps/api/.env.development` SHALL hold `GOOGLE_CLIENT_ID=placeholder-google-client-id` and `GOOGLE_CLIENT_SECRET=placeholder-google-client-secret`, and `git check-ignore apps/api/.env.development.local` SHALL exit 0
6. IF the VPS `.env` lacks `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` THEN `docker compose -f infra/prod/compose.yaml config` SHALL exit non-zero naming the missing variable; WHEN both are set THEN the `api` service environment SHALL carry both
7. The file `infra/prod/.env.example` SHALL list both keys with empty values and a comment giving the redirect URI to register: https, host `${DOMAIN}`, path `/api/auth/callback/google`; the Environment section of `apps/api/CLAUDE.md` SHALL list both keys and say that `.env.development.local` holds the real dev values and is read by `pnpm dev` only

## Out of scope

| Excluded                                                 | Why                                                                               |
| -------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Mounting `/api/auth/callback/google` and the start route | GoogleReturn, the next slice                                                      |
| The state cookie, trusted origins, the username hook     | GoogleReturn (D3, D6)                                                             |
| The test fake of Google's token endpoint                 | GoogleReturn; the O1 answer in [google-login.md](google-login.md) gives its shape |
| Creating the OAuth client in Google Cloud Console        | Gustavo's step, listed under the open questions                                   |
| Microsoft                                                | a later round of M2I29                                                            |
| The web app reading Google values                        | the web only navigates to the API's start route                                   |
| The `migrate:*` scripts                                  | they never build the auth instance                                                |

## Assumptions

| Assumption                                  | Chosen default                                                                       | Rationale                                                                                 | Confirmed? |
| ------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ---------- |
| What the API does without the two values    | required: `createAuth` throws, production compose uses `${VAR:?}`                    | user chose "Required, fail like BETTER_AUTH_SECRET" on 2026-12-05                         | y          |
| Which scripts read `.env.development.local` | `dev` only; `test` and `watch` read `.env.development` alone                         | user chose "Yes, as described" on 2026-12-05: tests behave the same on a laptop and in CI | y          |
| Adding the two variables                    | both, in `.env.development`, `.env.example`, `compose.yaml` and `apps/api/CLAUDE.md` | user approved on 2026-12-05, as the repository rule asks                                  | y          |
| GoogleProvider as its own plan              | this short plan, then GoogleReturn separately                                        | user chose "Own short plan" on 2026-12-05                                                 | y          |
| The placeholder values                      | `placeholder-google-client-id`, `placeholder-google-client-secret`                   | non-empty so criterion 2 passes in CI, and plainly not real                               | n          |
| Node version for `--env-file-if-exists`     | the `.nvmrc` 22; also checked on the local Node 20.20.2 and 24.11.1, where it works  | CI and the Docker image use 22; `start` in production does not use the flag               | n          |

**Open questions:**

- `blocks go-live` — Gustavo creates one Google Cloud OAuth client of type Web application, with authorized redirect URIs `http://localhost:8080/api/auth/callback/google` and `https://{DOMAIN}/api/auth/callback/google`, and puts its values in his `apps/api/.env.development.local` and in the VPS `.env`. The VPS `.env` must hold them before this commit reaches `main` while `DEPLOY_ENABLED` is on, or the deploy stops at `docker compose`.

## Differences from the source

None - the product matches the source

## Sources

- [google-login.md](google-login.md), slice GoogleProvider and D5 - binding - confirmed by Gustavo 2026-12-05; settles the variables, where each environment keeps them and the redirect path
- Answers from Gustavo on 2026-12-05 in the session that planned this slice - binding - required variables, `dev`-only local file, approval of the two variables
