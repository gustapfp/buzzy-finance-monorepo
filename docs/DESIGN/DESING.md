# DESIGN.md — Finanças Pessoais

The single reference for designing and building the app's screens. When this document and a screen disagree, the document wins: fix the screen or update this file.

The product UI is in Brazilian Portuguese, so copy examples below stay in Portuguese.

---

## 1. Principles

1. **Calm like a bank, friendly like an app.** The interface is white, quiet and orderly. The cuteness lives in the mascot, never in the components.
2. **One brand color.** Navy is the brand and the action color. Sky is the only accent. There is no third brand color.
3. **Money is the hero.** Large, aligned, legible numbers. Every screen answers "how much?" first and "what?" second.
4. **Color has a role, not decoration.** Every color in the system has a fixed job (section 3). A new color only comes in with a new job documented here.
5. **Nothing relies on color alone.** Income and expenses carry a sign (+/−); status carries a word or icon; charts carry a legend and labels.
6. **No noise.** No gradients, no shadows on cards, no emoji, no colored side borders.

Language references: Apple (whitespace, tight headline tracking, pills), Coinbase (one action color, tabular numbers), Mercury and Wise (single-color brand).

---

## 2. Voice and content

- Brazilian Portuguese, addressing the user as **você**. Short, direct sentences.
- Buttons and actions: verb first, 1 to 3 words, sentence case. "Adicionar gasto", "Criar meta", "Ver tudo". Never "OK", "Enviar" or "Clique aqui".
- Sentence case everywhere: titles, tabs, labels. "Resumo do mês", never "Resumo Do Mês".
- No exclamation marks and no emoji in the interface.
- Gentle about money: "Você passou R$ 120,00 do limite de Lazer". Never "Você estourou o orçamento!".
- Errors say what happened and how to fix it: "Digite um valor maior que zero".
- Empty states invite: a title naming the space ("Crie sua primeira meta"), one line of explanation and a verb button.
- The mascot celebrates (goals reached, onboarding, empty states). The interface informs.

### Money

- Format: `R$ 1.234,56`, always with cents in lists and totals. Charts and axes may abbreviate: `R$ 1,2 mil`, `R$ 3,4 mi`.
- Signs: `+ R$ 7.200,00` and `− R$ 186,40`, with a space after the sign and a real minus character (U+2212), not a hyphen.
- Every number uses `font-variant-numeric: tabular-nums`.
- Percentages: `+0,9%`, `−2,4%`, one decimal place.

---

## 3. Color

Every text pairing below passes WCAG AA (4.5:1). Meaningful graphics (bars, icons, control borders) pass 3:1.

### 3.1 Brand

| Token           | Hex       | Use                                                                                                                                                      |
| --------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `navy`          | `#1B3A8C` | Brand and action color: primary button, links, active item, balance card, goal bar. White text on it (10.3:1). As text on white or `background`: ≥9.5:1. |
| `navy-pressed`  | `#132E7F` | Pressed primary button.                                                                                                                                  |
| `navy-light`    | `#E6EFFF` | Category tile background, selected item, active chip. `navy` text on it (8.9:1).                                                                         |
| `on-navy`       | `#FFFFFF` | Text and icons on `navy`.                                                                                                                                |
| `on-navy-muted` | `#DCE6FF` | Secondary labels on `navy` (8.3:1).                                                                                                                      |
| `sky`           | `#53CDFF` | Accent. Fill only: chart highlight, "new" indicator, chart selection marker, mascot details. Text on it in `ink` (9.5:1). **Never as a text color.**     |
| `sky-text`      | `#006D95` | Sky as text or icon, on white (5.8:1) or `sky-light` (5.2:1).                                                                                            |
| `sky-light`     | `#DEF6FF` | Background for tips, positive notices and the mascot card.                                                                                               |

**Brand rules**

- Solid `navy` appears in at most **two blocks per screen**: the balance card and the primary button.
- `sky` is seasoning: at most two elements per screen. If everything is highlighted, nothing is.
- Don't invent in-between shades. Need another blue? Use the scale in section 3.4.

### 3.2 Neutrals (with a touch of navy)

The grays lean slightly toward blue (hue 265 in OKLCH). That is what makes the interface feel like one family. Never use pure neutral gray (`#888`, `#ccc`).

| Token              | Hex       | Use                                                                   |
| ------------------ | --------- | --------------------------------------------------------------------- |
| `surface`          | `#FFFFFF` | Cards, sheets, fields.                                                |
| `background`       | `#F4F6FB` | Screen background.                                                    |
| `background-muted` | `#EFF4FC` | Recessed areas, progress track, secondary button, neutral chips.      |
| `line`             | `#E4E8F0` | 1px dividers and card outlines. Decorative.                           |
| `border`           | `#8A8E96` | Text field border at rest (3.3:1 on white).                           |
| `ink`              | `#181B20` | Titles, amounts and primary text (≥15:1).                             |
| `text`             | `#52555C` | Body and secondary text (≥6.9:1).                                     |
| `text-muted`       | `#676B73` | Captions, dates, placeholders (≥4.7:1 on `surface` and `background`). |

