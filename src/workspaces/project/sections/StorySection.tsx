import {useMemo} from "react";
import {ArrowUpRight} from "lucide-react";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {useProject} from "@/lib/project/store";
import {useNav} from "@/lib/nav";
import {isSafeAuthorPath, isSafePath, manifestDefaults, patchManifest} from "@/lib/project-settings/manifest";
import type {PickerOption} from "@/components/studio/fields";
import {Callout, Group, ListEditor, PageHeader, PathPicker, Row, TextButton, useFileOptions} from "@/components/studio/form-bits";

const categories = ["bg", "rule", "sprite", "voice", "bgm", "se", "ambience", "video"] as const;

export function StorySection() {
  const t = useT(messages);
  const manifest = useProject((state) => state.manifest);
  const manifestKind = useProject((state) => state.manifestKind);
  const directories = useFileOptions(() => true, true);
  const storyFiles = useFileOptions((path) => path.endsWith(".pxstory"));
  const allFiles = useFileOptions(() => true);
  const includeOptions = useMemo<PickerOption[]>(() => [
    ...directories.map((option) => ({...option, detail: "/"})),
    ...allFiles,
  ], [directories, allFiles]);
  if (!manifest) return null;
  const storyAssets = (manifest.storyAssets ?? {}) as Record<string, string[] | undefined>;
  const unknownCategories = Object.keys(storyAssets).filter((key) => !(categories as readonly string[]).includes(key));
  const macros = manifest.storyMacros ?? [];
  const includes = manifest.resourceIncludes ?? [];
  const pathProblem = (item: string) => (isSafeAuthorPath(item) ? null : t("common.unsafePath"));

  return (
    <div className="pb-10">
      <PageHeader title={t("story.title")} description={t("story.description")} />
      {manifestKind === "project.pxproject" && <div className="px-6 pb-4"><Callout tone="warning">{t("story.canonical")}</Callout></div>}

      <Group title={t("story.assets")} description={t("story.assets.description")}>
        {categories.map((category) => (
          <Row key={category} label={t(`story.category.${category}`)} settingKey={`storyAssets.${category}`} hint={t(`story.category.${category}.hint`)}>
            <ListEditor
              items={storyAssets[category] ?? []}
              addOptions={directories}
              addPlaceholder={t("story.addRoot")}
              validate={pathProblem}
              max={64}
              empty={t("story.assets.none")}
              onChange={(items) => void patchManifest(["storyAssets", category], items.length === 0 ? undefined : items)}
            />
          </Row>
        ))}
        {unknownCategories.length > 0 && (
          <div className="px-3 py-2.5"><Callout tone="danger">{t("story.assets.unknown", {keys: unknownCategories.join(", ")})}</Callout></div>
        )}
      </Group>

      <Group
        title={t("story.macros")}
        description={t("story.macros.description")}
        actions={<TextButton icon={ArrowUpRight} onClick={() => useNav.getState().show({workspace: "extensions", item: "macros"})}>{t("story.macros.open")}</TextButton>}
      >
        <Row label={t("story.macros.files")} settingKey="storyMacros" hint={t("story.macros.hint")}>
          <ListEditor
            items={macros}
            addOptions={storyFiles}
            addPlaceholder={t("story.macros.add")}
            validate={(item) => (!item.endsWith(".pxstory") ? t("story.macros.notStory") : pathProblem(item))}
            max={64}
            empty={t("story.macros.none")}
            onChange={(items) => void patchManifest(["storyMacros"], items.length === 0 ? undefined : items)}
          />
        </Row>
      </Group>

      <Group title={t("story.structure")}>
        <Row label={t("story.index")} settingKey="storyIndex" hint={t("story.index.hint")} warning={manifest.storyIndex && !isSafePath(manifest.storyIndex) ? t("common.unsafePath") : undefined}>
          <PathPicker
            value={manifest.storyIndex}
            placeholder={manifestDefaults.storyIndex}
            emptyLabel={t("general.useDefault", {value: manifestDefaults.storyIndex})}
            filter={(path) => path.endsWith(".pxindex")}
            onCommit={(value) => void patchManifest(["storyIndex"], value)}
          />
        </Row>
        <Row label={t("story.includes")} settingKey="resourceIncludes" hint={t("story.includes.hint")}>
          <ListEditor
            items={includes}
            addOptions={includeOptions}
            addPlaceholder={t("story.includes.add")}
            validate={(item) => ([".prismatix", ".git", "node_modules"].includes(item.split("/")[0]!.toLowerCase()) ? t("story.includes.reserved") : pathProblem(item))}
            empty={t("story.includes.none")}
            onChange={(items) => void patchManifest(["resourceIncludes"], items.length === 0 ? undefined : items)}
          />
        </Row>
      </Group>
    </div>
  );
}
