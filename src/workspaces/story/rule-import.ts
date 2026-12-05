import {toast} from "sonner";
import {t as translate} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {fs} from "@/lib/host/bridge";
import {isTauri, pickFiles} from "@/lib/host/native";
import {join, useProject} from "@/lib/project/store";

// "加入遮罩圖…": a picture becomes a rule image of the project. Whatever its
// colours, it is written as a grayscale PNG (a rule is read by its gray value,
// dark parts first) under the project's first `storyAssets.rule` folder,
// which is created and listed when the project has none. Returns the short
// name a Story writes, or null when nothing was added.

const ruleFolder = "Assets/Rules";

/** A picture's bytes as a grayscale PNG (luminance, Rec. 601), the size it was. */
export async function grayscalePng(bytes: ArrayBuffer, type = "image/png"): Promise<Blob> {
  const bitmap = await createImageBitmap(new Blob([bytes], {type}));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d", {willReadFrequently: true})!;
  context.drawImage(bitmap, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  for (let at = 0; at < data.length; at += 4) {
    const gray = Math.round(0.299 * data[at]! + 0.587 * data[at + 1]! + 0.114 * data[at + 2]!);
    data[at] = data[at + 1] = data[at + 2] = gray;
    data[at + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG"))), "image/png"));
}

/** Picks a picture (the native dialog on desktop, a file input in a browser): its name and bytes. */
async function pickPicture(): Promise<{name: string; bytes: ArrayBuffer; type: string} | null> {
  if (isTauri()) {
    const [path] = await pickFiles({title: translate(story, "tr.addRule"), extensions: ["png", "jpg", "jpeg", "webp"], name: "Images"});
    if (!path) return null;
    const name = path.split("/").pop() ?? "rule.png";
    return {name, bytes: await fs.readBytes(path), type: /\.jpe?g$/iu.test(name) ? "image/jpeg" : /\.webp$/iu.test(name) ? "image/webp" : "image/png"};
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp";
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? {name: file.name, bytes: await file.arrayBuffer(), type: file.type || "image/png"} : null);
    };
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

export async function importRuleImage(): Promise<string | null> {
  const {root, manifest} = useProject.getState();
  if (!root || !manifest) return null;
  const picked = await pickPicture();
  if (!picked) return null;
  try {
    const folder = manifest.storyAssets?.rule?.[0]?.replace(/\/+$/u, "") ?? ruleFolder;
    const base = picked.name.replace(/\.[^.]+$/u, "").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/gu, "") || "rule";
    const png = await grayscalePng(picked.bytes, picked.type);
    const written = await fs.writeBytes(join(root, `${folder}/${base}.png`), png, {unique: true});
    if (!manifest.storyAssets?.rule?.length) {
      await useProject.getState().updateManifest((next) => ({...next, storyAssets: {...(next.storyAssets ?? {}), rule: [folder]}}));
    } else {
      await useProject.getState().reload();
    }
    const name = written.path.split("/").pop()!.replace(/\.png$/iu, "");
    toast.success(translate(story, "tr.ruleAdded", {name}));
    return name;
  } catch (error) {
    toast.error(translate(story, "tr.ruleFailed"), {description: error instanceof Error ? error.message : String(error)});
    return null;
  }
}
