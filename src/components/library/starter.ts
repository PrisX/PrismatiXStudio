import {addStarterContent as addStarter} from "@/lib/library/starter-content";
import {bridgeStarterIo} from "@/lib/library/starter-io";
import {applyTemplate, templateColumn, type StoryTemplate} from "@/lib/library/templates";
import {applyStatsHud} from "@/lib/library/stats-template";
import {library} from "./assets";
import {useProject} from "@/lib/project/store";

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

/**
 * The stats template's HUD (date, meters, notice, quick menu) once a library
 * look has replaced the HUD. The project is open by then: read and written
 * through its documents, so an open Screens editor shows the HUD with them.
 */
export async function applyStatsLook(root: string, locale: string): Promise<void> {
  const store = () => useProject.getState();
  await applyStatsHud(root, templateColumn(locale), {
    read: (path) => store().loadText(path).catch(() => null),
    write: async (path, text) => store().setText(path, text, {immediate: true}),
  });
  await store().saveAll();
}
