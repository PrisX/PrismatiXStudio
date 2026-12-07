import * as React from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {FolderOpen, RotateCcw, Save, Shield, ShieldCheck} from "lucide-react";
import {toast} from "sonner";
import {locales, useLocale, useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {project as messages} from "@/lib/i18n/messages/project";
import {useAppearance} from "@/lib/appearance";
import {shell} from "@/lib/host/bridge";
import {isTauri, modKey, pickFiles, pickFolder} from "@/lib/host/native";
import {editorNames, readPreferences, writePreferences, type StudioPreferences} from "@/lib/project-settings/preferences";
import {SettingsUnreadableError} from "@/lib/settings";
import {Picker, SwitchInput, TextInput} from "@/components/studio/fields";
import {Segmented} from "@/components/studio/primitives";
import {Group, PageHeader, Row, TextButton} from "@/components/studio/form-bits";
import {UpdatesGroup} from "./UpdatesGroup";
import {appBasics} from "@/lib/i18n/messages/app";
import {resetPrefs, setPref, setPrefEntry, usePref} from "@/lib/prefs";
import {showLineAgain, writeHintMode} from "@/lib/story/write-hint";
import {applyStoredLocale} from "@/lib/i18n";
import {applyStoredAppearance} from "@/lib/appearance";
import {useWorkspaceMode} from "@/lib/workspace-mode";
import {readTrust, revokeTrust, type TrustEntry} from "@/lib/project/trust";
import {basename} from "@/lib/project/store";
import {setUiScale, storedUiScale, uiScaleLabel, uiScales, useUiScale} from "@/lib/ui-scale";

export function PreferencesSection() {
  const t = useT(messages);
  const tc = useT(common);
  const {locale, setLocale} = useLocale();
  const {ambient, setAmbient} = useAppearance();
  const ta = useT(appBasics);
  const reopen = usePref("reopenLastProject");
  const showKeys = usePref("showSettingKeys");
  const formatOnSave = usePref("formatOnSave");
  const onboarding = usePref("onboarding");
  const scale = useUiScale((state) => state.scale);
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
      showError(error instanceof SettingsUnreadableError ? tc("settings.unreadable") : t("prefs.saveFailed", {message: errorText(error)}), error);
    }
  };

  const pickApp = async (key: "imageApp" | "audioApp") => {
    const [picked] = await pickFiles({title: t(`prefs.${key}`), extensions: navigator.userAgent.includes("Windows") ? ["exe", "lnk", "bat", "cmd"] : undefined});
    if (picked) await save({[key]: picked});
  };

  return (
    <div className="pb-10">
      <PageHeader title={t("prefs.title")} description={t("prefs.description")} />

      <Group title={t("prefs.interface")} footer={false}>
        <Row label={t("prefs.language")} hint={t("prefs.language.hint")}>
          <Segmented
            value={locale}
            onChange={setLocale}
            options={locales.map((entry) => ({value: entry.locale, label: <span lang={entry.locale}>{entry.name}</span>}))}
          />
        </Row>
        <Row label={t("prefs.ambient")} hint={t("prefs.ambient.hint")}>
          <SwitchInput value={ambient} onCommit={setAmbient} />
        </Row>
        <Row label={t("prefs.uiScale")} hint={t("prefs.uiScale.hint", {mod: modKey})} className="[&:has([data-help])]:scroll-mt-4">
          <span data-help="ui-scale" className="inline-flex"><Segmented
            value={String(scale)}
            onChange={(value) => void setUiScale(storedUiScale(Number(value)))}
            options={uiScales.map((value) => ({value: String(value), label: uiScaleLabel(value)}))}
          /></span>
        </Row>
        <Row label={ta("prefs.reopen")}>
          <SwitchInput value={reopen !== false} onCommit={(value) => void setPref("reopenLastProject", value)} />
        </Row>
        <Row label={t("prefs.writeHint")} hint={t("prefs.writeHint.hint")}>
          <SwitchInput
            value={writeHintMode(onboarding) === "line"}
            onCommit={(value) => {
              const entries = value ? showLineAgain : {writeHint: "dismissed"};
              for (const [key, entry] of Object.entries(entries)) void setPrefEntry("onboarding", key, entry);
            }}
          />
        </Row>
        <Row label={t("prefs.formatOnSave")} hint={t("prefs.formatOnSave.hint")}>
          <SwitchInput value={formatOnSave !== false} onCommit={(value) => void setPref("formatOnSave", value ? undefined : false)} />
        </Row>
        <Row label={t("prefs.showKeys")} hint={t("prefs.showKeys.hint")}>
          <SwitchInput value={showKeys === true} onCommit={(value) => void setPref("showSettingKeys", value || undefined)} />
        </Row>
      </Group>

      <UpdatesGroup />

      <Group title={t("prefs.tools")} description={t("prefs.tools.description")} footer={false}>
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

      <Group title={t("prefs.engine")} footer={false}>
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

      <TrustGroup />

      <Group title={t("prefs.saving")} footer={false}>
        <Row label={t("prefs.autosave.label")} hint={t("prefs.autosave", {mod: modKey})}>
          <span className="flex h-7 items-center gap-1.5 text-sm text-muted-foreground"><Save className="size-3.5" strokeWidth={1.75} />{t("prefs.autosave.always")}</span>
        </Row>
      </Group>

      <ResetGroup />
    </div>
  );
}

