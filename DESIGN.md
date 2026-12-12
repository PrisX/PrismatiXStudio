---
name: PrismatiX Studio
description: A dense, dark authoring studio for PrismatiXEngine games, held to Vercel's Geist bar; crisp black surfaces with 1px borders, glass only where layers float.
colors:
  background: "#000000"
  foreground: "#ededed"
  surface: "#0a0a0a"
  surface-2: "#111111"
  surface-3: "#1a1a1a"
  hover: "rgb(255 255 255 / 0.05)"
  edge: "#1f1f1f"
  edge-strong: "#2e2e2e"
  edge-hover: "#3e3e3e"
  well: "#000000"
  glass: "rgb(10 10 10 / 0.72)"
  glass-strong: "rgb(14 14 14 / 0.86)"
  glass-border: "rgb(255 255 255 / 0.08)"
  popover: "rgb(14 14 14 / 0.86)"
  primary: "#ededed"
  primary-hover: "#cfcfcf"
  primary-foreground: "#0a0a0a"
  muted-foreground: "#a1a1a1"
  faint-foreground: "#808080"
  border: "#1f1f1f"
  input: "#2e2e2e"
  blue: "#52a8ff"
  blue-soft: "rgb(82 168 255 / 0.14)"
  blue-solid: "#0070f3"
  success: "#45c47a"
  warning: "#f5b544"
  danger: "#ff6166"
  destructive: "#e5484d"
  guide: "#ff4d8d"
  cat-text: "oklch(0.86 0 0)"
  cat-stage: "oklch(0.79 0.1 230)"
  cat-audio: "oklch(0.8 0.12 165)"
  cat-flow: "oklch(0.84 0.12 80)"
  cat-effect: "oklch(0.77 0.13 350)"
  cat-system: "oklch(0.77 0.11 300)"
typography:
  display:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  page-title:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: "24px"
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: "1.375rem"
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.375rem"
    fontFeature: "\"cv11\", \"ss01\""
  label:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.375rem"
  secondary:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: "1.25rem"
  group-label:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: "1.375rem"
  meta:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: "1rem"
  prose:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.7
  mono:
    fontFamily: "Geist Mono Variable, Cascadia Mono, SF Mono, Consolas, Microsoft JhengHei UI, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: "1.25rem"
    fontFeature: "\"tnum\""
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  full: "9999px"
spacing:
  hair: "2px"
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "28px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.primary-foreground}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    borderColor: "{colors.edge-strong}"
    rounded: "{rounded.sm}"
    height: "28px"
  button-secondary-hover:
    backgroundColor: "{colors.surface-3}"
    borderColor: "{colors.edge-hover}"
  icon-button:
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.sm}"
    size: "28px"
  icon-button-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.foreground}"
  icon-button-active:
    backgroundColor: "{colors.surface-3}"
    borderColor: "{colors.edge-strong}"
    textColor: "{colors.foreground}"
  input-field:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.edge-strong}"
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "28px"
  input-field-focus:
    borderColor: "{colors.blue}"
    ring: "0 0 0 3px rgb(82 168 255 / 0.18)"
  panel:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.edge}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
  panel-header:
    typography: "{typography.title}"
    padding: "0 12px"
    height: "44px"
  card:
    backgroundColor: "{colors.surface-2}"
    borderColor: "{colors.edge}"
    rounded: "{rounded.md}"
  card-header:
    typography: "{typography.title}"
    padding: "8px 12px"
    height: "40-48px"
  card-footer:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.faint-foreground}"
    typography: "{typography.secondary}"
    height: "36px"
  icon-tile:
    backgroundColor: "{colors.surface-3}"
    borderColor: "{colors.edge-strong}"
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.sm}"
    size: "24px"
  segmented-option-selected:
    backgroundColor: "#262626"
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    height: "22px"
  pill-neutral:
    backgroundColor: "{colors.surface-3}"
    borderColor: "{colors.edge-strong}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.secondary}"
    rounded: "{rounded.full}"
    height: "18px"
    padding: "0 6px"
  pill-blue:
    backgroundColor: "rgb(82 168 255 / 0.12)"
    textColor: "{colors.blue}"
    typography: "{typography.secondary}"
    rounded: "{rounded.full}"
    height: "18px"
    padding: "0 6px"
  rail-item-active:
    backgroundColor: "{colors.surface-3}"
    borderColor: "{colors.edge-strong}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.sm}"
    size: "32px"
  menu:
    backgroundColor: "{colors.popover}"
    borderColor: "{colors.glass-border}"
    rounded: "{rounded.md}"
    shadow: "0 8px 30px rgb(0 0 0 / 0.6)"
