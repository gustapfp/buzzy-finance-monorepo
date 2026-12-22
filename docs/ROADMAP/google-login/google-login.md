# Google login — API

|                    |                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**         | confirmed by Gustavo (owner and sole developer), 2026-12-05, in the discovery session that produced this document. It replaces `social-login.md` in this folder, confirmed 2026-09-27 |
| **Ready to plan?** | 3 slices, all clear: GoogleProvider and UsernameConfirmation with 1 default taken each; GoogleReturn since the [O1](#open) spike answered yes on 2026-12-05                           |
| **Blocks go-live** | [O2](#open): the web screens, designed by Gustavo. [O4](#open): `PUT /api/v1/user/:username` changes an email and keeps it verified, which defeats D1                                 |
| **Review**         | When the web screens of O2 ship — Gustavo (owner) signs in once with a new Google account and once with an email that already has a password account                                  |

**How to read.** From Summary to Open is the design to align on. Slices cuts the work: one section per slice, with its rules, its contract and the data that matters. The spec of each feature starts from its slice and details the rest against the code.

## Summary

Today a person can only get an account with a password, and only through the API: the web app has no authentication screen yet. `BASE_URL` is the address of this API and `WEBAPP_URL` the address of the web app; in production both are the same domain. This round builds Google sign-in in the API. A person who signs in with Google gets the same session cookie as a password login. The web screens and Microsoft sign-in are out of this round.

1. A Google return whose email Google marks verified signs the person in. Their Google `sub` is the identity from then on.
2. A new person gets a `users` row at once, with a username generated from their email and marked unconfirmed. The web asks them to keep it or change it, once.
3. An existing account with that email is attached. If that account was never activated, Google proves who owns the email: its password login is deleted.
4. Every refusal writes nothing and sends the browser to `WEBAPP_URL/login`.

**What is expensive to get wrong:** which `users` row a Google identity attaches to ([D1](#d1--verified-email-attaches), [D2](#d2--google-takes-over-an-unactivated-account)). A wrong attach hands one person's finances to another, and Buzzy is about to hold bank data. Second: the callback path registered at Google ([D5](#d5--fixed-paths)). Changing it fails every login until the Cloud Console matches.

## Context and problem

**Where the project is.** In active construction. The API has password sign-up, activation, login and logout on Better Auth 1.7.6. The web app is one placeholder page. The only accounts are test and localhost ones.

**What this piece was promised to make possible.** `docs/ROADMAP/M2/todo.md` item M2I29 commits sign-in with Google and Microsoft. Gustavo confirmed it on 2026-09-27 and narrowed it to Google, API only, on 2026-12-05. The web login screen he is about to design needs these routes to call.

**Why the earlier plan is replaced, not followed.** Read against the code, two of its decisions fail:

- **The state cookie.** The plan kept OAuth state in the database only. Better Auth 1.7.6 also sets a signed `state` cookie and refuses the callback without it. The API sets every cookie `SameSite=Strict`, so the browser drops that cookie on the return from Google, and every callback would fail. [D6](#d6--state-cookie-is-lax) fixes it.
- **No `users` row before a username.** Better Auth's callback can be stopped before it writes the user, but then it refuses with `signup_disabled` and discards the profile. Holding the profile until a username arrives and resuming later is code the library does not have. Gustavo chose a generated username and a `users` row at the callback instead ([D3](#d3--new-person-gets-a-generated-username)).

**What this reuses.** The session cookie, the 30-day slide and `users.permission` from password login, all unchanged. Not reused: the activation email, since Google already proved the email.

## How we will know it worked

| What to watch                                   | Target                                                                             | How to measure                                                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| A new person and an existing person both get in | At the review, both of Gustavo's tries end on `WEBAPP_URL` with the session cookie | A row in `account` with `provider_id` `google` for each try, and a row in `session`                      |
| A Google return never creates a second account  | Zero `users` rows sharing an email                                                 | `users.email` is unique: the database refuses the second row, and the return lands on `WEBAPP_URL/login` |

**Signs it is going wrong:**

- An activation email arrives for a Google sign-in. In dev, MailCatcher shows it.
- A refused return lands anywhere other than `WEBAPP_URL/login`.
- A person signs in with Google and lands on someone else's username.

## Scope

**In**

- Google as a sign-in provider: the start route, the callback, and the four outcomes of a return.
- The generated username and the route that confirms or changes it.
- Taking over a never-activated account whose email Google verifies.
- The Google Cloud client and where its secret lives in dev, CI and production.

**Out**

| Left out                                                                         | Why / where it lands                                                                        |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Web screens: Google button, username confirmation, refusal landing               | Designed by Gustavo ([O2](#open)). This document fixes only where the API sends the browser |
| Microsoft sign-in                                                                | Still M2I29, a later round. The contract here does not change when it arrives               |
| Web screens for password sign-up, activation and login                           | A separate roadmap item. They do not exist today                                            |
| Changing a confirmed username                                                    | Perfil, the profile tab of the design system, later                                         |
| One Tap, ID-token sign-in, mobile clients                                        | Nothing asks for them                                                                       |
| Google scopes beyond `openid email profile`, refresh tokens, hosted-domain limit | Buzzy signs in and stops. Any Google account works                                          |
| The Google photo in `users.image`                                                | Not shown anywhere                                                                          |
| Setting a password on a Google-only account                                      | `PUT /api/v1/user/:username` still updates a password only on a `credential` account        |

**Unchanged** (so nobody hunts): `POST /api/v1/user`, `PATCH` and `POST /api/v1/user/activate`, `POST /api/v1/session/login`, `DELETE /api/v1/session/logout`. `PUT /api/v1/user/:username` is unchanged by this round; it requires the owner's session since [O3](#open), and go-live waits on [O4](#open). The session cookie name, its 30-day slide and `SameSite=Strict`. `users.username` and `users.email` stay required and unique. The activation link `WEBAPP_URL/register/activate?token=…`.

## How it works

### Overview

```mermaid
flowchart LR
  W[Web login screen<br/>O2] -->|full navigation| S[GET /api/v1/session/login/google]
  S -->|302| G[Google consent]
  G -->|302| C["/api/auth/callback/google"]
  C -->|verified email| H[WEBAPP_URL<br/>session cookie set]
  C -->|refused| L[WEBAPP_URL/login<br/>no cookie]
  H --> U[GET /api/v1/user]
  U -->|username unconfirmed| P[PATCH /api/v1/user<br/>keep or change]
```

1. The web navigates the whole page to the start route. It is not a background request.
2. The API stores the OAuth state and sends the browser to Google.
3. Google sends the browser back to the callback on this API.
4. The callback signs the person in and lands on `WEBAPP_URL`, or refuses and lands on `WEBAPP_URL/login`.
5. The web reads `GET /api/v1/user`. An unconfirmed username shows the confirmation screen, which calls `PATCH /api/v1/user`.

In production `BASE_URL` and `WEBAPP_URL` are the same origin, and Caddy already sends `/api/*` to the API. In dev the callback is on `http://localhost:8080`.

### Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Unactivated: password sign-up
  [*] --> UsernameUnconfirmed: first Google return
  Unactivated --> Active: activation link
  Unactivated --> UsernameUnconfirmed: Google return, password login deleted (D2)
  UsernameUnconfirmed --> UsernameUnconfirmed: Google return signs in
  UsernameUnconfirmed --> Active: PATCH /api/v1/user
  Active --> Active: Google return attaches or signs in
```

Only Unactivated has no session. UsernameUnconfirmed has a session and `permission` `["create:session:own"]`. Showing the confirmation screen is the web's job; no other route refuses an unconfirmed username.

### Data model

```mermaid
erDiagram
  users ||--o{ account : "signs in with"
  users ||--o{ session : has
```

| Record                    | Role                                                                                | New?                                       | Detail in                     |
| ------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------- |
| `users`                   | The person                                                                          | gains `username_confirmed_at`              | [GoogleReturn](#googlereturn) |
| `account`                 | One way of signing in: `credential` (password) or `google`                          | gains unique (`provider_id`, `account_id`) | [GoogleReturn](#googlereturn) |
| `verification`, `session` | OAuth state: the trip to Google must end within 5 minutes; the session cookie's row | exist                                      | —                             |

### Vocabulary

| Term                    | Means                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| **Google return**       | The browser arriving at `/api/auth/callback/google` after Google                                    |
| **Generated username**  | The username Buzzy proposes from the email, before the person confirms it                           |
| **Unactivated account** | A `users` row from password sign-up whose activation link was never used: `email_verified` is false |
| **Active account**      | A `users` row whose email is verified and whose username is confirmed                               |

### Heavier alternative

No `users` row until the person picks a username: the profile waits elsewhere and the browser carries a short-lived token to a username screen. This was the 2026-09-27 plan.

- **Why not now:** the library can stop its callback before writing the user, but cannot hold the profile and resume once a username arrives; that needs a second, custom sign-up path. An abandoned sign-up costs one row among at most 10 people, and the next login asks again.
- **When it wins:** open public sign-up, where abandoned rows pile up or a generated username could offend before anyone sees it.
- **What this design does not survive:** a rule that every stored username was typed by a person.

## Key decisions

These are the decisions that are hard to reverse. Slices cite them by code and name.

|     | Decision                                 | Slices it affects                  |
| --- | ---------------------------------------- | ---------------------------------- |
| D1  | Verified email attaches                  | GoogleReturn                       |
| D2  | Google takes over an unactivated account | GoogleReturn, UsernameConfirmation |
| D3  | New person gets a generated username     | GoogleReturn, UsernameConfirmation |
| D4  | A refusal writes nothing                 | GoogleReturn                       |
| D5  | Fixed paths                              | GoogleProvider, GoogleReturn       |
| D6  | State cookie is Lax                      | GoogleReturn                       |
| D7  | Google `sub` is the identity             | GoogleReturn                       |
| D8  | PKCE is proven by the suite              | GoogleReturn                       |
| D9  | No provider token is stored              | GoogleReturn                       |

### D1 — Verified email attaches

**Rule.** A Google return whose email Google marks verified attaches to the `users` row with that email, case-insensitively, when that row has no Google identity yet. An active account keeps its username and password. An empty `permission` becomes `["create:session:own"]`. No activation email is sent.

**Consequence.** One person has one `users` row whatever way they sign in.

### D2 — Google takes over an unactivated account

**Rule.** When that row is an unactivated account, the Google return still attaches. Its `credential` account, the password login, is deleted; `email_verified` becomes true and the username becomes unconfirmed. These four changes happen together or not at all.

**Consequence.** Somebody who registered another person's email with their own password cannot log in after the owner signs in with Google, provided nobody can write a password or an email without a session ([O3](#open)).

**Careful.** Better Auth refuses this attach by default. Simply turning that refusal off keeps the password, which is the hole this rule closes. Emptying the password column is not enough: `PUT /api/v1/user/:username` writes a password onto any existing `credential` row.

**Amended 2026-12-05 by Gustavo (owner), while planning GoogleReturn.** Better Auth attaches an account outside any transaction, so "together or not at all" cannot hold for the attach itself. The password delete, the verified email and the unconfirmed username commit together in one transaction first; the attach follows. If the attach then fails, the password is already gone and the owner's next Google return attaches by D1. The order never leaves the password beside the Google identity. Plan: [google-return.task.md](google-return.task.md).

### D3 — New person gets a generated username

**Rule.** A verified email unknown to `users` creates the `users` row in the callback, with `permission` `["create:session:own"]` and `email_verified` true. The username is the email's local part, cut at the first `+`, with every `.` removed, in lower case, and shortened so that it and any suffix fit the 30 characters of `users.username`. One taken, compared case-insensitively as `POST /api/v1/user` does, gets the first free number appended: `gustavopereira`, then `gustavopereira2`. It is stored as unconfirmed.

**Consequence.** No step stands between Google and a session. The person confirms or changes the username once, from a screen the web shows.

**Careful.** Better Auth writes Google's display name into `users.username` by default. That name is not unique and not a username. Do not let it through.

**Amended 2026-12-22 by [invite-only.md D2](invite-only.md#d2--only-the-invite-route-creates-a-user).** The callback no longer creates a `users` row: a verified email unknown to `users` is refused with `not_invited` (D4) and writes nothing. The generated username, by the same rule, is made by the invite route, `POST /api/v1/invitations`, when Gustavo invites the email; the first Google return takes that pending row over by D2 and gets `["create:session:own"]` there. Built by [invite-only.task.md](invite-only.task.md) S4 on branch `M2I29-invite-only`.

### D4 — A refusal writes nothing

**Rule.** A return with no email, with `email_verified` false, with consent denied, or with an invalid state writes nothing on `users`, `account` or `session`. The browser lands on `WEBAPP_URL/login`, with an error code the screen can show.

**Codes (decided 2026-12-05 by Gustavo, owner).** The screen gets exactly one of `access_denied` (consent denied), `email_not_verified` (no email, or not verified), `account_conflict` (the row already holds another Google `sub`, D7) and `try_again` (everything else, a state problem or a lost race included), never the library's own codes.

**Consequence.** No refusal reaches the library's own error page: the library's general error address points at `WEBAPP_URL/login` too, because a missing state never reaches the per-trip one.

**Careful.** The library writes a new person's `users` and `account` rows in one transaction, but attaches and creates the session outside it. A failure after the rule's checks may leave an attached `account` with no session; that is safe, since the person retries and signs in by `sub`.

**Amended 2026-12-22 by [invite-only.md D2](invite-only.md#d2--only-the-invite-route-creates-a-user).** `not_invited` is the fifth code: a verified email that has no `users` row lands on `WEBAPP_URL/login?error=not_invited` and writes nothing. An unverified email with no row still gets `email_not_verified`, which is checked first. Built by [invite-only.task.md](invite-only.task.md) S4 on branch `M2I29-invite-only`.

### D5 — Fixed paths

**Rule.** The browser starts at `GET /api/v1/session/login/google`. Google returns to `{BASE_URL}/api/auth/callback/google`, and that is the only library route mounted. `baseURL` stays `BASE_URL`.

**Consequence.** Google's Cloud Console holds one redirect URI per environment, matching exactly: scheme, case and trailing slash. Changing the path means changing every environment's console entry first.

**Careful.** The Better Auth samples use `localhost:3000` and `BETTER_AUTH_URL`. Copying either fails with `redirect_uri_mismatch`.

### D6 — State cookie is Lax

**Rule.** The OAuth `state` cookie is `SameSite=Lax`. Every other cookie, the session one included, stays `Strict`. The library's state-cookie check stays on.

**Consequence.** The browser sends the state cookie back on the top-level navigation from Google, and the callback can verify the trip started here.

**Alternative.** Skipping the state-cookie check also works, and loses the protection against a callback someone else started.

### D7 — Google `sub` is the identity

**Rule.** An `account` row is unique on (`provider_id`, `account_id`), and `account_id` is Google's `sub`. A later return finds the person by `sub`, not by email. A `users` row holds at most one Google identity: a return with a different `sub` and the same email is refused.

**Consequence.** A person who changes their Google email still lands on their own row. `users.email` is not updated from Google. A recycled Google address, a new `sub` on an old email, does not open the old owner's account.

**Careful.** The library matches an existing link on provider and `sub` together, and would add a second Google row for the same email. The new unique constraint does not stop that; the refusal is this design's own.

### D8 — PKCE is proven by the suite

Added 2026-12-11 after the review of gustapfp/buzzy-finance-monorepo#2. Plan: [pkce-token-storage.task.md](pkce-token-storage.task.md).

**Rule.** Every Google trip uses PKCE with `S256`. Better Auth does the work. The start URL carries `code_challenge`, the verifier stays in the state's `verification` row, and the code exchange sends `code_verifier`. The API suite fails if any of the three is missing. Like Google, the test fake refuses a code bound to a challenge unless `code_verifier` hashes to it, and `signInWithGoogle` binds every code to its own start. So each sign-in test also proves PKCE. A mismatch ends on `try_again` (D4).

**Consequence.** A library upgrade or a config change that drops PKCE fails the suite. Without `code_verifier`, 24 tests fail (checked 2026-12-11 by removing `code_verifier` from the installed library).

**Careful.** The library only adds `code_verifier` when it has one (`@better-auth/core` `validate-authorization-code.mjs`), so nothing at runtime would notice a missing verifier. Only the suite does.

### D9 — No provider token is stored

Added 2026-12-11. Plan: [pkce-token-storage.task.md](pkce-token-storage.task.md).

**Rule.** `account.access_token`, `refresh_token` and `id_token` are always `NULL`. Two hooks in `apps/api/app/api/utils/auth.ts`, `databaseHooks.account.create.before` and `update.before`, write `NULL` to all three on every account write. Nothing in Buzzy reads them after sign-in.

**Consequence.** A database dump or backup holds no Google bearer token and no ID token (email, name, picture). Rows stored before this change hold plain tokens, and they are cleared at that person's next Google sign-in. Production has no such rows: the deploy job never ran before this change, so no migration.

**Alternative.** `account.encryptOAuthTokens: true` was rejected. In Better Auth 1.7.6 it encrypts `access_token` and `refresh_token` only, and stores `id_token` in plain text. It also keeps data nobody reads, and ties every stored token to `BETTER_AUTH_SECRET` rotation. A feature that later calls Google APIs on the person's behalf turns it on and drops these hooks.

## Open

What needs somebody before this can ship. Defaults taken are in their slices.

| Item                                                                                                                                                                                                                                                                                                                    | Where it stands                                                                                                                                                                                                                                                                                                                                                                                                                               | Blocks                                                   | Where                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------- |
| O1 — How the API test suite drives a Google return without calling Google                                                                                                                                                                                                                                               | answered 2026-12-05: a test-only fake of the token endpoint, preloaded into the API process                                                                                                                                                                                                                                                                                                                                                   | nothing                                                  | [GoogleReturn](#googlereturn)      |
| O2 — Web screens: the Google button, the username confirmation, the landing after a refusal                                                                                                                                                                                                                             | needs design, by Gustavo (owner)                                                                                                                                                                                                                                                                                                                                                                                                              | go-live of Google login for people; no slice's spec here | [Scope](#scope)                    |
| O3 — `PUT /api/v1/user/:username` changes any user's email, username or password without a session. It predates this design and also exposes password accounts                                                                                                                                                          | resolved 2026-12-05 by gustapfp/buzzy-finance-monorepo#1 (`0cf9ec0`): 401 without a session, 403 for another user's username                                                                                                                                                                                                                                                                                                                  | nothing                                                  | [GoogleReturn](#googlereturn)      |
| O4 — `PUT /api/v1/user/:username` changes `users.email` and leaves `email_verified` true (`UPDATE_USER_STATEMENT`). Someone sets an address they do not own, and D1 attaches the real owner's Google return to their row. Fix: an email change resets `email_verified` and sends the activation link to the new address | decided 2026-12-05 by Gustavo (owner): fix it as its own item and pull request, outside this round. The fix proposed here is replaced by [invite-only.md](invite-only.md) D5: it would let D2 hand the row to the new address's owner. Closed 2026-12-22 on branch `M2I29-email-change` by [invite-only.task.md](invite-only.task.md) S1: the PUT answers 422 to any body with the key `email`, and `UPDATE_USER_STATEMENT` no longer sets it | go-live of GoogleReturn, whose D1 depends on it          | [D1](#d1--verified-email-attaches) |

## Slices

| Slice                                         | Delivers                                                                        | Status                  |
| --------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------- |
| [GoogleProvider](#googleprovider)             | A Google client per environment and the two secrets the API reads               | clear — 1 default taken |
| [GoogleReturn](#googlereturn)                 | The start route and the callback: sign in, attach, take over, create, or refuse | clear                   |
| [UsernameConfirmation](#usernameconfirmation) | The person keeps or changes the generated username, once                        | clear — 1 default taken |

**Order:** GoogleProvider → GoogleReturn → UsernameConfirmation. The O1 spike runs alongside GoogleProvider. Until O2 ships, the routes are live in production but nothing links to them, which may be released.

**Already handled by existing code** (not a task):

- Reading the signed-in person → `GET /api/v1/user`.
- Logout of a Google session → `DELETE /api/v1/session/logout`.

**Left to the spec** (derivable from the repository, all as `users` does them): feature folder layout, error bodies, snake_case response fields, ISO dates, migration style, tests.

---

### GoogleProvider

> **Delivers:** a Google OAuth client for each environment, and `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` where the API reads them.
> **Status:** clear — 1 default taken · **Applies:** D5 (Fixed paths) · **Depends on:** nothing

**Behaviour**

| Situation  | What exists                                                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google     | One OAuth client of type Web application. Authorized redirect URIs: `http://localhost:8080/api/auth/callback/google` and `https://{DOMAIN}/api/auth/callback/google`, where `DOMAIN` is the production domain in the VPS `.env` |
| Production | Both values in the VPS `.env`, listed in `infra/prod/.env.example` and passed to the API in `infra/prod/compose.yaml`                                                                                                           |
| Dev        | The real values in a gitignored file next to the committed `apps/api/.env.development`                                                                                                                                          |
| CI         | Placeholder values in the committed `apps/api/.env.development`. CI never calls Google ([O1](#open))                                                                                                                            |

**Open — defaults taken**

1. Where the dev secret lives. **Default: a gitignored `apps/api/.env.development.local`, loaded after `.env.development` only when it exists, so CI runs without it.** Today the API scripts load `.env.development` alone. The monorepo commits `.env.development` on purpose and forbids a real secret in it; the 2026-09-27 plan predates that rule, and CI no longer has a `TEST_ENV` secret. Both new variables are listed in `apps/api/CLAUDE.md`, as the repository rule asks.

---

### GoogleReturn

> **Delivers:** the start route and the callback, with each outcome of a Google return.
> **Status:** clear (O1 answered) · **Applies:** D1 (Verified email attaches), D2 (Google takes over an unactivated account), D3 (New person gets a generated username), D4 (A refusal writes nothing), D5 (Fixed paths), D6 (State cookie is Lax), D7 (Google `sub` is the identity) · **Depends on:** GoogleProvider

**Behaviour**

| Situation                                                                                                | What happens                                                                                       | Response                                     |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Email unknown, Google marks it verified                                                                  | New `users` row with a generated, unconfirmed username; one `account` row; no activation email. D3 | 302 `WEBAPP_URL`, session cookie             |
| Email on an active account                                                                               | One `account` row attached; username and password unchanged. D1                                    | 302 `WEBAPP_URL`, session cookie             |
| Email on an unactivated account                                                                          | `account` attached, password login deleted, username unconfirmed, `email_verified` true. D2        | 302 `WEBAPP_URL`, session cookie             |
| The same Google `sub` again                                                                              | A new session; nothing else changes. D7                                                            | 302 `WEBAPP_URL`, session cookie             |
| No email, email not verified, consent denied, state invalid, or the row already has another Google `sub` | Nothing written. D4, D7                                                                            | 302 `WEBAPP_URL/login?error=…`, no cookie    |
| Two first returns for the same new email at once                                                         | One `users` row. The other return is refused and the person tries again                            | 302 `WEBAPP_URL/login?error=…` for the loser |

**Contract**

- `GET /api/v1/session/login/google` → `302` to Google — the web, as a full-page navigation.
- `GET /api/auth/callback/google` → `302` as above — Google.
- `GET /api/v1/user` gains `username_confirmed_at`, an ISO date or null — the web. This adds a field to a shipped response.
- Google, read in this slice: the authorization code exchange and the ID token's `sub`, `email` and `email_verified` claims, with the library's default scopes `openid email profile`.

**Data**

| Field or constraint                                 | What it means                                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `users.username_confirmed_at`                       | Null means a generated username nobody confirmed yet. Existing rows and password sign-ups count as confirmed |
| `account` unique (`provider_id`, `account_id`)      | One Google identity belongs to one person. D7                                                                |
| `account.access_token`, `refresh_token`, `id_token` | Always `NULL`: no provider token is stored. D9                                                               |

**Flow**

```mermaid
sequenceDiagram
  participant B as Browser
  participant API
  participant G as Google
  participant DB
  B->>API: GET /api/v1/session/login/google
  API->>DB: state in verification
  API-->>B: 302 to Google · state cookie (Lax)
  B->>G: consent
  G-->>B: 302 to /api/auth/callback/google
  B->>API: callback with code, state and the state cookie
  alt state invalid, consent denied, no email, email not verified, or another sub on that email
    API-->>B: 302 WEBAPP_URL/login — nothing written
  else sub already attached
    API->>DB: session
    API-->>B: 302 WEBAPP_URL — session cookie
  else email on users
    API->>DB: account · if unactivated, together: delete password login, email verified, username unconfirmed · permission if empty
    API->>DB: session
    API-->>B: 302 WEBAPP_URL — session cookie
  else email unknown
    API->>DB: BEGIN · users with generated username · account · COMMIT
    alt another return stored that email first
      API-->>B: 302 WEBAPP_URL/login — nothing written
    else
      API->>DB: session
      API-->>B: 302 WEBAPP_URL — session cookie
    end
  end
```

**Spike**

- Spike O1: can the API test suite reach the callback with a fake Google? Better Auth's Google provider has Google's token address built in, and the suite runs the API as a separate process, so nothing can be stubbed in-process.
  - If the token exchange can be pointed at a local fake started by the test compose file, as MailCatcher is today, the suite tests the real callback.
  - If not, the suite tests the four outcomes below the callback, and the real trip is only checked by hand at the review.
- It stops after one afternoon, or once one of the two answers is written here.

**Spike O1 — answer (2026-12-05): yes, the suite tests the real callback.** No compose service is needed.

- In the callback, the only call that leaves the API is the code exchange: a `POST` to `https://oauth2.googleapis.com/token`. It goes through `betterFetch`, which reads `globalThis.fetch` on every call (`@better-fetch/fetch` `getFetch`). The ID token in the answer is decoded, not signature-checked (`google.mjs` `getUserInfo` uses `decodeJwt`), as OpenID Connect allows for a token received directly from Google. Google's keys address is read only by ID-token sign-in, which this design leaves out.
- So the fake is a preload module that only the `test` and `watch` scripts load into the API process (`tsx … --import <fake> app/api/server.ts`). It answers that one address and passes every other request to the real `fetch`. `dev` and `start` never load it.
- The test picks the Google claims (`sub`, `email`, `email_verified`) by sending them as the authorization code, base64url JSON; the fake turns the code into the ID token. The fake keeps no state, so tests stay independent.
- Since 2026-12-11 (D8), the code may also carry `code_challenge`, the challenge read from the start's `Location`. The fake then refuses the exchange with `invalid_grant` unless `code_verifier` hashes to it, as Google does.
- The test drives the start route, reads `state` from the `Location` to Google and the state cookie, then calls `/api/auth/callback/google?code=…&state=…` with that cookie. Consent denied is `?error=access_denied&state=…`.
- Proved with a throwaway script on Better Auth 1.7.6 and the dev Postgres: start 200, callback 302 to the callback URL with the session cookie, one `account` row with `provider_id` `google`, one `session` row, and a forged `state` refused with `state_mismatch`. It also showed D3's "Careful": Google's display name landed in `users.username`.
- What the suite cannot check: the real Google consent screen and the redirect URI registered in the Cloud Console. The review in the header covers both.

---

### UsernameConfirmation

> **Delivers:** the person keeps or changes the generated username, once.
> **Status:** clear — 1 default taken · **Applies:** D2 (Google takes over an unactivated account), D3 (New person gets a generated username) · **Depends on:** GoogleReturn

**Behaviour**

| Situation                                                 | What happens                                 | Response                    |
| --------------------------------------------------------- | -------------------------------------------- | --------------------------- |
| Unconfirmed, sends the same username, or it in other case | Confirmed; not a conflict with their own row | 200 the user                |
| Unconfirmed, sends a free username                        | Username changed and confirmed               | 200 the user                |
| The username belongs to someone else                      | Nothing changes                              | 422, as `POST /api/v1/user` |
| Already confirmed                                         | Nothing changes                              | 409                         |
| No session                                                | Nothing changes                              | as `GET /api/v1/user`       |

**Contract**

- `PATCH /api/v1/user` `{ username }` → `200` the signed-in user — the web's confirmation screen. It acts only on the session's own user.

**Alternatives considered**

- `PATCH /api/v1/user/:username` — loses: the session already names the user, and a username in the path invites copying `PUT /api/v1/user/:username`, which checked no session until [O3](#open) was fixed.

**Open — defaults taken**

1. Changing a username after it is confirmed. **Default: refused here (409).** Renaming belongs to Perfil, the profile tab, later.

## References

- `docs/ROADMAP/M2/M2I29/social-login.md` — the 2026-09-27 plan this replaces. Microsoft's Entra setup in it is still the starting point for the later round.
- `docs/ROADMAP/M2/M2I27/authentication.md` — password, session and activation.
- `docs/user-journeys.md` — lists this as planned and nothing there depends on it.
- Better Auth 1.7.6 as installed in `apps/api`, read 2026-12-05: `dist/state.mjs` sets and checks the signed `state` cookie even with database state; `dist/cookies/index.mjs` lets one cookie override `defaultCookieAttributes`; `dist/oauth2/link-account.mjs` refuses to attach to a locally unverified email by default, refuses sign-up with `signup_disabled`, and wraps only user and account creation in a transaction; `dist/db/with-hooks.mjs` lets a hook stop a write; `@better-auth/core` `social-providers/google.mjs` maps Google's `name` to the user's name and has Google's endpoints built in.
- [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), read 2026-12-05 — `email` and `email_verified` come only with the `email` scope; use `sub`, never `email`, as the identifier; the redirect URI must match a registered one exactly or fails with `redirect_uri_mismatch`. No deprecation notice for the server-side code flow.
