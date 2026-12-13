// Screens the project's installed extensions bring (manifest `ui.routes`, engine 502af7c0).

/** A screen an extension brings (manifest `ui.routes`): its route, file (project-relative) and extension. */
export interface PackScreen {
  route: string;
  source: string;
  id: string;
  manifest: string;
}

/** The screens the project's registered extensions bring, from their manifests (engine 502af7c0). */
export function packScreens(extensions: readonly {rel: string; registered: boolean; manifest: {id?: unknown; ui?: {routes?: unknown}} | null}[]): PackScreen[] {
  const screens: PackScreen[] = [];
  for (const entry of extensions) {
    const routes = entry.registered ? entry.manifest?.ui?.routes : undefined;
    if (!routes || typeof routes !== "object") continue;
    const folder = entry.rel.includes("/") ? entry.rel.slice(0, entry.rel.lastIndexOf("/") + 1) : "";
    for (const [route, screen] of Object.entries(routes as Record<string, unknown>)) {
      if (typeof screen === "string") screens.push({route, source: `${folder}${screen}`, id: String(entry.manifest?.id ?? entry.rel), manifest: entry.rel});
    }
  }
  return screens;
}
