---
description: How a web page or screen gets built - prototype first, frontend-design skill, DESING.md
paths:
  - "apps/web/app/**"
  - "apps/web/components/**"
---

# Web pages

A page is built only from a validated prototype. Three rules cover any new page, any new screen state and any visual change to an existing page.

## 1. The prototype comes first

- The prototype is the Claude Design canvas "Buzzy Finance — landing e login": https://claude.ai/artifact/7rvbSo18hxsNLGrAUJBwLd. Every screen lives there, one canvas page per screen, at 1440, 1280 and 390 wide.
- A screen or state is ready to build only when it is on that canvas and the owner (Gustavo) said in chat that it is validated.
- A screen or state that is missing from the canvas is drawn there first, not in code. Draw it in the canvas that already exists; never start a new one. Then stop and ask the owner to validate it.
- Never fill a gap in the prototype with code built only from `docs/DESIGN/DESING.md` or from the code that already exists. That includes extras such as a link, a message or a state the prototype does not show: draw them and get them validated, or leave them out.
- States that only redirect (an expired session going to `/login`) need no screen. Write them as a note on the canvas page instead.

## 2. Use the frontend-design skill

Load the `frontend-design` skill before drawing a screen on the canvas and before writing or restyling a page in `apps/web`.

## 3. Follow DESING.md

- `docs/DESIGN/DESING.md` sets the tokens, type, components and voice. The canvas and the code both follow it.
- When the prototype breaks a DESING.md rule, do not pick one side on your own. Point out the conflict to the owner, then fix the canvas or DESING.md first. The code comes after that, so the canvas, DESING.md and the code always agree.
- The code matches the validated canvas: layout, copy, states and spacing. A difference is a bug in the code, unless the owner changed the canvas.