/** Projects that bring their own engine, and which engine the author chose for each (lib/project/trust.ts). */
function TrustGroup() {
  const t = useT(appBasics);
  const [entries, setEntries] = React.useState<TrustEntry[] | null>(null);
  React.useEffect(() => {
    void readTrust().then(setEntries).catch(() => setEntries([]));
  }, []);
  const revoke = async (root: string) => {
    try {
      await revokeTrust(root);
      setEntries((current) => current?.filter((entry) => entry.root !== root) ?? null);
      toast(t("prefs.trust.revoked"));
    } catch (error) {
      showError(t("trust.saveFailed", {message: errorText(error)}), error);
    }
  };
  return (
    <Group title={t("prefs.trust")} description={t("prefs.trust.hint")} footer={false}>
      {entries?.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">{t("prefs.trust.empty")}</p>}
      {entries?.map((entry) => (
        <div key={entry.root} className="flex items-center gap-3 px-4 py-2.5">
          {entry.engine === "project" ? <ShieldCheck className="size-4 shrink-0 text-warning" strokeWidth={1.75} /> : <Shield className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-foreground">{basename(entry.root)}</span>
            <span className="block truncate text-sm text-muted-foreground">{t(entry.engine === "project" ? "prefs.trust.project" : "prefs.trust.bundled")}</span>
            <span className="selectable block truncate font-mono text-meta text-faint-foreground" title={entry.root}>{entry.root}</span>
          </span>
          <TextButton onClick={() => void revoke(entry.root)}>{t("prefs.trust.revoke")}</TextButton>
        </div>
      ))}
    </Group>
  );
}

/** What the Studio sends (nothing but the update check and the extension catalog), and putting preferences back to their defaults (lib/prefs.ts). */
function ResetGroup() {
  const t = useT(appBasics);
  const tc = useT(common);
  const [asking, setAsking] = React.useState(false);
  const reset = async () => {
    setAsking(false);
    try {
      await resetPrefs();
      applyStoredLocale(undefined);
      applyStoredAppearance();
      useWorkspaceMode.setState({mode: "simple"});
      toast.success(t("prefs.reset.done"));
    } catch (error) {
      showError(null, error);
    }
  };
  return (
    <Group footer={false}>
      <Row label={t("prefs.privacy.label")} hint={t("prefs.privacy")}>
        <span className="flex h-7 items-center gap-1.5 text-sm text-muted-foreground"><ShieldCheck className="size-3.5" strokeWidth={1.75} />{t("prefs.privacy.value")}</span>
      </Row>
      <Row label={t("prefs.reset")} hint={t("prefs.reset.hint")}>
        {asking ? (
          <div className="flex items-center gap-1.5">
            <TextButton tone="danger" icon={RotateCcw} onClick={() => void reset()}>{t("prefs.reset.confirm")}</TextButton>
            <TextButton onClick={() => setAsking(false)}>{tc("action.cancel")}</TextButton>
          </div>
        ) : (
          <TextButton icon={RotateCcw} onClick={() => setAsking(true)}>{t("prefs.reset")}</TextButton>
        )}
      </Row>
    </Group>
  );
}
