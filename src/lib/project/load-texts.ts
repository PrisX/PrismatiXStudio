import {fs} from "@/lib/host/bridge";
import {useProject} from "./store";

// Reads many text files into the project store with one bridge call per
// batch. Opening a project reads every scene (the macro catalog, Flow and
// Cast want them all), and `loadText` per scene made two calls each (read
// and stat): 600 requests through the browser's six connections for 300
// scenes. Documents read here have no modification time yet (as Flow's
// reads always had); a save fills it in.
//
// A few batches are in flight at once, and every path asked for is claimed
// up front: views that ask for the same scenes while a read is under way
// (the macro catalog, Flow and Cast all do on open) wait for it instead of
// reading those files again.

const batchSize = 48;
/** Batches read at the same time (the page has six connections, one is the event stream). */
const parallelBatches = 3;
/**
 * Paths being read, so views asking for the same scenes share one read:
 * true when the file was read, false when it does not exist, null when its
 * read was given up (cancelled) before it ran.
 */
const reading = new Map<string, Promise<boolean | null>>();

/**
 * Reads the files of `paths` the store does not hold yet; resolves with the
 * ones that do not exist. A document opened (or edited) meanwhile keeps its state.
 */
export async function loadTexts(paths: readonly string[], cancelled: () => boolean = () => false): Promise<Set<string>> {
  const root = useProject.getState().root;
  const absent = new Set<string>();
  const retry: string[] = [];
  const waits: Promise<void>[] = [];
  const wanted: string[] = [];
  for (const path of new Set(paths)) {
    if (!path || useProject.getState().documents[path]) continue;
    const pending = reading.get(path);
    if (pending) {
      waits.push(pending.then((found) => {
        if (found === false) absent.add(path);
        else if (found === null) retry.push(path);
      }));
    } else wanted.push(path);
  }

  // Claim every batch now; each one settles once its texts are in the store.
  const batches: {paths: string[]; settle: (texts: Record<string, string | null> | null) => void}[] = [];
  for (let start = 0; start < wanted.length; start += batchSize) {
    const batch = wanted.slice(start, start + batchSize);
    let settle!: (texts: Record<string, string | null> | null) => void;
    const stored = new Promise<Record<string, string | null> | null>((resolve) => (settle = resolve));
    for (const path of batch) {
      const claim = stored.then((texts) => (texts ? texts[path] != null : null));
      reading.set(path, claim);
      void stored.then(() => {
        if (reading.get(path) === claim) reading.delete(path);
      });
    }
    batches.push({paths: batch, settle});
  }

  let next = 0;
  let closed = false;
  const readBatch = async ({paths: batch, settle}: (typeof batches)[number]) => {
    const texts = await fs.readMany(batch).catch(() => Object.fromEntries(batch.map((path) => [path, null])) as Record<string, string | null>);
    if (useProject.getState().root !== root) {
      closed = true;
      settle(texts);
      return;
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
  };
  const worker = async () => {
    while (next < batches.length && !closed && !cancelled()) await readBatch(batches[next++]!);
  };
  await Promise.all(Array.from({length: Math.min(parallelBatches, batches.length)}, worker));
  // Batches not read (cancelled, or the project closed) release their claim.
  for (const batch of batches.slice(next)) batch.settle(null);

  await Promise.all(waits);
  // Another view gave up reading some of these: read them here, for the same project.
  if (retry.length > 0 && !cancelled() && useProject.getState().root === root) {
    for (const path of await loadTexts(retry, cancelled)) absent.add(path);
  }
  return absent;
}
