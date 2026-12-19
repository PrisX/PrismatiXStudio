// The project's place controls (uiSlots) drawn on their host screens: the
// sketch, the home thumbnails and the place cards show a screen as the game
// does, with what the project put into its places.

import type {ScreenEntry} from "@/lib/screens/files";
import type {StudioDocument} from "@/lib/screens/model";
import {splitSlot, withPlaceContent, type PlaceContent} from "@/lib/screens/ui-slots";

/** The project's place screens on `route` (uiSlots), with their controls: what the game puts into that screen's places. */
export function placeContentOf(entries: readonly ScreenEntry[], layouts: Record<string, StudioDocument | null>, route: string | null | undefined): (PlaceContent & {key: string})[] {
  if (!route) return [];
  return entries.filter((item) => item.slot && splitSlot(item.slot)?.route === route && layouts[item.studioPath])
    .map((item) => ({key: item.key, slot: item.slot!, nodes: layouts[item.studioPath]!.nodes}));
}

/** A screen's layout with the project's place controls in its places (what the game shows); the layout itself when it has none. */
export function withPlaceLayout(layout: StudioDocument | null | undefined, route: string | null | undefined, entries: readonly ScreenEntry[], layouts: Record<string, StudioDocument | null>): StudioDocument | null | undefined {
  if (!layout || !route) return layout;
  const contents = placeContentOf(entries, layouts, route);
  return contents.length > 0 ? withPlaceContent(layout, route, contents) : layout;
}
