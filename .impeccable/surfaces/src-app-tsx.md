---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: []
---

Scope: the whole Studio app shell and its workspaces (desktop, Tauri). Visitor mode: Operate.

Audience and job: first-time game makers and commercial VN studios writing, staging, structuring, designing, previewing and shipping PrismatiXEngine games. Frequent, long sessions; keyboard-first writing, mouse-first layout and animation.

Constraints: brief-pinned world (black ground, frosted glass, minimal, shadcn/ui + Tailwind, Lucide icons). zh-TW and English UI. Files on disk stay the truth.

## Direction contract

THESIS: A production pipeline, not a file browser. Workspaces are ordered as the making of a game (Write, Flow, Cast, Assets, Screens, Motion, Play, Ship); it refuses the IDE default of one tree plus tabs where every format looks like text.

OWN-WORLD: Near-black cool ground (oklch 0.118). Frosted glass layers (blur 28px, 7.5% white hairline, top highlight) float on an 8px gutter. White primary buttons with black text; iris (oklch 0.74 0.13 275) only for selection and focus. Six muted family hues mark Story commands: text, stage (sky), audio (emerald), flow (amber), effect (rose), system (violet). Geist + Microsoft JhengHei UI/PingFang TC; Geist Mono for numbers and source. 13px base, dense.

STORY: The author sees where the project stands (diagnostics, current scene), writes with blocks that show results (swatches, timing bars, thumbnails), and plays from any line.

FIRST VIEWPORT: Title bar (project, command palette, validate pill, Play). Left rail of workspace icons in pipeline order. Story workspace: scene list | block editor | inspector + live stage thumbnail. Status bar at bottom.

FORM: Brief-pinned glass-on-black world (the user's brief names the material: black ground, frosted glass, minimal, shadcn/ui + Tailwind), so concept-seed was not run, per new-work.md: "a user- or brief-pinned direction beats the roll, always" and "A session that reaches directions or comps without concept-seed having run (a direction the user or brief pinned) reads the mode's file instead" (mode-operate.md was read). seed: none (brief-pinned, not rolled)

Signature move: Story blocks that show their result (colour swatches, timing bars, asset thumbnails, a live stage thumbnail) instead of syntax. A dim prism light drifts behind the glass (user re-approved it); it is a Studio appearance toggle, default on.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
