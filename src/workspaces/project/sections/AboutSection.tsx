import * as React from "react";
import {Copy, FolderSearch} from "lucide-react";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {app, cli, fs, shell} from "@/lib/host/bridge";
import {appVersion} from "@/lib/host/native";
import {bundledStorySyntax, storySyntaxSkew} from "@/lib/story/sdk-version";
import {dirname, join, useProject} from "@/lib/project/store";
import {PrismMark} from "@/components/shell/TitleBar";
import {Pill} from "@/components/studio/primitives";
import {Group, MiniButton, Row} from "@/components/studio/form-bits";
import {UpdateButtons} from "./UpdatesGroup";

interface AboutInfo {
  studioVersion: string | null;
  engineVersion: string | null;
  node: string;
  nodePath: string | null;
  nodeSource: string | null;
  platform: string;
  studioRoot: string;
  engineRoot: string | null;
  home: string;
  cli: string | null;
  cliSource: "project" | "engine" | null;
  sdk: string | null;
  cliVersion: string | null;
  sdkVersion: string | null;
}

async function versionAt(path: string | null): Promise<string | null> {
  if (!path) return null;
  try {
    return (JSON.parse(await fs.read(path)) as {version?: string}).version ?? null;
  } catch {
    return null;
  }
}

export function AboutSection() {
  const t = useT(messages);
  const root = useProject((state) => state.root);
  const [info, setInfo] = React.useState<AboutInfo | null>(null);

  React.useEffect(() => {
    void (async () => {
      const base = await app.info();
      const located = await cli.locate(root ?? undefined).catch(() => ({cli: null, source: null, sdk: null}));
      const packageOf = (entry: string | null) => (entry ? join(dirname(dirname(dirname(entry))), "package.json") : null);
      setInfo({
        studioVersion: (await versionAt(join(base.studioRoot, "package.json"))) ?? (await appVersion()),
        // An engine checkout keeps its packages in packages/, the engine inside the Studio in tools/node_modules/.
        engineVersion: (await versionAt(base.engineRoot ? join(base.engineRoot, "packages", "authoring-sdk", "package.json") : null))
          ?? (await versionAt(base.engineRoot ? join(base.engineRoot, "tools", "node_modules", "@prisx", "prismatix-authoring-sdk", "package.json") : null)),
        cliVersion: await versionAt(packageOf(located.cli)),
        sdkVersion: await versionAt(packageOf(located.sdk)),
        node: base.node,
        nodePath: base.nodePath ?? null,
        nodeSource: base.nodeSource ?? null,
        platform: base.platform,
        studioRoot: base.studioRoot,
        engineRoot: base.engineRoot,
        home: base.home,
        cli: located.cli,
        cliSource: located.source,
        sdk: located.sdk,
      });
    })().catch(() => undefined);
  }, [root]);

  const copy = (value: string) => {
    void navigator.clipboard.writeText(value);
    toast.success(t("about.copied"));
  };
  const pathRow = (label: string, value: string | null, hint?: string) => (
    <Row label={label} hint={hint}>
      {value ? (
        <div className="flex items-center gap-1">
          <code className="selectable min-w-0 flex-1 truncate font-mono text-xs text-foreground" title={value}>{value}</code>
          <MiniButton icon={Copy} label={t("about.copy")} onClick={() => copy(value)} />
          <MiniButton icon={FolderSearch} label={t("about.reveal")} onClick={() => void shell.reveal(value)} />
        </div>
      ) : (
        <span className="text-xs text-faint-foreground">{t("about.notFound")}</span>
      )}
    </Row>
  );

  return (
    <div className="pb-10">
      <div className="flex items-center gap-4 px-6 pt-8 pb-6">
        <div className="flex size-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
          <PrismMark className="size-8" />
        </div>
        <div>
          <h1 className="text-lg font-medium text-foreground">PrismatiX Studio</h1>
          <p className="text-sm text-muted-foreground">{t("about.tagline")}</p>
          <div className="mt-1.5 flex items-center gap-1.5">
            <Pill>Studio {info?.studioVersion ?? "…"}</Pill>
            {info?.engineVersion && <Pill>Engine {info.engineVersion}</Pill>}
          </div>
          <div className="mt-1.5 -ml-2">
            <UpdateButtons />
          </div>
        </div>
      </div>
      <Group title={t("about.runtime")} footer={false}>
        <Row label={t("about.node")}>
          <span className="flex items-center gap-2">
            <code className="font-mono text-xs text-foreground">{info?.node ?? "…"}</code>
            {info?.nodeSource && <Pill tone={info.nodeSource === "bundled" ? "success" : "neutral"}>{t(`about.nodeSource.${info.nodeSource}` as "about.nodeSource.bundled")}</Pill>}
          </span>
        </Row>
        {pathRow(t("about.nodePath"), info?.nodePath ?? null, t("about.nodePath.hint"))}
        <Row label={t("about.platform")}><code className="font-mono text-xs text-foreground">{info?.platform ?? "…"}</code></Row>
      </Group>
      <Group title={t("about.toolchain")} description={t("about.toolchain.description")} footer={false}>
        <Row label={t("about.cliSource")} hint={t("about.cliSource.hint")}>
          {info?.cliSource ? (
            <span className="flex items-center gap-2">
              <Pill tone={info.cliSource === "project" ? "success" : "neutral"}>{info.cliSource === "project" ? t("about.cli.project") : t("about.cli.engine")}</Pill>
              {info.cliVersion && <code className="font-mono text-xs text-muted-foreground">@prisx/prismatix-cli {info.cliVersion}</code>}
            </span>
          ) : <span className="text-sm text-danger">{info ? t("about.cli.none") : "…"}</span>}
        </Row>
        {pathRow(t("about.cliPath"), info?.cli ?? null)}
        {pathRow(t("about.sdkPath"), info?.sdk ?? null)}
        <Row label={t("about.storyParser")} hint={t("about.storyParser.hint")}>
          <span className="flex items-center gap-2">
            <code className="font-mono text-xs text-muted-foreground">@prisx/prismatix-authoring-sdk {bundledStorySyntax.version}</code>
            {info && storySyntaxSkew(bundledStorySyntax.version, info.sdkVersion) === "material" && (
              <span title={t("about.storyParser.skewHint")}>
                <Pill tone="warning">{t("about.storyParser.skew", {version: info.sdkVersion ?? ""})}</Pill>
              </span>
            )}
          </span>
        </Row>
        {pathRow(t("about.engineRoot"), info?.engineRoot ?? null, t("about.engineRoot.hint"))}
      </Group>
      <Group title={t("about.locations")} footer={false}>
        {pathRow(t("about.studioRoot"), info?.studioRoot ?? null)}
        {pathRow(t("about.settingsFile"), info ? join(info.home, ".prismatix-studio", "settings.json") : null, t("about.settingsFile.hint"))}
        {pathRow(t("about.projectRoot"), root)}
      </Group>
    </div>
  );
}
