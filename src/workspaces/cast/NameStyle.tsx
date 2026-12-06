import {useMemo} from "react";
import {AlertTriangle, Eraser} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import type {CharacterDocument, NameStyle} from "@/lib/project/types";
import type {CastIssue} from "@/lib/cast/character";
import {applySpeakerStyle, nameColorOf, normalizeColor, showsSpeakerPlate, updateNameStyle, type NameStyleChange} from "@/lib/cast/name-style";
import type {CharacterHandle} from "@/lib/cast/edit";
import {uiDataOf} from "@/lib/screens/client";
import {defaultMock, type MockState} from "@/lib/screens/mock";
import {union, type Rect} from "@/lib/screens/layout";
import {newId, walk, type JsonValue, type StudioDocument} from "@/lib/screens/model";
import {resolveScene, type Box, type ResolvedScene} from "@/lib/screens/resolve";
import {ColorInput, Field, Picker} from "@/components/studio/fields";
import {IconButton, Section} from "@/components/studio/primitives";
import {useProjectHud} from "@/components/stage/ProjectHud";
import {useElementSize} from "@/components/stage/StageView";
import {SceneLayer, useProjectFont, type RenderContext} from "@/workspaces/screens/render";
import {useProjectFiles} from "@/workspaces/screens/fields";
import {TextEffectFields, type TextEffectKey} from "@/workspaces/screens/TextEffects";
import {ImagePicker, ImportButton} from "./pickers";

// The character's name style: how the HUD's Speaker label draws its name
// while it speaks, and the name plate behind it, with a preview on the
// project HUD's own plate.

const nameSwatches = ["#F2E6C9", "#F4BFD0", "#F6C7A8", "#F3E3A1", "#BFE6C9", "#B8DDF2", "#C9C4F4", "#E3C2F0", "#FFFFFF", "#A9B4C8"];
const plateFolder = "Content/UI/Plates";

/** Text effect fields <-> nameStyle fields (the same forms under shorter names). */
const effectFields: Record<TextEffectKey, keyof NameStyle> = {
  outlineSize: "outlineSize", outlineColor: "outlineColor", textShadow: "shadow", textGradient: "gradient", bold: "bold", italic: "italic",
};

export function NameStyleSection({handle, issues}: {handle: CharacterHandle & {doc: CharacterDocument}; issues: CastIssue[]}) {
  const t = useT(cast);
  const {doc, update} = handle;
  const style = doc.nameStyle ?? {};
  const color = nameColorOf(doc);
  const fromNameColor = style.color === undefined && doc.nameColor !== undefined;
  const fonts = useProjectFiles("font");
  const hud = useProjectHud();
  // The HUD's Speaker label is the look this overrides; its colour is what an unset colour shows.
  const hudColor = useMemo(() => {
    let found: string | undefined;
    if (hud) walk(hud.nodes, (node) => {
      if (node.props.name !== "Speaker") return;
      const value = (node.props.style as {textColor?: unknown} | undefined)?.textColor;
      if (typeof value === "string") found = value;
      return false;
    });
    return found;
  }, [hud]);
  const change = (next: NameStyleChange, coalesce?: string) => update((current) => updateNameStyle(current, next), {coalesce: coalesce ? `nameStyle.${coalesce}` : undefined});

  return (
    <Section
      title={t("nameStyle.title")}
      actions={doc.nameStyle !== undefined || doc.nameColor !== undefined ? (
        <IconButton icon={Eraser} label={t("nameStyle.clear")} onClick={() => update((current) => {
          const next = {...current};
          delete next.nameStyle;
          delete next.nameColor;
          return next;
        })} />
      ) : undefined}
    >
      <NamePreview doc={doc} hud={hud} />
      <Field label={t("nameStyle.color")} hint={fromNameColor ? t("nameStyle.fromNameColor") : undefined}>
        <ColorInput value={color} alpha placeholder={hudColor ?? "#F2E6C9"} swatches={nameSwatches} onCommit={(value) => change({color: normalizeColor(value)}, "color")} />
      </Field>
      <TextEffectFields
        values={Object.fromEntries(Object.entries(effectFields).map(([key, field]) => [key, style[field] as JsonValue | undefined]))}
        fillColor={color}
        onChange={(key, value, coalesce) => change({[effectFields[key]]: value}, coalesce ? key : undefined)}
      />
      <Field label={t("nameStyle.font")}>
        <Picker
          value={style.font}
          options={fonts.map((path) => ({value: path, label: path.split("/").pop() ?? path, detail: path.split("/").slice(0, -1).join("/"), keywords: path}))}
          emptyLabel={t("nameStyle.hudFont")}
          placeholder={fonts.length > 0 ? t("nameStyle.hudFont") : t("nameStyle.noFonts")}
          onCommit={(value) => change({font: value})}
        />
      </Field>
      <Field label={t("nameStyle.plate")} hint={style.plate && hud && !showsSpeakerPlate(hud) ? (
        <span className="text-warning">{t("nameStyle.noPlateSlot")}</span>
      ) : t("nameStyle.plateHint")}>
        <div className="flex items-center gap-0.5">
          <ImagePicker className="min-w-0 flex-1" value={style.plate} emptyLabel={t("nameStyle.hudPlate")} onCommit={(value) => change({plate: value})} />
          <ImportButton folder={plateFolder} multiple={false} onImported={(paths) => paths[0] && change({plate: paths[0]})} />
        </div>
      </Field>
      {issues.map((issue, at) => (
        <p key={at} className={cn("flex items-start gap-1.5 text-xs", issue.severity === "error" ? "text-danger" : "text-warning")}>
          <AlertTriangle className="mt-0.5 size-3 shrink-0" strokeWidth={1.75} />{t(issue.key, issue.values)}
        </p>
      ))}
      <p className="text-xs leading-relaxed text-faint-foreground">
        {t("nameStyle.hint")}{" "}
        {hud && <button type="button" className="text-blue hover:underline" onClick={() => useNav.getState().show({workspace: "screens", item: "hud"})}>{t("nameStyle.editHud")}</button>}
      </p>
    </Section>
  );
}

