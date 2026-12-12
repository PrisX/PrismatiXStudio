import {useEffect, useMemo, useState} from "react";
import {RotateCcw} from "lucide-react";
import {cn} from "@/lib/utils";
import {localeName, useLocale, useT} from "@/lib/i18n";
import {screens as messages} from "@/lib/i18n/messages/screens";
import {useDocumentTexts} from "@/lib/project/document-texts";
import {useProject} from "@/lib/project/store";
import {emptyLocale, localePath, type LocaleDocument} from "@/lib/project-settings/locales";
import {stockLanguageOf, stockStringKey, stockText, stockTexts} from "@/lib/screens/stock-text";
import {Segmented} from "@/components/studio/primitives";
import {TextInput} from "@/components/studio/fields";

// The stock screens' words (title, settings, save, load, backlog, gallery,
// input card, the HUD's quick menu, licences) for each of the game's languages: what the Player shows by
// default, and the project's own version (the locale string `ui.<key>`),
// with a reset back to the default.

export function StockTextPanel() {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  const loadText = useProject((state) => state.loadText);
  const ui = useLocale((state) => state.locale);
  const locales = useMemo(() => [...new Set([manifest?.defaultLocale, ...(manifest?.supportedLocales ?? [])].filter((value): value is string => !!value))], [manifest]);
  const [chosen, setChosen] = useState<string | null>(null);
  const locale = chosen && locales.includes(chosen) ? chosen : locales[0] ?? "en";
  const path = localePath(root, locale);
  const exists = files.some((file) => file.path === path);
  useEffect(() => {
    if (exists) void loadText(path).catch(() => undefined);
  }, [exists, path, loadText]);
  const [text] = useDocumentTexts([path]);
  const doc = useMemo<LocaleDocument | null>(() => {
    if (!exists) return emptyLocale(locale);
    if (text === null || text === undefined) return null;
    try {
      return JSON.parse(text) as LocaleDocument;
    } catch {
      return null;
    }
  }, [exists, text, locale]);
  // The rows are named in the Studio's own language: the stock word as it reads there.
  const labelLocale = ui;

  const write = async (key: string, value: string | undefined) => {
    if (!doc) return;
    const strings = {...(doc.strings ?? {})};
    if (value === undefined || value.trim() === "") delete strings[stockStringKey(key)];
    else strings[stockStringKey(key)] = value;
    await useProject.getState().writeJson(path, {...doc, strings});
    if (!exists) await useProject.getState().refreshFiles();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {locales.length > 1 && (
        <div className="hairline-b px-2 py-1.5">
          <Segmented size="xs" className="w-full [&>*]:flex-1" value={locale} onChange={setChosen}
            options={locales.map((item) => ({value: item, label: localeName(item)}))} />
        </div>
      )}
      <p className="px-3 pt-2 pb-1 text-sm text-faint-foreground">{t("stockText.hint", {language: localeName(locale)})}</p>
      {!doc ? (
        <p className="px-3 py-2 text-sm text-warning">{t("stockText.unreadable")}</p>
      ) : (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pt-1 pb-6">
          {stockTexts.map(([key]) => {
            const mine = doc.strings?.[stockStringKey(key)];
            const standard = stockText(key, locale) ?? "";
            // The HUD's quick menu repeats words of other screens (存檔, 讀檔), and the save slots' words (快速, 刪除) read
            // alone out of place: their rows say whose they are.
            const word = stockText(key, labelLocale) ?? key;
            const label = key.startsWith("hud.") ? `${t("stock.hud")} · ${word}` : key.startsWith("save.") && key !== "save.title" ? `${t("stock.save")} · ${word}` : word;
            return (
              <div key={key} className="space-y-1">
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground" title={stockLanguageOf(locale) === "en" ? undefined : standard}>{label}</span>
                  {mine !== undefined && (
                    <button type="button" title={t("stockText.reset")} aria-label={t("stockText.reset")} onClick={() => void write(key, undefined)}
                      className="flex size-6 items-center justify-center rounded text-muted-foreground hover:text-foreground">
                      <RotateCcw className="size-3" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
                <TextInput
                  value={mine ?? ""}
                  placeholder={standard}
                  aria-label={label}
                  className={cn(mine !== undefined && "text-blue")}
                  onCommit={(value) => void write(key, value === standard ? undefined : value)}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
