# Story editor: keyboard model

How the block editor walks a line with the keyboard, and the audit of every
command it knows. Code: `src/lib/story/tab-stops.ts` (the order),
`src/lib/story/picker-keys.ts` (picker keys), `src/workspaces/story/ParamPicker.tsx`
(what each kind offers), `InlineEditors.tsx` (the field), tests in
`tests/story/tab-stops.test.ts` and `tests/story/picker-keys.test.ts`.

## Tab model (every command: built-in, extension, macro)

- **Order.** Positional parameters first, in the order the short form writes
  them; then the other required ones; then the optional ones as the catalog
  lists them. Every one of these is a stop, even while empty (its default
  shows as the placeholder and in the picker's footer).
- **Advanced parameters** (the SDK's `advanced`: framing offsets, from-values,
  a sprite override…) wait behind one last **"+ More"** stop that lists them.
  Picking one there makes it a stop in its place for the rest of the edit;
  one already written is always a stop. Commands without advanced parameters
  have no "+ More" stop. Typing there filters; Tab with nothing chosen leaves.
- **Keys.** Tab = next stop, Shift+Tab = previous; Tab after the last stop
  leaves the command (a command just inserted from `/` goes on to a new line,
  otherwise the block is selected), Shift+Tab before the first leaves too.
  Enter takes the highlighted picker value and stays (Enter again goes on; an
  empty Enter finishes the command, as before). Tab with a value highlighted
  takes it **and** goes on. Esc closes the picker keeping what was typed, a
  second Esc leaves the field (keeping it). Ctrl+Space lists every value.
- **Lines with fields.** A dialogue line is speaker → expression → text: in
  the `@` list Enter picks and goes to the text, Tab picks and opens the
  expression picker (which, untouched, Tab skips); in the text, Shift+Tab goes
  back to the expression (a registered character) or the speaker, Tab goes to
  the next line. An expression picked before any text waits on the line being
  written and goes on it (`@name[expr] text`). Narration has only its text
  (Shift+Tab leaves to the line above). Labels and comments have one field.
  Choices: text → target → condition → next option (unchanged). `[if]`/
  `[elseif]`: condition. `[else]`/`[endif]`: no fields.

## Pickers per kind (open on focus; all keyboard-driven)

| Kind | Picker |
| --- | --- |
| character | cast with portrait avatars and name colours (+ `all` / `window`/`bg` where allowed) |
| expression | 4-column grid of the chosen character's expression thumbnails |
| position | 3 tiles left / center / right (type 1/2/3); footer points at X/Y for exact pixels |
| vec2 (anchor) | 3×3 anchor grid (`0,0` … `1,1`) plus free `x,y` |
| duration | presets in range; a bare number offers `Nms` and `Ns`; footer: range, bad input |
| number / integer | ↑↓ steps (Shift ×10, narrow ranges step 0.05), footer: min/max, default, out-of-range |
| boolean | yes/no tiles, Space toggles (from the default when empty) |
| enum | values with their localized labels |
| color | swatch grid (cast name colours + palette), typed hex with a live swatch; extension colours written `[r,g,b,a]` |
| asset | names with thumbnails; the highlighted image previews large; sounds play with Shift+Space |
| resource | project files matching `resourceFilter` / extensions (sounds play with Shift+Space) |
| options (`optionsFrom`) | the extension's options (reused `useParameterOptions`), loading/failure in the footer |
| label | this scene's labels first, then other scenes' (`label scene=id`, which sets both) |
| scene | `next` and the project's scenes |
| variable | declared variables with type and scope (filtered by the parameter's type) |
| condition | variable completion of the word being typed; operators in the footer |
| ease | names with their curves |
| effect (transition) | the project's `.pxeffect` names (`none` for `[effect]`) |
| imageLayer / route | layers in the scene / `uiEntryPoints` |
| text / identifier | free text (default in the placeholder) |
| `[set]` value / `[var]` value | follow the variable's type: boolean, number or text |

## Editor column

Drag either edge of the writing column (it stays centred), double-click an
edge for the default width. The toolbar's View menu (keyboard: it is a menu
button) has width presets narrow 680 / medium 920 / wide 1200 / full and
density compact / comfortable / spacious; the command palette has the same
(`Editor width: …`, `Density: …`) plus Ctrl+Alt+= / Ctrl+Alt+- to step the
width. Stored per user in `~/.prismatix-studio/settings.json`
(`storyEditor`), not in the project.

## Audit

Every command the editor lists, its parameters (kind, `req` = required), and
whether Tab reached each one **before → now**: `yes`/`no` before; `raw` = only
by editing the source line; `missing` = not in the Studio catalog (now taken
from the SDK schema); `stop` = a Tab stop now; `more` = behind the "+ More"
stop. Before, Tab walked only positional, non-advanced parameters, so
`[move 白音]` stopped after the character.

Also fixed by the audit: the catalog is checked against the SDK's
`storyCommandSchema` copy in a test (added `[transition effect=]`, `[effect]`'s
duration, `[set]`/`[macro]` parameters, `[choice]`'s positional `goto`, SDK
defaults); extension commands had no inline stops at all (no positional
parameters), now every parameter is one; macros were raw-only, now listed in
the insert menu and walked like commands (parameters in declared order,
required = bare words); `[set]`/`[var]` were raw-only, now name → value
(→ type → scope); an extension `color` was written as hex, which the SDK
rejects (`PXSTORY1202`), now `[r,g,b,a]`.

| Command | Parameters: before → now |
| --- | --- |
| `[nvl]` | — |
| `[nvl.clear]` | — |
| `[adv]` | — |
| `[bg]` | asset (asset, req) yes→stop<br>duration (duration) no→stop<br>rule (asset) no→stop<br>vague (integer) no→stop<br>transition (boolean) no→stop<br>x (number) no→more<br>y (number) no→more<br>zoom (number) no→more<br>rotate (number) no→more<br>anchor (vec2) no→more<br>ease (ease) no→more<br>from-x (number) no→more<br>from-y (number) no→more<br>from-zoom (number) no→more |
| `[show]` | character (character, req) yes→stop<br>expression (expression) yes→stop<br>position (position) yes→stop<br>transition (enum) no→stop<br>x (number) no→more<br>y (number) no→more<br>scale (number) no→more<br>rotate (number) no→more<br>asset (asset) no→more |
| `[hide]` | character (character) yes→stop<br>transition (boolean) no→stop<br>image (imageLayer) no→more<br>duration (duration) no→more |
| `[move]` | character (character, req) yes→stop<br>position (position) no→stop<br>duration (duration) no→stop<br>ease (ease) no→stop<br>wait (boolean) no→stop<br>x (number) no→stop<br>y (number) no→stop<br>scale (number) no→stop<br>rotate (number) no→stop |
| `[face]` | character (character, req) yes→stop<br>face (expression, req) yes→stop<br>transition (enum) no→stop |
| `[act]` | character (character) yes→stop<br>preset (enum, req) yes→stop<br>size (number) no→stop<br>duration (duration) no→stop<br>loop (integer) no→stop<br>ease (enum) no→stop<br>image (imageLayer) no→more |
| `[image]` | name (identifier, req) yes→stop<br>asset (asset, req) yes→stop<br>duration (duration) no→stop<br>z (integer) no→stop<br>x (number) no→more<br>y (number) no→more<br>zoom (number) no→more<br>rotate (number) no→more<br>anchor (vec2) no→more<br>alpha (number) no→more<br>ease (ease) no→more<br>from-x (number) no→more<br>from-y (number) no→more<br>from-zoom (number) no→more<br>from-alpha (number) no→more |
| `[image.hide]` | name (imageLayer, req) yes→stop<br>duration (duration) yes→stop |
| `[camera]` | x (number) no→stop<br>y (number) no→stop<br>zoom (number) no→stop<br>duration (duration) no→stop<br>ease (ease) no→stop<br>wait (boolean) no→stop<br>value (text) no→more |
| `[bgm]` | asset (asset, req) yes→stop<br>fade (duration) no→stop<br>loop (boolean) no→stop<br>intro (asset) no→stop<br>volume (number) no→stop |
| `[bgm.stop]` | fade (duration) yes→stop |
| `[se]` | asset (asset, req) yes→stop<br>channel (integer) no→stop<br>loop (boolean) no→stop<br>fade (duration) no→stop<br>volume (number) no→stop |
| `[se.stop]` | fade (duration) yes→stop<br>channel (integer) no→stop |
| `[voice]` | asset (asset, req) yes→stop<br>volume (number) no→stop |
| `[voice.stop]` | — |
| `[ambience]` | asset (asset, req) yes→stop<br>fade (duration) no→stop<br>loop (boolean) no→stop<br>volume (number) no→stop |
| `[ambience.stop]` | fade (duration) yes→stop |
| `[jump]` | target (label) yes→stop<br>scene (scene) no→stop |
| `[call]` | target (label) yes→stop<br>scene (scene) no→stop |
| `[return]` | — |
| `[if]` | condition (condition, req) yes→stop |
| `[elseif]` | condition (condition, req) yes→stop |
| `[else]` | — |
| `[chapter]` | title (text, req) yes→stop |
| `[wait]` | duration (duration, req) yes→stop |
| `[transition]` | duration (duration) yes→stop<br>rule (asset) no→stop<br>vague (integer) no→stop<br>wait (boolean) no→stop<br>effect (effect) missing→stop |
| `[shake]` | duration (duration, req) yes→stop<br>amplitude (integer) yes→stop<br>target (enum) no→stop<br>dir (enum) no→stop<br>count (integer) no→stop |
| `[flash]` | color (color) no→stop<br>alpha (number) no→stop<br>duration (duration) yes→stop<br>loop (integer) no→stop |
| `[tone]` | mode (enum, req) yes→stop |
| `[effect]` | value (effect, req) yes→stop<br>duration (duration) missing→stop |
| `[motion]` | asset (resource, req) yes→stop<br>await (boolean) no→stop<br>speed (number) no→stop |
| `[motion.stop]` | — |
| `[timeline]` | timeline (resource, req) yes→stop<br>await (boolean) no→stop<br>speed (number) no→stop |
| `[video]` | asset (asset, req) yes→stop<br>skippable (boolean) no→stop |
| `[var]` | name (identifier, req) missing→stop<br>value (text, req) missing→stop<br>type (enum) raw→stop<br>scope (enum) raw→stop |
| `[set]` | name (variable) missing→stop<br>value (text) missing→stop |
| `[add]` | name (variable, req) yes→stop<br>amount (integer, req) yes→stop |
| `[input]` | var (variable, req) yes→stop<br>prompt (text) no→stop<br>default (text) no→stop<br>max (integer) no→stop |
| `[hud]` | visible (boolean, req) yes→stop<br>duration (duration) yes→stop |
| `[ui]` | route (route, req) yes→stop<br>operation (enum) no→stop |
| `[auto]` | mode (enum, req) yes→stop<br>speed (integer) no→stop<br>wait (duration) no→stop<br>lock (boolean) no→stop |
| `[skip.stop]` | — |
| `[skip.disable]` | — |
| `[skip.enable]` | — |
| `[unlock]` | kind (identifier, req) yes→stop<br>id (identifier, req) yes→stop |
| `[choice]` block | option text → target (labels here and in other scenes) → condition (variables) → next option: yes → yes (pickers added) |
| `[credits]` block | body edited as text: unchanged |
| `[macro]` block | header edited as source: unchanged; its calls are now commands (below) |
| extension command | every manifest parameter, typed by `type`/`enum`/`range`/`resourceFilter`/`optionsFrom`: no → stop |
| macro call | every declared parameter, text, in order: raw → stop |
| dialogue `@name` | speaker → expression → text: speaker yes (Tab picked and went to text), expression no (Alt+E only) → stop, text yes |
| narration, label, comment | one field each: unchanged |

Known limits: the SDK's `requires`/`conflicts` (e.g. `[hide] duration` needs
`image=`) are not modelled, so "+ More" can offer a parameter the build then
rejects; keys pressed faster than a frame after a Tab can land in the field
being left (only automated input does this).
