import {toast} from "sonner";
import {translate, useLocale, type MessageTable} from "@/lib/i18n";
import {extensionPackages as messages} from "@/lib/i18n/messages/extension-packages";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {isTauri} from "./native";

// prismatix:// links, which the registry's website uses ("Open in Studio").
// The desktop shell registers the scheme and hands every link to the one
// running Studio; this turns a link into a place in the Studio.
//
//   prismatix://extension/<owner>/<name>   that extension in Extensions > Explore

const extensionId = /^[a-z0-9](?:[a-z0-9-]{0,38})\/[a-z0-9][a-z0-9._-]{0,99}$/u;

export type StudioLink = {kind: "extension"; id: string};

export function parseStudioLink(url: string): StudioLink | null {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== "prismatix:") return null;
  const path = decodeURIComponent(parsed.pathname).replace(/^\/+|\/+$/gu, "");
  if (parsed.hostname === "extension" && extensionId.test(path)) return {kind: "extension", id: path};
  return null;
}

type Key = typeof messages extends MessageTable<infer K> ? K : never;
const t = (key: Key, values?: Record<string, string>) => translate(messages, useLocale.getState().locale, key, values);

/** An extension link waiting for a project to open. */
let pending: string | null = null;

function show(id: string) {
  useNav.getState().show({workspace: "extensions", item: `package:${id}`});
}

/** Goes where a prismatix:// link points; without an open project, waits for one. */
export function openStudioLink(url: string): void {
  const link = parseStudioLink(url);
  if (!link) {
    toast.error(t("link.unknown", {url}));
    return;
  }
  if (!useProject.getState().root) {
    pending = link.id;
    toast(t("link.noProject", {id: link.id}));
    return;
  }
  show(link.id);
}

useProject.subscribe((state, previous) => {
  if (!pending || !state.root || state.root === previous.root) return;
  const id = pending;
  pending = null;
  // Let the project's workspaces mount before revealing inside one.
  setTimeout(() => show(id), 400);
});

/** Listens for links in the desktop app: the one Studio was started with, then every later one. */
export async function listenForStudioLinks(): Promise<() => void> {
  if (!isTauri()) return () => {};
  const {getCurrent, onOpenUrl} = await import("@tauri-apps/plugin-deep-link");
  const stop = await onOpenUrl((urls) => urls.forEach(openStudioLink));
  for (const url of (await getCurrent()) ?? []) openStudioLink(url);
  return stop;
}