---

# Design System: PrismatiX Studio

## Overview

**Creative North Star: "Black Room, Crisp Edges"**

PrismatiX Studio is a production tool for long writing sessions in a dim room. The brief pins its world: a black ground, frosted glass, minimal chrome, built from shadcn/ui and Tailwind and drawn with Lucide icons, in Traditional Chinese first. The quality bar is Vercel's product UI (the Geist design system): structure comes from crisp 1px borders on near-black surfaces, every card has a header row, text sits on a three-step grey scale, and one blue means "selected" or "focused". Glass is a material for layers that float above the workspace, never the default for a docked panel.

Everything is quiet so the author's work can be loud: block rows that show their result (background thumbnails, timing bars, character faces, colour swatches) carry the colour, and the chrome stays monochrome. The system is dense on purpose: 14px base text, 28px controls, 44px panel headers, an 8px gutter, and a tooltip with name and shortcut on every icon control. White is the action colour. Six muted family hues tag Story commands so a script reads by kind at a glance.

Behind everything, an optional prism field (one cool spotlight from the upper left, a soft beam falling from it, and film grain) lights the ground. The beam is drawn once into a canvas and drifts by a fraction of a degree once a second, only while the window is visible, focused and in use, on mains power; it never animates per frame. It is an appearance setting (`html[data-ambient="off"]` hides it). Docked panels are opaque, so they read crisp over it; it shows in the gutters, the title bar and through floating glass.

**Key Characteristics:**
- Pure black ground; opaque `#0a0a0a` panels; `#111` cards; 1px borders (`#1f1f1f` for structure, `#2e2e2e` for controls) do the separating.
- Glass (blur + saturate, white 8% border, `0 8px 30px` shadow) only on floating layers: menus, popovers, dialogs, toasts, the palette, floating canvas toolbars.
- Every card has a header row: a 24px icon tile, a 600-weight title, meta or actions on the right, a 1px divider, then the body, and often a darker footer bar.
- White primary actions; Geist blue (`#52a8ff`) only for selection and keyboard focus.
- Text in three greys: `#ededed`, `#a1a1a1`, `#808080` (at least 4.5:1 on every surface).
- Six Story command family hues; Geist and Geist Mono; Lucide at stroke 1.75.

## Colors

A monochrome Geist dark world: black, three near-black surfaces, two border greys, three text greys, one blue, and a functional family of six hues for Story commands.

