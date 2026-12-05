import {fs} from "@/lib/host/bridge";
import {isTauri, pickFiles} from "@/lib/host/native";
import {useProject} from "@/lib/project/store";
import type {DiagnosticRecord} from "@/lib/project/diagnostic-wording";
import {licencePlacement, licenceTarget, withLicenceAsset} from "./licence-files";

// The "加入授權檔…" fix (lib/ship/licence-files.ts says where the copy goes).
// In the desktop app the system's file dialog picks the file and the bridge
// copies it; in a browser session a file input reads it and the bridge writes
// it. Nothing is overwritten: a name already taken gets -2, -3….

type Picked = {name: string; path: string} | {name: string; text: string};

function pickInBrowser(): Promise<Picked | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.style.display = "none";
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return resolve(null);
      void file.text().then((text) => resolve({name: file.name, text}), () => resolve(null));
    }, {once: true});
    input.addEventListener("cancel", () => {
      input.remove();
      resolve(null);
    }, {once: true});
    document.body.append(input);
    input.click();
  });
}

async function pick(title: string): Promise<Picked | null> {
  if (!isTauri()) return pickInBrowser();
  const [path] = await pickFiles({title});
  return path ? {name: path.split("/").pop() ?? path, path} : null;
}

/** A free path next to `wanted` (relative to `root`): itself, or with -2, -3… before the extension. */
async function freePath(root: string, wanted: string): Promise<string> {
  const dot = wanted.lastIndexOf(".");
  const slash = wanted.lastIndexOf("/");
  const [stem, extension] = dot > slash + 1 ? [wanted.slice(0, dot), wanted.slice(dot)] : [wanted, ""];
  for (let count = 1; count < 100; count += 1) {
    const candidate = count === 1 ? wanted : `${stem}-${count}${extension}`;
    if (!(await fs.stat(`${root}/${candidate}`)).exists) return candidate;
  }
  throw new Error(`No free name for ${wanted}`);
}

/**
 * Lets the author pick the licence the warning asks for and puts it where the
 * engine expects it. Returns the project-relative path written, or null when
 * nothing was picked (or the warning names nothing to fix).
 */
export async function addLicenceFile(record: DiagnosticRecord, title: string, assetLabel: (stem: string) => string): Promise<string | null> {
  const target = licenceTarget(record);
  const {root} = useProject.getState();
  if (!target || !root) return null;
  const picked = await pick(title);
  if (!picked) return null;
  const relative = await freePath(root, licencePlacement(target, picked.name));
  if ("path" in picked) await fs.copy(picked.path, `${root}/${relative}`);
  else await fs.write(`${root}/${relative}`, picked.text);
  if (target.kind === "font") {
    const stem = (target.font.split("/").pop() ?? target.font).replace(/\.[^.]+$/u, "");
    await useProject.getState().updateManifest((manifest) => withLicenceAsset(manifest, relative, assetLabel(stem), crypto.randomUUID()));
  } else {
    await useProject.getState().refreshFiles();
  }
  return relative;
}