### 3.3 Semantic

| Token     | Hex       | Use                                                                         |
| --------- | --------- | --------------------------------------------------------------------------- |
| `income`  | `#08794B` | Positive amounts and investment gains. **Text only**, always with `+`.      |
| `expense` | `#C9302C` | Exceeded limits, investment losses, errors. **Text only**, always with `−`. |
| `warning` | `#875800` | Notices ("vence amanhã"), on `#FEEFDC`.                                     |

- In transaction lists, expenses use `ink` with `−`. Most rows are spending, and red everywhere is alarming. `expense` is for totals, limits and errors.
- `income` and `expense` are never the fill of a button, card or category chart.

### 3.4 Navy scale (single-series charts)

| Step       | Hex       | Use                                               |
| ---------- | --------- | ------------------------------------------------- |
| `navy-50`  | `#E6EFFF` | Chart area background, bands.                     |
| `navy-100` | `#C3D4F9` | Context bars and lines (past months, comparison). |
| `navy-200` | `#95B0EB` | Secondary series; navy in dark mode.              |
| `navy-300` | `#5F83D4` | Middle step for heatmaps.                         |
| `navy-400` | `#355AB4` | Middle step for heatmaps.                         |
| `navy-500` | `#1B3A8C` | The data in focus.                                |

### 3.5 Chart palette (categories)

Use **only** for real categories (portfolio by asset type, spending by category in a donut). Colors 2 to 6 were generated in OKLCH at the same lightness (L 0.62, C 0.13), rotating only the hue, so no series draws more attention than another. All are ≥3:1 on white.

| Order | Name       | Hex       |
| ----- | ---------- | --------- |
| 1     | Navy       | `#1B3A8C` |
| 2     | Deep sky   | `#0093C5` |
| 3     | Teal       | `#009E97` |
| 4     | Leaf green | `#349D62` |
| 5     | Lavender   | `#8677CE` |
| 6     | Orchid     | `#A86AB6` |

- Always apply **in this order**. A category's color never changes between screens: if Renda fixa is 1 in the portfolio, it is 1 across the whole app.
- At most 6 categories per chart. From the 7th on, group them into "Outros", in `#8A8E96`.
- Text on these colors: `ink`. On navy: white.

### 3.6 Dark theme (for when it is implemented)

| Token                 | Light                 | Dark                  |
| --------------------- | --------------------- | --------------------- |
| `background`          | `#F4F6FB`             | `#0D0F13`             |
| `surface`             | `#FFFFFF`             | `#16181D`             |
| `background-muted`    | `#EFF4FC`             | `#1D2433`             |
| `line`                | `#E4E8F0`             | `#2A2E37`             |
| `ink`                 | `#181B20`             | `#E6E9EF`             |
| `text` / `text-muted` | `#52555C` / `#676B73` | `#A3A7B0`             |
| `navy` (action)       | `#1B3A8C`             | `#95B0EB`             |
| `on-navy`             | `#FFFFFF`             | `#0B1020`             |
| `sky`                 | `#53CDFF`             | `#53CDFF`             |
| `income` / `expense`  | `#08794B` / `#C9302C` | `#4CD396` / `#FF7B72` |

In dark mode navy becomes light and the text on it becomes dark. That is why you **never hard-code `#FFFFFF` on the action color: use the `on-navy` token.**

---

## 4. Typography

- One family: **Figtree** (Google Fonts, weights 400 and 600).
  `https://fonts.googleapis.com/css2?family=Figtree:wght@400;600&display=swap`
- Fallback: `system-ui, -apple-system, "Segoe UI", sans-serif`.
- Two weights only: 400 and 600. No 700 or heavier.
- Headlines use negative letter-spacing; body text is 17px (the extra pixel gives a reading rhythm).

| Style           | Size / line height | Weight | Letter-spacing | Use                                       |
| --------------- | ------------------ | ------ | -------------- | ----------------------------------------- |
| `amount-hero`   | 48 / 52            | 600    | −1.2px         | Main balance. One per screen.             |
| `screen-title`  | 34 / 40            | 600    | −0.6px         | Title at the top of the screen.           |
| `section-title` | 22 / 28            | 600    | −0.3px         | Section and card titles.                  |
| `body`          | 17 / 25            | 400    | −0.2px         | Running text.                             |
| `body-strong`   | 17 / 25            | 600    | −0.2px         | Transaction names, list amounts, buttons. |
| `caption`       | 14 / 20            | 400    | 0              | Dates, categories, tips. In `text-muted`. |
| `label`         | 13 / 18            | 600    | 0              | Field labels, chips, chart axes.          |

