import {useEffect, useMemo, useState} from "react";
import {call, type CliRecord} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";

// The engine's own word on an extension manifest: the project's Authoring SDK
// checks it (validateDocument("extension"): the contract, then the
// semantics, PXSDKSEM1126-1141) through the bridge as the author edits, and
// the last `prismatix validate` adds what only a build sees (the entry
// script, PXCLIEXT…). The Extensions editor shows them the way problems are
// shown everywhere: what is wrong, what to do, details.

interface Checked {
  available: boolean;
  valid: boolean | null;
  diagnostics: CliRecord[];
}

export interface EngineManifestCheck {
  /** null while the first check runs. */
  available: boolean | null;
  checking: boolean;
  /** The SDK's findings and the last validate's for this manifest, errors first. */
  records: CliRecord[];
  errors: number;
}

/** `text` is the manifest's current text; nothing is checked while it is not JSON (the editor says so itself). */
export function useEngineManifestCheck(path: string, rel: string, text: string | null): EngineManifestCheck {
  const root = useProject((state) => state.root);
  const validated = useProject((state) => state.diagnostics);
  const [checked, setChecked] = useState<{text: string; result: Checked} | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (!root || text === null) return;
    let document: unknown;
    try {
      document = JSON.parse(text);
    } catch {
      return;
    }
    let alive = true;
    setChecking(true);
    const timer = window.setTimeout(() => {
      void call<Checked>("motion.validateDocument", {projectRoot: root, contract: "extension", document, path: rel})
        .then((result) => {
          if (alive) setChecked({text, result});
        }, () => {
          if (alive) setChecked({text, result: {available: false, valid: null, diagnostics: []}});
        })
        .finally(() => {
          if (alive) setChecking(false);
        });
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [root, rel, text]);

  return useMemo(() => {
    const fromBuild = validated.filter((item) => item.file === path && typeof item.code === "string") as unknown as CliRecord[];
    const fromSdk = (checked?.result.diagnostics ?? []).map((item) => ({...item, path: rel}));
    // One finding once: the SDK's (live) wins over the same one from the last validate.
    const seen = new Set(fromSdk.map((item) => `${item.code}|${item.message}`));
    const records = [...fromSdk, ...fromBuild.filter((item) => !seen.has(`${item.code}|${item.message}`))]
      .sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error"));
    return {
      available: checked ? checked.result.available : null,
      checking,
      records,
      errors: records.filter((item) => item.severity === "error").length,
    };
  }, [checked, checking, validated, path, rel]);
}
