import {useMemo} from "react";
import {ChevronRight, Info} from "lucide-react";
import {localeName, useLocale, useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {useProject} from "@/lib/project/store";
import {addLanguageFonts} from "@/lib/project/language-fonts";
import {
  commonLocales, isIdentifier, isLocale, isSafePath, manifestDefaults, patchManifest, resolutionPresets,
} from "@/lib/project-settings/manifest";
import {NumberInput, Picker, TextInput} from "@/components/studio/fields";
import {Segmented} from "@/components/studio/primitives";
import {cn} from "@/lib/utils";
import {Callout, Chips, Group, PageHeader, PathPicker, Row} from "@/components/studio/form-bits";

export function GeneralSection() {
  const t = useT(messages);
  const manifest = useProject((state) => state.manifest);
  const manifestKind = useProject((state) => state.manifestKind);
  const scenes = useProject((state) => state.scenes);
  const storyIndex = useProject((state) => state.storyIndex);
  if (!manifest) return null;

  const width = manifest.resolution?.width;
  const height = manifest.resolution?.height;
  const preset = resolutionPresets.find((item) => item.width === (width ?? manifestDefaults.width) && item.height === (height ?? manifestDefaults.height));
  const defaultLocale = manifest.defaultLocale;
  const supported = manifest.supportedLocales ?? [];
  const entry = manifest.entry as {story?: string; ui?: string} | undefined;
  const routes = Object.keys(manifest.uiEntryPoints ?? {}).sort();
  const defaultEntryStory = storyIndex?.entryScene ?? "main";
  const defaultEntryUi = routes[0] ?? "title";
  const id = manifest.id;

  const setResolution = (nextWidth: number | undefined, nextHeight: number | undefined) =>
    void patchManifest(["resolution"], nextWidth === undefined && nextHeight === undefined ? undefined : {
      width: nextWidth ?? width ?? manifestDefaults.width,
      height: nextHeight ?? height ?? manifestDefaults.height,
    });

  const setDefaultLocale = (locale: string | undefined) => {
    void useProject.getState().updateManifest((current) => {
      const next = {...current};
      if (!locale) delete next.defaultLocale;
      else {
        next.defaultLocale = locale;
        // The default locale is always one of the supported ones.
        if (Array.isArray(next.supportedLocales) && !next.supportedLocales.includes(locale)) next.supportedLocales = [locale, ...next.supportedLocales];
      }
      return next;
    });
  };

  return (
    <div className="pb-10">
      <PageHeader title={t("general.title")} description={t("general.description")} />
      {manifestKind === "project.pxproject" && (
        <div className="px-6 pb-4"><Callout>{t("general.canonical")}</Callout></div>
      )}

      <Group title={t("general.identity")}>
        <Row label={t("general.name")} settingKey="name" hint={t("general.name.hint")}>
          <TextInput value={manifest.name} placeholder="PrismatiX Game" onCommit={(value) => void patchManifest(["name"], value.trim() || undefined)} />
        </Row>
        <Row label={t("general.version")} settingKey="version" hint={t("general.version.hint")}>
          <TextInput mono value={manifest.version} placeholder={manifestDefaults.version} onCommit={(value) => void patchManifest(["version"], value.trim() || undefined)} />
        </Row>
        {/* The ID and the save formats matter to releases and old saves, not to a first game: one click away. */}
        <details className="group/advanced" open={id !== undefined && !isIdentifier(id) ? true : undefined}>
          <summary className="flex cursor-pointer list-none items-center gap-1 px-6 py-2 text-sm text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-3.5 transition-transform group-open/advanced:rotate-90" strokeWidth={1.75} />
            {t("general.advanced")}
          </summary>
        <Row
          label={t("general.id")}
          settingKey="id"
          hint={t("general.id.hint")}
          warning={id !== undefined && !isIdentifier(id) ? t("general.id.invalid") : undefined}
          caution={t("general.id.warning")}
        >
          <TextInput mono value={id} placeholder={t("general.id.placeholder")} onCommit={(value) => void patchManifest(["id"], value.trim() || undefined)} />
        </Row>
        <Row label={t("general.contentVersion")} settingKey="contentVersion" hint={t("general.contentVersion.hint")}>
          <TextInput mono value={manifest.contentVersion as string | undefined} placeholder={manifestDefaults.contentVersion} onCommit={(value) => void patchManifest(["contentVersion"], value.trim() || undefined)} />
        </Row>
        <Row label={t("general.saveVersion")} settingKey="saveVersion" hint={t("general.saveVersion.hint")}>
          <div className="w-40">
            <NumberInput value={manifest.saveVersion as number | undefined} min={1} max={1000000} placeholder={String(manifestDefaults.saveVersion)} onCommit={(value) => void patchManifest(["saveVersion"], value)} />
          </div>
        </Row>
        </details>
      </Group>

      <Group title={t("general.display")}>
        <Row label={t("general.resolution")} settingKey="resolution" hint={t("general.resolution.hint")}>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              {resolutionPresets.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={preset?.id === item.id}
                  title={`${item.width}×${item.height}`}
                  onClick={() => setResolution(item.width, item.height)}
                  className={cn(
                    "flex h-8 items-center rounded-md border px-2.5 text-sm transition-colors",
                    preset?.id === item.id ? "border-blue/50 bg-blue/12 text-foreground" : "border-white/[0.06] bg-white/[0.02] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground",
                  )}
                >
                  {t(`general.resolution.${item.id}` as "general.resolution.hd")}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <NumberInput value={width} min={1} max={16384} unit="w" placeholder={String(manifestDefaults.width)} onCommit={(value) => setResolution(value, height)} className="w-32" />
              <span className="text-faint-foreground">×</span>
              <NumberInput value={height} min={1} max={16384} unit="h" placeholder={String(manifestDefaults.height)} onCommit={(value) => setResolution(width, value)} className="w-32" />
              {!preset && width !== undefined && <span className="text-xs text-faint-foreground">{t("general.resolution.custom")}</span>}
            </div>
          </div>
        </Row>
        <Row label={t("general.graphicsTier")} settingKey="graphicsTier" hint={t("general.graphicsTier.hint")}>
          <Segmented
            value={manifest.graphicsTier ?? "basic"}
            options={[
              {value: "basic", label: t("general.graphicsTier.basic")},
              {value: "gpu-effects", label: t("general.graphicsTier.gpu")},
            ]}
            onChange={(value) => void patchManifest(["graphicsTier"], value === "basic" ? undefined : value)}
          />
        </Row>
      </Group>

      <Group title={t("general.languages")}>
        <Row label={t("general.defaultLocale")} settingKey="defaultLocale" hint={t("general.defaultLocale.hint")} warning={defaultLocale && !isLocale(defaultLocale) ? t("general.locale.invalid") : undefined}>
          <LocalePicker value={defaultLocale} placeholder={manifestDefaults.defaultLocale} onCommit={setDefaultLocale} />
        </Row>
        <Row label={t("general.supportedLocales")} settingKey="supportedLocales" hint={t("general.supportedLocales.hint")}>
          <Chips
            items={supported}
            validate={isLocale}
            placeholder={defaultLocale ?? manifestDefaults.defaultLocale}
            options={commonLocales.map((value) => ({value, label: value}))}
            render={(item) => <span title={item}>{localeName(item)}</span>}
            onChange={(items) => {
              const next = defaultLocale && items.length > 0 && !items.includes(defaultLocale) ? [defaultLocale, ...items] : items;
              const added = next.some((locale) => !supported.includes(locale) && locale !== defaultLocale);
              // A new game language gets its own font (prismatix add fonts), with one line of progress and result.
              void patchManifest(["supportedLocales"], next.length === 0 ? undefined : next).then(() => {
                if (added) void addLanguageFonts();
              });
            }}
          />
        </Row>
      </Group>

      <Group title={t("general.start")}>
        <Row label={t("general.entryStory")} settingKey="entry.story" hint={t("general.entryStory.hint")}>
          <Picker
            value={entry?.story}
            placeholder={defaultEntryStory}
            emptyLabel={t("general.useDefault", {value: defaultEntryStory})}
            allowCustom
            options={scenes.map((scene) => ({value: scene.id, label: scene.title, detail: scene.id}))}
            onCommit={(value) => void patchManifest(["entry", "story"], value)}
          />
          {storyIndex && entry?.story && entry.story !== storyIndex.entryScene && (
            <p className="mt-1 flex items-center gap-1 text-sm text-warning"><Info className="size-3" />{t("general.entryStory.mismatch", {scene: storyIndex.entryScene})}</p>
          )}
        </Row>
        <Row label={t("general.entryUi")} settingKey="entry.ui" hint={t("general.entryUi.hint")}>
          <Picker
            value={entry?.ui}
            placeholder={defaultEntryUi}
            emptyLabel={t("general.useDefault", {value: defaultEntryUi})}
            allowCustom
            options={routes.map((route) => ({value: route, label: route, detail: manifest.uiEntryPoints?.[route]}))}
            onCommit={(value) => void patchManifest(["entry", "ui"], value)}
          />
        </Row>
        <Row label={t("general.gameCatalog")} settingKey="gameCatalog" hint={t("general.gameCatalog.hint")} warning={manifest.gameCatalog && !isSafePath(manifest.gameCatalog) ? t("common.unsafePath") : undefined}>
          <PathPicker
            value={manifest.gameCatalog}
            placeholder={manifestDefaults.gameCatalog}
            emptyLabel={t("general.useDefault", {value: manifestDefaults.gameCatalog})}
            filter={(path) => path.endsWith(".pxgame") || path.endsWith(".json")}
            onCommit={(value) => void patchManifest(["gameCatalog"], value)}
          />
        </Row>
      </Group>
    </div>
  );
}

export function LocalePicker({value, onCommit, placeholder}: {value: string | undefined; onCommit(value: string | undefined): void; placeholder?: string}) {
  const locale = useLocale((state) => state.locale);
  const options = useMemo(() => commonLocales.map((code) => ({value: code, label: localeName(code), detail: code, keywords: code})), [locale]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Picker value={value} options={options} onCommit={onCommit} allowCustom placeholder={placeholder ? localeName(placeholder) : undefined} />;
}

export {localeName};
