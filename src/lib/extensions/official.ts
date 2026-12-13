import * as React from "react";
import {call} from "@/lib/host/bridge";
import type {OfficialPacks} from "./official-words";

// The official extension packs of the engine the Studio runs
// (bridge/methods-official.ts): listed in Extensions, each installed from
// its packed .pxext through the same prompt as any shared extension. Every
// word shown comes from the pack's own files, so a new pack needs no Studio
// code to be listed and installed.

export type {LocalizedText, OfficialPack, OfficialPacks} from "./official-words";
export {packSummary, packTitle} from "./official-words";

export const officialPacks = {
  list: () => call<OfficialPacks>("official.list"),
  /** The pack's .pxext (packed now in a development run when it has not been yet). */
  file: (name: string) => call<{file: string}>("official.file", {name}),
};

/** The official packs, read once per open of the view (and again on `refresh`). */
export function useOfficialPacks(): {value: OfficialPacks | null; error: string | null; refresh(): void} {
  const [value, setValue] = React.useState<OfficialPacks | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);
  React.useEffect(() => {
    let cancelled = false;
    void officialPacks.list().then((result) => {
      if (!cancelled) {
        setValue(result);
        setError(null);
      }
    }).catch((failure: Error) => {
      if (!cancelled) setError(failure.message);
    });
    return () => {
      cancelled = true;
    };
  }, [nonce]);
  return {value, error, refresh: React.useCallback(() => setNonce((current) => current + 1), [])};
}
