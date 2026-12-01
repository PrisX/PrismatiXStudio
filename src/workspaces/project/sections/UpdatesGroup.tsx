import * as React from "react";
import {ArrowUpRight, CircleArrowUp, Gift} from "lucide-react";
import {useT} from "@/lib/i18n";
import {update as messages} from "@/lib/i18n/messages/update";
import {shell} from "@/lib/host/bridge";
import {bundledEngineVersion, useUpdate} from "@/lib/update/store";
import {openWhatsNew} from "@/components/shell/WhatsNew";
import {SwitchInput} from "@/components/studio/fields";
import {Pill} from "@/components/studio/primitives";
import {Group, Row, TextButton} from "@/components/studio/form-bits";

// The Studio's version, the engine inside it and its updates, in Preferences:
// "which version am I on" is the first question when something goes wrong.

/** The Studio and bundled engine versions as two pills. */
export function VersionPills() {
  const t = useT(messages);
  const support = useUpdate((state) => state.support);
  const [engine, setEngine] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    void useUpdate.getState().init();
    void bundledEngineVersion().then(setEngine);
  }, []);
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Pill>Studio {support?.current || __STUDIO_VERSION__}</Pill>
      {engine !== undefined && <Pill>{engine ? t("prefs.engine", {version: engine}) : t("prefs.engine.none")}</Pill>}
    </span>
  );
}

/** "Check for updates" and "What's new", wherever the version is shown. */
export function UpdateButtons() {
  const t = useT(messages);
  const support = useUpdate((state) => state.support);
  const checking = useUpdate((state) => state.state.phase === "checking");
  const manual = support !== null && support.mode !== "install";
  return (
    <span className="flex flex-wrap items-center gap-1">
      <TextButton icon={CircleArrowUp} disabled={checking} onClick={() => void useUpdate.getState().check(true)}>
        {checking ? t("check.checking") : t("check")}
      </TextButton>
      <TextButton icon={Gift} onClick={() => openWhatsNew()}>{t("whatsNew")}</TextButton>
      {manual && support.downloadPage && (
        <TextButton icon={ArrowUpRight} onClick={() => void shell.openUrl(support.downloadPage!)}>{t("action.page")}</TextButton>
      )}
    </span>
  );
}

export function UpdatesGroup() {
  const t = useT(messages);
  const support = useUpdate((state) => state.support);
  const autoCheck = useUpdate((state) => state.autoCheck);
  const off = support?.mode === "off";
  const autoHint = off
    ? t(support.reason === "development" ? "off.development" : support.reason === "browser" ? "off.browser" : support.reason === "no-key" ? "off.no-key" : "off.unknown")
    : support?.mode === "notify" ? `${t("prefs.auto.hint")} ${t("prefs.manual")}`
    : t("prefs.auto.hint");
  return (
    <Group title={t("prefs.title")} footer={false}>
      <Row label={t("prefs.version")} hint={t("prefs.version.hint")}>
        <div className="space-y-1.5">
          <VersionPills />
          <UpdateButtons />
        </div>
      </Row>
      <Row label={t("prefs.auto")} settingKey="updateAutoCheck" hint={autoHint}>
        {off ? <span className="flex h-7 items-center text-xs text-faint-foreground">—</span>
          : <SwitchInput value={autoCheck} onCommit={(on) => void useUpdate.getState().setAutoCheck(on)} />}
      </Row>
    </Group>
  );
}
