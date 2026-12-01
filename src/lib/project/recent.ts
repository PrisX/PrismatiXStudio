import {updateSettings} from "@/lib/settings";
import type {Settings} from "@/lib/settings-update";

// The recent projects on Home, kept in the settings file (`recentProjects`).
// Pinned projects stay at the top and are never pushed off the list; the
// others are newest first and kept up to `maxRecent`.

export interface RecentProject {
  root: string;
  name: string;
  opened: number;
  pinned?: boolean;
  /** 2: opened by a Studio that asks about trust (lib/project/trust.ts never migrates such an entry). */
  v?: number;
}

export const maxRecent = 12;

export function recentList(settings: Settings): RecentProject[] {
  const list = Array.isArray(settings.recentProjects) ? settings.recentProjects as Partial<RecentProject>[] : [];
  return list.filter((item): item is RecentProject => typeof item?.root === "string" && typeof item.name === "string" && typeof item.opened === "number");
}

/** Pinned first (in the order they were pinned), then newest first. */
export function orderRecent(list: readonly RecentProject[]): RecentProject[] {
  const pinned = list.filter((item) => item.pinned);
  const rest = list.filter((item) => !item.pinned).sort((a, b) => b.opened - a.opened);
  return [...pinned, ...rest.slice(0, maxRecent)];
}

/** The list after opening `root` now: it moves to the top of the unpinned ones (or keeps its pin). */
export function withOpened(list: readonly RecentProject[], root: string, name: string, now = Date.now()): RecentProject[] {
  const existing = list.find((item) => item.root === root);
  const entry: RecentProject = {root, name, opened: now, v: 2, ...(existing?.pinned ? {pinned: true} : {})};
  return orderRecent([entry, ...list.filter((item) => item.root !== root)]);
}

export function withoutRecent(list: readonly RecentProject[], root: string): RecentProject[] {
  return list.filter((item) => item.root !== root);
}

export function withPinned(list: readonly RecentProject[], root: string, pinned: boolean): RecentProject[] {
  const changed = list.map((item): RecentProject => {
    if (item.root !== root) return item;
    const {pinned: _was, ...rest} = item;
    return pinned ? {...rest, pinned: true} : rest;
  });
  // A newly pinned project goes to the end of the pinned ones.
  const target = changed.find((item) => item.root === root);
  return orderRecent(target && pinned ? [...changed.filter((item) => item.root !== root && item.pinned), target, ...changed.filter((item) => !item.pinned)] : changed);
}

/** Changes the stored list; resolves the new one. */
export async function changeRecent(change: (list: RecentProject[]) => RecentProject[]): Promise<RecentProject[]> {
  const next = await updateSettings((settings) => ({...settings, recentProjects: change(recentList(settings))}));
  return recentList(next);
}

/**
 * The project's name as the window title shows it: with its folder's name
 * when that differs from the project name ("雨停之後（雨停之後 2）": a restored
 * copy or a duplicate is told from the original). Case, spaces, "-" and "_"
 * do not count as a difference ("First Light" in first-light).
 */
export function titleWithFolder(name: string, root: string): string {
  const folder = root.replaceAll("\\", "/").replace(/\/+$/u, "").split("/").pop() ?? "";
  const plain = (value: string) => value.normalize("NFC").toLowerCase().replace(/[\s_-]+/gu, "");
  if (!folder || plain(folder) === plain(name)) return name;
  return /[　-鿿＀-￯]/u.test(name + folder) ? `${name}（${folder}）` : `${name} (${folder})`;
}

/** A long path cut in the middle ("D:/Games/…/stories/雨停之後"), keeping both ends; whole when it fits. */
export function middleTruncate(path: string, max: number): string {
  const chars = [...path];
  if (chars.length <= max) return path;
  const keep = Math.max(2, max - 1);
  const head = Math.ceil(keep * 0.4);
  const tail = keep - head;
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - tail).join("")}`;
}
