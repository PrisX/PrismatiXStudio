import {isTauri, pickFiles} from "@/lib/host/native";
import {stageFile} from "./engine";

// Picks one translated file to bring back. In the desktop app the system's
// dialog gives its path; in a browser session a file input reads it and the
// bridge stages it inside the project (.prismatix/studio-l10n/incoming/).

function pickInBrowser(accept: string): Promise<{name: string; text: string} | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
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

export async function pickTranslationFile(root: string, title: string): Promise<{name: string; path: string} | null> {
  if (isTauri()) {
    const [path] = await pickFiles({title, extensions: ["csv", "xlf", "xliff"], name: "CSV, XLIFF"});
    return path ? {name: path.split("/").pop() ?? path, path} : null;
  }
  const picked = await pickInBrowser(".csv,.xlf,.xliff");
  if (!picked) return null;
  const {path} = await stageFile(root, picked.name, picked.text);
  return {name: picked.name, path};
}
