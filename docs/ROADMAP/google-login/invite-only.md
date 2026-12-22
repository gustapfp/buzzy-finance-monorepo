# Invite-only accounts and the email-change hole

|                    |                                                                                                                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Status**         | confirmed by Gustavo (owner and sole developer): the invite list on 2026-12-16 and the email-change fix on 2026-12-05, as the two go-live items of [web-screens.md](web-screens.md). Their shape was decided 2026-12-20, in the session that wrote this file |
| **Ready to plan?** | 4 slices clear (3 with defaults taken). EmailChange is one pull request; Invitation, InvitedSignUp and GoogleInviteGate are the other                                                                                                                        |
| **Review**         | When Invitation reaches production — Gustavo (owner) runs the three tries of [How we will know it worked](#how-we-will-know-it-worked) against the production domain                                                                                         |

**How to read.** From Summary to Open is the design the team aligns on. Slices cuts the work: one section per slice, with its rules, its contract and what matters. The spec of each feature starts from its slice and details the rest against the code.

## Summary

Today anyone can create a `users` row in two ways: password sign-up through `POST /api/v1/user`, or a first Google sign-in. Any signed-in person can also change their email to someone else's and keep it verified. This design makes accounts invite-only: the admin registers an email first, and every other path either completes that registration or refuses. It does not build an admin screen, a confirmed email change or a way to remove a user.

1. The `users` table is the invite list. The admin creates a pending row with only an email, from inside the API container.
2. A Google return for an email with no row is refused with `not_invited` and writes nothing. An invited person's first Google return takes over the pending row through google-login.md D2, the takeover of an unactivated account, which already exists.
3. `POST /api/v1/user` only completes a pending invitation, and production refuses it, in the API's own code and at Caddy.
4. `PUT /api/v1/user/:username` stops accepting `email`.

**What is expensive to get wrong:** whether any path can still create a `users` row or attach someone to a row that is not theirs. Buzzy is about to hold bank data, and a wrong attach hands one person's finances to another. Second: that the invite route is reachable only without a proxy, which in production means from inside the container ([D3](#d3--the-invite-route-refuses-what-came-through-a-proxy)). An open invite route is an open sign-up.

## Context and problem

**Where the project is.** In active construction, and in production at https://buzzyfinance.com. Merging to `main` deploys. The Google button reached production on 2026-12-18 with pull request #4, before this design: today any verified Google account gets a `users` row on its first sign-in, against web-screens.md D4. On 2026-12-20 production held two `users` rows, both Google sign-ins from 2026-12-18: Gustavo and a friend. Gustavo accepted on 2026-12-20 that sign-up stays open until this ships, so no slice is a hotfix.

**What this piece was promised to make possible.** [web-screens.md](web-screens.md) D4 keeps the Google button out of production until two items ship: the invite list in the API, and the email-change hole. Both were decided as separate pull requests. The login already has copy for `not_invited`.

**What the code does today** (read 2026-12-20):

- `POST /api/v1/user` creates a password account for any email that has no row.
- A Google return for an unknown verified email creates a `users` row (google-login.md D3).
- `PUT /api/v1/user/:username` writes a new `users.email` and leaves `email_verified` untouched. A person can take an address they do not own, and the real owner's Google return then attaches to their row (google-login.md D1).
- The fix google-login.md proposed for that hole, which resets `email_verified` and sends an activation link, opens a second one. A row with `email_verified` false is exactly what google-login.md D2 lets a Google return take over. The new address's owner would be handed the row and everything in it, and the person who changed it would lose their password login.

**What this reuses.** The migrations endpoint's shape is reused: a route with no session, hidden by Caddy and called from inside the container by a command on the VPS. Its reliance on Caddy alone is not reused ([D3](#d3--the-invite-route-refuses-what-came-through-a-proxy)). The pending row reuses google-login.md D2's takeover unchanged and D3's rule for generating a username. D3's creation of a row in the Google callback becomes a refusal ([D2](#d2--only-the-invite-route-creates-a-user)).

## How we will know it worked

| What to watch                     | Target                                                                                                    | How to measure                                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| No stranger gets an account       | At the review: a Google sign-in with an uninvited email lands on `/login?error=not_invited`               | The redirect, and the `users` row count unchanged before and after                                  |
| No public path creates or invites | At the review: `POST /api/v1/user` and `POST /api/v1/invitations` from outside the server both answer 404 | Two `curl` calls against the production domain                                                      |
| An invited person gets in         | At the review: a new invited Google account lands on `/boas-vindas`, then `/inicio`                       | The review's sign-in, and a `google` row in `account` for that user                                 |
| The email hole stays closed       | Always                                                                                                    | The API suite: `PUT /api/v1/user/:username` with `email` answers 422 and `users.email` is unchanged |

**Signs it is going wrong:**

- A `users` row appears whose email Gustavo did not invite.
- A Google sign-in by an invited person lands on `/login?error=not_invited`. The usual cause is that the Google email differs from the invited one.
- `curl` from outside reaches either route with anything but 404.

## Scope

**In**

- Inviting a person by email from the VPS.
- Refusing a Google return for an uninvited email.
- Restricting password sign-up to invited emails, and hiding it in production.
- Refusing an email change through `PUT /api/v1/user/:username`.
- Making the production Caddy apply a changed Caddyfile on deploy.

**Out**

| Left out                                                | Why / where it lands                                                                                     |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| An admin screen or an admin permission                  | One admin with VPS access, at most 10 people. An admin role arrives with a second admin or a screen      |
| An invitation email                                     | Gustavo tells each person himself                                                                        |
| A password sign-up screen, or an invite link with token | No screen asks for it. When one does, the link proves the email before a password exists                 |
| Changing an email                                       | Perfil, later, as a change confirmed by a link to the new address. Until then Gustavo changes it by hand |
| Removing, revoking or blocking an existing user         | Not asked for. A pending invitation is one row that Gustavo can delete by hand                           |

**Unchanged** (so nobody hunts): google-login.md D1, D2, D7 and the refusal codes `access_denied`, `email_not_verified`, `account_conflict` and `try_again`; google-login.md D4 gains a fifth, `not_invited`. Also unchanged: `PATCH /api/v1/user`, `PATCH /api/v1/user/activate`, `POST /api/v1/session/login`, the `users` and `account` schemas, every web screen, and `POST /api/v1/migrations`.

## How it works

### Overview

```mermaid
flowchart LR
  AD[Gustavo on the VPS] -->|command inside the api container| INV[POST /api/v1/invitations]
  INV --> P[(pending row in users)]
  P -->|Google return, same email| D2[google-login D2 takeover]
  D2 --> BV[/boas-vindas/ → /inicio/]
  P -->|POST /api/v1/user, dev and tests only| UA[password set, activation link]
  X[Google return, no row] -->|not_invited| L[/login?error=not_invited/]
  NET[the internet] -.->|404, Caddy and API| INV
  NET -.->|404, Caddy and API| SU[POST /api/v1/user]
```

1. Gustavo runs a command on the VPS that calls the invite route from inside the API container. The route creates a pending row with a generated username.
2. He tells the person to sign in with Google using that email.
3. The person's first Google return finds the row, which is not verified, and takes it over by google-login.md D2. The web asks them to keep or change the username.
4. A Google return for an email with no row is refused and writes nothing.
5. From the internet, the invite route and password sign-up both answer 404. Caddy hides them, and the API refuses them in its own code.

### Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Pending: invited by the admin
  Pending --> UsernameUnconfirmed: first Google return (google-login D2)
  Pending --> Unactivated: POST /api/v1/user sets a password
  Unactivated --> Active: activation link
  Unactivated --> UsernameUnconfirmed: Google return before activation (google-login D2)
  UsernameUnconfirmed --> Active: PATCH /api/v1/user
```

Only UsernameUnconfirmed and Active have a session. Nothing reaches Pending except the invite route.

### Data model

No table or column changes. An invitation is a `users` row.

| Record    | Role                                                 | New?   | Detail in                       |
| --------- | ---------------------------------------------------- | ------ | ------------------------------- |
| `users`   | The person, and from now on also the invite list     | exists | [Invitation](#invitation)       |
| `account` | How a person signs in. A pending invitation has none | exists | [InvitedSignUp](#invitedsignup) |

### Vocabulary

| Term                   | Means                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| **Pending invitation** | A `users` row with no `account` row and `email_verified` false. Only the invite route creates one |
| **Invited email**      | An email, compared case-insensitively, that has a `users` row in any state                        |

### Heavier alternative

A separate `invitations` table, holding an email, who invited it and when it expires. The `users` row is then created only at the first sign-in.

- **Why not now:** nobody asked for expiry, revocation before first sign-in or a record of who invited. There is one admin.
- **When it wins:** a second admin, invitations that expire, or a screen listing open invitations.
- **What this design does not survive:** an invitation that needs state of its own before the person exists. It would force moving pending rows out of `users`.

## Key decisions

The hard-to-reverse decisions. Slices cite them by code.

|     | Decision                                           | Slices it affects                           |
| --- | -------------------------------------------------- | ------------------------------------------- |
| D1  | The users table is the invite list                 | Invitation, InvitedSignUp, GoogleInviteGate |
| D2  | Only the invite route creates a user               | Invitation, InvitedSignUp, GoogleInviteGate |
| D3  | The invite route refuses what came through a proxy | Invitation                                  |
| D4  | Password sign-up completes, never creates          | InvitedSignUp                               |
| D5  | No email change through the API                    | EmailChange                                 |

### D1 — The users table is the invite list

**Rule.** An email is invited exactly when a `users` row has it. There is no second list.

**Consequence.** Every row already in production at go-live counts as invited, and stays: Gustavo (owner) decided on 2026-12-20 to keep them all. Removing an invitation means deleting a row.

**Alternative.** A separate `invitations` table: see [Heavier alternative](#heavier-alternative).

### D2 — Only the invite route creates a user

**Rule.** In every environment, a `users` row is created only by the invite route. A Google return and `POST /api/v1/user` attach to or complete an existing row, and refuse when there is none, writing nothing.

**Consequence.** Every test and E2E flow that creates a user invites it first.

**Careful.** google-login.md D3 creates a row in the Google callback for an unknown email. That branch becomes the refusal. Its username generation moves to the invite route unchanged.

### D3 — The invite route refuses what came through a proxy

**Rule.** The invite route refuses, in its own code, every request that came through a proxy: Caddy in production, the web's `/api/*` rewrite in dev. Caddy's 404 is a second layer, never the only one.

**Consequence.** In production, inviting needs shell access to the VPS and a call from inside the API container. In dev and in the suites, callers reach the API's own port directly.

**Careful.** `POST /api/v1/migrations` relies on Caddy alone. Do not copy that here. A Caddyfile change did not take effect on deploy until [O1](#open) was fixed, and an open invite route is an open sign-up.

### D4 — Password sign-up completes, never creates

**Rule.** `POST /api/v1/user` sets the username and password only on a pending invitation, and leaves it unactivated until the activation link is used. Production refuses it twice, because nothing there calls it: the API refuses it in its own code, and Caddy answers 404.

**Consequence.** Someone who knows an invited email could set its password first, outside production. If the invitee then clicks that activation link, the row is verified with the other person's password, and a later Google return attaches without removing it (google-login.md D1). Refusing the route in production, in both layers, is what closes this; Caddy alone would repeat what D3 forbids. A future sign-up screen needs an invite link that proves the email before a password exists.

### D5 — No email change through the API

**Rule.** `PUT /api/v1/user/:username` refuses any `email` in its body and changes nothing. No route writes `users.email` after the row exists.

**Consequence.** This changes a public contract: a body with `email` used to answer 200, and now answers 422. Nothing in the web calls `PUT`. Gustavo changes an email by hand until Perfil designs a change confirmed by a link to the new address.

**Careful.** The fix google-login.md proposed for this hole, which resets `email_verified` and sends the activation link, makes the row one that google-login.md D2 hands to the new address's owner. Do not build it.

## Open

What needs somebody before this can ship. Defaults taken are in their slices.

| Item                                                                                                                                                                                                                                                                                                           | Where it stands                                                                                                                                                                                                                                                                                                     | Blocks  | Where                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------- |
| O1 — A changed Caddyfile does not take effect on deploy. `compose.yaml` mounts the file into the Caddy container, CI replaces it on the VPS with GNU tar 1.35, and the running container keeps the previous file. Checked on the VPS 2026-12-20: the host's Caddyfile has inode 265206, the container's 265198 | decided 2026-12-20 by Gustavo (owner): Caddy mounts the Caddyfile's folder instead of the file, and every deploy reloads Caddy after starting the stack. On 2026-12-22 he chose the folder: the Caddyfile moves to `infra/prod/caddy/`, so the mount does not carry the deploy folder's `.env`. Built in Invitation | nothing | [Invitation](#invitation)             |
| O2 — Which `users` rows exist in production. Under D1, each one is an invitation, and an unknown one is a stranger's account                                                                                                                                                                                   | resolved 2026-12-20 by Gustavo (owner): every existing row stays and counts as invited                                                                                                                                                                                                                              | nothing | [GoogleInviteGate](#googleinvitegate) |

## Slices

| Slice                                 | Delivers                                                            | Status                   |
| ------------------------------------- | ------------------------------------------------------------------- | ------------------------ |
| [EmailChange](#emailchange)           | `PUT /api/v1/user/:username` no longer changes an email             | clear — 1 default taken  |
| [Invitation](#invitation)             | The admin invites an email from the VPS                             | clear — 2 defaults taken |
| [InvitedSignUp](#invitedsignup)       | Password sign-up only completes an invitation, hidden in production | clear — 1 default taken  |
| [GoogleInviteGate](#googleinvitegate) | A Google return for an uninvited email is refused                   | clear                    |

**Order:** EmailChange → Invitation → InvitedSignUp → GoogleInviteGate. EmailChange is independent, can ship at any point and is its own pull request, the email-change item of web-screens.md. Invitation, InvitedSignUp and GoogleInviteGate are one pull request, its invite-list item; InvitedSignUp and GoogleInviteGate can be built in parallel once Invitation exists. They ship together because InvitedSignUp breaks every test that creates a user until the invite route exists. Merging InvitedSignUp without the Caddyfile change would leave sign-up in production limited to invited emails but reachable, so the Caddy rules ship in the same pull request as their routes.

**Already handled by existing code** (not a task):

- An invited person's first Google return → google-login.md D2 takeover: verified, username unconfirmed, `/boas-vindas`.
- An invited person who already has an account signs in with Google → google-login.md D1 attach.
- `not_invited` on `/login` → the web already shows its message (web-screens.md D3).

**Left to the spec** (derivable from the repository, all as the `users` feature does them): the feature folder, error classes, test helpers, the command Gustavo runs on the VPS, and how the invite route tells a call from inside the container apart.

---

### EmailChange

> **Delivers:** a signed-in person can no longer change their email.
> **Status:** clear — 1 default taken · **Applies:** D5 (No email change through the API) · **Depends on:** nothing

**Behaviour**

| Situation                                    | What happens                                  | Response           |
| -------------------------------------------- | --------------------------------------------- | ------------------ |
| Body has `email`, alone or with other fields | Nothing is written, not even the other fields | 422, field `email` |
| Body has only `username` and/or `password`   | As today                                      | 200                |

**Contract**

`PUT /api/v1/user/:username` `{ username?, password? }` → `200` | `422` when `email` is present — no caller in the web; consumers are the API suite and `curl`.

**Open — defaults taken**

1. An `email` equal to the current one. **Default: refused like any other.** It is one rule with no exception, and no client sends it.

---

### Invitation

> **Delivers:** Gustavo invites a person by email from the VPS.
> **Status:** clear — 2 defaults taken · **Applies:** D1 (The users table is the invite list), D2 (Only the invite route creates a user), D3 (The invite route refuses what came through a proxy) · **Depends on:** nothing

**Behaviour**

| Situation                                                                 | What happens                                                                                         | Response                  |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------- |
| New email, from inside the container                                      | A pending invitation, with a username generated as google-login.md D3 does and left unconfirmed      | 201 `{ username, email }` |
| Email that already has a row, in any state                                | Nothing changes                                                                                      | 422, field `email`        |
| Any request that came through a proxy                                     | Refused before anything is read                                                                      | 404                       |
| From the internet in production                                           | Caddy answers                                                                                        | 404                       |
| Activation resend (`POST /api/v1/user/activate`) for a pending invitation | No email sent: a pending invitation has no password to activate. Same answer as for an unknown email | 200                       |
| Deploy with a changed Caddyfile                                           | The running Caddy serves the new rules before the deploy ends, without restarting ([O1](#open))      | —                         |

**Contract**

`POST /api/v1/invitations` `{ email }` → `201` `{ username, email }` | `422` email taken | `404` from outside — consumed by Gustavo's command on the VPS and by the test suites.

`POST /api/v1/user/activate` `{ email }` → `200` as today, and sends nothing for a pending invitation — the suites; no web screen calls it.

**Data**

| Field or constraint    | What it means                                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `users.email_verified` | False on a pending invitation. This is what lets google-login.md D2 take it over                                                       |
| `users.permission`     | Empty: a pending invitation cannot hold a session. google-login.md D2 grants `create:session:own`                                      |
| `users.email`          | Stored in lower case. Better Auth looks up a Google email lower-cased with an exact match, so a mixed-case invite would never be found |
| no `account` row       | What tells a pending invitation from an unactivated password account                                                                   |

**Open — defaults taken**

1. The invitee gets no email. **Default: Gustavo tells each person, and which email to use with Google.** At most 10 people, all known to him.
2. Re-inviting an existing email. **Default: 422, nothing changes.** Not idempotent, so a typo of an existing address is visible.

---

### InvitedSignUp

> **Delivers:** password sign-up only completes a pending invitation, and production cannot reach it.
> **Status:** clear — 1 default taken · **Applies:** D1 (The users table is the invite list), D2 (Only the invite route creates a user), D4 (Password sign-up completes, never creates) · **Depends on:** Invitation

**Behaviour**

| Situation                                                                     | What happens                                                                                                                                                           | Response                     |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Email of a pending invitation                                                 | Username and password set; the typed username counts as confirmed; activation link sent                                                                                | 201, as today                |
| Email with no row                                                             | Nothing written, no email sent                                                                                                                                         | 403                          |
| Email whose row already has a password, a Google identity or a verified email | Nothing written                                                                                                                                                        | 422, field `email`, as today |
| In production, from anywhere                                                  | Refused by the API's own code before anything is read. Caddy also answers 404 for `POST` on `/api/v1/user` and `/api/v1/user/`, which Express treats as the same route | 404                          |

**Contract**

`POST /api/v1/user` `{ username, email, password }` → `201` | `403` not invited | `422` taken | `404` in production — consumers are the API suite and the E2E suite. This changes a public contract: an unknown email used to answer 201. `GET` and `PATCH /api/v1/user` stay reachable through Caddy.

**Open — defaults taken**

1. The 403 body for an uninvited email. **Default: "This email has not been invited." with no hint of who has been.** It only reaches the suites.

---

### GoogleInviteGate

> **Delivers:** a Google return for an uninvited email is refused and writes nothing.
> **Status:** clear · **Applies:** D1 (The users table is the invite list), D2 (Only the invite route creates a user) · **Depends on:** Invitation

**Behaviour**

| Situation                                                   | What happens                                       | Response                          |
| ----------------------------------------------------------- | -------------------------------------------------- | --------------------------------- |
| Verified Google email with no row                           | Nothing written on `users`, `account` or `session` | `/login?error=not_invited`        |
| Verified Google email with a row                            | google-login.md D1 or D2, unchanged                | `/` signed in                     |
| Unverified Google email, with or without a row              | Refused as today; `email_not_verified` wins        | `/login?error=email_not_verified` |
| Google email differs from the invited one (another address) | Treated as no row                                  | `/login?error=not_invited`        |

**Contract**

`/api/auth/callback/google` gains the refusal code `not_invited`, the fifth code google-login.md D4 lands on `/login`. The API's mapping of library errors to refusal codes must forward it, or it falls back to `try_again`. The web already shows it.

## References

- [web-screens.md](web-screens.md) — D4 and its two go-live items, the invite list and the email-change hole, which this design resolves.
- [google-login.md](google-login.md) — D1 (verified email attaches), D2 (takeover of an unactivated account), D3 (generated username), D4 (refusal codes), and its open item on the email-change hole, whose proposed fix D5 replaces.
- `infra/prod/README.md`, `infra/prod/compose.yaml`, `infra/prod/deploy.sh` and the deploy job of `.github/workflows/ci.yaml` — how the Caddyfile reaches the VPS, behind O1.
