import {fs} from "@/lib/host/bridge";

// AGENTS.md in a new project: a page for AI assistants that work on the
// files directly (Codex, Cursor, Claude Code without the Studio): the Story
// format's rules, where things live, and the checks to run after editing.
// English, as the files the assistants read; the author never needs it.

export const agentsGuideName = "AGENTS.md";

export function agentsGuide(): string {
  return `# Working on this game

A PrismatiX Engine visual novel. PrismatiX Studio edits it; you may too.

## Best: through the Studio
When PrismatiX Studio has this project open with its AI assistant on (Project > AI assistant), connect to it over MCP and edit through its tools. The author sees each change and keeps or reverts it, and save identities stay right. Its \`edit_story\` writes variables, changes and conditions from fields (items \`variable\`, \`set\`, \`if\`); \`read_screen\` lists the data a screen can show and the places controls can go; \`add_to_place\` adds a button, text, meter or picture to one; \`read_pack_data\` / \`write_pack_data\` edit an extension's data files against their schema.

## Where things live
- \`prismatix.json\`: name, languages, screen size, settings.
- \`Story/\`: one \`.pxstory\` file per scene; the \`.pxindex\` file lists chapters and scenes in playing order.
- \`Characters/*.pxcharacter\`: characters, their names and expressions.
- \`Assets/\`: pictures, music, sounds, video.
- \`Content/UI/\`: screens. A \`.studio.json\` beside a screen is its Studio layout: edit that, never the generated \`.tsx\`.
- Places: \`prismatix.json\` \`uiSlots\` (\`[{"slot": "hud.quick-menu", "screen": "Content/UI/Slots/HudQuickMenu.tsx"}]\`) puts a small screen's controls into a stock screen's place (\`hud.quick-menu\`, \`hud.corner\`, \`title.menu\`, \`settings.extra\`) or a node named \`slot:<place>\` in the project's own screen, without changing that screen.
- \`Content/Localization/<language>.json\`: interface texts per language.
- \`Extensions/\`: extensions; a manifest's \`data\` names the JSON files it reads and their JSON Schema.

## The Story format (.pxstory)
- Indentation never changes the meaning; blocks have explicit ends: \`[choice]\` ... \`[endchoice]\`, \`[if ...]\` ... \`[endif]\`.
- \`@alias text\` is dialogue (\`@alias[smile left] text\` with an expression and position); a plain line is narration; \`[command arg=value]\` is a command; \`*name\` is a label; \`; text\` is a comment.
- A choice: \`[choice]\`, then options \`- Option text\` each followed by its lines (or \`- Option text -> label\`), then \`[endchoice]\`. \`- Option text -> if 金錢 >= 100\` shows an option only when the condition holds.
- Variables: \`[var 金錢=0 min=0 max=999 clamp]\` declares one (names in any language; \`0.0\` makes a decimal, \`[]\` a list); \`[set 金錢=金錢+20]\` changes it; \`[list.add 背包 "麵包"]\` / \`[list.remove ...]\` / \`[list.clear 背包]\` for lists; \`[if 金錢 >= 100 && !已見面]\` ... \`[elseif ...]\` ... \`[else]\` ... \`[endif]\`. A command that gives a value keeps it with \`-> name\` at the end.
- Screens show a variable through \`vars.<name>\` (\`.text\`, \`.percent\` for a ranged number, \`.count\` for a list); a label writes words and values as \`template\`: \`"HP {HP}/{HP.maximum}"\`. \`visibleWhen\` / \`enabledWhen\` take a path, \`!path\`, or a comparison: \`"vars.金錢 >= 100"\`, \`"vars.金錢 >= vars.價格"\`.
- Text effects inside a line: \`[wave]words[/wave]\`, \`[shake amp=3]words[/shake]\`; a line may open with one when the line also closes it (\`[shake]Earthquake![/shake]\`); a bare \`[shake]\` line is the screen-shake command.
- Every line has a save identity, kept in \`<scene>.pxids.json\` (marked by a \`; @prismatix-ids\` line). Edit lines in place, move whole lines, never rewrite a scene from scratch, and never edit the \`.pxids.json\` files.

## After editing
From the project folder:
1. \`npx prismatix format\` lays out the Story files (only leading whitespace changes).
2. \`npx prismatix validate . --json\` must report no errors.
3. \`npx prismatix ids . --sync\` shows lines that lose their save identity; \`--sync --write\` records new lines.
`;
}

/** Writes AGENTS.md into a new project's folder unless it has one. */
export async function writeAgentsGuide(folder: string): Promise<boolean> {
  const path = `${folder.replace(/[\\/]+$/u, "")}/${agentsGuideName}`;
  if ((await fs.stat(path).catch(() => ({exists: true}))).exists) return false;
  await fs.write(path, agentsGuide());
  return true;
}
