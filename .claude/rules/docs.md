---
description: What each folder under docs/ is for and where a new document goes
paths:
  - "docs/**"
---

# Docs

`docs/` holds the long-lived context of the project. Put a document in the place below that matches its kind. Do not create a new top-level folder without asking.

| Place                                 | What goes there                                                                                                                                                |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/*.md` (the root)                | Design documents about the product as a whole: user journeys, data model, key decisions, slices. `docs/user-journeys.md` is the map every feature starts from. |
| `docs/DESIGN/`                        | Visual design only: the design system, color, type, components, mascot, screen layouts. Nothing about behavior, data or API belongs here.                      |
| `docs/PRD/`                           | Product requirement documents: the problem and what the product must decide, before any technical design.                                                      |
| `docs/ADR/`                           | Architecture decision records: one decision per file, with the reason and what was rejected.                                                                   |
| `docs/ROADMAP/<milestone>/`           | `todo.md` lists the milestone's items.                                                                                                                         |
| `docs/ROADMAP/<milestone>/<item id>/` | The design and the plan of one roadmap item, for example `M2/M2I29/social-login.md`. A `*.task.md` file is the plan a builder implements.                      |

## Where the skills write

The skills name their own default folders. In this repository they write here instead:

- `tlc-discover` → `docs/<name>.md` when it covers the whole product, or the roadmap item's folder when it covers one item. Never `.design/` and never `docs/DESIGN/`.
- `tlc-prd` → `docs/PRD/<slug>.md`, not `.prd/`.
- `create-adr` → `docs/ADR/`.

## Rules

- One fact has one home. Link to the document that owns it; do not copy its tables.
- When two documents disagree, the more specific one wins: a roadmap item's plan over `docs/user-journeys.md` for that item, and `docs/DESIGN/DESING.md` over any screen.
- Documents are written in English. Product copy inside them stays in Brazilian Portuguese.
- A document that a later one replaces is marked `superseded by <path>` in its header. It is not deleted.
- Update the document when the decision changes. A design that no longer matches what was decided is worse than none.
