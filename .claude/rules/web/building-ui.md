---
description: Building UI - every interface is built with the frontend-design skill, from a validated prototype, following DESING.md
paths:
  - "apps/web/app/**"
  - "apps/web/components/**"
---

# Building UI

**All UI is built with the `frontend-design` skill.** Load it before any UI work: drawing a screen on the canvas, writing a new page, component or screen state in `apps/web`, or changing how an existing one looks. No interface is built any other way.

Three rules cover every piece of UI work. They apply together, in this order.

## 1. Load the frontend-design skill

- Load `frontend-design` at the start of the task, before the first line of UI code or the first shape on the canvas.
- It applies to the canvas and to the code alike, and to small visual changes as much as to new pages.

## 2. The prototype comes first

- The prototype is the Claude Design canvas "Buzzy Finance — landing e login": https://claude.ai/artifact/7rvbSo18hxsNLGrAUJBwLd. Every screen lives there, one canvas page per screen, at 1440, 1280 and 390 wide.
- A screen or state is ready to build only when it is on that canvas and the owner (Gustavo) said in chat that it is validated.
- A screen or state that is missing from the canvas is drawn there first, with the `frontend-design` skill, not in code. Draw it in the canvas that already exists; never start a new one. Then stop and ask the owner to validate it.
- Build only what the validated canvas shows. An extra the canvas does not show, such as a link, a message or a state, is drawn and validated first, or left out. `docs/DESIGN/DESING.md` and the existing code guide how a screen looks, never what it contains.
- States that only redirect (an expired session going to `/login`) need no screen. Write them as a note on the canvas page instead.

## 3. Follow DESING.md

- `docs/DESIGN/DESING.md` sets the tokens, type, components and voice. The canvas and the code both follow it.
- When the prototype breaks a DESING.md rule, point out the conflict to the owner and let them choose. Fix the canvas or DESING.md first and the code after, so the canvas, DESING.md and the code always agree.
- The code matches the validated canvas: layout, copy, states and spacing. A difference is a bug in the code, unless the owner changed the canvas.
