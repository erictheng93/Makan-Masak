---
version: alpha
name: MakanMasak
description: Apple-Native Soft Minimalism for a restaurant platform (customer ordering, admin, kitchen display, management portal, onboarding), in light and dark, built on the tokens in design-tokens.js and the shared styles in packages/shared/styles/app-ui.css.
colors:
  # Neutrals, light then dark. Text greys are darker than the iOS originals so
  # they clear 4.5:1 on every surface they can sit on.
  background: "#F2F2F7"
  background-dark: "#101012"
  surface: "#FFFFFF"
  surface-dark: "#1C1C1E"
  surface-raised-dark: "#2C2C2E"
  text: "#1C1C1E"
  text-dark: "#F2F2F7"
  secondary-text: "#5F5F64"
  secondary-text-dark: "#AEAEB2"
  tertiary-text: "#6C6C71"
  tertiary-text-dark: "#98989D"
  separator: "#E5E5EA"
  separator-dark: "#38383A"
  on-primary: "#FFFFFF"
  # The five hues: fills, dots, bars and chart series.
  ios-blue: "#007AFF"
  ios-green: "#34C759"
  ios-orange: "#FF9500"
  ios-red: "#FF3B30"
  ios-teal: "#30B0C7"
  # The same hues as text, and as the tint behind that text.
  ios-blue-ink: "#0A5FC2"
  ios-green-ink: "#167E3B"
  ios-orange-ink: "#A35C04"
  ios-red-ink: "#C1271D"
  ios-teal-ink: "#0D788B"
  ios-blue-soft: "#E3F2FD"
  ios-green-soft: "#E8F8ED"
  ios-orange-soft: "#FFF3E0"
  ios-red-soft: "#FFEBE9"
  ios-teal-soft: "#E4F5F9"
  # One accent per app: button fill, then hover.
  customer-accent: "#0465D0"
  customer-accent-hover: "#084E9D"
  kitchen-accent: "#0465D0"
  kitchen-accent-hover: "#084E9D"
  admin-accent: "#B7440A"
  admin-accent-hover: "#92370E"
  portal-accent: "#157E3C"
  portal-accent-hover: "#166534"
  onboarding-accent: "#B04F09"
  onboarding-accent-hover: "#8F430C"
  danger: "#D0332B"
  danger-hover: "#9B2A25"
typography:
  # The system font on every platform. Nothing is downloaded.
  page-title:
    fontFamily: system-ui
    fontSize: 1.625rem
    fontWeight: 700
    lineHeight: 1.3
  section-title:
    fontFamily: system-ui
    fontSize: 1rem
    fontWeight: 600
    lineHeight: 1.5rem
  figure:
    fontFamily: system-ui
    fontSize: 1.5rem
    fontWeight: 600
    lineHeight: 1.25
  body:
    fontFamily: system-ui
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.25rem
  label:
    fontFamily: system-ui
    fontSize: 0.875rem
    fontWeight: 500
    lineHeight: 1.25rem
  badge:
    fontFamily: system-ui
    fontSize: 0.75rem
    fontWeight: 600
    lineHeight: 1.25rem
rounded:
  field: 12px
  card: 16px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  touch: 44px
shadow:
  card-sm: "0 2px 8px rgba(0,0,0,0.04)"
  card: "0 4px 16px rgba(0,0,0,0.06)"
  float: "0 8px 30px rgba(0,0,0,0.08)"
components:
  button-primary:
    backgroundColor: "the app's accent"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    height: "{spacing.touch}"
  button-secondary:
    backgroundColor: "rgb(120 120 128 / 12%)"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    height: "{spacing.touch}"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    height: "{spacing.touch}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
    shadow: "{shadow.card}"
    padding: 16px
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.field}"
    height: "{spacing.touch}"
  badge-info:
    backgroundColor: "{colors.ios-blue-soft}"
    textColor: "{colors.ios-blue-ink}"
    typography: "{typography.badge}"
    rounded: "{rounded.full}"
  badge-success:
    backgroundColor: "{colors.ios-green-soft}"
    textColor: "{colors.ios-green-ink}"
    typography: "{typography.badge}"
    rounded: "{rounded.full}"
  badge-warning:
    backgroundColor: "{colors.ios-orange-soft}"
    textColor: "{colors.ios-orange-ink}"
    typography: "{typography.badge}"
    rounded: "{rounded.full}"
  badge-danger:
    backgroundColor: "{colors.ios-red-soft}"
    textColor: "{colors.ios-red-ink}"
    typography: "{typography.badge}"
    rounded: "{rounded.full}"
---

## Overview

MakanMasak follows an **Apple-Native Soft Minimalism** design language. It should feel calm, fast and trustworthy to people who are working: guests ordering from phones, staff running a floor, a kitchen under time pressure, owners reading their numbers at night.

