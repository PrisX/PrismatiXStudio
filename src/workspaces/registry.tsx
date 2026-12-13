import {lazy, type ComponentType, type LazyExoticComponent} from "react";
import {
  Clapperboard, FolderTree, Languages, Mic, LayoutTemplate, PenLine, Play, Puzzle, Rocket, Settings2, UsersRound, Waypoints, Workflow,
  type LucideIcon,
} from "lucide-react";
import type {WorkspaceId} from "@/lib/nav";
import {workspaceShortcuts} from "@/lib/workspace-tiers";

// The workspaces in shortcut order (lib/workspace-tiers.ts): the five a first
// game needs (Ctrl+1…5), then the rest. Each one is its own module so it
// loads on first use.

export interface WorkspaceEntry {
  id: WorkspaceId;
  icon: LucideIcon;
  shortcut: string;
  component: LazyExoticComponent<ComponentType>;
  /** Shown below the divider at the bottom of the rail. */
  secondary?: boolean;
}

const entry = (id: WorkspaceId, icon: LucideIcon, component: WorkspaceEntry["component"], secondary?: boolean): WorkspaceEntry =>
  ({id, icon, shortcut: workspaceShortcuts[id], component, secondary});

export const workspaces: WorkspaceEntry[] = [
  entry("story", PenLine, lazy(() => import("./story/StoryWorkspace"))),
  entry("cast", UsersRound, lazy(() => import("./cast/CastWorkspace"))),
  entry("assets", FolderTree, lazy(() => import("./assets/AssetsWorkspace"))),
  entry("play", Play, lazy(() => import("./play/PlayWorkspace"))),
  entry("ship", Rocket, lazy(() => import("./ship/ShipWorkspace"))),
  entry("flow", Workflow, lazy(() => import("./flow/FlowWorkspace"))),
  entry("screens", LayoutTemplate, lazy(() => import("./screens/ScreensWorkspace"))),
  // How the screens connect: beside Screens.
  entry("gameflow", Waypoints, lazy(() => import("./gameflow/GameFlowWorkspace"))),
  entry("motion", Clapperboard, lazy(() => import("./motion/MotionWorkspace"))),
  // A game in more than one language, and its recorded voices: both by line ID.
  entry("translate", Languages, lazy(() => import("./translate/TranslateWorkspace"))),
  entry("voice", Mic, lazy(() => import("./voice/VoiceWorkspace"))),
  entry("extensions", Puzzle, lazy(() => import("./extensions/ExtensionsWorkspace")), true),
  entry("project", Settings2, lazy(() => import("./project/ProjectWorkspace")), true),
];