On mobile, `amount-hero` drops to 40/44 and `screen-title` to 28/34.

---

## 5. Space, shape and depth

### Spacing (base 8)

`4 · 8 · 12 · 16 · 24 · 32 · 48 · 80` px (`space-1` … `space-20`).

- Side margin: 16px on mobile, 32px on laptop and desktop.
- Card padding: 20px on mobile, 24px on desktop.
- Between cards: 16px on mobile, 24px on desktop.
- Between sections: 48px.

### Radii

| Token         | Value | Use                                                          |
| ------------- | ----- | ------------------------------------------------------------ |
| `radius-sm`   | 8px   | Compact elements.                                            |
| `radius-md`   | 12px  | Text fields.                                                 |
| `radius-lg`   | 24px  | Cards, sheets, balance card.                                 |
| `radius-tile` | 28%   | Category and mascot tiles (rounded squares, like app icons). |
| `radius-pill` | 999px | Buttons, chips, search, progress bars.                       |

Three grammars that never mix: **pill** is action, **card** is container, **tile** is category or mascot.

### Depth

- Cards have no shadow. Separation comes from the contrast between `surface` (white) and `background`.
- The only shadow: `0 4px 16px rgba(24, 27, 32, 0.06)`, for floating sheets, menus and bars.
- On press, buttons shrink: `transform: scale(0.96)` over 100ms.
- Keyboard focus on every control: `outline: 2px solid #1B3A8C; outline-offset: 2px`.

---

## 6. Components

All use the tokens above. Minimum touch target: 44×44px.

### Button

| Variant     | Look                                            | When                                                                  |
| ----------- | ----------------------------------------------- | --------------------------------------------------------------------- |
| `primary`   | `navy` pill, `on-navy` text                     | The main action. **One per screen.**                                  |
| `secondary` | `background-muted` pill, `ink` text             | Alternatives ("Cancelar", "Exportar").                                |
| `outline`   | `surface` pill, 1.5px `line` border, `ink` text | Sign in with another provider ("Entrar com Google"), on a white card. |
| `link`      | `navy` text only                                | Light actions ("Ver tudo").                                           |

Height 48px (36px for `sm`). Horizontal padding 24px. `body-strong`.

### BalanceCard

Solid `navy` block, `radius-lg`, padding 32/24. Label in `on-navy-muted`, balance in white `amount-hero`, a 1px divider in `rgba(255,255,255,0.24)`, and below it Entradas and Saídas with signs, in white. One per screen, at the top.

### TransactionRow

Category tile (44px) + name (`body-strong`) + date · category (`caption`) + right-aligned amount. Income with `+` in `income`; expense with `−` in `ink`. `line` divider between rows.

### CategoryTile

`radius-tile` square, `navy-light` background, initial (later, an icon) in `navy`. **Every category uses the same tile.** Category colors only appear inside charts (3.5).

### GoalProgress

Title (`body-strong`), percentage in `navy`, an 8px pill bar: `background-muted` track, `navy` fill. Below, "R$ x de R$ y" in `caption`. Goal reached: `sky` fill and the mascot celebrates.

### TextField

Label above (`label`), 48px box, `radius-md`, 1.5px `border`. On focus, the border turns `navy` with a 1px ring. Error: `expense` border and message in `expense` below. Money fields: "R$" prefix in `text-muted` and a decimal keyboard.

### Badge / Chip

13px/600 pill. Neutral: `background-muted` + `ink`. Active: `navy-light` + `navy`.

### Navigation

- **Mobile:** bottom tab bar (Início, Extrato, Metas, Orçamento, Perfil), 24px stroke icons with 11px labels. Active tab in `navy`, the others in `text-muted`.
- **Laptop and desktop:** 220–260px side menu on `surface`, active item as a `navy-light` pill with `navy` text.

---

## 7. Charts and data

1. **Start monochrome.** Most charts have one series: use `navy-100` for context and `navy` for the data in focus (the current month, the selected value).
2. **Highlight with `sky`** only one point per chart: the value the user tapped, or the goal.
3. **Categories** only with the palette in section 3.5, in order, up to 6 colors.
4. **Gains and losses** (investments) in `income` and `expense`, as text with a sign. In return line charts the line is `navy`; its color does not change with the result. The number beside it says whether it went up or down.
5. Axes and gridlines in `line`, labels in `label` and `text-muted`. No vertical gridlines.
6. Bars with rounded tops (8px) and 8px gaps between them.
7. Donuts about 14% of the diameter thick, with a legend beside them, never color alone: name + percentage.
8. Every chart needs a text alternative (`aria-label` with a summary, or a table).

