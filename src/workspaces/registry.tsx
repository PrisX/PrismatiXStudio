import {lazy, type ComponentType, type LazyExoticComponent} from "react";
import {
  Clapperboard, FolderTree, LayoutTemplate, PenLine, Play, Puzzle, Rocket, Settings2, UsersRound, Waypoints, Workflow,
  type LucideIcon,
} from "lucide-react";
import type {WorkspaceId} from "@/lib/nav";

// The workspaces in the order a game is made. Each one is its own module so
// it loads on first use.

export interface WorkspaceEntry {
  id: WorkspaceId;
  icon: LucideIcon;
  shortcut: string;
  component: LazyExoticComponent<ComponentType>;
  /** Shown below the divider at the bottom of the rail. */
  secondary?: boolean;
}

export const workspaces: WorkspaceEntry[] = [
  {id: "story", icon: PenLine, shortcut: "mod+1", component: lazy(() => import("./story/StoryWorkspace"))},
  {id: "flow", icon: Workflow, shortcut: "mod+2", component: lazy(() => import("./flow/FlowWorkspace"))},
  {id: "cast", icon: UsersRound, shortcut: "mod+3", component: lazy(() => import("./cast/CastWorkspace"))},
  {id: "assets", icon: FolderTree, shortcut: "mod+4", component: lazy(() => import("./assets/AssetsWorkspace"))},
  {id: "screens", icon: LayoutTemplate, shortcut: "mod+5", component: lazy(() => import("./screens/ScreensWorkspace"))},
  // How the screens connect: beside Screens, with Screens' digit plus Shift.
  {id: "gameflow", icon: Waypoints, shortcut: "mod+shift+5", component: lazy(() => import("./gameflow/GameFlowWorkspace"))},
  {id: "motion", icon: Clapperboard, shortcut: "mod+6", component: lazy(() => import("./motion/MotionWorkspace"))},
  {id: "play", icon: Play, shortcut: "mod+7", component: lazy(() => import("./play/PlayWorkspace"))},
  {id: "ship", icon: Rocket, shortcut: "mod+8", component: lazy(() => import("./ship/ShipWorkspace"))},
  {id: "extensions", icon: Puzzle, shortcut: "mod+9", component: lazy(() => import("./extensions/ExtensionsWorkspace")), secondary: true},
  {id: "project", icon: Settings2, shortcut: "mod+,", component: lazy(() => import("./project/ProjectWorkspace")), secondary: true},
];
