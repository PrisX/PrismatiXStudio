import {useEffect, useMemo, useState} from "react";
import {useLocale} from "@/lib/i18n";
import {applySpeakerStyle} from "@/lib/cast/name-style";
import {fs} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import type {NameStyle} from "@/lib/project/types";
import {useCompiledScreens, uiDataOf} from "@/lib/screens/client";
import {importCanonical} from "@/lib/screens/import";
import {defaultMock, type MockState} from "@/lib/screens/mock";
import type {JsonValue, StudioDocument} from "@/lib/screens/model";
import {resolveScene} from "@/lib/screens/resolve";
import {studioPathFor} from "@/lib/screens/files";
import {SceneLayer, useProjectFont, type RenderContext} from "@/workspaces/screens/render";

// The project's own in-game HUD (uiEntryPoints.hud), drawn with the line on
// stage, so the Studio's stage looks like the game rather than a stand-in.
// A Studio layout is read directly; hand-written TSX is compiled the way the
// CLI builds it. Without a custom HUD the Player draws its built-in one, which
// StageView imitates.

export function useProjectHud(): StudioDocument | null {
  const root = useProject((state) => state.root);
  const route = useProject((state) => state.manifest?.uiEntryPoints?.hud);
  const files = useProject((state) => state.files);
  const revision = useProject((state) => state.revision);
  const compile = useCompiledScreens((state) => state.compile);
  const [doc, setDoc] = useState<StudioDocument | null>(null);

  const path = root && route ? join(root, route) : null;
  const studioPath = path ? studioPathFor(path) : null;
  const owned = !!studioPath && files.some((file) => file.path === studioPath);

  useEffect(() => {
    let cancelled = false;
    if (!root || !path) {
      setDoc(null);
      return;
    }
    if (owned && studioPath) {
      void fs.read(studioPath).then((text) => {
        if (!cancelled) setDoc(JSON.parse(text) as StudioDocument);
      }).catch(() => !cancelled && setDoc(null));
    } else {
      void compile(root, path, revision).then((result) => {
        if (cancelled) return;
        setDoc(result?.document ? importCanonical(result.document, {seeds: result.seeds, documentIdentity: result.documentIdentity}).document : null);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [root, path, studioPath, owned, revision, compile]);

  return doc;
}

export interface HudLine {
  speaker: string | null;
  speakerColor?: string;
  /** The speaker's nameStyle: the Player draws the name with it and shows its plate. */
  speakerStyle?: NameStyle;
  text: string;
  nvl: boolean;
  nvlText: string;
  waiting: boolean;
}

/** The HUD screen at the stage's resolution, filled with the current line. */
export function ProjectHudLayer({doc, line, width, height}: {doc: StudioDocument; line: HudLine; width: number; height: number}) {
  const root = useProject((state) => state.root) ?? "";
  const settings = useProject((state) => state.manifest?.settings);
  const fontPath = useProject((state) => state.manifest?.assets?.find((asset) => asset.kind === "font")?.source);
  const revision = useProject((state) => state.revision);
  const locale = useLocale((state) => state.locale);

  const plate = line.speaker && typeof line.speakerStyle?.plate === "string" ? line.speakerStyle.plate : "";
  const mock = useMemo<MockState>(() => {
    const base = defaultMock(locale, uiDataOf(settings));
    const values: Record<string, JsonValue> = {
      ...base.values,
      "dialogue.speaker": line.speaker ?? "",
      "dialogue.hasSpeaker": !!line.speaker,
      "dialogue.speakerPlate": plate,
      "dialogue.hasSpeakerPlate": plate !== "",
      "dialogue.text": line.text,
      "dialogue.nvl": line.nvl,
      "dialogue.nvlText": line.nvlText,
      "dialogue.waiting": line.waiting,
    };
    // Choices are drawn by the storyboard itself; the HUD's list stays empty.
    return {values, lists: {...base.lists, "dialogue.choices": []}};
  }, [locale, settings, line, plate]);

  // The speaker's name style on the Speaker label, as the Player draws the line.
  const styled = useMemo(() => (line.speaker ? applySpeakerStyle(doc, line.speakerStyle, line.speakerColor) : doc), [doc, line.speaker, line.speakerStyle, line.speakerColor]);
  const scene = useMemo(() => resolveScene(styled, {mock}), [styled, mock]);
  // The game draws text in the project's font, so the storyboard must too
  // (the browser's fallback is thinner and wider).
  const themeFont = useProjectFont(fontPath);
  const context: RenderContext = {root, mock, themeFont, hover: null, interaction: "none", design: false, revision};
  const sceneWidth = doc.scene.width || width;
  const sceneHeight = doc.scene.height || height;

  return (
    <div
      className="pointer-events-none absolute top-0 left-0 origin-top-left"
      style={{width: sceneWidth, height: sceneHeight, transform: `scale(${width / sceneWidth}, ${height / sceneHeight})`}}
    >
      <SceneLayer scene={scene} context={context} />
    </div>
  );
}
