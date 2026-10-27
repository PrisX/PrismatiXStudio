import {call} from "./bridge";

// The bridge serves file bytes (fileUrl, fs.readBytes) only from open and
// recent projects, the Studio and engine folders and paths granted here
// (bridge/access.ts). Files and folders the user hands over (a dialog, a
// drop, a path typed into a setting) are granted before they are shown.

const granted = new Set<string>();

export async function grantFileAccess(paths: readonly string[]): Promise<void> {
  const fresh = paths.filter((path) => path && !granted.has(path));
  if (fresh.length === 0) return;
  await call("access.grant", {paths: fresh});
  for (const path of fresh) granted.add(path);
}
