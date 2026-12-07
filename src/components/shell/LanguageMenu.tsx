import {Check} from "lucide-react";
import {locales, useLocale} from "@/lib/i18n";
import {DropdownMenuItem} from "@/components/ui/dropdown-menu";

// The interface languages as menu items, each named in itself and drawn in its
// own script's glyphs (its `lang`), the current one checked. A choice applies
// at once and is kept in the settings file.

export function LanguageItems() {
  const {locale, setLocale} = useLocale();
  return locales.map((entry) => (
    <DropdownMenuItem key={entry.locale} onSelect={() => setLocale(entry.locale)}>
      <span lang={entry.locale}>{entry.name}</span>
      {entry.locale === locale && <Check className="ml-auto" />}
    </DropdownMenuItem>
  ));
}

/** The current language's own name. */
export function useLanguageName(): string {
  const locale = useLocale((state) => state.locale);
  return locales.find((entry) => entry.locale === locale)?.name ?? locale;
}
