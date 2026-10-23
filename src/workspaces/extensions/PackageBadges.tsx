import {useT, type MessageTable, type Translate} from "@/lib/i18n";
import {extensionPackages as messages} from "@/lib/i18n/messages/extension-packages";
import {satisfiesRange} from "@/lib/extensions/manifest";
import {studioVersion} from "@/lib/extensions/studio/host";
import type {SearchResult} from "@/lib/extensions/packages";
import {Pill} from "@/components/studio/primitives";

// What a registry extension is at a glance: native code, which sides it has,
// where it runs, and whether this engine and this Studio can use it.

type T = Translate<typeof messages extends MessageTable<infer K> ? K : never>;

const knownPlatforms = new Set(["win32-x64", "linux-x64", "darwin-x64", "darwin-arm64", "android-arm64", "web"]);

export function platformLabel(t: T) {
  return (platform: string) => (knownPlatforms.has(platform) ? t(`platform.${platform}` as "platform.web") : platform);
}

/** Problems that keep this engine or this Studio from using the latest version; empty when it fits. */
export function compatibility(result: SearchResult, engine: string | undefined, t: T): string[] {
  const problems: string[] = [];
  if (engine && satisfiesRange(result.requiredEngineVersion, engine) === false)
    problems.push(t("explore.engine", {range: result.requiredEngineVersion}));
  if (result.sides?.includes("studio") && result.requiredStudioVersion && satisfiesRange(result.requiredStudioVersion, studioVersion) === false)
    problems.push(t("explore.studio", {range: result.requiredStudioVersion}));
  return problems;
}

export function ExtensionBadges({result, engine}: {result: SearchResult; engine?: string}) {
  const t = useT(messages);
  const sides = result.sides ?? ["game"];
  const label = platformLabel(t);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {result.native && <Pill tone="danger">{t("badge.native")}</Pill>}
      {sides.includes("game") && <Pill>{t("badge.game")}</Pill>}
      {sides.includes("studio") && <Pill tone="blue">{t("badge.studio")}</Pill>}
      {result.platforms?.length
        ? result.platforms.map((platform) => <Pill key={platform}>{label(platform)}</Pill>)
        : <Pill>{t("badge.allPlatforms")}</Pill>}
      {compatibility(result, engine, t).map((problem) => <Pill key={problem} tone="warning">{problem}</Pill>)}
    </div>
  );
}
