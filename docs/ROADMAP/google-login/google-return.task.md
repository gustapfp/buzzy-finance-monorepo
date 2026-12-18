# GoogleReturn and UsernameConfirmation

**Approved**: 2026-12-06 - user: "Approve the plan"

> Build this with **tlc-implement**. Every criterion becomes a check with a proof; nothing under
> the open questions is settled while building.

Slices 2 and 3 of 3 of [google-login.md](google-login.md) (M2I29), planned together because the second confirms what the first creates. It applies D1 to D7; D2 is amended below. It builds on [google-provider.task.md](google-provider.task.md), which gives the API its Google client.

## Problem

A person can get a Buzzy account only with a password, through `POST /api/v1/user`, an activation email and `POST /api/v1/session/login`. The web login screen Gustavo is designing has no route to send someone through Google. Each new person types a username and waits for an email before their first session.

Two things make the plain library default unsafe here. A password account registered by someone who does not own the email stays unactivated, and an attach that kept its password would let that person in after the owner signs in with Google. And Better Auth would write Google's display name, not unique and not a username, into `users.username`. The source gives no usage evidence: only test and localhost accounts exist.

When this ships, a person signs in with Google in one trip and lands on `WEBAPP_URL` with the same session cookie as a password login. A new person gets a generated username they confirm or change once. An existing person keeps their account and username. Every refusal lands on `WEBAPP_URL/login` with one of four codes the screen can show.

## Shape

This reuses Better Auth's OAuth callback, its state check and its session creation, the session cookie and its 30-day slide, `users.permission`, and the users feature's taken-username check. Every rule that changes an outcome runs in the API process the suite drives over HTTP: the database hooks in `createAuth`, the callback wrapper that maps refusals, and the users model for `PATCH`. The suite reaches the real callback through the O1 fake of Google's token endpoint (door 6).

1. The web navigates to `GET /api/v1/session/login/google` -> the `session` feature (exists) -> `auth.api.signInSocial` with `callbackURL` = `WEBAPP_URL` and `errorCallbackURL` = `WEBAPP_URL/login`; the library stores the OAuth state in `verification` and answers 302 to Google with the state cookie, now Lax (door 5)
2. Google sends the browser to `GET /api/auth/callback/google` -> `server.ts` (exists) mounts the library's handler on that one path (door 3), through a wrapper that refuses a state whose `verification` row is older than 5 minutes (Better Auth alone allows 10; the browser drops the state cookie after 5) and rewrites any refusal to the login page with one of four codes (door 4)
3. The library checks the state and its cookie, exchanges the code at Google's token endpoint, and reads `sub`, `email` and `email_verified` from the ID token
4. `createAuth` (exists) gains database hooks and linking options: a new user is refused without a verified email, or created with a generated, unconfirmed username and `["create:session:own"]`; an attach is refused when the row already holds another Google `sub`; an attach to an unactivated account first deletes its password login, verifies the email, unconfirms the username and fills an empty permission, in one transaction
5. The library writes the `account` row (door 2) and the `session` row, sets the session cookie (`SameSite=Strict`, unchanged) and answers 302 to `WEBAPP_URL`
6. The web reads `GET /api/v1/user` (exists), which now returns `username_confirmed_at` (door 1); when it is null the web shows the confirmation screen, which calls `PATCH /api/v1/user` -> the `users` feature (exists) -> confirms or changes the session user's username

```mermaid
sequenceDiagram
    participant W as Web
    participant S as session
    participant G as Google
    participant X as server.ts
    participant A as createAuth
    participant D as Postgres
    participant U as users
    W->>S: 1. GET /api/v1/session/login/google
    S->>D: 1. OAuth state in verification
    S-->>W: 1. 302 Google, state cookie Lax
    W->>G: consent
    G-->>X: 2. GET /api/auth/callback/google?code&state
    X->>G: 3. code exchange
    X->>A: 4. hooks: refuse, generate username, take over
    A->>D: 4. D2 transaction, then 5. account and session
    X-->>W: 5. 302 WEBAPP_URL, session cookie Strict
    X-->>W: 2. or 302 WEBAPP_URL/login?error=code
    W->>U: 6. GET /api/v1/user, then PATCH /api/v1/user
    U->>D: 6. username, username_confirmed_at
```