### Primary
- **Paper White** (`primary`, `#ededed`): the action colour. Fills primary buttons (NewButton for every "new"/"import" action, the title-bar Play button, Home's create card) with Ink text (`primary-foreground`, `#0a0a0a`). Hover darkens to `#cfcfcf`.
- **Geist Blue** (`blue`, `#52a8ff`): selection and focus only. The focus ring (2px outline, 2px offset), the selected object on canvases and grids (1px blue border plus a 1px blue ring: Flow nodes, asset tiles, pipeline steps, template cards), the selected Story row (7% blue tint and an inset 1px ring), text selection (32%), a focused input's border plus a 3px 18% halo. `blue-solid` (`#0070f3`) fills a switch that is on. `blue-soft` is the 14% tint.

### Tertiary (Story command families)
- **Text Grey** (`cat-text`): dialogue and narration commands.
- **Stage Sky** (`cat-stage`): backgrounds, show/hide, camera.
- **Audio Emerald** (`cat-audio`): music, sound, voice.
- **Flow Amber** (`cat-flow`): labels, jumps, choices, conditions; also Flow's entry badge and choice edges.
- **Effect Rose** (`cat-effect`): effects, transitions, motion; also Flow's ending badge.
- **System Violet** (`cat-system`): everything else; also Flow's UI-entry badge.

Each family is applied as a set: full-strength text, a 10 to 13% fill behind the icon tile, a 25 to 30% border, and a solid dot. The chart palette reuses stage, audio, flow, effect and system in that order.

### Status
- **Signal Green** (`success`), **Signal Amber** (`warning`), **Signal Red** (`danger`): validation, save state, Preview running, pipeline results. Used as text plus a 10% fill and a 25% border. `destructive` (`#e5484d`) fills a confirm-delete button. **Guide Pink** (`guide`) is reserved for smart guides and measurements on design canvases.

### Neutral
- **Black** (`background`, `well`): the window ground and recessed areas inside a panel (canvases, previews, code blocks, tables). In the native window it thins to `rgb(0 0 0 / 0.82)` so Mica/vibrancy shows through.
- **Surface** (`surface`, `#0a0a0a`): every docked panel, input fills, card footers.
- **Raised** (`surface-2`, `#111`): cards, card and node header strips.
- **Pressed** (`surface-3`, `#1a1a1a`): the active rail tile, the current navigation item, toggled-on icon buttons, key caps, neutral pills, icon tiles.
- **Hover** (`hover`): white at 4 to 6% over any surface.
- **Edge** (`edge`, `border`, `#1f1f1f`): panel edges, card edges, dividers, header rules. **Control Edge** (`edge-strong`, `input`, `#2e2e2e`): inputs, secondary buttons, segmented tracks, chips; **Edge Hover** (`#3e3e3e`) on hover.
- **Glass** (`glass`, `glass-strong`, `popover`, `glass-border`): translucent near-black for floating layers only, with a white 8% border.
- **Text**: `foreground` `#ededed` (primary), `muted-foreground` `#a1a1a1` (secondary, about 7.6:1 on `#0a0a0a`), `faint-foreground` `#808080` (tertiary, about 5:1 on `#0a0a0a` and 4.8:1 on `#111`).

### Named Rules
**The Blue Means Selected Rule.** Blue marks the selected object (canvas nodes, grid tiles, Story rows, chosen option cards) and keyboard focus. It is never decoration, never a button fill, never a heading colour. Where you are (the active workspace, the current section or file in a sidebar list, a toggled-on tool) uses the neutral pressed fill: `surface-3` plus a 1px `edge-strong` ring and white text.

**The White Acts Rule.** The one primary action in a header, list or dialog is a white button. "New X" and import actions always use the NewButton (28px, Plus icon, white).

**The Family Hue Rule.** The six `cat-*` hues belong to Story command kinds, charts and the Flow badges derived from them (entry, ending, UI entry). They do not become generic tags or accents elsewhere.

**The Three Greys Rule.** Text is `#ededed`, `#a1a1a1` or `#808080`. Nothing that carries information goes below `#808080`, and nothing lowers it further with opacity.

## Typography

**UI Font:** Geist Variable, then the platform's CJK UI face for the text's language (`--font-cjk`): Microsoft JhengHei UI / PingFang TC / Noto Sans TC for zh-TW, Microsoft YaHei UI / PingFang SC / Noto Sans SC for zh-CN, Yu Gothic UI / Meiryo UI / Hiragino Sans / Noto Sans JP for Japanese
**Mono Font:** Geist Mono Variable (with Cascadia Mono, SF Mono, Consolas, then the same CJK face)

**Character:** A neutral grotesk tuned for density (`cv11`, `ss01` on), paired with its mono sibling for anything that is a number, an id, a path or source. Headings are 600 with slight negative tracking, the Geist way. CJK falls through to the platform's UI face for the text's `lang`, so zh-TW, zh-CN and Japanese each read natively, with their own Han shapes; the story's text carries the game's language, not the interface's.

### Hierarchy
The sizes are the tokens in `src/styles/globals.css` (`text-meta` to `text-4xl`, all in rem so the Interface size preference scales them); `tests/app/type-scale.test.ts` fails on any other size and on anything under 12px.
- **Display** (600, 28px `text-3xl`, -0.02em): Home's title only.
- **Page Title** (600, 18px `text-lg`, -0.02em): the title of a settings page (Project sections).
- **Card Title** (600, 15px `text-base`): emphasis inside a panel, card titles.
- **Title** (600, 14px `text-sm`, -0.01em): panel header titles, empty-state titles, node titles.
- **Body** (400, 14px `text-sm`): the default; labels, controls, button labels, list rows.
- **Secondary** (400, 13px `text-xs`): hints, captions, values in dense lists, subtitles.
- **Group Label** (600, 14px, sentence case): inspector Section headers and list group headings. No uppercase tracking-wide labels.
- **Meta** (400, 12px `text-meta`): incidental only: key caps, counters, badges, timestamps, paths.
- **Prose** (400, 16px `text-prose`, 1.7): what the author writes: dialogue, narration, choices, names.
- **Mono** (400, usually 13px, tabular figures): numbers, durations, ids, labels, file names, shortcut keys.

### Named Rules
**The Numbers Are Mono Rule.** Values a user scrubs, compares or types (durations, coordinates, resolutions, line numbers, ids) are set in Geist Mono with tabular figures.

**The Few Sizes Rule.** Chrome uses 14 and 13px, with 12px only for incidental text (key caps, counters, badges). 15px titles cards, 18px titles a settings page, 28px appears only on Home. Nothing is smaller than 12px.

## Layout

The window is a column: a 44px title bar (project menu, centred command palette trigger up to 420px wide with a field look, validation pill, Play), then a row of a 76px activity rail and the workspace, then a 28px status bar. The rail lists the workspaces a first game needs (Story, Cast, Assets, Play, Ship) and, in Full mode, the rest below a short divider (Story map, Screens, Screen flow, Motion); a More / Less button at the foot switches. Extensions and Project stay pinned at the bottom.

A workspace is a row (or column) of Panels separated by an 8px gutter of black ground, 8px to the right edge. Panel headers are 44px tall with 12px side padding and a 1px `edge` rule below; a second toolbar row under a header is 40px. Tabs inside a panel header are underline tabs: white text with a 2px white bar for the current tab.

Inside panels the rhythm is 4 / 6 / 8 / 12 / 16px. Inspector Fields use an 88px label column beside the control. Card grids use 12px gaps; settings cards stack with 20px between them. Home is the one centred composition: a two-column grid, max 880px, 48px apart.

**The Gutter Rule.** Panels never touch. The 8px gutter of black between them, plus each panel's 1px edge, is what separates them.

## Elevation & Depth

Depth comes from surface steps and borders, not shadow or blur. Docked panels are opaque `#0a0a0a` with a 1px `#1f1f1f` edge: no blur, no drop shadow. Cards inside them step up to `#111` with the same edge and a 1px contact shadow. Recessed areas step down to black. Only layers that float above the workspace use glass: blur 20px and saturate 180% on a translucent near-black, a white 8% border, and the float shadow.

### Shadow Vocabulary
- **Float** (`box-shadow: 0 8px 30px rgb(0 0 0 / 0.6), 0 0 0 1px rgb(0 0 0 / 0.4)`): menus, popovers, dialogs, toasts, the palette, the Flow minimap and zoom bar.
- **Card** (`box-shadow: 0 1px 2px rgb(0 0 0 / 0.5)`): cards, tiles, pipeline steps.
- **Node** (`box-shadow: 0 6px 20px -8px rgb(0 0 0 / 0.9)`): Flow nodes on the canvas.
- **Selection** (`box-shadow: 0 0 0 1px var(--blue)` with a blue border): a selected node, tile or card.
- **Focus halo** (`box-shadow: 0 0 0 3px rgb(82 168 255 / 0.18)` with a blue border): a focused input.

### Named Rules
**The Glass Floats Rule.** Glass (`.glass`, `.glass-strong`, `bg-popover`) is for layers above the workspace. A docked panel, sidebar, inspector, sticky table header or timeline gutter is opaque.

**The One Light Rule.** The prism field is the only background gradient. It is optional (appearance toggle, default on), stops drifting under reduced motion, on battery, and while the window is hidden, unfocused or idle, and is never animated per display frame (no CSS animation, filter or blend mode on it).

## Shapes

Panels and cards at 8px, menus and dialogs at 8 to 12px, chapter frames in Flow at 12px; controls (buttons, inputs, icon buttons, menu triggers, segmented tracks) at 6px; icon tiles at 6px (5px at 20px); segmented options and key caps at 4px. Pills, Badges, status dots and scrollbar thumbs are fully round. Borders are 1px, always: `#1f1f1f` for structure, `#2e2e2e` for controls.

## Components

### Buttons
- **Primary:** Paper White fill, Ink text, 14px/500 label, 28px tall (32px default size), 6px corners, a 14px Lucide icon. Hover `#cfcfcf`. NewButton and the title-bar Play button (which shows its F5 key in mono at 55%).
- **Secondary / Outline:** `#0a0a0a` fill, `#2e2e2e` border, white text; hover `#1a1a1a` fill and `#3e3e3e` border.
- **Ghost / Icon Button:** transparent, `#a1a1a1` icon; hover white 6% and white text; on (pressed) `#1a1a1a` with an inset 1px `#2e2e2e` ring. Danger tone hovers to `danger` at 15%. Every icon button has a tooltip with its name and shortcut keys.
- **Destructive:** solid `#e5484d`, white text; only in confirmation dialogs.
- **Focus:** the Geist ring: 2px `#52a8ff` outline with a 2px offset (1px for buttons and radios).

### Cards (the header rule)
- Every card is `#111` with a 1px `#1f1f1f` edge, 8px corners and the card shadow. Its first row is a **header**: an **icon tile** (24px, 6px corners, `#1a1a1a` fill, `#2e2e2e` border; tinted with a family hue, status colour or character colour at 12% fill and 26% border when it means something), a 14px/600 title (with a 13px mono id under it when the object has one), meta and actions on the right. A 1px divider separates it from the body. A **footer bar** (`#0a0a0a`, 1px divider above, 13px `#808080` text) carries counts, timings, status and the card's small action.
- Interactive cards lift their border to `#3e3e3e` on hover; a selected card takes the blue border plus 1px blue ring.
- Applied to: Flow scene and label nodes, Cast character cards, Assets tiles (thumbnail then name strip), Screens cards (header, thumbnail, problems footer), Motion template cards, Ship pipeline steps and target cards, Home's recent-projects card, and Project settings groups.

### Settings Group (Vercel settings card)
A card with a header (14px/600 title, 13px `#a1a1a1` description, actions right), rows separated by 1px dividers (label 14px/500 with the JSON key in mono beside it; control on the right; hint under it), and a footer bar saying changes save to the project files automatically (`footer={false}` for read-only groups, or a custom footer).

### Flow Nodes (signature)
- **Scene node** (248px): a `#111` header strip (48px) with the icon tile (Play in Flow Amber for the entry scene, Flag in Effect Rose for an ending, MonitorPlay in System Violet for a UI entry, FileText otherwise), the title (13px/600) over its id (mono), and status badges (起始 / 結局 / UI) on the right; a stats row (character faces, lines and characters in mono, the label toggle as a small bordered chip); when expanded, one 26px row per label, each carrying its own target handle on the left and source handle on the right; a footer of label chips and reachability warnings. The collapsed in/out handles sit level with the header.
- **Label node** (208 × 64): the same header (Hash or Play tile in Flow Amber, `*label` in mono, `L<line>`), then a badge row.
- **Chapter frame:** a 12px-radius 1px `#1f1f1f` frame (dashed for unlisted scenes) with a small Folder tile, the title, its id and a count pill.
- **Edges:** 1.25px `#4a4a4a` jumps, dashed calls, dotted conditionals, 1px `#2e2e2e` fall-throughs, Flow Amber choices, red broken; selected or routed edges turn blue. Labels are 6px-radius chips with a 1px border on near-black.
- **Canvas:** black with a 20px dot grid of white 13% dots; minimap and zoom bar are glass.

### Inputs / Fields
- **Style:** the `.field` look: `#0a0a0a` fill, 1px `#2e2e2e` border, 6px corners, 28px tall, 8px side padding, 14px text, `#808080` placeholder. Hover `#3e3e3e`. Number inputs carry a scrub handle at the left and a unit at the right, values in mono.
- **Focus:** the border turns blue with a 3px 18% blue halo.
- **Switch:** `#262626` track with a `#2e2e2e` border; on, `#0070f3` fill; white thumb.
- **Segmented:** a `#0a0a0a` track with a `#2e2e2e` border and 2px inset; options 22px tall at 4px radius; the selected option is `#262626` with a contact shadow.

### Panels
`#0a0a0a`, 1px `#1f1f1f` edge, 8px corners. The header is 44px: an optional 16px `#a1a1a1` icon, a 14px/600 title, a 13px `#808080` subtitle, icon buttons on the right; a 1px rule below. Inspector Sections are groups with a 36px header (chevron, 14px/600 title) and a 1px rule.

### Menus, Popovers, Dialogs, Tooltips
Glass: translucent `#0e0e0e` at 86% with blur 20px and saturate 180%, a white 8% border, the float shadow, 8px corners (12px for dialogs). Menu items are 6px-radius rows with a white 6% highlight. Tooltips are solid `#1a1a1a` with a white 10% border and white text.

### Navigation (Activity Rail and sidebars)
- **Rail:** 76px column; each item is a 40×32px tile (18px Lucide icon) above a 14px label. Default `#808080`; hover white with a 6% tile; active white text, 500 label, the tile `#1a1a1a` with a 1px `#2e2e2e` border and a contact shadow. Tooltip on the right gives name, shortcut and a one-line hint. A green dot marks Play while Preview runs.
- **Sidebar lists** (scenes, sections, files, characters, layers): rows 28 to 36px at 6px radius; hover white 5%; current item `#1a1a1a` plus an inset 1px `#2e2e2e` ring and white text.

### Story Block Row (signature)
Each Story line is a row: the line number in mono tabular `#808080` (blue when selected), a command chip (20px tile in the family's 10% fill, family-coloured icon and name), then the result: a background thumbnail, a character face, a timing bar with its duration in mono, choices as framed rows with their jump targets. Hover tints the row to about `#0f0f0f`; the selected row gets a 7% blue tint and an inset 1px blue ring (45% when the editor has focus, 20% otherwise), no left bar.

### Empty State
Centred: a 40px tile (`#111`, 1px `#2e2e2e`, card shadow) holding a 20px icon, a 14px/600 title, a 13px `#a1a1a1` description at most 24rem wide, then the action (usually a NewButton).

## Do's and Don'ts

### Do:
- **Do** build every workspace from Panels on the 8px gutter, with `PanelHeader` / `PanelBody`.
- **Do** give every card a header row: `Card` + `CardHeader` (or the same anatomy inline), `IconTile`, a 1px divider, and a `CardFooter` when there is meta to carry.
- **Do** use the `.field` look for every text, number, search, colour and picker control.
- **Do** use NewButton (white, 28px, Plus) for every "new" or "import" action.
- **Do** keep blue for selection and focus: blue border plus 1px ring for selected objects, a blue tint plus inset ring for the selected Story row.
- **Do** use the neutral pressed fill (`surface-3` + `edge-strong` ring) for the current item in navigation.
- **Do** use Lucide icons at `strokeWidth={1.75}`, 14 to 16px; give every IconButton a label and its shortcut.
- **Do** set numbers, ids, durations and source in Geist Mono with tabular figures.
- **Do** colour Story commands by family with the `categoryTone` set.
- **Do** route every string through the i18n tables; design layouts that hold zh-TW, zh-CN, Japanese (often the longest) and English: let labels wrap or truncate with a title rather than shrink.
- **Do** keep motion to 150 to 250ms colour and opacity changes on state; honour reduced motion.

### Don't:
- **Don't** blur or tint a docked panel, sidebar, inspector or sticky header; glass is for floating layers.
- **Don't** add background gradients beyond the prism field, and don't make it mandatory; `data-ambient="off"` must keep working.
- **Don't** fill buttons, headings or decorations with blue, and don't mark navigation with blue.
- **Don't** use hazy translucent borders on docked surfaces; use `#1f1f1f` / `#2e2e2e`.
- **Don't** put drop shadows on docked panels; shadows belong to floating layers, cards and nodes.
- **Don't** reuse the `cat-*` hues as general accents or tag colours.
- **Don't** restyle shadcn/ui primitives per use; use the Studio primitives built on them.
- **Don't** use uppercase tracking-wide group labels; group labels are 14px/600 sentence case.
- **Don't** introduce a light theme; the Studio is a single dark world (`color-scheme: dark`).
