# PKCE proof and no stored Google tokens

**Approved**: 2026-12-11 - user: "Approve as written"
**Settled mid-build:** none
**Review:** sent at 11b265d
**Fix pass:** done - no changes needed (review verdict pass, no findings; verified_sha 11b265d)
**Break the plan:** round 1 - critical: 0, high: 1 - H1: on a repeat sign-in Better Auth omits `refreshToken` from the update (`link-account.mjs:208-215` filters `undefined`), so a hook that only rewrote keys present could never clear a legacy plain `refresh_token` (criterion 6). Changed: the hook always writes all three keys as `NULL`; Must never row 3 now rests on the hook returning only those three keys

Hardening of [google-login.md](google-login.md), found by a review of gustapfp/buzzy-finance-monorepo#2 (`36b654b`).

## Problem

Google sign-in relies on PKCE (RFC 7636) to bind each authorization code to the browser that started the trip. Today PKCE happens only because Better Auth 1.7.6 does it on its own, and no test in the repo looks at it. The token request adds `code_verifier` only when a verifier exists (`codeVerifier && body.set("code_verifier", …)` in `@better-auth/core` `validate-authorization-code.mjs:38`). The test fake of Google's token endpoint accepts any well-formed code, with or without a verifier. A library upgrade or a config change that dropped PKCE would therefore leave the whole suite green. A stolen authorization code would then sign its thief in.

Every Google sign-in also writes Google's `access_token` and `id_token` in plain text into the `account` table. `refresh_token` is written too, though Google sends none, because no `access_type=offline` is requested. Nothing in the API reads these columns after sign-in (`grep -rnE "accessToken|access_token|idToken|id_token" apps/api/app` finds only the column mapping in `auth.ts` and the migration). A database dump or backup leak hands out a working Google bearer token for up to an hour, and the ID token holds each person's email, name and picture. The review gave no other evidence.

When this ships, removing PKCE from the Google flow fails the API suite, and the `account` table holds no Google token at all.

## Must never

| Must never                                                                    | Mechanism                                                                                                                                                                                                                                                                                                       | Criterion  |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| A Google sign-in finishes without the PKCE verifier being checked             | Better Auth sends `code_challenge` + `S256` and later `code_verifier`. The fake token endpoint, like Google, refuses a code bound to a challenge unless `code_verifier` hashes to it. Every `signInWithGoogle` in the suite binds its code to the challenge of its own start, so every sign-in test proves PKCE | 1, 2, 3, 4 |
| A Google token sits readable in the `account` table                           | `databaseHooks.account.create.before` and `update.before` in `apps/api/app/api/utils/auth.ts` write `null` to `accessToken`, `refreshToken` and `idToken` on every account write, whether or not the write carries them                                                                                         | 5, 6, 7    |
| The hook touches a password account's row (`account.password` holds the hash) | The hook returns only `{ accessToken: null, refreshToken: null, idToken: null }`, merged over the write, so `password` and every other field pass through unchanged. A `credential` row's token columns are already always `NULL`                                                                               | 7          |
| The test-only fake ever loads outside `pnpm test` and `pnpm watch`            | Only the `test` and `watch` scripts pass `--import ./app/tests/fakes/googleTokenEndpoint.mjs`. A test reads `apps/api/package.json` and `apps/api/Dockerfile` and fails if any other script, or the image, names `app/tests/fakes`                                                                              | 8          |

## External behavior

