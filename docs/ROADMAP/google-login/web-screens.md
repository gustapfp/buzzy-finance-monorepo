# Web screens: landing, login, Google and Início

|                    |                                                                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**         | confirmed by Gustavo (owner), 2026-12-16, in this session: build the prototype's screens, with the Google button                                                                        |
| **Ready to plan?** | 5 slices clear (3 with defaults taken)                                                                                                                                                  |
| **Blocks go-live** | The Google button: [O1](#open) invite list in the API, [O3](#open) the email-change hole in `PUT /api/v1/user/:username`. Landing, password login and Início wait on nothing            |
| **Review**         | When the Google button reaches production — Gustavo (owner) signs in once with a password and once with a new, invited Google account, and tries once with an email that is not invited |

**How to read.** From Summary to Open is the design the team aligns on. Slices cuts the work: one section per slice, with its rules, its contract and what matters. The spec of each feature starts from its slice and details the rest against the code.

## Summary

The web app today, on branch `feat/landing-and-login`, has a landing, a password login and an Início shell, none committed. The branch predates the Google sign-in that `main` now has in the API. This design finishes the screens of the prototype canvas "Buzzy Finance — landing e login", page "Landing minimalista" and the Login artboards, adds the Google button and the two Google states the API leaves to the web, and routes every page by session. It does not build sign-up, account activation or Microsoft sign-in.

1. One session gate decides every route: signed out is kept off the signed-in pages, signed in skips the landing and the login, an unconfirmed username sees the confirmation screen before anything else.
2. The Google button is a whole-page navigation to the API, never a background request.
3. Every refusal the API sends back lands on `/login` with a message; a code the web does not know reads as "try again".
4. The prototype canvas is the visual source; a screen it does not have is drawn there before it is built.

**What is expensive to get wrong:** the Google button in production before the API checks invitations. Any verified Google account becomes a `users` row on its first click, while the landing promises invitation-only access; undoing it means finding and deleting strangers' accounts.

## Context and problem

**Where the project is.** In active construction. Only the owner and test accounts exist. Every push to `main` runs CI and, once `DEPLOY_ENABLED` is set, deploys to the VPS, so merging is releasing.

**What this piece was promised to make possible.** `docs/Roadmap/M2/M2I29/google-login.md` built Google sign-in in the API and left three screens to the web: the button, the username confirmation and the landing after a refusal (its O2). Its go-live waits on them. `docs/user-journeys.md` starts every journey after login, at Início.

**What stalls without it.** No person can sign in from a browser, so no journey of `docs/user-journeys.md` can be tried by anyone but a developer with `curl`.

**Why now.** The API side shipped to `main` in #2 and #3. The landing and login exist in code and only need the gate, the Google states and a merge.

**What this reuses.** The navy one-screen layout, the axolotl over the card and the shadcn/ui primitives already restyled to `docs/DESIGN/DESING.md`. The password login's background `fetch` is not reused for Google ([D2](#d2--google-is-a-whole-page-navigation)).

## How we will know it worked

| What to watch                              | Target                                                    | How to measure                                                             |
| ------------------------------------------ | --------------------------------------------------------- | -------------------------------------------------------------------------- |
| A person gets from the landing to Início   | Password and Google both land on `/inicio`, at the review | The review's sign-ins, and a `session` row for each                        |
| The web screens of google-login's O2 exist | All three, before the Google button reaches production    | The slices below done; google-login.md's O2 marked resolved                |
| No stranger gets an account                | Zero `users` rows for emails outside the invite list      | Not measurable until [O1](#open) defines the list; then a count against it |
| The gate holds on every route              | Each Behaviour row of SessionGate covered                 | The Playwright suite in `/e2e`                                             |

**Signs it is going wrong:**

- A `users` row appears with a username nobody recognises.
- A first Google sign-in lands on Início with a generated username, skipping confirmation.
- A Google refusal shows the library's error page instead of `/login`.

## Scope

**In**

- The landing as the canvas page "Landing minimalista", at 1440, 1280 and 390 wide.
- The login as the Login artboards: password, the Google button, and the message for every refusal.
- The Início shell: side menu on laptop and desktop, bottom tabs on mobile, sign-out; the content stays "coming soon".
- The username confirmation screen, after it is drawn on the canvas.
- The session gate over all four routes.

**Out**

| Left out                                             | Why / where it lands                                                                                                          |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| The long landing (canvas page "Landing e login")     | Gustavo chose the minimal one on 2026-12-16                                                                                   |
| Sign-up and the activation page `/register/activate` | Invited people enter with Google; password sign-up is its own roadmap item. The login's error copy drops "confirm your email" |
| The invite list itself                               | An API item of its own ([O1](#open))                                                                                          |
| Microsoft sign-in                                    | A later round of M2I29                                                                                                        |
| A language switch on the landing                     | The minimal artboards have none; English and Portuguese stay available through i18n                                           |
| Content inside Início                                | The slices of `docs/user-journeys.md`                                                                                         |

**Unchanged** (so nobody hunts): every API route; `WEBAPP_URL` as the Google success landing and `WEBAPP_URL/login?error=<code>` as the refusal landing; the `SameSite=Strict` session cookie; the rule that the browser talks only to its own origin and Next has no route handlers under `app/api`.

## How it works

### Overview

```mermaid
flowchart LR
  L[/ landing/] -->|on load| G{{session gate}}
  L -->|Entrar| LG
  LG[/login/] -->|password: POST /api/v1/session/login| G
  LG -->|Google: whole-page navigation| A[GET /api/v1/session/login/google]
  A --> GO[Google] --> CB[API callback]
  CB -->|signed in| L
  CB -->|refused| LGE[/login?error=code/]
  G -->|no session| LG
  G -->|username unconfirmed| BV[/boas-vindas/]
  BV -->|PATCH /api/v1/user| I[/inicio/]
  G -->|confirmed| I
  I -->|sign out: DELETE /api/v1/session/logout| LG
```

1. A visitor opens `/`, the landing, and follows "Entrar" to `/login`.
2. A password login posts in the background; success goes through the gate.
3. The Google button leaves the page for the API, which sends the browser to Google and back to its callback.
4. The callback lands on `/` with a session cookie, or on `/login?error=<code>` without one.
5. On `/`, the gate sees the session and sends the person on: to `/boas-vindas` when the username is unconfirmed, else to `/inicio`.
6. Signing out from Início deletes the session and returns to `/login`.

### Vocabulary

| Term             | Means                                                                                                                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Session gate** | The single check of `GET /api/v1/user` that every route runs before showing anything, and the redirect it decides                                                                                                |
| **Unconfirmed**  | A signed-in person whose `username_confirmed_at` is null: a Google sign-in that has not yet kept or changed its username: a new person with a generated one, or an unactivated password account Google took over |
| **Refusal code** | The `error` query value the API puts on `/login`: `access_denied`, `email_not_verified`, `account_conflict` or `try_again` today                                                                                 |

### Heavier alternative

Check the session on the server before any page renders, by having Next call the API with the browser's cookie.

- **Why not now:** all four pages are client components with nothing private in their HTML; a blank moment while one request answers is the whole cost of checking in the browser, and the web container would need its own path to the API in production, where today Caddy alone reaches it.
- **When it wins:** a page renders private data on the server, or the blank moment becomes visible on slow connections.
- **What this design does not survive:** server-rendered pages with financial data, which must refuse before any byte is sent.

## Key decisions

The hard-to-reverse decisions. Slices cite them by code.

|     | Decision                                           | Slices it affects                                                       |
| --- | -------------------------------------------------- | ----------------------------------------------------------------------- |
| D1  | One gate routes every page                         | SessionGate, LandingPage, LoginPage, Inicio, UsernameConfirmationScreen |
| D2  | Google is a whole-page navigation                  | LoginPage                                                               |
| D3  | Unknown refusal reads as try again                 | LoginPage                                                               |
| D4  | No Google button in production without invitations | LoginPage                                                               |

### D1 — One gate routes every page

**Rule.** Every route asks `GET /api/v1/user` once and follows one table: no session on `/inicio` or `/boas-vindas` goes to `/login`; any session with an unconfirmed username goes to `/boas-vindas`; a confirmed session on `/`, `/login` or `/boas-vindas` goes to `/inicio`. Nothing of the page shows until the answer arrives.

**Consequence.** The Google success landing `/` needs no special case: the gate moves the person on. A new signed-in page joins the table instead of checking for itself.

**Careful.** Início already checks `401` on its own and pushes to `/login`. Do not copy that per page; it is the precedent that lets an unconfirmed person through.

### D2 — Google is a whole-page navigation

**Rule.** The Google button navigates the whole page to `GET /api/v1/session/login/google`, as a link or `location` change. It never calls it with `fetch`.

**Consequence.** The API's redirects to Google and back, and the `state` cookie google-login.md's D6 relaxed for this trip, only work on a top-level navigation.

**Careful.** The password login next to it posts with `fetch`. Copying it here fails silently: the browser follows Google's redirect inside the request and the page never leaves.

### D3 — Unknown refusal reads as try again

**Rule.** `/login?error=<code>` shows the message of a known refusal code, and the "try again" message for any other value. The form stays usable either way.

**Consequence.** The API can add a code, such as the invite list's ([O1](#open)), before the web knows it, and the person still sees a sensible message.

### D4 — No Google button in production without invitations

**Rule.** The Google button reaches production only after the API refuses Google sign-ins from emails outside an invite list, after the email-change hole of [O3](#open) is fixed.

**Consequence.** Merging to `main` is releasing, so either the branch waits for O1 and O3, or it merges without the button and the button follows in its own pull request.

**Alternative.** Ship the button and rely on nobody knowing the address — wins only if the product opens to everyone, which the landing says it does not.

## Open

What needs somebody before this can ship. Defaults taken are in their slices.

| Item                                                                                                                                                                                                                                              | Where it stands                                                                                                                                                                                                                                                                                                                                                                                                                                            | Blocks                                                  | Where                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------- |
| O1 — Invite list in the API. A Google return for an email outside the list writes nothing and lands on `/login?error=not_invited`. `POST /api/v1/user` is open to anyone too. Where the list lives (environment or table) is that item's decision | decided 2026-12-16 by Gustavo (owner): build it in the API, its own item and pull request. Shape decided 2026-12-20 in [invite-only.md](invite-only.md): the `users` table is the list. Built 2026-12-22 on branch `M2I29-invite-only` by [invite-only.task.md](invite-only.task.md) S2 to S4: Gustavo invites from the VPS, password sign-up only completes an invitation, and a Google return for an uninvited email lands on `/login?error=not_invited` | go-live of the Google button in [LoginPage](#loginpage) | [D4](#d4--no-google-button-in-production-without-invitations) |
| O2 — The username confirmation screen needs a validated prototype (`.claude/rules/web/building-ui.md`)                                                                                                                                            | resolved 2026-12-17: drawn on the canvas page "Boas-vindas (nome de usuário)" and validated by Gustavo (owner) as drawn, the "Não é você? Sair" link and the greeting preview included                                                                                                                                                                                                                                                                     | nothing                                                 | [UsernameConfirmationScreen](#usernameconfirmationscreen)     |
| O3 — google-login.md's O4: `PUT /api/v1/user/:username` changes `users.email` and keeps it verified, so a Google return can attach to a row whose address someone else typed. Still open on `main` 2026-12-16                                     | decided 2026-12-05 by Gustavo (owner): fix as its own item. Shape decided 2026-12-20 in [invite-only.md](invite-only.md): the PUT refuses `email`. Closed 2026-12-22 on branch `M2I29-email-change` by [invite-only.task.md](invite-only.task.md) S1: the PUT answers 422 to any body with the key `email`, and `UPDATE_USER_STATEMENT` no longer sets it                                                                                                  | go-live of the Google button in [LoginPage](#loginpage) | [D4](#d4--no-google-button-in-production-without-invitations) |

## Slices

| Slice                                                     | Delivers                                                    | Status                                           |
| --------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------ |
| [SessionGate](#sessiongate)                               | Every route sends the person where D1 says                  | clear — 1 default taken                          |
| [LandingPage](#landingpage)                               | The minimal landing at three widths, skipped when signed in | clear                                            |
| [LoginPage](#loginpage)                                   | Password and Google sign-in, every refusal shown            | clear — 1 default taken; go-live waits on O1, O3 |
| [Inicio](#inicio)                                         | The signed-in shell with navigation and sign-out            | clear — 1 default taken                          |
| [UsernameConfirmationScreen](#usernameconfirmationscreen) | A first Google sign-in keeps or changes its username, once  | clear                                            |

**Order:** SessionGate → LandingPage → LoginPage → Inicio → UsernameConfirmationScreen. LandingPage, LoginPage, Inicio and UsernameConfirmationScreen can run in parallel once SessionGate is done. Before any of them, this branch merges `main`, which holds the Google routes the login calls.

**Already handled by existing code** (not a task):

- Google refuses, or consent is denied → the API lands on `/login?error=<code>` and writes nothing (google-login.md D4).
- A confirmed username is changed again → the API answers `409`; renaming belongs to Perfil, later.

**Left to the spec** (derivable from the repository, all as the current LoginPage does them): field validation, focus on the first error, the busy state of a button, copy in both locales, and Playwright coverage in `/e2e`.

---

### SessionGate

> **Delivers:** every route sends the person where D1 says, before showing anything.
> **Status:** clear — 1 default taken · **Applies:** D1 (One gate routes every page) · **Depends on:** nothing

**Behaviour**

| Situation                                             | What happens                                                        | Response                       |
| ----------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------ |
| No session, on `/inicio` or `/boas-vindas`            | Sent to `/login`                                                    | `GET /api/v1/user` → `401`     |
| Session, `username_confirmed_at` null, on any route   | Sent to `/boas-vindas`                                              | `200` with a null confirmation |
| Confirmed session, on `/`, `/login` or `/boas-vindas` | Sent to `/inicio`                                                   | `200`                          |
| The check fails (network, `5xx`)                      | Public routes show as signed out; private routes show a retry state | —                              |

**Contract**

`GET /api/v1/user` → `200` `{ session, user: { username, email, permission, username_confirmed_at } }` | `401` — read once per page load; the gate reads `user.username_confirmed_at`.

**Open — defaults taken**

1. What shows while the check runs. **Default: the page's background alone, no spinner.** The answer is one local request; a spinner would flash.

---

### LandingPage

> **Delivers:** the minimal landing, skipped by anyone signed in.
> **Status:** clear · **Applies:** D1 (One gate routes every page) · **Depends on:** SessionGate · **Screens:** canvas page "Landing minimalista", artboards desktop (1440), laptop (1280), mobile (390)

**Behaviour**

| Situation                                     | What happens                                                                      |
| --------------------------------------------- | --------------------------------------------------------------------------------- |
| Signed out                                    | The landing, with "Entrar" in the header and the call to action, both to `/login` |
| Signed in, or a Google success landing on `/` | The gate moves on before the landing shows                                        |
| Reduced motion on                             | The axolotl stands still                                                          |

---

### LoginPage

> **Delivers:** sign-in with a password or with Google, and a message for every refusal.
> **Status:** clear — 1 default taken; go-live waits on O1, O3 · **Applies:** D1 (One gate routes every page), D2 (Google is a whole-page navigation), D3 (Unknown refusal reads as try again), D4 (No Google button in production without invitations) · **Depends on:** SessionGate · **Screens:** canvas artboards Login desktop (1440), laptop (1280), mobile (390), including the error variant

**Behaviour**

| Situation                                          | What happens                                                     | Response                             |
| -------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------ |
| Right email and password                           | Through the gate to `/inicio`                                    | `POST /api/v1/session/login` → `2xx` |
| Wrong email or password, or an unactivated account | "E-mail ou senha incorretos." No mention of confirming the email | `401`                                |
| "Entrar com Google"                                | The page leaves for the API, then Google                         | whole-page navigation                |
| Arrives with `?error=<known code>`                 | That code's message above the form                               | from the API's refusal landing       |
| Arrives with `?error=` anything else               | The `try_again` message                                          | —                                    |

**Contract**

- `POST /api/v1/session/login` `{ email, password }` → `2xx` with the session cookie | `401` — the password form.
- `GET /api/v1/session/login/google` — the Google button, as a navigation; ends on `/` signed in or on `/login?error=<code>`.

**Open — defaults taken**

1. Refusal copy; Gustavo may reword. **Default:** the messages below.
   - `access_denied`: "Você cancelou a entrada com o Google."
   - `email_not_verified`: "Sua conta Google não tem um e-mail verificado."
   - `account_conflict`: "Este e-mail já está ligado a outra conta Google."
   - `not_invited`: "Este e-mail ainda não foi convidado para o Buzzy."
   - `try_again`: "Não deu para entrar com o Google. Tente de novo."

---

### Inicio

> **Delivers:** the signed-in shell, with navigation and sign-out.
> **Status:** clear — 1 default taken · **Applies:** D1 (One gate routes every page) · **Depends on:** SessionGate

**Behaviour**

| Situation                  | What happens                                                                      | Response                        |
| -------------------------- | --------------------------------------------------------------------------------- | ------------------------------- |
| Confirmed session          | Greeting by username, "coming soon" content; only Início is a live tab            | —                               |
| Sign out                   | Session deleted, back to `/login`                                                 | `DELETE /api/v1/session/logout` |
| Session expired while open | The next page load, or any API call answering `401`, sends the person to `/login` | `401`                           |

**Contract**

`DELETE /api/v1/session/logout` → clears the cookie — the sign-out button.

**Open — defaults taken**

1. Início has no artboard on the canvas. **Default: the shell built from `docs/DESIGN/DESING.md` (Navigation, and the responsive layout section) is its design.** Drawing it on the canvas is optional and changes no slice.

---

### UsernameConfirmationScreen

> **Delivers:** a first Google sign-in keeps or changes its generated username, once, before Início.
> **Status:** clear · **Applies:** D1 (One gate routes every page) · **Depends on:** SessionGate · **Screens:** the canvas page "Boas-vindas (nome de usuário)": the form at 1440, 1280 and 390 wide, and the states Salvando, Campo vazio, Nome em uso, Mais de 30 caracteres and Erro inesperado ([O2](#open))

**Behaviour**

| Situation                                    | What happens                                                                              | Response                     |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------- |
| Keeps the generated username                 | Confirmed, on to `/inicio`                                                                | `PATCH /api/v1/user` → `200` |
| Types a free username                        | Changed and confirmed, on to `/inicio`                                                    | `200`                        |
| Types a username someone else has            | Stays, with a message on the field                                                        | `422`                        |
| Types an empty or over-30-character username | Stopped in the browser, never sent: the API answers it with the same `422` as a taken one | —                            |
| Already confirmed (a second tab)             | On to `/inicio`, no message                                                               | `409`                        |
| Session expired                              | Sent to `/login`                                                                          | `401`                        |

**Contract**

`PATCH /api/v1/user` `{ username }` → `200` the user | `422` taken, empty or over 30 characters | `409` already confirmed | `401` no session — this screen only.

**Open**

1. How the screen looks is the canvas page, validated 2026-12-17 ([O2](#open)). A person signed in with the wrong Google account uses "Não é você? Sair" under the card, which signs out and returns to `/login`.

## References

- `docs/Roadmap/M2/M2I29/google-login.md`, as on `main` — the API flow, the refusal codes, the generated username and `PATCH /api/v1/user`; its O2 is what this design closes, its O4 is O3 here.
- `docs/user-journeys.md` — every journey starts at Início; Google is listed as planned.
- `docs/DESIGN/DESING.md` — tokens, components, navigation; wins over any screen where they disagree.
- Prototype canvas "Buzzy Finance — landing e login", https://claude.ai/artifact/7rvbSo18hxsNLGrAUJBwLd — pages "Landing minimalista" and the Login artboards of "Landing e login", read 2026-12-16.
