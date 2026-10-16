import {useEffect} from "react";
import {create} from "zustand";
import {useProject} from "@/lib/project/store";
import {motionBridge, type SdkDiagnostic} from "@/lib/motion/client";
import {validateMotion, type MotionIssue} from "@/lib/motion/validate";
import {useClip} from "./store";

// Validation of the open clip: local checks on every edit (instant, tied to
// layers and tracks) and the project's Authoring SDK shortly after edits
// stop (the authority `prismatix validate` uses).

interface ValidationState {
  local: MotionIssue[];
  sdk: {state: "idle" | "running" | "done" | "unavailable" | "failed"; valid: boolean | null; diagnostics: SdkDiagnostic[]; canonical: string | null};
}

export const useClipValidation = create<ValidationState>(() => ({
  local: [],
  sdk: {state: "idle", valid: null, diagnostics: [], canonical: null},
}));

export async function runSdkValidation() {
  const root = useProject.getState().root;
  const doc = useClip.getState().doc;
  if (!root || !doc) return;
  useClipValidation.setState((state) => ({sdk: {...state.sdk, state: "running"}}));
  try {
    const result = await motionBridge.validateMotion(root, doc);
    if (useClip.getState().doc !== doc) return;
    useClipValidation.setState({
      sdk: result.available
        ? {state: "done", valid: result.valid, diagnostics: result.diagnostics, canonical: result.canonical}
        : {state: "unavailable", valid: null, diagnostics: [], canonical: null},
    });
  } catch {
    useClipValidation.setState({sdk: {state: "failed", valid: null, diagnostics: [], canonical: null}});
  }
}

/** Keeps validation in step with the open clip. */
export function useValidationLoop() {
  const doc = useClip((state) => state.doc);
  useEffect(() => {
    if (!doc) {
      useClipValidation.setState({local: [], sdk: {state: "idle", valid: null, diagnostics: [], canonical: null}});
      return;
    }
    useClipValidation.setState({local: validateMotion(doc)});
    const timer = setTimeout(() => void runSdkValidation(), 900);
    return () => clearTimeout(timer);
  }, [doc]);
}
