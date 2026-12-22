# Buzzy Finance — user journeys

|                    |                                                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Status**         | confirmed by Gustavo (owner and sole developer), 2026-12-05, in the discovery session that produced this document                                                                                                                                                  |
| **Ready to plan?** | 11 slices: 7 clear with defaults taken, 2 waiting on design, 1 on a spike, 1 blocked. A status covers the slice's own open items only. PluggyConnection, Category and CategoryTemplate can be specified now; [O1](#open) blocks Transaction and what depends on it |
| **Blocks go-live** | [O2](#open): inviting anyone but the owner waits on reading the MeuPluggy terms                                                                                                                                                                                    |
| **Review**         | 60 days after ReviewQueue is live — Gustavo (owner)                                                                                                                                                                                                                |

**How to read.** From Summary to Open is the design to align on. Slices cuts the work: one section per slice, with its rules, its contract and the data that matters. The spec of each feature starts from its slice and details the rest against the code.

## Summary

Today Buzzy Finance has sign-up, activation and login, and a placeholder web page. This document maps every journey a person has after login: connecting their bank data, reviewing and classifying spending, budgeting, and setting money aside in eggs laid by the axolotl, the mascot. It does not move money, share finances between people, or pay for any service.

1. Each person plugs in their own free MeuPluggy access; Buzzy copies their data into its own Postgres once a day.
2. Buzzy's copy is the source of truth for everything the person adds: categories, etiquetas, splits, reviews, eggs.
3. New transactions land in a review queue with a suggestion from the person's own rules; a swipe confirms or corrects. Money moved between the person's own accounts is linked by Buzzy and never counts as spending.
4. Savings are labelled, never moved: an egg marks amounts of investments and accounts for a purpose. An egg with a target hatches a baby axolotl when the target is reached.

**What is expensive to get wrong:** the identity of a transaction and where its classification lives ([D2](#d2--buzzy-owns-identity), [D4](#d4--parts-carry-classification)). Pluggy changes transaction ids; a wrong choice loses the person's review work or double-counts spending, and fixing it means migrating every row. Second: a leaked Pluggy secret exposes a person's full bank history ([D1](#d1--own-pluggy-application)).

## Context and problem

**Where the project is.** In active construction. The API has `users` and `session`; the web app has one placeholder page. No financial record exists, so there is no usage to measure.

**What this piece makes possible.** `docs/DESIGN/DESING.md`, the interface design system, already names the tabs Início, Extrato, Metas, Orçamento and Perfil, and an investments tab. None can be specified until the journeys and their records are agreed.

**What people do instead.** The owner does not track spending or investments at all today. Up to 10 unrelated people will use Buzzy.

**Why now.** Authentication is done, and every next feature depends on the data model decided here.

**The constraint that shaped it.** Buzzy runs on the owner's server at no extra cost. Pluggy's paid data plan starts at R$ 2.500 a month. MeuPluggy, Pluggy's personal-use connector, is free, limited to 5 bank connections per person, refreshes once every 24 hours and returns no automatic category. Automatic classification is therefore Buzzy's job.

## How we will know it worked

| What to watch                                            | Target                                                                                        | How to measure                                                      |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| The owner can say what was spent per category this month | 60 days after ReviewQueue is live, at least 90% of the month's spending amount has a category | Sum of `transaction_parts` of the month with and without a category |
| The owner can say how much is in each egg                | 60 days after Egg is live, at least one egg has an amount marked                              | Rows in `egg_allocations`                                           |

**Signs it is going wrong:**

- The review queue is longer each Sunday than the Sunday before.
- A bank connection sits in "needs attention" for more than 3 days.
- The same purchase appears twice after a card bill closes.

## Scope

**In**

- Connection: connect MeuPluggy, see its health, disconnect, delete my data.
- Spending: Extrato, review queue, splits, own-account transfers, categories, etiquetas, rules, budget, in-app notifications, typed transactions, recurring spending.
- Sharing: a gallery of category sets. Private unless the person publishes.
- Wealth: investments by asset class, movements, eggs, net worth over time.

**Out**

| Left out                                       | Why / where it lands                                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Shared or household finances                   | People are unrelated; each record belongs to one person                                               |
| Paid Pluggy plan, payments, PIX                | Zero-cost rule                                                                                        |
| Yield tracked inside an egg                    | Egg is a label ([D8](#d8--egg-is-a-label))                                                            |
| Raising the baby axolotl by creating new metas | A later journey. An egg records when it hatched, so it can build on that                              |
| Log in with Google or Microsoft                | Google designed in `docs/ROADMAP/M2/M2I29/google-login.md`, not built yet. Nothing here depends on it |
| E-mail alerts                                  | Notifications are in-app only                                                                         |
| Foreign-currency balances                      | Everything is shown in reais ([D3](#d3--signed-centavos))                                             |
| File import (OFX, CSV)                         | MeuPluggy was chosen over it                                                                          |

**Unchanged** (so nobody hunts): `users`, `session`, Better Auth's `account` table, every existing route.

## How it works

### Overview

```mermaid
flowchart LR
  A[Sign up and log in<br/>password exists,<br/>Google planned] --> B[Connect MeuPluggy]
  B --> C[Starting category set<br/>copied]
  C --> D[Daily sync]
  D --> T[Own-account<br/>transfers linked]
  T --> E[Review queue<br/>swipe]
  E --> F[Extrato and<br/>spending by category]
  F --> G[Budget and<br/>notifications]
  D --> H[Investments]
  H --> I[Eggs and metas]
  G --> J[Início]
  I --> J
```

1. After logging in, the person creates a free Pluggy account, connects their banks in MeuPluggy and pastes three things into Buzzy: client id, client secret and one item id per bank (an item is Pluggy's word for a connected bank).
2. Buzzy copies its starting category set to the person. Later they can add sets from the gallery.
3. Once a day Buzzy reads accounts, transactions and investments with that person's credentials.
4. Money moved between the person's own accounts is linked into one transfer and skips the queue. Other transactions from the month of the first sync onward wait in the review queue, each with a suggested category when a rule matches.
5. Swipe right confirms; swipe left opens category, etiqueta and split.
6. Investments are grouped by class; the person marks amounts of investments and accounts into eggs.

Início has no slice of its own: each slice delivers its card there.

### Lifecycle

```mermaid
stateDiagram-v2
  [*] --> History: synced, dated before the first sync's month
  [*] --> ToReview: synced, that month onward
  [*] --> Upcoming: synced, dated in the future
  [*] --> Reviewed: typed by the person
  Upcoming --> ToReview: its date arrives
  ToReview --> Reviewed: confirm or correct, or linked as a transfer
  Reviewed --> ToReview: undo
  History --> Reviewed: correct in Extrato
  History --> Removed: Pluggy stops returning it
  ToReview --> Removed: Pluggy stops returning it
  Reviewed --> Removed: Pluggy stops returning it
  Upcoming --> Removed: Pluggy stops returning it
  Removed --> History: Pluggy returns it
  Removed --> ToReview: Pluggy returns it
  Removed --> Reviewed: Pluggy returns it
```

Sync and the person both write a transaction. A Removed transaction that returns goes back to the state it had. Upcoming and Removed are out of the totals; every other state counts.

### Data model

```mermaid
erDiagram
  users ||--o| pluggy_connections : has
  pluggy_connections ||--o{ pluggy_items : holds
  users ||--o{ bank_accounts : owns
  pluggy_items |o--o{ bank_accounts : feeds
  bank_accounts ||--o{ transactions : lists
  transactions ||--|{ transaction_parts : "split into"
  categories |o--o{ transaction_parts : classifies
  categories ||--o{ tags : groups
  tags |o--o{ transaction_parts : labels
  categories ||--o{ budgets : limits
  users ||--o{ investments : owns
  asset_classes ||--o{ investments : groups
  investments ||--o{ investment_positions : "adds up"
  pluggy_items |o--o{ investment_positions : feeds
  transactions |o--o| transfers : "is a leg of"
  investments |o--o{ egg_allocations : "marked by"
  bank_accounts |o--o{ egg_allocations : "marked by"
  eggs ||--o{ egg_allocations : collects
```

| Record                                                                         | Role                                                                    | New? | Detail in                             |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------- | ---- | ------------------------------------- |
| `pluggy_connections`, `pluggy_items`                                           | A person's credentials and their banks                                  | new  | [PluggyConnection](#pluggyconnection) |
| `notifications`                                                                | In-app notices, written by several slices                               | new  | [PluggyConnection](#pluggyconnection) |
| `categories`, `tags`, `classification_rules`, `category_templates`             | How a person organises spending                                         | new  | [Category](#category)                 |
| `bank_accounts`, `transactions`, `transaction_parts`                           | The ledger                                                              | new  | [Transaction](#transaction)           |
| `balance_snapshots`                                                            | One balance a day per account, and per investment once Investment ships | new  | [Transaction](#transaction)           |
| `transfers`                                                                    | Two transactions that are one movement between own accounts             | new  | [Transfer](#transfer)                 |
| `budgets`                                                                      | Monthly limit of a category                                             | new  | [Budget](#budget)                     |
| `recurrences`                                                                  | Spending expected every month                                           | new  | [Recurrence](#recurrence)             |
| `investments`, `investment_positions`, `asset_classes`, `investment_movements` | The portfolio                                                           | new  | [Investment](#investment)             |
| `eggs`, `egg_allocations`                                                      | Amounts of investments and accounts marked for a purpose                | new  | [Egg](#egg)                           |

### Vocabulary

| Term             | Means                                                                                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Etiqueta**     | A label inside one category (delivery inside Alimentação). Table `tags`                                                                                                |
| **Part**         | A slice of a transaction's amount with one category. An unsplit transaction has one part                                                                               |
| **Egg** (ovo)    | A named purpose that amounts of investments and accounts are marked for. Laid by the axolotl, the mascot. It replaces what earlier notes call caixinha. Holds no money |
| **Meta**         | An egg that has a target amount. Reaching it hatches a baby axolotl                                                                                                    |
| **Free amount**  | The balance of an investment or account minus everything marked into eggs                                                                                              |
| **Leg**          | One of the two transactions of a transfer: the debit or the credit                                                                                                     |
| **Asset class**  | The person's grouping of investments (Renda fixa, Ações). The design system calls it asset type                                                                        |
| **Position**     | One deposit or holding as Pluggy returns it. Positions of the same product add up to one investment                                                                    |
| **Category set** | A person's categories, etiquetas and rules. A published copy is a row of `category_templates`                                                                          |

### Heavier alternative

Keep every Pluggy payload in an append-only store, derive the ledger from it, and receive Pluggy webhooks instead of reading once a day.

- **Why not now:** MeuPluggy refreshes every 24 hours and cannot be refreshed on demand, so webhooks deliver nothing sooner. There is one data source.
- **When it wins:** a second source of bank data with its own ids, or a paid plan with fresher data.
- **What this design does not survive:** a second source. It would force splitting "what the provider sent" from "the person's transaction", which today are one row.

## Key decisions

These are the decisions that are hard to reverse. Slices cite them by code and name.

|     | Decision                   | Slices it affects                                                 |
| --- | -------------------------- | ----------------------------------------------------------------- |
| D1  | Own Pluggy application     | PluggyConnection                                                  |
| D2  | Buzzy owns identity        | PluggyConnection, Transaction, ManualTransaction, Investment      |
| D3  | Signed centavos            | Transaction, Transfer, ManualTransaction, Budget, Investment, Egg |
| D4  | Parts carry classification | Transaction, ReviewQueue                                          |
| D5  | Kind decides what counts   | Category, Transfer, Budget                                        |
| D6  | Month by São Paulo date    | Transaction, Budget, Recurrence                                   |
| D7  | Reviews are final          | Category, Transfer, ReviewQueue, CategoryTemplate                 |
| D8  | Egg is a label             | Egg                                                               |

### D1 — Own Pluggy application

**Rule.** Buzzy has no Pluggy account of its own. Each person stores their own client id and secret, encrypted, and those credentials only ever read that person's data.

**Consequence.** Onboarding has manual steps outside Buzzy. A person's secret never appears in a response, a log or a backup in clear text.

### D2 — Buzzy owns identity

**Rule.** Accounts, transactions and investments are identified by Buzzy's own id. A Pluggy id is a pointer that can be replaced. No review, split or egg is lost because Pluggy changed an id.

**Consequence.** Sync must recognise a record whose Pluggy id changed. Pluggy documents this around card bill closing and whenever a bank is reconnected.

**Careful.** Do not key anything on a Pluggy id alone, and do not delete a row because Pluggy stopped returning it.

### D3 — Signed centavos

**Rule.** Every amount is a whole number of centavos of real. Negative is money leaving the person; positive is money arriving. The sign comes from Pluggy's `type` (debit or credit), never from the sign Pluggy sends.

**Consequence.** A foreign purchase is stored at its value in the account's currency. Pluggy documents the sign only for credit cards, where a positive amount is a charge.

### D4 — Parts carry classification

**Rule.** A transaction always has one or more parts, and the parts add up to its amount. Each part has at most one category and at most one etiqueta, and the etiqueta belongs to that category.

**Consequence.** Every total, budget and report reads parts, never transactions. Splitting is not a special case.

### D5 — Kind decides what counts

**Rule.** A category is an expense, an income or a transfer. Transfer categories never count as spending or income and cannot have a budget. Money moved between the person's own accounts is a transfer, and Buzzy classifies it itself when it sees both legs.

**Consequence.** Paying the card bill, moving money between own accounts and buying an investment are transfers. Card purchases count; the bill payment does not.

### D6 — Month by São Paulo date

**Rule.** A transaction belongs to the calendar month of its date in the America/Sao_Paulo timezone. Whether Pluggy calls it pending or posted changes nothing. A transaction dated in the future counts only once its date arrives.

**Consequence.** A card purchase counts in the month it was made, and each instalment in its own month. An instalment paid early counts in the month it was paid early, because that is the date the bank gives it.

### D7 — Reviews are final

**Rule.** A rule suggests a category for a transaction when it arrives. Nothing automatic ever changes a reviewed transaction. A suggestion counts in totals at once.

**Consequence.** Importing a category set or editing a rule never touches past work. Transactions already synced are re-suggested only when the person asks.

### D8 — Egg is a label

**Rule.** An egg marks a fixed amount in reais of an investment or a bank account. It moves no money and does not grow with yield. It is never shrunk automatically.

**Consequence.** Yield raises the asset's free amount. When an asset falls below what is marked on it, the person is told and decides.

**Alternative.** An egg owning a share of the asset, so it yields: wins once every deposit and withdrawal is known reliably.

## Open

What needs somebody before this can ship. Defaults taken are in their slices.

| Item                                                                                                                                             | Where it stands                                                  | Blocks                                               | Where                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------- |
| O1 — What a MeuPluggy item really returns                                                                                                        | spike, run by Gustavo (owner)                                    | the spec of Transaction and Investment               | [Investment](#investment)             |
| O2 — Whether MeuPluggy's "personal use" terms allow each invited person to use their own Pluggy application with Buzzy                           | pending with Gustavo (owner), who reads the terms or asks Pluggy | go-live of PluggyConnection for anyone but the owner | [PluggyConnection](#pluggyconnection) |
| O4 — The axolotl, the egg, the hatching and the baby as drawings. Section 8 of `docs/DESIGN/DESING.md` names the axolotl but has no drawings yet | needs design, by Gustavo (owner)                                 | the spec of Egg's screens                            | [Egg](#egg)                           |
| O3 — How the swipe queue looks and feels, on phone and on laptop                                                                                 | needs design, by Gustavo (owner)                                 | the spec of ReviewQueue's screen                     | [ReviewQueue](#reviewqueue)           |

## Slices

| Slice                                   | Delivers                                                                      | Status                                       |
| --------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------- |
| [PluggyConnection](#pluggyconnection)   | A person connects, sees health, disconnects, deletes their data               | clear — 1 default taken, go-live waits on O2 |
| [Category](#category)                   | Categories, etiquetas, rules and the starting set                             | clear — 2 defaults taken                     |
| [Transaction](#transaction)             | Daily sync, Extrato, spending by category, net worth                          | blocked by O1                                |
| [Transfer](#transfer)                   | Money between own accounts shown as one movement, never as spending           | clear — 2 defaults taken                     |
| [ReviewQueue](#reviewqueue)             | Swipe to confirm or correct, split, rule prompt                               | design                                       |
| [Budget](#budget)                       | Monthly limit per category and its notifications                              | clear — 1 default taken                      |
| [ManualTransaction](#manualtransaction) | Typed transactions and duplicate detection                                    | clear — 1 default taken                      |
| [Recurrence](#recurrence)               | Recurring spending and what is still to come this month                       | clear — 2 defaults taken                     |
| [CategoryTemplate](#categorytemplate)   | Gallery to publish and copy category sets                                     | clear — 1 default taken                      |
| [Investment](#investment)               | Portfolio by asset class, movements                                           | spike                                        |
| [Egg](#egg)                             | Eggs, amounts marked into them, and the baby axolotl when a target is reached | design                                       |

**Order:** PluggyConnection → Category → Transaction → Transfer → ReviewQueue → Budget → ManualTransaction → Recurrence → CategoryTemplate → Investment → Egg. The O1 spike runs first, alongside PluggyConnection and Category.

**Already handled by existing code** (not a task):

- Sign up, activate, log in with a password, log out → `users` and `session`.

**Left to the spec** (derivable from the repository, all as `users` does them): feature folder layout, error classes, migration style, tests, response shaping.

Every route below is consumed by the web app only. Each one reads and writes only the logged-in person's records. `PUT /api/v1/user/:username` does not check the session today: do not copy it.

---

### PluggyConnection

> **Delivers:** a person connects their banks, sees their health, disconnects, or deletes everything.
> **Status:** clear — 1 default taken, go-live waits on O2 · **Applies:** D1 (Own Pluggy application), D2 (Buzzy owns identity) · **Depends on:** nothing · **Screens:** Perfil → Conexões

**Behaviour**

| Situation                                                               | What happens                                                                                                                | Response                                     |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Pluggy refuses the client id or secret                                  | Nothing is saved                                                                                                            | 422, "Confira o client id e o client secret" |
| An item id is unknown to those credentials                              | That item is refused; the others stay                                                                                       | 422 naming the item                          |
| A bank needs the person, or Pluggy later refuses the stored credentials | Marked "needs attention"; one notification; sync skips it; data stays                                                       | shown on Conexões                            |
| MeuPluggy authorisation ends within 30 days (it lasts one year)         | One notification a month asking to renew in MeuPluggy                                                                       | —                                            |
| Disconnect                                                              | Only the credentials are erased. The connection, its items and all history stay; sync stops until new credentials are saved | 204                                          |
| Delete my data                                                          | Every record of the person is erased. Each later slice adds its own records to this                                         | 204                                          |

**Contract**

- `PUT /api/v1/pluggy-connection` `{ clientId, clientSecret }` → `200`
- `POST /api/v1/pluggy-connection/items` `{ itemId }` → `201` item with status
- `DELETE /api/v1/pluggy-connection` → `204`
- `DELETE /api/v1/data` → `204`
- `GET /api/v1/notifications` → `200` list; `PATCH /api/v1/notifications/:id` marks read
- Pluggy, read in this slice: `POST /auth`, `GET /items/{id}`.

**Data**

New records `pluggy_connections`, `pluggy_items`, `notifications`.

| Field or constraint                                    | What it means                                                        |
| ------------------------------------------------------ | -------------------------------------------------------------------- |
| `pluggy_connections.user_id` unique                    | Own Pluggy application                                               |
| `pluggy_connections.client_secret`                     | Null means disconnected                                              |
| `pluggy_items.consent_expires_at`                      | When MeuPluggy's authorisation ends; null means Pluggy reported none |
| `notifications` unique on person, kind, subject, month | The same notice about the same subject is sent once a month at most  |

**Open — defaults taken**

1. Where the encryption key lives. **Default: a new secret in the server's `.env`.** The repository rule asks the owner's approval when it is added.

---

### Category

> **Delivers:** a person's categories, etiquetas and rules, starting from a copy of Buzzy's set.
> **Status:** clear — 2 defaults taken · **Applies:** D5 (Kind decides what counts), D7 (Reviews are final) · **Depends on:** nothing · **Screens:** Categorias

**Behaviour**

| Situation                      | What happens                                                             | Response |
| ------------------------------ | ------------------------------------------------------------------------ | -------- |
| A person has no categories yet | Buzzy's set is copied to them: categories, etiquetas and rules           | 201      |
| Etiqueta created               | It belongs to one category for good; it cannot move to another           | 201      |
| Category deleted               | It is archived: it stays wherever it was used and cannot be chosen again | 204      |
| Kind changed after creation    | Refused: it would rewrite past totals                                    | 409      |
| Rule edited or deleted         | Only transactions that arrive afterwards use it                          | 200      |

**Contract**

- `GET/POST /api/v1/categories`, `PATCH/DELETE /api/v1/categories/:id`
- `POST /api/v1/categories/:id/tags`, `PATCH/DELETE /api/v1/tags/:id`
- `GET/POST /api/v1/classification-rules`, `PATCH/DELETE /api/v1/classification-rules/:id`

**Data**

New records `categories`, `tags`, `classification_rules`, `category_templates`.

| Field or constraint            | What it means                                        |
| ------------------------------ | ---------------------------------------------------- |
| `categories.archived_at`       | Set means deleted by the person but kept for history |
| `category_templates.author_id` | Null means Buzzy's own set                           |

**Open — defaults taken**

1. The content of Buzzy's set. **Default: the spec proposes it, with transfer categories for card bill payment, own-account transfer and investment.**
2. Two rules match one transaction. **Default: the longer text wins.**

---

### Transaction

> **Delivers:** the daily sync, Extrato, spending by category and etiqueta, and net worth over time.
> **Status:** blocked by O1 · **Applies:** D2 (Buzzy owns identity), D3 (Signed centavos), D4 (Parts carry classification), D6 (Month by São Paulo date) · **Depends on:** PluggyConnection, Category · **Screens:** Extrato, Início

**Behaviour**

| Situation                                                                                     | What happens                                                                                                                                     |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| First sync                                                                                    | Up to 12 months arrive. Transactions dated before that month go to History; the rest go to the review queue                                      |
| A known Pluggy id comes back changed (pending to posted, new description)                     | The same Buzzy transaction is updated; parts and review stay                                                                                     |
| A new Pluggy id has the account, date, amount and description of one Pluggy stopped returning | The pointer is replaced; parts and review stay                                                                                                   |
| Two transactions have the same account, date, amount and description but different Pluggy ids | Both are kept and both count. When their ids change, each new id takes over one old row, never the same row twice                                |
| Pluggy stops returning a transaction and nothing matches                                      | Marked Removed: out of totals and queue, kept in the table, restored if it returns                                                               |
| A transaction is dated in the future (an instalment)                                          | Stored as Upcoming: not counted and not queued until its date                                                                                    |
| A new item id is added for a bank already connected                                           | Its accounts re-attach to the existing ones by type, number and name; history is not duplicated                                                  |
| Pluggy fails while an item is being read                                                      | Nothing of that item is written                                                                                                                  |
| Every successful sync                                                                         | One balance snapshot per account. A missed day cannot be rebuilt later                                                                           |
| A person has several accounts at one institution (BTG Banking and BTG Investimentos)          | Stored as separate accounts, so a move between them is seen as a transfer. Screens show one entry for the institution with the balances added up |

**Contract**

- `GET /api/v1/transactions` filters: month, account, category, tag, reviewed → `200`
- `GET /api/v1/reports/spending?month=` → `200` totals per category, each split per etiqueta
- `GET /api/v1/reports/net-worth` → `200` one point per day
- `POST /api/v1/sync` → `202` ("Atualizar agora")
- Pluggy, read in this slice: accounts and transactions of each item.

**Data**

New records `bank_accounts`, `transactions`, `transaction_parts`, `balance_snapshots`.

| Field or constraint                      | What it means                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `bank_accounts`, not `accounts`          | Better Auth's `account` table is something else                                                            |
| `transactions.pluggy_transaction_id`     | Replaceable pointer; null on a typed transaction                                                           |
| `transactions.reviewed_at`               | Null means not reviewed                                                                                    |
| `pluggy_connections` gains `review_from` | First day of the month of the first sync. An unreviewed transaction dated before it is History, not queued |
| `transactions.removed_at`                | Set means Pluggy no longer returns it                                                                      |
| `transaction_parts.category_id`          | Null means "Sem categoria"                                                                                 |

**Flow**

```mermaid
sequenceDiagram
  participant J as Daily trigger
  participant S as Sync
  participant P as Pluggy
  participant DB
  J->>S: sync this person
  S->>P: authenticate with the person's credentials
  alt credentials refused
    S->>DB: connection needs attention · notification
    S-->>J: stop, nothing else written
  end
  S->>P: read accounts and the transactions of the re-read window
  alt Pluggy fails mid-read
    S-->>J: nothing written for this item
  end
  S->>DB: BEGIN
  loop each Pluggy transaction
    alt Pluggy id known
      S->>DB: update in place
    else matches a row Pluggy stopped returning
      S->>DB: replace the pointer, keep parts and review
    else new
      S->>DB: insert with one part and the rule's suggestion
    end
  end
  S->>DB: rows in the window not returned → removed
  S->>DB: balance snapshot of the day · COMMIT
```

**Alternatives considered**

- The daily trigger as a timer inside the API — wins while there is one API container. A scheduled call to an internal route, as `POST /api/v1/migrations` is reached today, wins otherwise.

**Open — defaults taken**

1. How far back each sync re-reads. **Default: 60 days**, to cover a card bill being restated.

---

### Transfer

> **Delivers:** money moved between the person's own accounts is one movement in Extrato and never counts as spending or income.
> **Status:** clear — 2 defaults taken · **Applies:** D3 (Signed centavos), D5 (Kind decides what counts), D7 (Reviews are final) · **Depends on:** Transaction, Category · **Screens:** Extrato

**Behaviour**

| Situation                                                                                                           | What happens                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A debit in one of the person's accounts and a credit of the same amount in another, within 2 days, neither reviewed | Linked as one transfer. Both legs get the transfer category and skip the queue. Extrato shows one line, "Nubank → Itaú" |
| The credit is a payment on the person's credit card                                                                 | Linked the same way: paying the bill is a transfer                                                                      |
| One leg was already reviewed                                                                                        | Nothing changes by itself. The queue shows a "Parece transferência entre suas contas" card                              |
| More than one transaction could be the other leg                                                                    | None is linked. The same card shows the candidates                                                                      |
| The person answers "Não é transferência"                                                                            | The link is removed, both legs go to the queue, and that pair is never linked again                                     |
| The other account is not connected, so one leg is visible                                                           | Not linked. The person classifies it as a transfer once and a rule covers the next ones                                 |

**Contract**

- `POST /api/v1/transfers` `{ outTransactionId, inTransactionId }` → `201` (linked by hand)
- `DELETE /api/v1/transfers/:id` → `204` ("Não é transferência")

**Data**

New record `transfers`.

| Field or constraint                            | What it means                       |
| ---------------------------------------------- | ----------------------------------- |
| A transaction is a leg of at most one transfer | One movement, two legs, never three |

**Alternatives considered**

- Recognising a one-leg transfer because the receiver's document number is the person's own — wins if O1 shows MeuPluggy sends payer and receiver.

**Open — defaults taken**

1. How far apart the two legs may be dated. **Default: 2 days.**
2. A transfer with a fee, where the amounts differ. **Default: not linked automatically.**

---

### ReviewQueue

> **Delivers:** the review queue: swipe to confirm or correct, split, and turn a correction into a rule.
> **Status:** design · **Applies:** D4 (Parts carry classification), D7 (Reviews are final) · **Depends on:** Transfer, Category · **Screens:** A revisar

**Behaviour**

| Situation                                           | What happens                                                                                                           | Response |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------- |
| Swipe right on a card with a suggestion             | Reviewed with the suggestion; leaves the queue                                                                         | 200      |
| Swipe right on a card with no suggestion            | Refused: a category is needed first                                                                                    | 422      |
| Swipe left                                          | Opens category, etiqueta and split; saving marks it reviewed                                                           | 200      |
| Split saved whose parts do not add up to the amount | Refused, nothing saved                                                                                                 | 422      |
| The person changes the category                     | Before saving, asked "Aplicar a outras de …?": só esta, esta e as próximas, or todas. The answer travels with the save | —        |
| "Esta e as próximas" or "todas"                     | A rule is created with the save. "Todas" also re-suggests, once, the transactions already synced and not reviewed      | 200      |
| Undo, right after a swipe                           | The transaction returns to the queue as it was                                                                         | 200      |
| The queue is empty                                  | "Tudo em dia"                                                                                                          | —        |

**Contract**

- `GET /api/v1/review-queue` → `200`
- `PUT /api/v1/transactions/:id/classification` `{ parts, ruleScope }` → `200`
- `POST /api/v1/transactions/:id/review` → `200`

**Needs design**

- Design: the swipe card on phone and its equivalent on laptop, where there is no swipe. It answers for: card with and without suggestion, possible-duplicate card, possible-transfer card, split, rule prompt, undo, empty queue. A prototype settles this faster than questions.

---

### Budget

> **Delivers:** a monthly limit per expense category, with notifications at 80% and when passed.
> **Status:** clear — 1 default taken · **Applies:** D3 (Signed centavos), D5 (Kind decides what counts), D6 (Month by São Paulo date) · **Depends on:** Transaction · **Screens:** Orçamento

**Behaviour**

| Situation                                   | What happens                                                                              | Response |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- | -------- |
| A limit is set                              | It holds for that month and every later one until changed                                 | 200      |
| A limit is changed                          | Earlier months keep the limit they had                                                    | 200      |
| Limit on an income or transfer category     | Refused                                                                                   | 422      |
| The category is archived                    | Its limit ends that month                                                                 | —        |
| Spending reaches 80%, then passes the limit | One notification each, per category and month: "Você passou R$ 120,00 do limite de Lazer" | —        |

**Contract**

- `PUT /api/v1/budgets/:categoryId` `{ limit, fromMonth }` → `200`; `GET /api/v1/budgets?month=` → `200`

**Data**

New record `budgets`.

**Open — defaults taken**

1. Unused budget. **Default: it does not roll over to the next month.**

---

### ManualTransaction

> **Delivers:** transactions typed by hand, and detection of a duplicate when sync brings the same one.
> **Status:** clear — 1 default taken · **Applies:** D2 (Buzzy owns identity), D3 (Signed centavos) · **Depends on:** ReviewQueue · **Screens:** Extrato → Adicionar

**Behaviour**

| Situation                                                                                     | What happens                                                                                          | Response |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------- |
| Typed on a manual account (cash)                                                              | Saved as Reviewed; never checked for duplicates                                                       | 201      |
| Sync brings a transaction on the same account, same amount, date within 3 days of a typed one | Both stay and both count; the review queue shows a "Parece a mesma" card and one notification is sent | —        |
| The person answers "Unir"                                                                     | One transaction remains: Pluggy's date and description, the typed one's parts                         | 200      |
| The person answers "São diferentes"                                                           | Both stay; the pair is never asked about again                                                        | 200      |
| A synced transaction is deleted by the person                                                 | Refused: only typed ones can be deleted                                                               | 409      |

**Contract**

- `POST /api/v1/transactions` → `201`; `PATCH/DELETE /api/v1/transactions/:id`
- `POST /api/v1/transactions/:id/duplicate` `{ answer: merge | different }` → `200`

**Data**

| Field or constraint                  | What it means                                                     |
| ------------------------------------ | ----------------------------------------------------------------- |
| `bank_accounts.pluggy_item_id`       | Null means a manual account                                       |
| `transactions.possible_duplicate_of` | The transaction this one may repeat; null means no open suspicion |

**Open — defaults taken**

1. Merging without asking. **Default: never.** A wrong automatic merge hides a real purchase.

---

### Recurrence

> **Delivers:** recurring spending is recognised, and Início shows what is still to come this month.
> **Status:** clear — 2 defaults taken · **Applies:** D6 (Month by São Paulo date) · **Depends on:** Transaction · **Screens:** Início, Recorrentes

**Behaviour**

| Situation                                                               | What happens                                                                                     |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| The same description appears in 3 months in a row with a similar amount | Suggested as recurring; the person confirms or dismisses; a dismissed one is not suggested again |
| A confirmed recurrence has not appeared this month                      | Listed under "Ainda vai cair" with its expected amount                                           |
| The month ends without it                                               | Shown as "Não veio"; after 2 months it ends                                                      |
| An Upcoming transaction dated later this month                          | Listed in the same place                                                                         |

**Contract**

- `GET /api/v1/recurrences` → `200`; `PATCH /api/v1/recurrences/:id` `{ status }` → `200`

**Data**

New record `recurrences`, whose status is suggested, confirmed, dismissed or ended.

**Open — defaults taken**

1. "Similar amount". **Default: within 10%.**
2. Whether what is still to come counts against the budget. **Default: shown, not counted.**

---

### CategoryTemplate

> **Delivers:** a gallery inside Buzzy where a person publishes their category set and others copy it.
> **Status:** clear — 1 default taken · **Applies:** D7 (Reviews are final) · **Depends on:** Category · **Screens:** Categorias → Galeria

**Behaviour**

| Situation                                  | What happens                                                                                                            | Response |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | -------- |
| A person never publishes                   | Their categories, etiquetas and rules stay private: no other person can see them                                        | —        |
| Publish                                    | A copy of the person's categories and etiquetas is listed with their username. No amount or transaction is included     | 201      |
| Rules at publish time                      | Each rule is included only if the person ticks it: a rule can hold someone's name                                       | —        |
| The publisher edits their categories later | The published copy does not change until they publish again                                                             | —        |
| Import                                     | Categories, etiquetas and rules missing by name are added. Nothing of the importer's is renamed, removed or re-reviewed | 200      |
| Unpublish                                  | Gone from the gallery; copies already imported stay                                                                     | 204      |

**Contract**

- `GET /api/v1/category-templates` → `200`; `POST /api/v1/category-templates` `{ name, ruleIds }` → `201`
- `POST /api/v1/category-templates/:id/import` → `200`; `DELETE /api/v1/category-templates/:id` → `204`

**Open — defaults taken**

1. Who sees the gallery. **Default: every logged-in person.**

---

### Investment

> **Delivers:** the portfolio by asset class, each asset's movements, and assets typed by hand.
> **Status:** spike · **Applies:** D2 (Buzzy owns identity), D3 (Signed centavos) · **Depends on:** PluggyConnection, Transaction · **Screens:** Investimentos

**Behaviour**

| Situation                                                                                   | What happens                                                                                                                                   |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Positions arrive with the same institution, name and rate (several CDBs at 100% of the CDI) | They are one investment whose balance is their sum. The same name at another rate is another investment                                        |
| An investment arrives for the first time                                                    | It gets a suggested class from Pluggy's type: Renda fixa, Ações, Fundos imobiliários, Internacional, Cripto or Previdência                     |
| The person changes an asset's class or creates a class                                      | It holds on every later sync                                                                                                                   |
| A position's Pluggy id changes, or a deposit is added or withdrawn                          | The investment's balance follows its positions; its class and egg marks stay                                                                   |
| Every position of an investment is withdrawn or stops arriving                              | It leaves the portfolio and is kept for history; its balance becomes zero. It returns with its class and egg marks if a position arrives again |
| An asset typed by hand                                                                      | The person keeps its balance up to date; it is never synced                                                                                    |
| Every successful sync                                                                       | One balance snapshot per asset. Net worth includes investments from that day on                                                                |

**Contract**

- `GET /api/v1/investments` → `200`; `POST /api/v1/investments` (typed) → `201`; `PATCH /api/v1/investments/:id` `{ assetClassId, balance }` → `200`
- `GET /api/v1/investments/:id/movements` → `200`
- `GET/POST /api/v1/asset-classes`

**Data**

New records `investments`, `investment_positions`, `asset_classes`, `investment_movements`.

| Field or constraint                                                     | What it means                                                          |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| One synced investment per person, institution, name, rate and rate type | The product. Class, eggs and snapshots point here, never at a position |
| `investment_positions.pluggy_investment_id`                             | Replaceable pointer. A typed asset has no positions                    |

**Spike**

- Spike O1: the owner connects their own MeuPluggy and reads what comes back. It answers five questions.
  - Do investments and their movements arrive, and from which institutions? Yes: this slice syncs them. No: this slice is typed assets only.
  - Does the current transactions endpoint work for MeuPluggy items? Pluggy retires the older one on 2026-12-31.
  - Does a bank-account debit arrive with a negative or positive amount? It confirms D3's mapping.
  - Are card purchases on the open bill returned, and with which status?
  - Does a transaction carry the payer's and the receiver's document number? It decides the alternative in Transfer.
- It stops after one afternoon, or when the five answers are written here.
- Read on 2026-12-22 through the Pluggy Passport MCP, on Nubank and BTG Pactual items. The MCP hides some API fields, so two answers and a half are still missing and O1 stays open.

| Question                        | Answer                                                                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Investments and movements       | Positions arrive from both banks: CDB, LCA, Tesouro, stocks, real estate funds, ETF. Movements: not visible, needs the API         |
| Current transactions endpoint   | Not visible, needs the API before 2026-12-31                                                                                       |
| Sign of a bank-account debit    | Negative. A card purchase is positive. D3 holds: read `type`, not the sign                                                         |
| Open bill                       | Returned as `PENDING`, on both banks. Future instalments too, with their future date; BTG does not write "2/10" in the description |
| Payer's and receiver's document | Not visible, needs the API. Nubank writes the other party's name in the description; BTG writes only "Pix"                         |

- Also seen, not decided yet:
  - Transactions carry a category, often wrong. The pricing page says MeuPluggy has none; confirm on the API.
  - An item can update in part: Nubank's card data stopped at the monthly Open Finance limit while its transactions kept arriving. No slice says what the person sees.
  - The caixinha's name is not returned, so two caixinhas at the same rate are one investment.
- How movements are classified is decided once the spike shows which movement types arrive.

---

### Egg

> **Delivers:** eggs, amounts of investments and accounts marked into them, Metas showing progress, and the baby axolotl when a target is reached.
> **Status:** design · **Applies:** D3 (Signed centavos), D8 (Egg is a label) · **Depends on:** Transaction, Investment · **Screens:** Metas, Investimentos

**Behaviour**

| Situation                                                | What happens                                                                                                          | Response                                 |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Mark R$ 4.000 of a R$ 12.000 fund for the egg Viagem     | Saved; the fund's free amount is R$ 8.000                                                                             | 200                                      |
| Mark part of a checking or savings balance               | Same as an investment. A credit card cannot be marked                                                                 | 200                                      |
| Mark more than the free amount                           | Refused                                                                                                               | 422, "Esse ativo tem R$ 8.000,00 livres" |
| The balance falls below what is marked on it             | Nothing is changed; the shortfall is shown; one notification                                                          | —                                        |
| The marked amount reaches the egg's target               | The egg hatches: a baby axolotl is born, shown on Metas, with one notification                                        | —                                        |
| After hatching, the marked amount falls below the target | The baby stays born and grows sadder the further below it is. It is happy again when the amount is back at the target | —                                        |
| The egg has no target                                    | It never hatches; it only separates money                                                                             | —                                        |

**Contract**

- `GET/POST /api/v1/eggs`, `PATCH/DELETE /api/v1/eggs/:id`
- `PUT /api/v1/eggs/:id/allocations` `{ investmentId or bankAccountId, amount }` → `200`

**Data**

New records `eggs`, `egg_allocations`.

| Field or constraint                                                          | What it means                                                                                          |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `egg_allocations` points at one investment or one bank account, once per egg | Never both, never neither                                                                              |
| `eggs.target_amount`                                                         | Null means an egg that is not a meta                                                                   |
| `eggs.hatched_at`                                                            | Set once, when the target is first reached. The baby's mood is read from the marked amount, not stored |

**Needs design**

- Design O4: the axolotl, the egg and the baby. It answers for: egg without target, egg in progress, the hatching, happy baby, sad baby. The design system today says the mascot only celebrates.

## References

- `docs/DESIGN/DESING.md` — the interface design system: tabs, components, asset classes, voice.
- `.claude/rules/api/` — the conventions the spec follows.

Pluggy pages, all read 2026-12-05:

- [MeuPluggy personal use](https://docs.pluggy.ai/en/docs/guides/meu-pluggy-personal-use) — limits, refresh, authorisation, what a person holds.
- [Pricing](https://www.pluggy.ai/pricing) — paid plan price; no automatic categorisation on MeuPluggy.
- [Transactions](https://docs.pluggy.ai/en/docs/products/transactions) — fields, history depth, endpoint retirement date.
- [Credit card statement cycle](https://docs.pluggy.ai/en/docs/products/credit-card-statement-cycle) — ids change around bill closing.
- [Investments](https://docs.pluggy.ai/en/docs/products/investments), [investment transactions](https://docs.pluggy.ai/en/docs/products/investment-transactions) — not confirmed for MeuPluggy (O1).
- [Item lifecycle](https://docs.pluggy.ai/en/docs/connections/item-lifecycle), [consents](https://docs.pluggy.ai/en/docs/connections/consents) — item statuses and expiry.
