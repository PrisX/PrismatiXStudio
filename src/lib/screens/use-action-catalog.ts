import {useMemo} from "react";
import {useExtensions} from "@/lib/extensions/discover";
import {contractKey} from "@/lib/extensions/host-actions";
import {useProject} from "@/lib/project/store";
import {buildActionCatalog, namespacesOf, type ActionCatalog} from "./action-catalog.ts";
import {useScreenContract} from "./client.ts";

/** The open project's extension and host Actions, with the Player's namespaces. */
export function useActionCatalog(): ActionCatalog & {playerNamespaces: Set<string>} {
  const extensions = useExtensions();
  const hostContract = useProject((state) => (state.manifest?.settings as Record<string, unknown> | undefined)?.[contractKey]);
  const playerActions = useScreenContract((state) => state.contract.playerActions);
  return useMemo(() => ({
    ...buildActionCatalog(extensions, hostContract),
    playerNamespaces: namespacesOf(playerActions),
  }), [extensions, hostContract, playerActions]);
}