All five apps share one foundation: grey canvas, white surfaces, soft shadows, pill controls, the system font. What differs is the accent and the density. The page's content is the loudest thing on it; controls, navigation and decoration are quieter.

Three files hold the system, and a change to it starts in one of them:

| File | Holds |
| --- | --- |
| `design-tokens.js` | Every colour, in light and dark, and the Tailwind preset `uiPreset({ primary, accent })` all five apps use |
| `packages/shared/styles/app-ui.css` | Buttons, fields, surfaces and page parts |
| `packages/shared/components/` | Dialog, confirmation, theme and language controls, brand mark |

`docs/UIUX-design-system.md` is the long form in Chinese: page patterns, states, motion and the review checklist.

## Light and dark

Every app has both themes. The theme follows the device until someone uses `ThemeToggle`, and the choice is kept on that device. Printed pages are always light.

**Write no `dark:` variants.** The preset switches each colour per utility: `bg-white` is a card and darkens, `text-white` sits on a coloured button and does not. Ordinary class names therefore work in both themes, and `tests/unit/design-tokens.test.ts` measures every text colour on every surface it can sit on.

In dark mode shadows do not show, so surfaces separate by lightness: canvas `#101012`, card `#1C1C1E`, dialog or menu `#2C2C2E`.

Things that do not switch by themselves:

- `ring-<colour>` utilities. Use `ring-[color:var(--ui-paper)]` or another `--ui-*` value.
- `theme("colors…")` inside a `<style>` block. Use the `--ui-*` variables.
- A white thumb or knob drawn with a pseudo-element. It should stay white.
- QR codes. Put them in `.ui-qr`, which stays white, because scanners need dark on light.

## Colors

Colour carries meaning, so there is little of it. The accent marks the main action, the current selection and links. The five hues mark states. Everything else is ink on paper.