**Changes underneath**

| Front       | What changes                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| domain      | an **active account** was a verified email; now it is a verified email and a confirmed username. Nothing branches on it in the API: no route refuses an unconfirmed username. The web (O2) branches on `username_confirmed_at`                                                                                                                                                                                                            |
| domain      | a `users` row can now have no `credential` account: Google-only people, and unactivated accounts Google took over. `POST /api/v1/session/login` answers 401 for them, as for a wrong password. `PUT /api/v1/user/:username` with a password updates no row for them, as the design's Out list says                                                                                                                                        |
| stored data | every `users.email` is lowercased and becomes unique case-insensitively (door 8); a migration fails if two rows differ only in case, which the app has refused since its first sign-up check. `users.username_confirmed_at` is backfilled from `created_at` for every existing row, in the migration. `account` gains a unique constraint; every existing row is a `credential` row with the user id as `account_id`, so nothing collides |
| readers     | `GET /api/v1/user` gains `user.username_confirmed_at`. `POST /api/v1/user` and activation are unchanged: their rows get the creation time from the column default. `GET /api/v1/user/:username` and `PUT /api/v1/user/:username` do not show or change the column                                                                                                                                                                         |
| readers     | the web landing after the callback: the browser most likely withholds the `Strict` session cookie on the first request to `WEBAPP_URL`, because that navigation started at Google, and sends it on the page's own requests. A web page that reads the session on the server for that first request would see nobody. This is O2's to design around, and the review checks it                                                              |

```mermaid
erDiagram
    users ||--o{ account : "signs in with"
    users ||--o{ session : has
    verification
```

New: `users.username_confirmed_at` (door 1); unique (`provider_id`, `account_id`) on `account` (door 2); unique `LOWER(email)` on `users` (door 8). No new entity or relation.

```mermaid
stateDiagram-v2
    [*] --> Unactivated: password sign-up
    [*] --> UsernameUnconfirmed: first Google return, verified email unknown
    Unactivated --> Active: activation link
    Unactivated --> UsernameUnconfirmed: Google return, password login deleted first (D2)
    UsernameUnconfirmed --> UsernameUnconfirmed: Google return with the same sub
    UsernameUnconfirmed --> Active: PATCH /api/v1/user
    Active --> Active: Google return attaches or signs in
```

## Surface

| Route                              | In                                                 | Out                                                                                                                                           | Status                                                                   | Who                                                                                           |
| ---------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `GET /api/v1/session/login/google` | nothing                                            | `Location` on `accounts.google.com`; state cookie `SameSite=Lax`                                                                              | `302`; another method `405`                                              | anyone, as a full-page navigation                                                             |
| `GET /api/auth/callback/google`    | `code`, `state` or `error` query, the state cookie | `Location` `WEBAPP_URL` with the session cookie, or `WEBAPP_URL/login?error=<access_denied, email_not_verified, account_conflict, try_again>` | `302` always                                                             | Google's redirect; a forged or replayed call gets `302` to `WEBAPP_URL/login?error=try_again` |
| `GET /api/v1/user` (changed)       | session cookie                                     | `user` gains `username_confirmed_at`: ISO string or null                                                                                      | `200`; no session `401` (unchanged)                                      | the signed-in person                                                                          |
| `PATCH /api/v1/user`               | `{ "username": string }`                           | `{ username, email, permission, username_confirmed_at, updated_at }`                                                                          | `200`; taken or invalid `422`; already confirmed `409`; no session `401` | the signed-in person, on their own row only                                                   |

## Landing

