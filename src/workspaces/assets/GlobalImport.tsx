import {useEffect} from "react";
import {onFileDrop} from "@/lib/host/native";
import {useNav, type WorkspaceId} from "@/lib/nav";
import {useAssetDialogs} from "./actions";
import {AssetsProvider, useBuildModel} from "./data";
import {ImportDialog} from "./ImportDialog";

// The import dialog outside the Assets workspace: files dropped from the OS
// onto any workspace that has no drop handling of its own open it, and other
// workspaces (Screens) open it with a callback that uses what was imported.

/** Workspaces that handle OS file drops themselves. */
const ownDrops = new Set<WorkspaceId>(["assets", "cast", "screens"]);

export default function GlobalImport() {
  const workspace = useNav((state) => state.workspace);
  const request = useAssetDialogs((state) => state.importRequest);

  useEffect(() => {
    let dispose: (() => void) | undefined;
    let alive = true;
    void onFileDrop((paths) => {
      if (paths.length === 0 || ownDrops.has(useNav.getState().workspace)) return;
      useAssetDialogs.getState().set({importRequest: {files: [], paths}});
    }).then((unlisten) => {
      if (alive) dispose = unlisten;
      else unlisten();
    });
    return () => {
      alive = false;
      dispose?.();
    };
  }, []);

  // The Assets workspace shows its own dialog (with its folder targets).
  if (!request || workspace === "assets") return null;
  return <GlobalImportDialog request={request} />;
}

/** Builds the asset model (every project file) only while a dialog is open. */
function GlobalImportDialog({request}: {request: NonNullable<ReturnType<typeof useAssetDialogs.getState>["importRequest"]>}) {
  const model = useBuildModel();
  if (!model) return null;
  return (
    <AssetsProvider value={model}>
      <ImportDialog key={JSON.stringify(request.paths ?? request.files.length)} request={request} />
    </AssetsProvider>
  );
}
