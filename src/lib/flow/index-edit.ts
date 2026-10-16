import type {StoryIndexDocument} from "@/lib/project/types";

// Edits to Story/story.pxindex. Each function returns a new document and keeps
// every field it does not touch (including ones the Studio does not know).

type Index = StoryIndexDocument & Record<string, unknown>;
type Chapter = Index["chapters"][number] & Record<string, unknown>;

function clone(index: StoryIndexDocument): Index {
  return structuredClone(index) as Index;
}

export const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

export function isValidId(value: string): boolean {
  return identifierPattern.test(value);
}

/** A readable id from a title: "Chapter 2" -> "chapter-2"; falls back to `fallback`. */
export function slugify(value: string, fallback: string): string {
  const slug = value.normalize("NFKD").replace(/[̀-ͯ]/gu, "").toLowerCase()
    .replace(/[^a-z0-9._-]+/gu, "-").replace(/^[-._]+|[-._]+$/gu, "").slice(0, 48);
  return slug && isValidId(slug) ? slug : fallback;
}

export function uniqueId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let counter = 2; ; counter += 1) if (!used.has(`${base}-${counter}`)) return `${base}-${counter}`;
}

export function addChapter(index: StoryIndexDocument, chapter: {id: string; title: string}, after?: string): Index {
  const next = clone(index);
  if (next.chapters.some((item) => item.id === chapter.id)) throw new Error(`chapter-exists:${chapter.id}`);
  const position = after === undefined ? next.chapters.length : next.chapters.findIndex((item) => item.id === after) + 1;
  next.chapters.splice(position <= 0 ? next.chapters.length : position, 0, {id: chapter.id, title: chapter.title, scenes: []});
  return next;
}

export function renameChapter(index: StoryIndexDocument, id: string, title: string): Index {
  const next = clone(index);
  const chapter = next.chapters.find((item) => item.id === id) as Chapter | undefined;
  if (!chapter) throw new Error(`chapter-missing:${id}`);
  chapter.title = title;
  return next;
}

export function removeChapter(index: StoryIndexDocument, id: string): Index {
  const next = clone(index);
  const chapter = next.chapters.find((item) => item.id === id);
  if (!chapter) throw new Error(`chapter-missing:${id}`);
  if (chapter.scenes.length > 0) throw new Error("chapter-not-empty");
  next.chapters = next.chapters.filter((item) => item.id !== id);
  return next;
}

export function moveChapter(index: StoryIndexDocument, id: string, toPosition: number): Index {
  const next = clone(index);
  const from = next.chapters.findIndex((item) => item.id === id);
  if (from < 0) throw new Error(`chapter-missing:${id}`);
  const [chapter] = next.chapters.splice(from, 1);
  next.chapters.splice(Math.max(0, Math.min(toPosition, next.chapters.length)), 0, chapter!);
  return next;
}

/**
 * Moves a scene into `chapterId` at `position` (its index among that chapter's
 * scenes after removal). `chapterId` null takes it out of every chapter.
 */
export function moveScene(index: StoryIndexDocument, sceneId: string, chapterId: string | null, position?: number): Index {
  const next = clone(index);
  if (!next.scenes.some((scene) => scene.id === sceneId)) throw new Error(`scene-missing:${sceneId}`);
  for (const chapter of next.chapters) {
    if (chapter.scenes.includes(sceneId)) (chapter as Chapter).scenes = chapter.scenes.filter((id) => id !== sceneId);
  }
  if (chapterId !== null) {
    const chapter = next.chapters.find((item) => item.id === chapterId) as Chapter | undefined;
    if (!chapter) throw new Error(`chapter-missing:${chapterId}`);
    const scenes = [...chapter.scenes];
    scenes.splice(position === undefined ? scenes.length : Math.max(0, Math.min(position, scenes.length)), 0, sceneId);
    chapter.scenes = scenes;
  }
  return next;
}

/** Applies a complete outline (chapter order and each chapter's scenes). */
export function applyOutline(index: StoryIndexDocument, outline: {id: string; scenes: string[]}[]): Index {
  const next = clone(index);
  const byId = new Map(next.chapters.map((chapter) => [chapter.id, chapter as Chapter]));
  next.chapters = outline.map((entry) => {
    const chapter = byId.get(entry.id);
    if (!chapter) throw new Error(`chapter-missing:${entry.id}`);
    return {...chapter, scenes: [...entry.scenes]};
  });
  return next;
}

export function setEntryScene(index: StoryIndexDocument, sceneId: string): Index {
  const next = clone(index);
  next.entryScene = sceneId;
  return next;
}

export function setSceneTitle(index: StoryIndexDocument, sceneId: string, title: string): Index {
  const next = clone(index);
  const scene = next.scenes.find((item) => item.id === sceneId) as (Index["scenes"][number] & {title?: string}) | undefined;
  if (!scene) throw new Error(`scene-missing:${sceneId}`);
  if (title.trim()) scene.title = title.trim();
  else delete scene.title;
  return next;
}

/** Adds a scene entry (used when the CLI cannot, e.g. project.pxproject projects). */
export function addSceneEntry(index: StoryIndexDocument, scene: {id: string; title?: string; sources: Record<string, string>}, chapterId: string | null, after?: string): Index {
  const next = clone(index);
  if (next.scenes.some((item) => item.id === scene.id)) throw new Error(`scene-exists:${scene.id}`);
  next.scenes.push({id: scene.id, ...(scene.title ? {title: scene.title} : {}), sources: scene.sources});
  if (chapterId !== null) {
    let chapter = next.chapters.find((item) => item.id === chapterId) as Chapter | undefined;
    if (!chapter) {
      chapter = {id: chapterId, title: chapterId, scenes: []};
      next.chapters.push(chapter);
    }
    const at = after === undefined ? -1 : chapter.scenes.indexOf(after);
    const scenes = [...chapter.scenes];
    scenes.splice(at < 0 ? scenes.length : at + 1, 0, scene.id);
    chapter.scenes = scenes;
  }
  return next;
}

/** A first story index around an existing single Story file. */
export function createIndex(options: {id: string; sceneId: string; title: string; chapterId: string; chapterTitle: string; sources: Record<string, string>}): StoryIndexDocument {
  return {
    format: "PrismatiXStoryIndex",
    schemaRevision: 1,
    id: options.id,
    entryScene: options.sceneId,
    chapters: [{id: options.chapterId, title: options.chapterTitle, scenes: [options.sceneId]}],
    scenes: [{id: options.sceneId, title: options.title, sources: options.sources}],
  };
}

/** The chapter and position a scene has in the index, if listed. */
export function placeOf(index: StoryIndexDocument, sceneId: string): {chapterId: string; position: number} | null {
  for (const chapter of index.chapters) {
    const position = chapter.scenes.indexOf(sceneId);
    if (position >= 0) return {chapterId: chapter.id, position};
  }
  return null;
}
