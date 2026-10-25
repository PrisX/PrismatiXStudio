import * as React from "react";
import {Boxes, ShieldCheck} from "lucide-react";
import {useT} from "@/lib/i18n";
import {studioExtensions as messages} from "@/lib/i18n/messages/studio-extensions";
import {dirname, join, useProject} from "@/lib/project/store";
import {useExtensions, type ExtensionEntry} from "@/lib/extensions/discover";
import {satisfiesRange, studioPermissions, type StudioContributions, type StudioPermission} from "@/lib/extensions/manifest";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {answer, dismiss, loadConsent, resetHost, studioVersion, syncSides, useStudioHost, type StudioSideInfo} from "./host";

// Runs the open project's Studio sides: keeps the host in step with the
// registered manifests (and the lock, which names installed packages) and
// asks the user before an extension's Studio side runs for the first time.

const lockName = "prismatix-extensions.lock";
const safeEntry = /^(?!asset:)(?![A-Za-z]:)(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\\).+\.js$/u;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** manifest path -> package id, from prismatix-extensions.lock. */
function packageIds(text: string | undefined): Map<string, string> {
  const result = new Map<string, string>();
  if (!text) return result;
  try {
    const lock = JSON.parse(text) as {extensions?: Record<string, {manifest?: unknown}>};
    for (const [id, entry] of Object.entries(lock.extensions ?? {})) if (typeof entry?.manifest === "string") result.set(entry.manifest, id);
  } catch {
    // A broken lock names no packages; `extension verify` reports it.
  }
  return result;
}

function sideInfo(entry: ExtensionEntry, installed: Map<string, string>, stamps: Map<string, number>): StudioSideInfo | null {
  const manifest = entry.manifest;
  if (!manifest || !entry.registered || !isObject(manifest.studio)) return null;
  const studio = manifest.studio as unknown as Record<string, unknown>;
  const range = typeof studio.requiredStudioVersion === "string" ? studio.requiredStudioVersion : "";
  const entryRel = typeof studio.entry === "string" && safeEntry.test(studio.entry) ? studio.entry : null;
  const entryPath = entryRel ? join(dirname(entry.path), entryRel) : null;
  const permissions = (Array.isArray(studio.permissions) ? studio.permissions : [])
    .filter((permission): permission is StudioPermission => (studioPermissions as readonly unknown[]).includes(permission));
  const packageId = installed.get(entry.rel);
  return {
    id: packageId ?? String(manifest.id),
    manifestId: String(manifest.id),
    version: String(manifest.version ?? ""),
    rel: entry.rel,
    manifestPath: entry.path,
    entryPath,
    entryStamp: entryPath ? stamps.get(entryPath) ?? 0 : 0,
    requiredStudioVersion: range,
    compatible: range !== "" && satisfiesRange(range, studioVersion) === true,
    permissions: [...new Set(permissions)],
    contributes: (isObject(studio.contributes) ? studio.contributes : {}) as StudioContributions,
    installed: packageId !== undefined,
    game: typeof manifest.entry === "string",
  };
}

export function StudioExtensionsHost() {
  const root = useProject((state) => state.root);
  const files = useProject((state) => state.files);
  const entries = useExtensions();
  const lockPath = root ? join(root, lockName) : null;
  const lockExists = React.useMemo(() => files.some((file) => file.path === lockPath), [files, lockPath]);
  const lockText = useProject((state) => (lockPath ? state.documents[lockPath]?.text : undefined));
  React.useEffect(() => {
    if (lockPath && lockExists) void useProject.getState().loadText(lockPath).catch(() => undefined);
  }, [lockPath, lockExists]);
  const consent = useStudioHost((state) => state.consent);

  const infos = React.useMemo(() => {
    const installed = packageIds(lockExists ? lockText : undefined);
    const sides = entries.filter((entry) => entry.manifest && entry.registered && isObject(entry.manifest.studio));
    // Only the Studio entries' times matter; a project lists tens of thousands of files.
    const wanted = new Set(sides.flatMap((entry) => {
      const rel = entry.manifest!.studio!.entry;
      return typeof rel === "string" ? [join(dirname(entry.path), rel)] : [];
    }));
    const stamps = new Map(wanted.size === 0 ? [] : files.filter((file) => wanted.has(file.path)).map((file) => [file.path, file.mtime]));
    return entries.map((entry) => sideInfo(entry, installed, stamps)).filter((info): info is StudioSideInfo => info !== null);
  }, [entries, files, lockText, lockExists]);

  React.useEffect(() => {
    void loadConsent();
    return () => resetHost();
  }, []);
  React.useEffect(() => {
    if (root) syncSides(root, infos);
  }, [root, infos, consent]);

  return <ConsentDialog />;
}

