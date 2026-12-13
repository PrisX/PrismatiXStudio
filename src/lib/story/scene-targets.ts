// Where a button's 開始場景 / 跳到標籤 (the Player's replay.launch) starts the
// story: written as the Player documents it, a scene id or `scene:label`.
// The engine's compiler names a scene's start and its labels internally
// (authoring-sdk story-project.ts sceneEntryTarget / sceneLabelTarget: FNV-1a
// 64 of `scene-entry:<scene>` / `scene-label:<scene>:<label>`); an entry
// written either way reads back to the scene and label by name. (Engine
// 280d9258's Player finds neither form for a scene of a multi-scene project:
// "story entry label does not exist"; reported to the engine.)
//
// No React or app imports.

/** FNV-1a 64-bit of the UTF-8 bytes, 16 hex digits (the SDK's fnv1a64). */
export function fnv1a64(input: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(input)) hash = ((hash ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return hash.toString(16).padStart(16, "0");
}

export function sceneEntryTarget(sceneId: string): string {
  return `pxscene.entry.${fnv1a64(`scene-entry:${sceneId.normalize("NFC")}`)}`;
}

export function sceneLabelTarget(sceneId: string, label: string): string {
  return `pxscene.label.${fnv1a64(`scene-label:${sceneId.normalize("NFC")}:${label.normalize("NFC")}`)}`;
}

/** The scene (and label) a story entry names, among the project's scenes and their labels. */
export function readStoryEntry(entry: string | undefined, scenes: ReadonlyMap<string, readonly string[]>): {scene: string; label?: string} | null {
  if (!entry) return null;
  for (const [scene, labels] of scenes) {
    if (entry === scene || entry === sceneEntryTarget(scene)) return {scene};
    for (const label of labels) if (entry === `${scene}:${label}` || entry === sceneLabelTarget(scene, label)) return {scene, label};
  }
  return null;
}
