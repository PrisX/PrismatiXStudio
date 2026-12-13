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
When PrismatiX Studio has this project open with its AI assistant on (Project > AI assistant), connect to it over MCP and edit through its tools. The author sees each change and keeps or reverts it, and save identities stay right.

## Where things live
- \`prismatix.json\`: name, languages, screen size, settings.
- \`Story/\`: one \`.pxstory\` file per scene; the \`.pxindex\` file lists chapters and scenes in playing order.
- \`Characters/*.pxcharacter\`: characters, their names and expressions.
- \`Assets/\`: pictures, music, sounds, video.
- \`Content/UI/\`: screens. A \`.studio.json\` beside a screen is its Studio layout: edit that, never the generated \`.tsx\`.
- \`Content/Localization/<language>.json\`: interface texts per language.

## The Story format (.pxstory)
- Indentation never changes the meaning; blocks have explicit ends: \`[choice]\` ... \`[endchoice]\`, \`[if ...]\` ... \`[endif]\`.
- \`@alias text\` is dialogue (\`@alias[smile left] text\` with an expression and position); a plain line is narration; \`[command arg=value]\` is a command; \`*name\` is a label; \`; text\` is a comment.
- A choice: \`[choice]\`, then options \`- Option text\` each followed by its lines (or \`- Option text -> label\`), then \`[endchoice]\`.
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
