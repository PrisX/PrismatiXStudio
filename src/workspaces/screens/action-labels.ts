// Player actions in words, for the action picker, the click map and menu rows:
// each id's label in the Studio's language (act.<id>), numbered settings
// pages as one label with the page's number, and the action categories
// (actcat.<category>). An id with no label shows as itself.

import {translate, type Locale} from "../../lib/i18n/index.ts";
import {screens} from "../../lib/i18n/messages/screens.ts";

/** The localized name of an action id, or the id itself. */
export function actionLabel(locale: Locale, id: string): string {
  // Numbered pages are one label with the page's number, counted from 1 as the player sees it.
  const page = /^settings\.page(\d+)$/u.exec(id);
  if (page) return translate(screens, locale, "act.settings.page" as never, {n: Number(page[1]) + 1});
  const key = `act.${id}`;
  const text = translate(screens, locale, key as never);
  return text === key ? id : text;
}

/** The localized name of a Player action category ("Navigation", "Save"…), or the category itself. */
export function actionCategoryLabel(locale: Locale, category: string): string {
  const key = `actcat.${category}`;
  const text = translate(screens, locale, key as never);
  return text === key ? category : text;
}
