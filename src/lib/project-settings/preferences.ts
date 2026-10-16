import {app} from "@/lib/host/bridge";
import {useExternalTools} from "@/components/studio/open-external";

// Studio preferences for this machine, stored by the bridge in
// ~/.prismatix-studio/settings.json next to the recent-project list.

export interface StudioPreferences {
  preferredEditor?: string;
  imageApp?: string;
  audioApp?: string;
  engineRoot?: string;
}

export const preferenceKeys = ["preferredEditor", "imageApp", "audioApp", "engineRoot"] as const;

export async function readPreferences(): Promise<StudioPreferences & Record<string, unknown>> {
  return (await app.readSettings().catch(() => ({}))) as StudioPreferences & Record<string, unknown>;
}

/** Writes some preferences, keeping every other stored setting. Empty values are removed. */
export async function writePreferences(changes: Partial<Record<typeof preferenceKeys[number], string | null>>): Promise<StudioPreferences> {
  const current = await readPreferences();
  const next: Record<string, unknown> = {...current};
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value.trim() === "") delete next[key];
    else next[key] = value.trim();
  }
  await app.writeSettings(next);
  const tools = useExternalTools.getState();
  useExternalTools.setState({
    preferredEditor: (next.preferredEditor as string | undefined) ?? tools.editors[0]?.id ?? null,
    imageApp: (next.imageApp as string | undefined) ?? null,
    audioApp: (next.audioApp as string | undefined) ?? null,
  });
  return next as StudioPreferences;
}

export const editorNames: Record<string, string> = {
  vscode: "VS Code", cursor: "Cursor", windsurf: "Windsurf", zed: "Zed", sublime: "Sublime Text", webstorm: "WebStorm",
};