| One-way door                     | Literal shape                                                                                                                                                                                                                         | Alternative rejected                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. `users.username_confirmed_at` | `timestamptz`, nullable, default `timezone('utc', now())`; the migration sets it to `created_at` on every existing row; a Google-created row and a D2 takeover write null. `down = false`, as every migration here                    | a boolean `username_confirmed`: loses when it happened, which Perfil will want. A default of null: password sign-ups would then show the confirmation screen  |
| 2. One Google identity per row   | unique constraint on `account` (`provider_id`, `account_id`) (D7)                                                                                                                                                                     | unique (`user_id`, `provider_id`): the design's D7 keeps the "one Google identity per user" refusal in code and the database guarantee on the identity itself |
| 3. Mounted paths                 | `GET /api/v1/session/login/google` and `GET /api/auth/callback/google`, the only Better Auth path mounted; every other `/api/auth/*` answers the API's 404 (D5)                                                                       | mounting the library's whole router at `/api/auth/*`: exposes its sign-up, sign-in and session routes beside the API's own, with other rules                  |
| 4. Refusal codes                 | `WEBAPP_URL/login?error=` one of `access_denied`, `email_not_verified`, `account_conflict`, `try_again`; no other query parameter                                                                                                     | Better Auth's own codes: a long list, unclear to a person, and free to change on a library upgrade. Chosen by Gustavo, 2026-12-05                             |
| 5. State cookie                  | the library's `state` cookie (`better-auth.state`, `__Secure-` prefixed over https) with `SameSite=Lax` through `advanced.cookies.state.attributes`; every other cookie keeps `defaultCookieAttributes` `Strict` (D6)                 | `skipStateCookieCheck`: loses the protection against a callback someone else started                                                                          |
| 6. Test-only Google fake         | a preload module under `apps/api/app/tests/`, loaded with `--import` by the `test` and `watch` scripts only, answers `POST https://oauth2.googleapis.com/token`; the authorization code is base64url JSON of the ID token claims (O1) | a compose service for the fake: Better Auth's Google provider has the token address built in, so the API would still call Google                              |
| 7. `PATCH /api/v1/user`          | the route, its body `{ username }`, its 200 body and its `409` `conflict_error`                                                                                                                                                       | `PATCH /api/v1/user/:username`: the session already names the user (design, UsernameConfirmation)                                                             |

| 8. Stored emails in lower case | a second migration sets every `users.email` to `LOWER(email)` and adds the unique index `users_email_lower_unique` on `LOWER(email)`. Added 2026-12-06 from the independent verification: Better Auth finds a user by `email = lower(input)`, and rows written before sign-up moved to Better Auth kept the email as typed | refusing in `user.create.before` when a case-insensitive match exists: the person could then never sign in with Google; the library cannot be pointed at the right row |

- Nothing else in this change is hard to reverse

## Criteria

### S1: a Google return signs a person in, attaches, takes over, creates, or refuses (P1)

The start route sends the browser to Google, and the callback ends on `WEBAPP_URL` with a session or on `WEBAPP_URL/login` with a code and nothing written.

**Acceptance Criteria**

1. WHEN the browser sends `GET /api/v1/session/login/google` THEN the API SHALL answer `302` with a `Location` on `accounts.google.com` path `/o/oauth2/v2/auth` carrying `client_id`, `state` and `redirect_uri` = `BASE_URL` + `/api/auth/callback/google`, set the `better-auth.state` cookie with `SameSite=Lax` and `HttpOnly`, and store one `verification` row
2. IF `/api/v1/session/login/google` receives a method other than GET THEN the API SHALL answer `405`
3. WHEN a return carries a verified email no `users` row holds THEN the API SHALL create one `users` row with a generated username, `username_confirmed_at` null, `email_verified` true and `permission` `["create:session:own"]`, one `account` row with `provider_id` `google` and `account_id` = `sub`, and one `session` row; answer `302` to `WEBAPP_URL` with the session cookie `SameSite=Strict`; and send no email
   - `ana@test.com`, verified → one row of each, `Location` = `WEBAPP_URL`, MailCatcher holds no message
