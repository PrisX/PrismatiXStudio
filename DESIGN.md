---
name: PrismatiX Studio
description: A dense, dark authoring studio for PrismatiXEngine games; frosted glass floating over a near-black ground.
colors:
  background: "oklch(0.118 0.004 285)"
  foreground: "oklch(0.965 0.003 285)"
  glass: "oklch(0.2 0.006 285 / 0.52)"
  glass-strong: "oklch(0.19 0.006 285 / 0.82)"
  glass-border: "oklch(1 0 0 / 0.075)"
  glass-border-top: "oklch(1 0 0 / 0.11)"
  well: "oklch(0.08 0.003 285 / 0.6)"
  popover: "oklch(0.185 0.006 285 / 0.86)"
  primary: "oklch(0.965 0.003 285)"
  primary-hover: "oklch(0.965 0.003 285 / 0.9)"
  primary-foreground: "oklch(0.16 0.004 285)"
  wash: "oklch(1 0 0 / 0.07)"
  wash-active: "oklch(1 0 0 / 0.1)"
  muted-foreground: "oklch(0.75 0.01 285)"
  faint-foreground: "oklch(0.62 0.01 285)"
  border: "oklch(1 0 0 / 0.08)"
  input: "oklch(1 0 0 / 0.1)"
  iris: "oklch(0.74 0.13 275)"
  iris-soft: "oklch(0.74 0.13 275 / 0.16)"
  success: "oklch(0.78 0.14 155)"
  warning: "oklch(0.83 0.13 80)"
  danger: "oklch(0.68 0.19 22)"
  destructive: "oklch(0.66 0.19 22)"
  guide: "oklch(0.68 0.21 15)"
  cat-text: "oklch(0.86 0.01 285)"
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
  body:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: "1.25rem"
    fontFeature: "\"cv11\", \"ss01\""
  title:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: "1.05rem"
  label:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: "1.05rem"
  meta:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 400
    lineHeight: "1rem"
  group-label:
    fontFamily: "Geist Variable, Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 500
    lineHeight: "1rem"
    letterSpacing: "0.025em"
  mono:
    fontFamily: "Geist Mono Variable, Cascadia Mono, SF Mono, Consolas, Microsoft JhengHei UI, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: "1.05rem"
    fontFeature: "\"tnum\""
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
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
    typography: "{typography.title}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "28px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.primary-foreground}"
  icon-button:
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.md}"
    size: "28px"
  icon-button-hover:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.foreground}"
  icon-button-active:
    backgroundColor: "{colors.wash-active}"
    textColor: "{colors.foreground}"
  input-field:
    backgroundColor: "{colors.well}"
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 8px"
    height: "28px"
  panel:
    backgroundColor: "{colors.glass}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
  panel-header:
    typography: "{typography.title}"
    padding: "0 12px"
    height: "40px"
  segmented-option-selected:
    backgroundColor: "{colors.wash-active}"
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    height: "24px"
  pill-neutral:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.meta}"
    rounded: "{rounded.full}"
    height: "18px"
    padding: "0 6px"
  pill-iris:
    backgroundColor: "{colors.iris-soft}"
    textColor: "{colors.iris}"
    typography: "{typography.meta}"
    rounded: "{rounded.full}"
    height: "18px"
    padding: "0 6px"
  rail-item-active:
    backgroundColor: "{colors.wash-active}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    size: "32px"
---

# Design System: PrismatiX Studio

## Overview

**Creative North Star: "Glass Over the Dark Room"**

PrismatiX Studio is a production tool for long writing sessions in a dim room. Its world is pinned by the brief: a near-black, faintly cool ground with frosted glass layers floating over it, built from shadcn/ui and Tailwind, drawn with Lucide icons. Everything is quiet so the author's work can be loud: block rows that show their result (background thumbnails, timing bars, character faces, colour swatches) carry the colour, and the chrome stays monochrome.

The system is dense on purpose. Base text is 13px, fields and toolbar controls are 28px tall, panels sit on an 8px gutter, and every control has a tooltip naming it and its shortcut. White is the action colour (primary buttons are white with near-black text). Iris is the one accent and it means "this is selected / this has focus". Six muted family hues tag Story commands so a script reads by kind at a glance.