/** A plate to preview on when the project's HUD has none: a quiet dark bar. */
function neutralPlate(): StudioDocument {
  const node = (type: "Group" | "Image" | "Text", props: Record<string, JsonValue>) => ({id: newId(), type, props, children: []});
  const plate = {position: [40, 24], size: [520, 80]} as Record<string, JsonValue>;
  return {
    format: "PrismatiXStudioLayout",
    schemaRevision: 1,
    scene: {kind: "scene", name: "NamePreview", width: 600, height: 128},
    nodes: [{
      ...node("Group", {name: "Root", fill: true}),
      children: [
        node("Group", {name: "NamePlateArt", ...plate, style: {backgroundColor: "#17171AF2", cornerRadius: 12, borderWidth: 1, borderColor: "#FFFFFF1F"}, visibleWhen: "!dialogue.hasSpeakerPlate"}),
        node("Image", {name: "NamePlateCustom", ...plate, scaleMode: "Stretch", bind: {path: "dialogue.speakerPlate"}, visibleWhen: "dialogue.hasSpeakerPlate"}),
        node("Text", {name: "Speaker", position: [72, 24], size: [456, 80], fontSize: 34, horizontalAlignment: "Center", verticalAlignment: "Center", style: {textColor: "#F2E6C9FF"}}),
      ],
    }],
  };
}

/** The part of the HUD around its name: the Speaker label and the plate art beside it. */
function plateArea(scene: ResolvedScene, speaker: Box): Rect {
  const around = union(scene.boxes.filter((box) => box.parentId === speaker.parentId && box.shown && !box.ghost).map((box) => box.rect)) ?? speaker.rect;
  // A label straight in a large window: just the label.
  const area = around.w * around.h <= scene.width * scene.height * 0.12 ? around : speaker.rect;
  const pad = Math.round(Math.min(scene.width, scene.height) * 0.02);
  return {x: area.x - pad, y: area.y - pad, w: area.w + pad * 2, h: area.h + pad * 2};
}

function NamePreview({doc, hud}: {doc: CharacterDocument; hud: StudioDocument | null}) {
  const t = useT(cast);
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root) ?? "";
  const settings = useProject((state) => state.manifest?.settings);
  const fontPath = useProject((state) => state.manifest?.assets?.find((asset) => asset.kind === "font")?.source);
  const revision = useProject((state) => state.revision);
  const themeFont = useProjectFont(fontPath);
  const [ref, size] = useElementSize<HTMLDivElement>();
  const plate = typeof doc.nameStyle?.plate === "string" ? doc.nameStyle.plate : "";

  const mock = useMemo<MockState>(() => {
    const base = defaultMock(locale, uiDataOf(settings));
    return {
      values: {
        ...base.values,
        "dialogue.speaker": doc.displayName, "dialogue.hasSpeaker": true, "dialogue.nvl": false,
        "dialogue.speakerPlate": plate, "dialogue.hasSpeakerPlate": plate !== "",
      },
      lists: {...base.lists, "dialogue.choices": []},
    };
  }, [locale, settings, doc.displayName, plate]);

  const view = useMemo(() => {
    const find = (source: StudioDocument) => {
      const scene = resolveScene(applySpeakerStyle(source, doc.nameStyle, doc.nameColor), {mock});
      const speaker = scene.boxes.find((box) => box.node.props.name === "Speaker" && box.shown && !box.ghost);
      return speaker ? {scene, area: plateArea(scene, speaker)} : null;
    };
    const onHud = hud ? find(hud) : null;
    return onHud ? {...onHud, own: true} : {...find(neutralPlate())!, own: false};
  }, [hud, doc.nameStyle, doc.nameColor, mock]);

  const context: RenderContext = {root, mock, themeFont, hover: null, interaction: "none", design: false, revision};
  const {scene, area} = view;
  const scale = size.width > 0 ? Math.min(size.width / area.w, 96 / area.h) : 0;
  return (
    <div className="space-y-1.5">
      <div ref={ref} className="well relative w-full overflow-hidden rounded-md" style={{height: scale > 0 ? Math.round(area.h * scale) : 72}}>
        {scale > 0 && (
          <div
            className="pointer-events-none absolute top-0 origin-top-left"
            style={{
              left: Math.max(0, (size.width - area.w * scale) / 2), width: scene.width, height: scene.height,
              transform: `scale(${scale}) translate(${-area.x}px, ${-area.y}px)`,
            }}
          >
            <SceneLayer scene={scene} context={context} />
          </div>
        )}
      </div>
      <p className="text-xs text-faint-foreground">{view.own ? t("nameStyle.previewHud") : t("nameStyle.previewNeutral")}</p>
    </div>
  );
}
