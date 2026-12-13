import {addStarterContent as addStarter} from "@/lib/library/starter-content";
import {bridgeStarterIo} from "@/lib/library/starter-io";
import {applyTemplate, templateColumn, type StoryTemplate} from "@/lib/library/templates";
import {applyStatsHud} from "@/lib/library/stats-template";
import {library} from "./assets";

// The starter background and characters for a project `prismatix create
// --empty` just made (lib/library/starter-content.ts), written through the
// bridge (lib/library/starter-io.ts); the library's files come from the page
// (they ship inside the app).

const bridgeIo = bridgeStarterIo(library);

/** `titleBackdrop`: also show the background behind the stock title screen (no library look). */
export function addStarterContent(root: string, options: {titleBackdrop: boolean}): Promise<void> {
  return addStarter(root, options, bridgeIo);
}

/** A starting point's story (lib/library/templates.ts), after the starter content. */
export function applyStoryTemplate(root: string, template: StoryTemplate, locale: string): Promise<void> {
  return applyTemplate(root, template, locale, bridgeIo);
}

/** The stats template's HUD (date, meters, notice, quick menu) once a library look has replaced the HUD. */
export async function applyStatsLook(root: string, locale: string): Promise<void> {
  await applyStatsHud(root, templateColumn(locale), bridgeIo);
}