- **Blue (#007AFF):** under way, information, the first chart series.
- **Green (#34C759):** done, ready, paid.
- **Orange (#FF9500):** waiting for someone, needs attention.
- **Red (#FF3B30):** late, failed, called off, destructive.
- **Teal (#30B0C7):** a second neutral series in charts.

Each app has one accent for buttons and selection:

| App | Accent | Why |
| --- | --- | --- |
| Customer, kitchen | `#0465D0` (blue 600) | iOS blue one step darker: white text on `#007AFF` is only 4.02:1 |
| Admin | `#B7440A` | Warm, distinct from the customer app |
| Management portal | `#157E3C` | Tells platform staff they are not in a shop's dashboard |
| Onboarding | `#B04F09` (Cloudflare orange 700) | `#F38020` itself is 2.65:1 on white, so it is for large type and icons only |

**These five hues are the whole palette.** There is no purple, indigo, violet, fuchsia or pink. When a chart needs another colour it takes the next one in `CHART_SERIES_COLORS`; when it needs a ninth, use labels or grouping instead.

**Never write a hex into a class name.** `bg-[#007AFF]` skips the theme, so it neither follows a retuned hue nor darkens. `scripts/check-design-palette.cjs` rejects it.

| Need | Use |
| --- | --- |
| Surfaces | `bg-ios-bg` canvas, `bg-white` card, `bg-ios-raised` dialog or menu |
| Text | `text-ios-text`, `text-ios-secondary`, `text-ios-tertiary` |
| Hairlines | `border-ios-separator`, `divide-ios-separator` |
| Main action, selection | `btn-primary`, `bg-primary-600` or `-700`, `text-primary-600` or `-700` |
| Hue as a bar, dot or chart mark | `bg-ios-blue`, `-green`, `-orange`, `-red`, `-teal` |
| Hue as text | `text-ios-blue` and so on; the text utilities already resolve to the ink that clears 4.5:1 |
| Tint behind such text | `bg-ios-blue-soft` and so on |

Do not put white text on `bg-ios-*`; those are marks, not buttons. Bars that show data use a hue, not the app's accent, so that data does not look clickable. Opacity modifiers must be multiples of 5: `/8` renders nothing.

### Order status

One status has one word and one colour in every app. `orderStatusBadge(status)` from `@makanmasak/shared/utils/order-status` returns the classes.

| Status                            | Colour | Meaning              |
| --------------------------------- | ------ | -------------------- |
| pending                           | orange | Waiting for the shop |
| confirmed, preparing (製作中)     | blue   | Under way            |
| ready, delivered, completed, paid | green  | Done                 |
| cancelled, refunded               | red    | Called off           |

## Typography

The **system font** on every platform. No app downloads a font. Figures that line up or change use `tabular-nums`; there is no separate typeface for timers.

- One page title per screen, and it appears once: not in a top bar, a breadcrumb and a heading at the same time.
- Section titles are `text-base font-semibold`. Size and weight make the difference, not colour or capitals.
- Large type is for the one thing the screen is about: the queue number, the table on a kitchen ticket, the amount to collect.
- Body text wraps at about 70 characters.

## Layout

- **Admin and portal:** the shell pads the page. A page is `.ui-page`, which spaces its sections by 24px. Lists come before forms; a form that is not the page's purpose opens in a dialog.
- **Customer:** one column at phone width, `AppBar` on top, the main action at the bottom within thumb reach. From 1024px the cart sits beside the menu.
- **Kitchen:** columns of tickets with stable sizes, readable from two metres.

Use `gap` in flex and grid containers rather than `space-y-*`, which also counts hidden children. More space goes above a heading than below it.

## Elevation & Depth

Surfaces separate by soft shadow and lightness, not by boxes with borders. Shadow opacity stays at or below 8% in light mode.

- `shadow-card-sm` for small resting pieces
- `shadow-card` for cards; `.ui-panel` already has it
- `shadow-ios-float` for menus, dialogs and toasts

Rows inside a card are divided by hairlines. Do not put a card inside a card. No gradients, no glass on working screens.

## Shapes

Cards 16px, fields 12px, buttons, badges and switches fully round. A coloured bar down one side of a rounded card is not part of this system; use a badge or the colour of the figure.

Every tap target is at least 44px. A global rule sets it for buttons and fields; a link that stands alone needs `inline-flex min-h-11 items-center`. To make a whole row tappable, lay a button over it (`absolute inset-0` with an `aria-label`).

## Components

Use the shared class or component before writing utilities. Classes come from `app-ui.css`:

| Need | Use |
| --- | --- |
| Buttons | `btn-primary` (one per view), `btn-secondary`, `btn-danger`, `btn-ghost`; add `btn-sm`, `btn-lg`, `btn-icon` |
| Text link | `ui-link` |
| Fields | plain `input`, `select`, `textarea`, styled globally; `label`, `ui-field-error`, `aria-invalid` |
| On/off that applies at once | `<input type="checkbox" role="switch" class="ui-switch">` |
| Quantity | `ui-stepper` |
| Segmented control | `ui-tabs`, with `aria-selected`, `aria-pressed` or `aria-current` on the current one |
| Choices that can be on (filters, sizes, times) | `btn-secondary` with `aria-pressed`; no checkbox inside a pill |
| Card | `ui-panel` |
| Status | `badge` with `-info`, `-success`, `-warning`, `-danger` |
| Page | `ui-page`, `ui-page-heading`, `ui-toolbar` |
| Figures side by side | `ui-stat-strip` holding `ui-stat` and `ui-stat-value` |
| Table | `ui-table-scroll` around the table |
| Loading | `ui-skeleton` in the shape of what is coming |
| Nothing to show | `ui-empty-state` with an icon, a title, a sentence and a button; if it failed to load, `LoadError` below |
| Navigation, pop-up menu | `ui-nav-item`, `ui-nav-heading`, `ui-menu`, `ui-menu-item` |

Vue components from `@makanmasak/shared/components`:

- **`AppDialog`** is every dialog: a sheet from the bottom on phones, centred from tablet width up. It traps focus, closes with Escape, and with Android's Back where the browser supports it. Dialogs stack in the order they open, so none needs a `z-index`.
- **`ConfirmDialog`** with `useConfirmModal().confirm({ … })` asks before anything that cannot be undone. It is mounted once per app.
- **`LoadError`** stands in for content that did not load: a title naming what failed and a retry button. Never show the empty state for a failed request.
- **`ThemeToggle`**, **`LanguageSwitcher`**, **`BrandMark`**.

## States

Every screen that loads something has four states: loading (skeleton), empty (what will appear here and how to make it appear), failed (what happened, with a retry button) and filled. A failed refresh keeps what was already on screen. A figure that never loaded is a dash (–), never 0.

- A button that sends something says so while it sends, and cannot be pressed twice.
- Wrong fields are marked in place, the first one gets the focus, and nothing typed is lost.
- Success that is visible on the page needs no toast.
- Deleting, cancelling, refunding and disconnecting ask first. The question names the thing, and the buttons name the outcome ("Keep booking", "Cancel anyway"), never "Yes" and "No".

## Motion

200 to 350ms, ease-out, and only to show where something came from or that a tap registered. `prefers-reduced-motion` turns it off globally.

## Do's and Don'ts

- Do use one primary button per view.
- Do write every string in the six languages, and format money with the amount's own currency.
- Do check both themes and a 390px-wide screen before calling a page finished.
- Don't use emoji or text characters as icons. Use Lucide or Heroicons, outline.
- Don't use red for emphasis, or the accent for decoration.
- Don't add a typeface, a hue or a third button style.
- Don't make working screens look like marketing pages: no hero numbers, no small capitals above headings, no decorative badges.