4. The generated username SHALL be the email's local part, cut at the first `+`, with every `.` removed, in lower case, shortened so it and any suffix fit 30 characters, with the first free number from 2 appended when the name is taken, compared case-insensitively
   - `Gustavo.Pereira+bank@gmail.com` → `gustavopereira`; `gustavopereira` taken → `gustavopereira2`; `gustavopereira` and `gustavopereira2` taken → `gustavopereira3`; `GustavoPereira` taken → `gustavopereira2`; a 40-character local part → its first 30 characters; that one taken → its first 29 characters + `2`; `+bank@test.com` → `user`
5. WHEN a return carries a verified email that an active account holds, in any case, THEN the API SHALL attach one `google` `account` row and create a session, leaving `username`, `username_confirmed_at`, `email_verified`, `users.email` and the `credential` account unchanged and `permission` unchanged unless it is empty, when it becomes `["create:session:own"]` (D1), and answer `302` to `WEBAPP_URL`
   - stored `ana@test.com`, Google `ANA@test.com` → attached; the password still logs in with `200`; stored as `Ana@Test.com` before this change → attached to that row, no second row (door 8); empty `permission` → `["create:session:own"]`
6. WHEN a return carries a verified email that an unactivated account holds THEN the API SHALL delete its `credential` account, set `email_verified` true, set `username_confirmed_at` null, set `permission` to `["create:session:own"]` when it is empty, attach the `google` account and create a session; answer `302` to `WEBAPP_URL`; and the old password SHALL then get `401` from `POST /api/v1/session/login`
7. WHILE taking over an unactivated account, the API SHALL commit the `credential` delete, the verified email, the null `username_confirmed_at` and the permission in one transaction before the `google` `account` row is written (D2 as amended)
   - the `account` insert made to fail after that transaction → `302` to `WEBAPP_URL/login?error=try_again`, the `credential` row gone, `email_verified` true; the next return with the same Google identity → attached, `302` to `WEBAPP_URL`
8. WHEN a return carries a `sub` already attached THEN the API SHALL create one new session and change no `users` or `account` field other than the library's token columns, and answer `302` to `WEBAPP_URL`
   - same `sub`, Google now reports `ana.new@test.com` → signs in to the same row; `users.email` stays `ana@test.com`
9. IF a return carries no email, or `email_verified` false THEN the API SHALL write nothing on `users`, `account` or `session` and answer `302` to `WEBAPP_URL/login?error=email_not_verified`
   - unverified unknown email → refused; unverified email of an active account → refused; no `email` claim → refused
10. IF Google returns `error=access_denied` THEN the API SHALL write nothing and answer `302` to `WEBAPP_URL/login?error=access_denied`
11. IF the state is missing, unknown, already used, older than 5 minutes, or comes without its state cookie THEN the API SHALL write nothing on `users`, `account` or `session` and answer `302` to `WEBAPP_URL/login?error=try_again`
    - forged `state` → `try_again`; valid `state` without the cookie → `try_again`; the same valid `state` a second time → `try_again`
12. IF a return's email belongs to a `users` row that already holds a `google` account with a different `sub` THEN the API SHALL write nothing and answer `302` to `WEBAPP_URL/login?error=account_conflict`
    - a recycled address: row attached to `sub` A, return with `sub` B and the same email → `account_conflict`
13. WHEN two first returns for the same new email arrive at once THEN the API SHALL keep one `users` row, and the return that does not create it SHALL end on `WEBAPP_URL/login?error=try_again` or sign in to that row
14. IF any other failure ends a Google return THEN the API SHALL answer `302` to `WEBAPP_URL/login?error=try_again`, and no callback response SHALL send the browser to `/api/auth/error` or carry `error_description`
    - callback with neither `code` nor `state` → `try_again`; the token endpoint refusing the code → `try_again`