Behind the glass, an optional prism field (two blurred conic-gradient lights drifting over 48s and 64s) gives the frosting something to refract. The user approved it as an appearance setting (`html[data-ambient="off"]` hides it); it is the only background gradient the system allows. The UI ships in Traditional Chinese by default with English switchable, so every face stack falls through to a CJK UI face.

**Key Characteristics:**
- Near-black cool ground, frosted glass panels, recessed wells; depth from translucency, not from shadow.
- White primary actions; iris only for selection and focus.
- Six Story command family hues, used at 10% fills and full-strength text.
- 13px base, 28px controls, 8px gutter: a dense desktop tool.
- Lucide icons at stroke 1.75, 14 to 16px.
- zh-TW first, English second; Geist falls through to Microsoft JhengHei UI / PingFang TC.

## Colors

A monochrome glass world on a cool near-black, with one iris accent and a functional family of six muted hues for Story commands.

### Primary
- **Paper White** (`primary`): the action colour. Fills primary buttons (the NewButton for every "new"/"import" action, the title-bar Play button, Home's create-project button) with Ink text (`primary-foreground`). Also the main text colour (`foreground` shares its value).
- **Prism Iris** (`iris`): selection and focus only. Focus rings (`:focus-visible` outline 2px), the selected item in canvases and timelines (iris border, `iris-soft` 3px halo), the focused row marker in lists (2px inset left bar), selection counts in a Pill, and text selection (iris at 35%).

### Tertiary (Story command families)
- **Text Grey** (`cat-text`): dialogue and narration commands.
- **Stage Sky** (`cat-stage`): backgrounds, show/hide, camera.
- **Audio Emerald** (`cat-audio`): music, sound, voice.
- **Flow Amber** (`cat-flow`): labels, jumps, choices, conditions.
- **Effect Rose** (`cat-effect`): effects, transitions, motion.
- **System Violet** (`cat-system`): everything else.

Each family is applied as a set: full-strength text, a 10% soft fill behind the 20px command icon tile, a 25% border, and a solid dot. The chart palette reuses stage, audio, flow, effect and system in that order.

### Status
- **Signal Green** (`success`), **Signal Amber** (`warning`), **Signal Red** (`danger`): validation, save state, Preview running. Used as text plus a 12 to 15% fill. `destructive` is shadcn's confirm-delete fill. **Guide Red** (`guide`) is reserved for smart guides and measurements on design canvases.

### Neutral
- **Dark Room** (`background`): the window ground. In the native window it thins to `oklch(0.1 0.004 285 / 0.78)` so Mica/vibrancy shows through.
- **Frost** (`glass`) and **Heavy Frost** (`glass-strong`): panel and floating-layer fills. `popover` is the menu/popover fill.
- **Glass Edge** (`glass-border`) with a brighter **Lit Edge** (`glass-border-top`): the 1px frame of every frosted layer; the top edge is lit.
- **Well** (`well`): recessed areas inside a panel: inputs, search, segmented controls, canvases, preview frames.
- **Wash** (`wash`, `wash-active`): white at 7% for hover, 10% for active/pressed toggles and the active rail item.
- **Fog** (`muted-foreground`, at least 8:1 on glass) and **Mist** (`faint-foreground`, at least 4.5:1): secondary text and non-essential meta.
- **Hairline** (`border`, `input`): dividers and shadcn input strokes.

### Named Rules
**The Iris Means Selected Rule.** Iris marks the selected object, the focused row and keyboard focus. It is never decoration, never a button fill, never a heading colour. Toggled-on tools and the active workspace use the white wash, not iris.

**The White Acts Rule.** The one primary action in a header, list or dialog is a white button. "New X" and import actions always use the NewButton (28px, Plus icon, white).

**The Family Hue Rule.** The six `cat-*` hues belong to Story command kinds (and charts). They do not become generic tags or accents elsewhere.

## Typography

**UI Font:** Geist Variable (with Microsoft JhengHei UI, PingFang TC, Noto Sans TC, system-ui)
**Mono Font:** Geist Mono Variable (with Cascadia Mono, SF Mono, Consolas, Microsoft JhengHei UI)

**Character:** A neutral grotesk tuned for density (`cv11`, `ss01` on), paired with its mono sibling for anything that is a number, an id, a path or source. CJK falls through to the platform's UI face, so zh-TW reads natively.

### Hierarchy
- **Display** (600, 28px, 1.25, -0.02em): Home's title only. Workspaces have no display type.
- **Title** (500, 12px, 1.05rem): panel header titles, primary button labels, project name in the title bar.
- **Body** (400, 13px, 1.25rem): the default; Story lines, list rows, empty-state titles (at 500).
- **Label** (400, 12px, 1.05rem): field labels (in Fog), input values, segmented options, tooltips.
- **Meta** (400, 11px, 1rem): subtitles, hints, status bar, Pills, rail labels; usually in Mist.
- **Group Label** (500, 11px, +0.025em, uppercase for Latin): collapsible inspector Sections and list group headings. It names a group of controls; it never sits above a page title.
- **Mono** (400, 12px, tabular figures): numbers, durations, ids, labels, file names, shortcut keys (10px inside a key cap).

### Named Rules
**The Numbers Are Mono Rule.** Values a user scrubs, compares or types (durations, coordinates, resolutions, line numbers, ids) are set in Geist Mono with tabular figures.

**The Four Sizes Rule.** Chrome uses 13, 12 and 11px (plus 10px key caps). Bigger type appears only on Home.

## Layout

The window is a column: a 44px title bar (project menu, centred command palette trigger up to 420px wide, validation pill, Play), then a row of a 60px activity rail and the workspace, then a 28px status bar. The rail lists workspaces in pipeline order (Write, Flow, Cast, Assets, Screens, Motion, Play, Ship), with Extensions and Project pinned at the bottom under a short divider.

A workspace is a row (or column) of glass Panels separated by an 8px gutter on the dark ground, with 8px to the right edge. Typical Story layout: scene list | block editor | inspector with a live stage thumbnail. Panels are resizable; panel headers are 40px tall with 12px side padding and a hairline below.

Inside panels the rhythm is 4 / 6 / 8 / 12px: 8px between most controls, 6px between an icon and its label, 12px of inset in Sections. Inspector Fields use an 88px label column beside the control. Home is the one centred composition: a two-column grid, max 880px, 48px apart.

**The Gutter Rule.** Panels never touch. The 8px gutter of dark ground between them is what makes the glass read as separate layers.

## Elevation & Depth

Depth comes from translucency and blur. A docked panel is frosted glass (28px blur, 150% saturation) with a 1px white hairline, a brighter top edge and a 1px inset top highlight, and no drop shadow. Recessed areas go the other way: a darker translucent well with a 5% hairline. Only layers that float above the workspace (dialogs, menus, popovers, toasts, the command palette) use Heavy Frost (36px blur, 160% saturation) plus the float shadow.

### Shadow Vocabulary
- **Float** (`box-shadow: 0 18px 50px -12px oklch(0 0 0 / 0.7), 0 2px 8px -2px oklch(0 0 0 / 0.5)`): floating layers only (`glass-strong`).
- **Lit Edge** (`box-shadow: inset 0 1px 0 oklch(1 0 0 / 0.075)`): the top highlight on every glass layer; at 8% on the active rail tile and the selected segmented option.
- **Hairline** (`box-shadow: inset 0 -1px 0 var(--border)` or `inset 0 1px 0`): header and section dividers drawn as inset shadows, not borders.
- **Selection Halo** (`box-shadow: 0 0 0 3px var(--iris-soft)`): a selected handle or keyframe.

### Named Rules
**The Docked Is Flat Rule.** Docked panels have no drop shadow. A drop shadow means "this floats above the workspace".

**The One Light Rule.** The prism field is the only background gradient. It is optional (appearance toggle, default on) and stops drifting under reduced motion. No other surface gets a decorative gradient.

## Shapes

Gently rounded and consistent: glass panels at 10px, controls (buttons, inputs, icon buttons, menu triggers) at 8px, key caps and swatches at 4px, segmented options at 5px. Pills, Badges, scrollbar thumbs and status dots are fully round. Larger 14px corners appear only on Home's create button and the empty-state icon tile. Borders are always 1px hairlines of white at 5 to 12%; there are no heavy strokes.

## Components

### Buttons
Quiet and white.
- **Shape:** gently rounded (8px).
- **Primary:** Paper White fill, Ink text, 12px/500 label, 28px tall, 10px side padding, a 14px Lucide icon at stroke 1.75. Hover drops to 90% opacity. This is NewButton and the title-bar Play button (which shows its F5 key in mono at 55%).
- **Icon Button:** 28px (or 32px) square, Fog icon, transparent. Hover: white wash at 7% and foreground text. Pressed/on: wash at 9 to 10%. Danger tone hovers to `danger` at 15%. Every icon button has a tooltip with its name and shortcut keys.
- **Secondary / Ghost:** shadcn variants on white washes (7%); `destructive` only in confirmation dialogs.
- **Focus:** 2px iris outline (shadcn primitives keep their 3px iris ring at 50%).
- **Motion:** colour transitions of 150ms; 200ms for overlays.

### Chips (Pills)
- **Style:** 18px tall, fully round, 6px side padding, 11px/500 tabular text on a tinted fill: neutral (wash + Fog), iris (iris-soft + iris), success/warning/danger (12 to 14% fill + full hue text).
- **State:** Pills report counts and states; they are not interactive.

### Cards / Containers (Panel)
- **Corner Style:** 10px.
- **Background:** Frost, blurred and saturated.
- **Shadow Strategy:** none when docked; see Elevation.
- **Border:** 1px Glass Edge with a Lit top edge.
- **Internal Padding:** a 40px header (12px sides, 12px/500 title, an optional 14px Fog icon and an 11px Mist subtitle, icon buttons right-aligned); the body scrolls.

### Inputs / Fields
- **Style:** a 28px well (dark translucent fill, 5% hairline), 8px radius, 8px side padding, 12px text, Mist placeholder. Number inputs carry a scrub handle at the left (drag to change) and a unit in Mist at the right, values in mono.
- **Focus:** the border shifts to iris at 60%; no glow.
- **Error / Disabled:** disabled at 50% opacity; invalid shadcn inputs take the destructive border.

### Segmented
A well track with 2px inset; options 24px (or 20px) tall at 5px radius. Selected: wash at 12% plus an 8% top highlight, foreground text. Used for two to five short options.

### Navigation (Activity Rail)
- **Style:** 60px column; each item is a 32px icon tile (17px Lucide icon) above an 11px label.
- **States:** default Mist; hover Fog with a 5% wash tile; active foreground with a 10% wash tile, a lit top edge and a heavier stroke (1.9 vs 1.6). Tooltip on the right gives name, shortcut and a one-line hint. A green dot marks Play while Preview runs.

### Story Block Row (signature)
Each Story line is a row: line number in mono, a command chip (20px tile at 5px radius in the family's 10% fill, family-coloured icon and name), then the result: a background thumbnail, a character face, a timing bar with its duration in mono, choices as framed rows with their jump targets. The selected line gets the iris left bar.

### Empty State
Centred: a 40px rounded tile (white 4% fill, 10% hairline) holding an 18px icon at stroke 1.5, a 13px/500 title, a 12px Fog description at most 24rem wide, then the action (usually a NewButton). The empty state teaches the next action.

## Do's and Don'ts

### Do:
- **Do** build every workspace from Panels on the 8px gutter, with `PanelHeader` / `PanelBody`.
- **Do** use NewButton (white, 28px, Plus) for every "new" or "import" action.
- **Do** keep iris for selection and focus: iris border plus a 3px `iris-soft` halo for selected canvas objects, a 2px inset iris bar for a focused list row.
- **Do** use Lucide icons at `strokeWidth={1.75}`, 14 to 16px (the activity rail alone uses 17px at 1.6, 1.9 when active); give every IconButton a label and its shortcut.
- **Do** set numbers, ids, durations and source in Geist Mono with tabular figures.
- **Do** colour Story commands by family with the `categoryTone` set (text, 10% fill, 25% border, dot).
- **Do** route every string through the i18n tables; design layouts that hold both zh-TW and English.
- **Do** keep motion to 150 to 250ms colour and opacity changes on state; honour reduced motion.

### Don't:
- **Don't** add background gradients beyond the prism field, and don't make the prism field mandatory; `data-ambient="off"` must keep working.
- **Don't** fill buttons, headings or decorations with iris.
- **Don't** put drop shadows on docked panels; shadows belong to floating layers.
- **Don't** reuse the `cat-*` hues as general accents or tag colours.
- **Don't** restyle shadcn/ui primitives per use; use the Studio primitives built on them.
- **Don't** use Mist (`faint-foreground`) for anything that carries information, and don't lower it further with opacity.
- **Don't** introduce a light theme; the Studio is a single dark world (`color-scheme: dark`).