| Behavior relied on                                                                                                                                                                                                                                                                                                                             | Verified by | Evidence                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Better Auth 1.7.6 puts `code_challenge` (S256 of a 128-character random verifier) and `code_challenge_method=S256` on the Google authorization URL. It stores the verifier server-side in the `verification` row whose `identifier` is the state; the state cookie holds only the signed state. It sends `code_verifier` in the token exchange | test        | Criteria 1–3 run against the real library in the repo's suite. Source read 2026-12-11: `@better-auth/core` `oauth2/create-authorization-url.mjs:38-41`, `oauth2/validate-authorization-code.mjs:38`, `better-auth` `state.mjs` `generateGenericState` (`storeStateStrategy` defaults to `database`)                                       |
| Google refuses a token exchange whose `code_verifier` does not hash to the code's `code_challenge` (`invalid_grant`)                                                                                                                                                                                                                           | doc         | RFC 7636 §4.6 (https://www.rfc-editor.org/rfc/rfc7636#section-4.6); Google's OAuth 2.0 for web server apps documents `code_verifier` on the token request (https://developers.google.com/identity/protocols/oauth2/web-server). The fake mirrors this, so the suite tests our side, not Google's                                          |
| Better Auth runs `databaseHooks.account.create.before` / `update.before` on every account write in the Google callback (create with a new user, link to an existing user, update on a repeat sign-in) and merges the returned `data` over the write                                                                                            | test        | Criteria 5–7. Source read 2026-12-11: `better-auth` `db/with-hooks.mjs:19-21,56-58` (`{...actualData, ...result.data}`), `db/internal-adapter.mjs:695` (`updateAccount` → `updateWithHooks`), `oauth2/link-account.mjs` (all four write paths)                                                                                            |
| `account.encryptOAuthTokens` encrypts `access_token` and `refresh_token` only, and stores `id_token` unchanged                                                                                                                                                                                                                                 | doc         | https://github.com/better-auth/better-auth/blob/v1.7.7/docs/content/docs/reference/options.mdx ("Encrypt OAuth tokens before storing them in the database", default `false`). Source 1.7.6 `oauth2/link-account.mjs:54-56,163-165,211-213,265-267`: `setTokenUtil` wraps access and refresh, `idToken: account.idToken` is passed through |
| Google returns no `refresh_token` unless the authorization request sets `access_type=offline`, and Buzzy's config does not                                                                                                                                                                                                                     | doc         | https://developers.google.com/identity/protocols/oauth2/web-server#offline; `@better-auth/core` `social-providers/google.mjs:79` passes `options.accessType`, which `auth.ts` leaves unset                                                                                                                                                |

## Shape

This reuses the existing fake token endpoint, test helpers and `account` database hook; there is no new module, no library option and no migration. The rules live in `apps/api/app/api/utils/auth.ts` (the hook) and `apps/api/app/tests/fakes/googleTokenEndpoint.mjs` (the PKCE check), both exercised by `pnpm test` through the real HTTP routes.

1. Browser → `GET /api/v1/session/login/google` → `session/model + controller` (exists, `startGoogleLogin`) → Better Auth `signInSocial` → `verification` row `{identifier: state, value: {codeVerifier, …}}`, 302 to Google with `code_challenge` and `code_challenge_method=S256`
2. Browser → `GET /api/auth/callback/google` → `session/model + controller` (exists, `googleCallbackController`) → Better Auth reads the `verification` row for the state
3. Better Auth → `POST https://oauth2.googleapis.com/token` with `code` and `code_verifier`; in tests `googleTokenEndpoint.mjs` (exists, gains the PKCE check) answers, or refuses with `invalid_grant` when the code carries a `code_challenge` that `code_verifier` does not hash to
4. Better Auth `link-account` → `internalAdapter` create / link / update account → `databaseHooks.account.create.before` / `update.before` (exists / new in `auth.ts`) → token fields written as `NULL`
5. out: 302 to `WEBAPP_URL` with the session cookie, or 302 to `WEBAPP_URL/login?error=try_again`

```mermaid
sequenceDiagram
    participant B as Browser (test)
    participant S as session/model + controller
    participant BA as Better Auth
    participant DB as Postgres
    participant G as Token endpoint (fake in tests)
    B->>S: 1. GET /api/v1/session/login/google
    S->>BA: 1. signInSocial
    BA->>DB: 1. verification {state, codeVerifier}
    S-->>B: 1. 302 Google ?code_challenge&code_challenge_method=S256
    B->>S: 2. GET /api/auth/callback/google ?code&state
    S->>BA: 2. callback
    BA->>DB: 2. read verification by state
    BA->>G: 3. POST /token code + code_verifier
    G-->>BA: 3. tokens, or 400 invalid_grant on mismatch
    BA->>DB: 4. account create/update via hooks (tokens NULL)
    S-->>B: 5. 302 WEBAPP_URL, or WEBAPP_URL/login?error=try_again
```

**Changes underneath**

| Front       | What changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| domain      | none - no term changes meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| stored data | nothing to migrate. Production holds no Google `account` row: the `Deploy to VPS` job was skipped on every `main` run, including `36b654b` (run 47693798448, checked 2026-12-11), and the VPS `.env` has no Google client. Dev and test databases are dropped by every `pnpm test`. A plain row left in some local database is overwritten with `NULL` at that person's next Google sign-in (criterion 6)                                                                               |
| readers     | none - no API code reads `access_token`, `refresh_token` or `id_token`. Better Auth's readers of them (`/get-access-token`, `/refresh-token`, `/account-info`) are not mounted: the existing test "no other Better Auth route is mounted" covers the mount                                                                                                                                                                                                                              |
| shared code | `databaseHooks.account.create.before` gains the token rewrite - its caller is Better Auth only. Test helpers `googleCode` / `signInWithGoogle` (`apps/api/app/tests/v1/api/utils.ts`) gain an optional challenge - callers (`grep -rln "signInWithGoogle\|googleCode"`): `session/googleLogin.test.ts`, `users/usernameConfirmedAt.test.ts`, `users/confirmUsername.test.ts`; codes without a challenge keep working, so the tests that build a code before starting keep their meaning |

```mermaid
erDiagram
    users ||--o{ account : "signs in with"
    users ||--o{ session : has
    verification
```

New: nothing - no table, column or constraint. `account.access_token`, `refresh_token`, `id_token` stay nullable and are always `NULL` for Google rows.

States: none - the OAuth state row already exists and its lifecycle (single use, 300 s) is unchanged.

## Surface

None - nothing consumed outside. Routes, statuses, bodies and cookies are unchanged.

## Landing

| One-way door                                  | Literal shape                                                                                                                                                                                                                         | Alternative rejected                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buzzy stores no OAuth provider token (AD-003) | In `auth.ts`: a `NO_PROVIDER_TOKENS = { accessToken: null, refreshToken: null, idToken: null }` returned as `{ data: NO_PROVIDER_TOKENS }` from `databaseHooks.account.create.before` and a new `databaseHooks.account.update.before` | `account.encryptOAuthTokens: true`: in 1.7.6 it leaves `id_token` (email, name, picture) in plain text, so it needs a second mechanism anyway. It also keeps data nobody reads, and it ties every stored token to `BETTER_AUTH_SECRET` rotation. A feature that later needs Google API access switches it on and drops this hook |

- Nothing else in this change is hard to reverse: dropping the hook restores today's behaviour for new sign-ins.

## Criteria

### S1: removing PKCE from the Google flow fails the suite (P1)

The start URL carries an S256 challenge, the verifier stays server-side, the exchange sends a verifier that hashes to the challenge, and a mismatch is refused.

**Acceptance Criteria**

1. WHEN a client sends `GET /api/v1/session/login/google` THEN the system SHALL answer 302 whose `Location` carries `code_challenge_method=S256` and a `code_challenge` matching `^[A-Za-z0-9_-]{43}$`
   - a 128-character verifier → 43-character base64url challenge; no `code_challenge` → test fails; `code_challenge_method=plain` → test fails
2. WHEN the start route answers THEN the system SHALL hold, in the `verification` row whose `identifier` is the URL's `state`, a `codeVerifier` of 43–128 characters whose base64url SHA-256 equals the URL's `code_challenge`, and no `Set-Cookie` of that response SHALL contain the verifier
3. WHEN a Google return's code is bound to the challenge of its own start THEN the token exchange SHALL carry a `code_verifier` whose base64url SHA-256 equals that challenge, and the callback SHALL answer 302 to `WEBAPP_URL` with a session cookie
   - proven by the fake: it answers `400 invalid_grant` to a bound code whose request has no `code_verifier` or a non-matching one. `signInWithGoogle` binds every code, so every sign-in test in the suite proves this
4. IF a Google return's code is bound to a challenge that the stored verifier does not hash to THEN the system SHALL answer 302 to `WEBAPP_URL/login?error=try_again` with no `Set-Cookie`, and write no `users`, `account` or `session` row
   - start A and start B; code bound to B's challenge, returned with A's state and cookie → `try_again`, counts `{0,0,0}`. Strong case: the same code returned with B's state and cookie → 302 to `WEBAPP_URL`. This proves the refusal comes from the verifier, not the code

### S2: the account table holds no Google token (P1)

Every write of a Google `account` row stores `NULL` in the three token columns, on all three of Better Auth's write paths.

**Acceptance Criteria**

5. WHEN a new person signs in with Google THEN their `google` `account` row SHALL have `access_token`, `refresh_token` and `id_token` all `NULL`, and `account_id` = the `sub`
   - the fake returns `access_token` `fake-access-token` and a JWT `id_token`: both must be absent from every column of the row
6. WHEN the same `sub` signs in again THEN the system SHALL keep the three columns `NULL` (update path)
   - seed the row's three columns with plain strings via SQL first → after the sign-in all three are `NULL` (a legacy plain row is cleared)
7. WHEN Google attaches to an active password account, or takes over an unactivated one THEN the `google` row's three token columns SHALL be `NULL`, and on attach the `credential` row's `password` SHALL be byte-identical before and after, and its three token columns stay `NULL`
   - attach → password login still 200; takeover → `google` row tokens `NULL`

### S3: the fake cannot reach production (P1)

8. The system SHALL name `app/tests/fakes` only in the `test` and `watch` scripts of `apps/api/package.json`, and never in `apps/api/Dockerfile`
   - `"start": "... --import ./app/tests/fakes/..."` → test fails; Dockerfile `COPY app/tests/fakes` or `--import` → test fails

## Out of scope

| Excluded                                                          | Why                                                                                                        |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `encryptOAuthTokens` / calling Google APIs on the person's behalf | Nothing needs Google API access; AD-003 says how to switch when something does                             |
| A migration that clears existing token columns                    | Production has none (Changes underneath); the user chose "No migration"                                    |
| Verifying the ID token signature or a `nonce`                     | The ID token arrives over TLS straight from Google's token endpoint (google-login.md, O1 notes); not asked |
| Unit tests of the fake itself                                     | Criterion 4's strong case proves the fake's check end to end                                               |

## Assumptions

| Assumption                                        | Chosen default                                                 | Rationale                                                                                                                                                                                         | Confirmed? |
| ------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| The refusal code for a PKCE mismatch              | `try_again`                                                    | AD-002 (user chose "Short Buzzy list (Recommended)", 2026-12-05) fixes four codes; a mismatch is "any other failure", as a refused code already is                                                | y          |
| The hook covers every provider, not only `google` | Null the three token keys on every account write, any provider | `credential` rows never hold tokens, so the write changes nothing there; a future provider is covered by default; a provider check would need `providerId`, which an update does not always carry | y          |

**Open questions:** none - all resolved or logged above.

## Answers

- Q1 Google tokens in the `account` table: "Store none (Recommended)" - criteria 5, 6, 7 / AD-003 / Landing
- Q2 Rows already holding plain-text tokens: "No migration (Recommended)" - Changes underneath (stored data), Out of scope, criterion 6 example
- Q3 What must never happen: "That list is complete" - Must never rows 1–4, criteria 1–8
- Q4 Approval, with the hook covering every provider (Assumptions row 2): "Approve as written" - Assumptions row 2
- The request (from the coordinating session): "the user wants tests proving PKCE, and the stored Google tokens encrypted … Turn it on, or stop storing the tokens if the docs support that and it is simpler; justify the choice in the spec" - criteria 1–4, Landing

## Differences from the source

None - no binding visual source.

## Sources

- Review of gustapfp/buzzy-finance-monorepo#2 (`36b654b`), relayed by the coordinating session - binding - the two hardening items
- [google-login.md](google-login.md) - binding - D4 codes (AD-002), the fake (O1), routes
