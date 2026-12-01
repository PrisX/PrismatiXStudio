import * as React from "react";
import {FolderOpen, Save} from "lucide-react";
import {toast} from "sonner";
import {useLocale, useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {project as messages} from "@/lib/i18n/messages/project";
import {useAppearance} from "@/lib/appearance";
import {shell} from "@/lib/host/bridge";
import {isTauri, modKey, pickFiles, pickFolder} from "@/lib/host/native";
import {editorNames, readPreferences, writePreferences, type StudioPreferences} from "@/lib/project-settings/preferences";
import {SettingsUnreadableError} from "@/lib/settings";
import {Picker, SwitchInput, TextInput} from "@/components/studio/fields";
import {Segmented} from "@/components/studio/primitives";
import {Callout, Group, PageHeader, Row, TextButton} from "@/components/studio/form-bits";
import {UpdatesGroup} from "./UpdatesGroup";

export function PreferencesSection() {
  const t = useT(messages);
  const tc = useT(common);
  const {locale, setLocale} = useLocale();
  const {ambient, setAmbient} = useAppearance();
  const [prefs, setPrefs] = React.useState<StudioPreferences | null>(null);
  const [editors, setEditors] = React.useState<{id: string; command: string; path: string}[]>([]);
  const native = isTauri();

  React.useEffect(() => {
    void readPreferences().then(setPrefs);
    void shell.editors().then(setEditors).catch(() => setEditors([]));
  }, []);

  const save = async (change: Partial<Record<keyof StudioPreferences, string | null>>) => {
    try {
      const next = await writePreferences(change);
      setPrefs(next);
      toast.success(t("prefs.saved"));
    } catch (error) {
      toast.error(error instanceof SettingsUnreadableError ? tc("settings.unreadable") : t("prefs.saveFailed", {message: (error as Error).message}));
    }
  };

  const pickApp = async (key: "imageApp" | "audioApp") => {
    const [picked] = await pickFiles({title: t(`prefs.${key}`), extensions: navigator.userAgent.includes("Windows") ? ["exe", "lnk", "bat", "cmd"] : undefined});
    if (picked) await save({[key]: picked});
  };

  return (
    <div className="pb-10">
      <PageHeader title={t("prefs.title")} description={t("prefs.description")} />

      <Group title={t("prefs.interface")}>
        <Row label={t("prefs.language")} hint={t("prefs.language.hint")}>
          <Segmented
            value={locale}
            onChange={setLocale}
            options={[{value: "zh-TW", label: "繁體中文"}, {value: "en", label: "English"}]}
          />
        </Row>
        <Row label={t("prefs.ambient")} hint={t("prefs.ambient.hint")}>
          <SwitchInput value={ambient} onCommit={setAmbient} />
        </Row>
      </Group>

      <UpdatesGroup />

      <Group title={t("prefs.tools")} description={t("prefs.tools.description")}>
        <Row label={t("prefs.editor")} settingKey="preferredEditor" hint={editors.length === 0 ? t("prefs.editor.none") : t("prefs.editor.hint")}>
          <Picker
            value={prefs?.preferredEditor ?? editors[0]?.id}
            options={editors.map((editor) => ({value: editor.id, label: editorNames[editor.id] ?? editor.command, detail: editor.path}))}
            emptyLabel={t("prefs.editor.system")}
            placeholder={t("prefs.editor.system")}
            onCommit={(value) => void save({preferredEditor: value ?? null})}
          />
        </Row>
        {(["imageApp", "audioApp"] as const).map((key) => (
          <Row key={key} label={t(`prefs.${key}`)} settingKey={key} hint={t(`prefs.${key}.hint`)}>
            <div className="flex items-center gap-1.5">
              <TextInput mono value={prefs?.[key]} placeholder={t("prefs.systemDefault")} onCommit={(value) => void save({[key]: value || null})} />
              {native && <TextButton icon={FolderOpen} onClick={() => void pickApp(key)}>{t("prefs.choose")}</TextButton>}
            </div>
          </Row>
        ))}
      </Group>

      <Group title={t("prefs.engine")}>
        <Row label={t("prefs.engineRoot")} settingKey="engineRoot" hint={t("prefs.engineRoot.hint")}>
          <div className="flex items-center gap-1.5">
            <TextInput mono value={prefs?.engineRoot} placeholder={t("prefs.engineRoot.auto")} onCommit={(value) => void save({engineRoot: value || null})} />
            {native && (
              <TextButton icon={FolderOpen} onClick={async () => {
                const picked = await pickFolder(t("prefs.engineRoot"));
                if (picked) await save({engineRoot: picked});
              }}>{t("prefs.choose")}</TextButton>
            )}
          </div>
        </Row>
      </Group>

      <Group title={t("prefs.saving")}>
        <div className="p-3">
          <Callout icon={Save}>{t("prefs.autosave", {mod: modKey})}</Callout>
        </div>
      </Group>
    </div>
  );
}
