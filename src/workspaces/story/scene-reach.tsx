import {createContext, useContext, useMemo, useState} from "react";
import {EyeOff, Plus} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {useProject} from "@/lib/project/store";
import {noReach, sceneReach, type SceneReach, type SceneReachKind} from "@/lib/project/scene-reach";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {useFlowGraph} from "@/workspaces/flow/data";
import {addFileToGame} from "@/workspaces/flow/actions";

// The Story files the game never plays (lib/project/scene-reach.ts), worked
// out once in StoryWorkspace and read by the scene list, the scene switcher
// and the scene's header.

export const SceneReachContext = createContext<SceneReach>(noReach);

export const useSceneReach = () => useContext(SceneReachContext);

/** The marks for the open project: which files the game does not contain, and which scenes nothing leads to. */
export function useSceneReachValue(): SceneReach {
  const files = useProject((state) => state.files);
  const scenes = useProject((state) => state.scenes);
  const root = useProject((state) => state.root);
  const macros = useProject((state) => state.manifest?.storyMacros);
  const {graph} = useFlowGraph();
  const unreachable = useMemo(() => graph.scenes.filter((scene) => scene.unreachable).map((scene) => scene.id).join("\n"), [graph]);
  return useMemo(() => sceneReach({
    files, scenes,
    macroFiles: root ? (macros ?? []).map((path) => `${root}/${path.replaceAll("\\", "/")}`) : [],
    unreachable: unreachable ? unreachable.split("\n") : [],
  }), [files, scenes, root, macros, unreachable]);
}

/** The mark inside a row that is a button itself: the label, its details on hover (title). */
export function ReachPill({kind}: {kind: SceneReachKind}) {
  const t = useT(story);
  return (
    <span data-scene-reach={kind} title={t(kind === "notInGame" ? "reach.notInGame.detail" : "reach.noWayIn.detail")}
      className="inline-flex h-[1.125rem] shrink-0 items-center gap-1 rounded-full border border-warning/25 bg-warning/10 px-1.5 text-xs font-medium whitespace-nowrap text-warning">
      <EyeOff className="size-3" strokeWidth={2} />{t(kind === "notInGame" ? "reach.notInGame" : "reach.noWayIn")}
    </span>
  );
}

/** The mark itself: a small label whose details show on hover; "Not in game" with Add to game when `addable`. */
export function ReachMark({kind, path, addable = false, actionClassName, className}: {
  kind: SceneReachKind;
  path?: string | null;
  addable?: boolean;
  /** Classes for Add to game, e.g. shown only while its row is hovered. */
  actionClassName?: string;
  className?: string;
}) {
  const t = useT(story);
  const [adding, setAdding] = useState(false);
  const label = t(kind === "notInGame" ? "reach.notInGame" : "reach.noWayIn");
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1", className)}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            data-scene-reach={kind}
            tabIndex={0}
            className="inline-flex h-[1.125rem] cursor-help items-center gap-1 rounded-full border border-warning/25 bg-warning/10 px-1.5 text-xs font-medium whitespace-nowrap text-warning outline-none focus-visible:ring-1 focus-visible:ring-warning/50"
          >
            <EyeOff className="size-3" strokeWidth={2} />{label}
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-72 text-xs leading-snug">{t(kind === "notInGame" ? "reach.notInGame.detail" : "reach.noWayIn.detail")}</TooltipContent>
      </Tooltip>
      {kind === "notInGame" && addable && path && (
        <button
          type="button"
          disabled={adding}
          onClick={(event) => {
            event.stopPropagation();
            setAdding(true);
            void addFileToGame(path).finally(() => setAdding(false));
          }}
          className={cn("inline-flex h-[1.125rem] items-center gap-1 rounded-full border border-edge-strong bg-surface-3 px-1.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:border-edge-hover hover:bg-white/[0.08] disabled:opacity-50", actionClassName)}
        >
          <Plus className="size-3" strokeWidth={2} />{t("reach.add")}
        </button>
      )}
    </span>
  );
}
