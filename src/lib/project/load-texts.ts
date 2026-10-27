import {fs} from "@/lib/host/bridge";
import {useProject} from "./store";

// Reads many text files into the project store with one bridge call per
// batch. Opening a project reads every scene (the macro catalog, Flow and
// Cast want them all), and `loadText` per scene made two calls each (read
// and stat): 600 requests through the browser's six connections for 300
// scenes. Documents read here have no modification time yet (as Flow's
// reads always had); a save fills it in.

const batchSize = 48;
/** Paths being read, so views asking for the same scenes share one read. */
const reading = new Map<string, Promise<boolean>>();

/**
 * Reads the files of `paths` the store does not hold yet; resolves with the
 * ones that do not exist. A document opened (or edited) meanwhile keeps its state.
 */
export async function loadTexts(paths: readonly string[], cancelled: () => boolean = () => false): Promise<Set<string>> {
  const root = useProject.getState().root;
  const absent = new Set<string>();
  const waits: Promise<void>[] = [];
  const wanted: string[] = [];
  for (const path of new Set(paths)) {
    if (!path || useProject.getState().documents[path]) continue;
    const pending = reading.get(path);
    if (pending) waits.push(pending.then((found) => void (found || absent.add(path))));
    else wanted.push(path);
  }
  for (let start = 0; start < wanted.length && !cancelled(); start += batchSize) {
    const batch = wanted.slice(start, start + batchSize);
    // Others waiting on these paths go on once the texts are in the store.
    let settle!: (texts: Record<string, string | null>) => void;
    const stored = new Promise<Record<string, string | null>>((resolve) => (settle = resolve));
    for (const path of batch) reading.set(path, stored.then((texts) => texts[path] != null));
    void stored.then(() => batch.forEach((path) => reading.delete(path)));
    const texts = await fs.readMany(batch).catch(() => Object.fromEntries(batch.map((path) => [path, null])) as Record<string, string | null>);
    if (useProject.getState().root !== root) {
      settle(texts);
      break;
    }
    useProject.setState((state) => {
      const documents = {...state.documents};
      for (const path of batch) {
        const text = texts[path];
        if (text == null) {
          absent.add(path);
          continue;
        }
        if (!documents[path]) documents[path] = {text, saved: text, mtime: 0, saving: false, conflict: false};
      }
      return {documents};
    });
    settle(texts);
  }
  await Promise.all(waits);
  return absent;
}