/** Asks once per (extension, permission set); the answer goes to this user's Studio settings. */
function ConsentDialog() {
  const t = useT(messages);
  const asking = useStudioHost((state) => state.asking);
  const side = useStudioHost((state) => (state.asking[0] ? state.sides[state.asking[0]] : undefined));
  const [busy, setBusy] = React.useState(false);
  const respond = (allow: boolean) => {
    if (!side) return;
    setBusy(true);
    void answer(side.id, allow).finally(() => setBusy(false));
  };
  const contributes = side?.contributes ?? {};
  const contributions = [
    {key: "contrib.assetTypes" as const, names: (contributes.assetTypes ?? []).map((item) => item?.displayName || item?.id)},
    {key: "contrib.inspectors" as const, names: (contributes.inspectors ?? []).map((item) => item?.displayName || item?.assetType)},
    {key: "contrib.parameterOptions" as const, names: (contributes.parameterOptions ?? []).map((item) => item?.displayName || item?.id)},
    {key: "contrib.importers" as const, names: (contributes.importers ?? []).map((item) => item?.displayName || item?.id)},
  ].filter((item) => item.names.length > 0);
  return (
    // Closing without an answer leaves it unloaded; it is asked again next session.
    <Dialog open={side !== undefined} onOpenChange={(open) => !open && !busy && side && dismiss(side.id)}>
      <DialogContent className="glass-strong max-w-md border-white/10" data-testid="studio-extension-consent">
        {side && (
          <>
            <DialogHeader>
              <DialogTitle className="text-base">{t("consent.title")}</DialogTitle>
              <DialogDescription className="text-xs">
                {t("consent.description", {id: side.id, version: side.version})}
              </DialogDescription>
            </DialogHeader>
            <p className="truncate font-mono text-2xs text-faint-foreground" title={side.rel}>
              {side.installed ? t("consent.installed", {path: side.rel}) : t("consent.local", {path: side.rel})}
            </p>
            <div className="well space-y-2.5 rounded-lg px-3 py-2.5">
              <div>
                <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <ShieldCheck className="size-3.5 text-faint-foreground" strokeWidth={1.75} /> {t("consent.permissions")}
                </p>
                {side.permissions.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("consent.noPermissions")}</p>
                ) : (
                  <ul className="space-y-1">
                    {side.permissions.map((permission) => (
                      <li key={permission} className="flex items-baseline gap-2 text-xs">
                        <code className="w-[96px] shrink-0 font-mono text-2xs text-cat-system">{permission}</code>
                        <span className="text-muted-foreground">{t(`perm.${permission}`)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {contributions.length > 0 && (
                <div>
                  <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <Boxes className="size-3.5 text-faint-foreground" strokeWidth={1.75} /> {t("consent.adds")}
                  </p>
                  <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs">
                    {contributions.map((item) => (
                      <React.Fragment key={item.key}>
                        <dt className="text-2xs leading-5 text-faint-foreground">{t(item.key)}</dt>
                        <dd className="truncate text-muted-foreground">{item.names.join(", ")}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                </div>
              )}
            </div>
            <p className="text-2xs leading-relaxed text-faint-foreground">{t("consent.sandbox")}</p>
            {asking.length > 1 && <p className="text-2xs text-muted-foreground">{t("consent.more", {count: asking.length - 1})}</p>}
            <DialogFooter>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => respond(false)}>{t("consent.decline")}</Button>
              <Button size="sm" disabled={busy} onClick={() => respond(true)} autoFocus>{t("consent.allow")}</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
