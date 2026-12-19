import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {revealDiagnostic} from "@/components/shell/ValidationPill";

/** Shows a scene's Story at a line. */
export function openInStory(sceneId: string, line: number) {
  const scene = useProject.getState().scenes.find((item) => item.id === sceneId);
  if (scene) useNav.getState().show({workspace: "story", path: scene.path, line});
}

/** Shows a project-relative (or absolute) file at a line in the workspace that edits it; a screen also at the element the message names. */
export function openLocation(file: string | undefined, line: number | undefined, finding?: {message?: string; details?: string}) {
  if (!file) return;
  revealDiagnostic({file: useProject.getState().abs(file), line, ...(finding?.message ? {message: finding.message} : {}), ...(finding?.details ? {details: finding.details} : {})});
}
