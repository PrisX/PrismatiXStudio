import {toast} from "sonner";
import {cli} from "@/lib/host/bridge";
import {t} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {emptyLocale, fontChainOf, localePath} from "@/lib/project-settings/locales";
import {codeRuns} from "./trust";
import {useProject} from "./store";

// Each language of the game draws in its own font (Noto Sans TC, SC, JP or
// KR): `prismatix add fonts` puts the language's stock font in Content/Fonts
// and first in its fontChain. The Studio runs it after the author adds a
// game language, and from the "Add font" fix of a missing-glyph warning
// (PXCLI1060), with one line of progress and one of result.

export interface FontsAdded {
  ok: boolean;
  /** Font files copied into the project (project-relative). */
  files: string[];
  /** Languages whose fontChain now starts with their own font. */
  locales: string[];
}

/** The `{added: "fonts", ...}` record of `prismatix add fonts --json`. */
export function fontsResult(records: readonly Record<string, unknown>[]): Omit<FontsAdded, "ok"> | null {
  const record = records.find((item) => item.added === "fonts");
  if (!record) return null;
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  return {files: list(record.files), locales: list(record.locales)};
}

let running: Promise<FontsAdded> | null = null;

/**
 * Gives every language of the project its own font. Languages without a
 * text file get one first (a font goes into the file's fontChain). Quiet
 * (no toast) when nothing changed and `quietWhenNone` is set.
 */
export function addLanguageFonts(options: {quietWhenNone?: boolean} = {}): Promise<FontsAdded> {
  running ??= run(options).finally(() => (running = null));
  return running;
}

async function run(options: {quietWhenNone?: boolean}): Promise<FontsAdded> {
  const failed: FontsAdded = {ok: false, files: [], locales: []};
  const store = useProject.getState();
  const root = store.root;
  // The CLI loads the project: only for a project whose code may run (the check asks for trust itself).
  if (!root || !codeRuns()) return failed;
  const id = toast.loading(t(messages, "fonts.adding"));
  try {
    await store.saveAll();
    const manifest = useProject.getState().manifest;
    const locales = [...new Set([manifest?.defaultLocale, ...(manifest?.supportedLocales ?? [])].filter((value): value is string => !!value))];
    const files = new Set(useProject.getState().files.map((file) => file.path));
    const sourcePath = manifest?.defaultLocale ? localePath(root, manifest.defaultLocale) : null;
    const sourceFonts = sourcePath && files.has(sourcePath) ? fontChainOf(await useProject.getState().loadText(sourcePath).catch(() => null)) : [];
    for (const locale of locales) {
      const path = localePath(root, locale);
      if (!files.has(path)) await useProject.getState().writeJson(path, emptyLocale(locale, locale === manifest?.defaultLocale ? [] : sourceFonts));
    }
    const run = await cli.exec(["add", "fonts", "--json"], {projectRoot: root, cwd: root, timeoutMs: 120_000});
    const result = run.code === 0 ? fontsResult(run.records as Record<string, unknown>[]) : null;
    if (!result) {
      toast.error(t(messages, "fonts.failed"), {id});
      return failed;
    }
    await useProject.getState().reload();
    const changed = result.files.length + result.locales.length > 0;
    if (!changed && options.quietWhenNone) toast.dismiss(id);
    else if (!changed) toast.success(t(messages, "fonts.none"), {id});
    else toast.success(t(messages, "fonts.added", {count: Math.max(result.locales.length, result.files.length)}), {id});
    return {ok: true, ...result};
  } catch {
    toast.error(t(messages, "fonts.failed"), {id});
    return failed;
  }
}
