import {app, fs} from "@/lib/host/bridge";
import {appVersion} from "@/lib/host/native";
import {join} from "@/lib/project/store";

// The versions About shows and a problem report carries.

export interface StudioVersions {
  studio: string;
  /** The engine that comes with the Studio (or the engine checkout a development build uses). */
  engine: string | null;
  /** The commit the Studio was built from (vite.config.ts). */
  build: string;
  node: string | null;
  platform: string | null;
  arch: string | null;
  home: string | null;
  engineRoot: string | null;
}

async function versionAt(path: string | null): Promise<string | null> {
  if (!path) return null;
  try {
    return (JSON.parse(await fs.read(path)) as {version?: string}).version ?? null;
  } catch {
    return null;
  }
}

export async function studioVersions(): Promise<StudioVersions> {
  const info = await app.info().catch(() => null);
  const engineRoot = info?.engineRoot ?? null;
  // An engine checkout keeps its packages in packages/, the engine inside the Studio in tools/node_modules/.
  const engine = engineRoot
    ? (await versionAt(join(engineRoot, "packages", "authoring-sdk", "package.json")))
      ?? (await versionAt(join(engineRoot, "tools", "node_modules", "@prisx", "prismatix-authoring-sdk", "package.json")))
    : null;
  return {
    studio: (await appVersion()) ?? __STUDIO_VERSION__,
    engine,
    build: __STUDIO_BUILD__,
    node: info?.node ?? null,
    platform: info?.platform ?? null,
    arch: info?.arch ?? null,
    home: info?.home ?? null,
    engineRoot,
  };
}

/** One line per version, for copying. */
export function versionsText(versions: StudioVersions): string {
  return [
    `PrismatiX Studio ${versions.studio} (build ${versions.build})`,
    `Engine ${versions.engine ?? "none"}`,
    `Node.js ${versions.node ?? "?"}`,
    `${versions.platform ?? "?"} ${versions.arch ?? ""}`.trim(),
  ].join("\n");
}
