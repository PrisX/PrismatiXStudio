import {useNav} from "@/lib/nav";
import {useMotionUi} from "../state";

/**
 * Shows a performance in Motion → Performances: the project's one by that
 * name when the project has one (it replaces a built-in one of the same
 * name), else the built-in one. For the Story Inspector's "Edit performance".
 */
export function openPerformance(name: string) {
  useMotionUi.getState().openPerformance(`name:${name}`);
  useNav.getState().go("motion");
}