15. IF a request reaches any `/api/auth/*` path other than `GET /api/auth/callback/google` THEN the API SHALL answer `404` with the API's not-found body
    - `POST /api/auth/sign-in/social` → `404`; `GET /api/auth/get-session` → `404`; `POST /api/auth/callback/google` → `404`; `GET /api/auth/callback/Google`, `GET /api/auth/callback/google/` and `HEAD /api/auth/callback/google` → `404`
16. WHEN the signed-in person calls `GET /api/v1/user` THEN `user.username_confirmed_at` SHALL be null for a generated username, and an ISO timestamp for a password sign-up and for every row that existed before the migration
17. The `dev` and `start` scripts and the production image SHALL NOT load the Google fake; only `test` and `watch` load it

### S2: the person keeps or changes the generated username, once (P1)

`PATCH /api/v1/user` confirms the session user's username, as sent or changed, and refuses everything else without a change.

**Acceptance Criteria**

18. WHILE the session user's username is unconfirmed, WHEN they send `PATCH /api/v1/user` with their own username in any case THEN the API SHALL store the username as sent, set `username_confirmed_at`, and answer `200` with `{ username, email, permission, username_confirmed_at, updated_at }`
    - stored `gustavopereira`, sent `GustavoPereira` → `200`, `username` `GustavoPereira`, `username_confirmed_at` an ISO timestamp
19. WHILE unconfirmed, WHEN they send a username no other row holds THEN the API SHALL change and confirm it and answer `200` with the same body
20. IF the username is held by another row, compared case-insensitively THEN the API SHALL answer `422` `validation_error` for the field `username`, as `POST /api/v1/user` does, and change nothing
21. IF the username is missing, not a string, empty, or longer than 30 characters THEN the API SHALL answer `422` `validation_error` for the field `username` and change nothing
    - `""` → `422`; 30 characters → `200`; 31 characters → `422`; `{}` → `422`; `{ "username": 7 }` → `422`
22. IF the session user's username is already confirmed THEN the API SHALL answer `409` with `name` `conflict_error` and change nothing
    - a password sign-up → `409`; a Google user who already confirmed → `409`
23. IF the request has no live session THEN the API SHALL answer `401` with the same body as `GET /api/v1/user`
24. The `PATCH /api/v1/user` response SHALL NOT contain `id` or `password`

## Out of scope

| Excluded                                                                     | Why                                                               |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Web screens: the Google button, the confirmation screen, the refusal landing | O2, designed by Gustavo                                           |
| The email-change fix on `PUT /api/v1/user/:username`                         | O4, its own item and pull request; it blocks go-live of this plan |
| Microsoft sign-in                                                            | a later round of M2I29                                            |
| Linking Google from a signed-in session, unlinking it                        | nothing asks for it; the design has no link flow                  |
| Renaming a confirmed username                                                | Perfil, later; refused here with `409`                            |
| `PUT /api/v1/user/:username` confirming a username it changes                | unchanged by this round; the design lists it as unchanged         |
| One Tap, ID-token sign-in, extra scopes, refresh tokens, the Google photo    | the design's Out list                                             |
| A rate limit on the new routes                                               | no route of this API has one today                                |

## Assumptions