### Investments tab

Same rules. It may carry a bit more visual weight (more charts), but it gets no color of its own. Its identity comes from the category palette applied to asset types:

| Asset type                    | Color (fixed order) |
| ----------------------------- | ------------------- |
| Renda fixa (fixed income)     | 1 · Navy            |
| Ações (stocks)                | 2 · Deep sky        |
| Fundos imobiliários (REITs)   | 3 · Teal            |
| Internacional (international) | 4 · Leaf green      |
| Cripto (crypto)               | 5 · Lavender        |
| Previdência (pension)         | 6 · Orchid          |

---

## 8. Mascot

- An axolotl. It lays the eggs that hold savings, and a baby axolotl hatches when an egg reaches its target. Until it is drawn, no screen should invent a character.
- Style: flat, solid shapes, cream body (`#F6ECD6`), small charcoal eyes and mouth (`#2A2B2E`), no outline, on a `radius-tile` tile in `navy`, cropped by the tile's edge.
- Where it appears: onboarding, empty states, goals reached, tips of the month (card on `sky-light`).
- Where it never appears: in the middle of numbers, on amount errors, on payment screens.
- At most one mascot per screen.

---

## 9. Layout and responsiveness

Every screen ships in three formats:

| Format  | Reference width | Structure                                                       |
| ------- | --------------- | --------------------------------------------------------------- |
| Mobile  | 390px           | Single column, bottom tabs, 16px margin.                        |
| Laptop  | 1280px          | Side menu + content in 2 columns.                               |
| Desktop | 1440px          | Side menu + content in 2 columns, up to 1200px of usable width. |

- Reading order on every home screen: balance → actions → mascot tip → goals → transactions.
- In 2 columns: summary on the left (balance, charts), lists on the right (transactions, goals).
- Below 768px, columns stack and the side menu becomes bottom tabs.

---

## 10. Accessibility (checklist for every screen)

- [ ] Text at 4.5:1 (3:1 from 24px, or 19px bold).
- [ ] Bars, icons and control borders at 3:1.
- [ ] No information by color alone: a sign, word or icon goes with it.
- [ ] Touch targets of at least 44×44px.
- [ ] Visible focus on every control.
- [ ] Real `<button>`, `<a>`, `<label>` and `<input>`; icon-only controls get an `aria-label`.
- [ ] Every chart has a text summary.

---

## 11. Tokens in CSS

```css
:root {
  /* brand */
  --navy: #1b3a8c;
  --navy-pressed: #132e7f;
  --navy-light: #e6efff;
  --on-navy: #ffffff;
  --on-navy-muted: #dce6ff;
  --sky: #53cdff;
  --sky-text: #006d95;
  --sky-light: #def6ff;

  /* neutrals */
  --surface: #ffffff;
  --background: #f4f6fb;
  --background-muted: #eff4fc;
  --line: #e4e8f0;
  --border: #8a8e96;
  --ink: #181b20;
  --text: #52555c;
  --text-muted: #676b73;

  /* semantic */
  --income: #08794b;
  --expense: #c9302c;
  --warning: #875800;

  /* navy scale */
  --navy-50: #e6efff;
  --navy-100: #c3d4f9;
  --navy-200: #95b0eb;
  --navy-300: #5f83d4;
  --navy-400: #355ab4;
  --navy-500: #1b3a8c;

  /* charts, in order */
  --chart-1: #1b3a8c;
  --chart-2: #0093c5;
  --chart-3: #009e97;
  --chart-4: #349d62;
  --chart-5: #8677ce;
  --chart-6: #a86ab6;
  --chart-other: #8a8e96;

  /* typography */
  --font: "Figtree", system-ui, -apple-system, "Segoe UI", sans-serif;

  /* spacing */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-6: 24px;
  --space-8: 32px;
  --space-12: 48px;
  --space-20: 80px;

  /* shape */
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 24px;
  --radius-tile: 28%;
  --radius-pill: 999px;
  --shadow-floating: 0 4px 16px rgba(24, 27, 32, 0.06);
}

[data-theme="dark"] {
  --background: #0d0f13;
  --surface: #16181d;
  --background-muted: #1d2433;
  --line: #2a2e37;
  --ink: #e6e9ef;
  --text: #a3a7b0;
  --text-muted: #a3a7b0;
  --navy: #95b0eb;
  --navy-light: #1d2433;
  --on-navy: #0b1020;
  --income: #4cd396;
  --expense: #ff7b72;
}
```
