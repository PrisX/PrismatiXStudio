// The desktop platforms Ship packs for are the author's choice per project
// (Studio settings `ship.platforms`, keyed by project folder): a project
// starts with this computer's platform only, never with a choice made for
// another project.

/** Studio setting holding each project's chosen desktop platforms. */
export const platformsSetting = "ship.platforms";

const projectKey = (root: string) => root.replaceAll("\\", "/").replace(/\/+$/u, "").toLowerCase();

/** The platforms chosen for `root` (null: none chosen yet, so the host only). */
export function chosenPlatforms(saved: unknown, root: string): string[] | null {
  const list = objectOf(saved)[projectKey(root)];
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : null;
}

/** The setting with `root`'s choice replaced. */
export function withChosenPlatforms(saved: unknown, root: string, platforms: readonly string[]): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(objectOf(saved)))
    if (Array.isArray(value)) next[key] = value.filter((item): item is string => typeof item === "string");
  next[projectKey(root)] = [...platforms];
  return next;
}

/** What is ticked: the project's choice, else this computer's platform; only platforms the engine lists. */
export function selectedPlatforms(chosen: readonly string[] | null, statuses: readonly {platform: string; host: boolean}[] | null | undefined): string[] {
  const host = statuses?.find((item) => item.host)?.platform ?? null;
  return (chosen ?? (host ? [host] : [])).filter((id) => statuses?.some((item) => item.platform === id) ?? false);
}

/** A record, or an empty one for anything else. */
const objectOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