| Assumption                                          | Chosen default                                                                                                         | Rationale                                                                                                                                                               | Confirmed? |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Codes a refused return carries                      | four Buzzy codes: `access_denied`, `email_not_verified`, `account_conflict`, `try_again`                               | user chose "Short Buzzy list" on 2026-12-05                                                                                                                             | y          |
| D2's "together or not at all"                       | the three user-side changes commit in one transaction first, then the library attaches Google                          | user chose "Delete first, then attach" on 2026-12-05; Better Auth attaches outside any transaction, and this order never leaves the password beside the Google identity | y          |
| What `PATCH /api/v1/user` accepts                   | as `POST /api/v1/user` (taken check, case-insensitive) plus 1 to 30 characters; no format rule                         | user chose "As POST, plus 1-30 chars" on 2026-12-05                                                                                                                     | y          |
| What `PATCH /api/v1/user` returns                   | `{ username, email, permission, username_confirmed_at, updated_at }`, the user part of `GET /api/v1/user`              | user chose "The user object as GET returns it" on 2026-12-05                                                                                                            | y          |
| GoogleReturn and UsernameConfirmation in one plan   | one plan, two slices                                                                                                   | the parent session relayed Gustavo's choice "GoogleReturn + Username"; the second slice confirms what the first creates                                                 | y          |
| Casing of a confirmed username                      | stored as sent                                                                                                         | the person typed it; uniqueness stays case-insensitive                                                                                                                  | n          |
| Backfill of `username_confirmed_at`                 | `created_at` of each existing row                                                                                      | the closest true answer to when that username was chosen                                                                                                                | n          |
| A local part empty after the cut                    | `user`, then `user2`, ...                                                                                              | a username cannot be empty; Google never issues such an address in practice                                                                                             | n          |
| The start route when its own call fails             | `302` to `WEBAPP_URL/login?error=try_again`                                                                            | it is a full-page navigation, so a JSON error would show raw to the person                                                                                              | n          |
| A signed-in person who starts the Google trip again | the trip runs and creates one more session                                                                             | the design has no link flow; logout stays the way to switch                                                                                                             | n          |
| Logging a refusal                                   | one `warn` line with the library's code and the Buzzy code, no email or token                                          | the four codes hide the library's reason; this keeps it findable without personal data                                                                                  | n          |
| The envFiles check of GoogleProvider                | its parser of the scripts' flags learns to skip `--import`, in the commit that adds the fake; its claims do not change | the fake adds a flag to the `test` and `watch` commands it reads                                                                                                        | n          |

**Open questions:**

- `blocks go-live` — O4 in [google-login.md](google-login.md): an email change on `PUT /api/v1/user/:username` keeps `email_verified` true, which defeats D1. Its own item and pull request.
- `blocks go-live` — O2 in [google-login.md](google-login.md): the web screens, including how the landing reads the session (see Changes underneath).
- `blocks go-live` — the Google Cloud OAuth client and its values in the VPS `.env`, from [google-provider.task.md](google-provider.task.md).

## Differences from the source

| Source shows                                                                                                         | Product shows                                                                                                            | Confirmed  |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------- |
| D2: the attach, the password delete, the verified email and the unconfirmed username "happen together or not at all" | the delete, the verified email and the unconfirmed username commit together first; the attach follows and may fail alone | y - AD-001 |
| D4: "an error code the screen can show"                                                                              | exactly four codes                                                                                                       | y - AD-002 |

## Sources

- [google-login.md](google-login.md), slices GoogleReturn and UsernameConfirmation, D1 to D7, and the O1 answer - binding - confirmed by Gustavo 2026-12-05
- [google-provider.task.md](google-provider.task.md) - binding - the Google client this builds on
- Better Auth 1.7.6 as installed, read 2026-12-05: `api/routes/callback.mjs` (refusals go through `redirectOnError`, an `APIError` with a code thrown from a hook reaches it), `oauth2/link-account.mjs` (linking needs `requireLocalEmailVerified` off to reach an unactivated account; attach is outside any transaction; user and account creation is inside one), `db/with-hooks.mjs` (a `create.before` hook may return `false` or change the data), `cookies/index.mjs` (`advanced.cookies.state.attributes` overrides one cookie), `oauth2/state.mjs` (state cookie `state`, 5 minutes) - non-binding - shows each rule has a place to live
- Answers from Gustavo on 2026-12-05 in the session that planned these slices - binding - the four refusal codes, the D2 order, the `PATCH` rule and body
