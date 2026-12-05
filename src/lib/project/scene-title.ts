// A scene's title as the author reads it. The importers title a scene after
// the file it came from (`scenario/ending.ks`, `ending.rpy`; a new project's
// `main.pxstory`): a file path is not a name an author recognises in a jump's
// target, the scene list or the flow, so such a title shows as the scene's
// own name (`ending`), the one the Story writes after `scene=`. Any other
// title is the author's and shows as written. No React: node tests run it.

const fileTitle = /^[^\s]*\.(?:ks|rpy|pxstory|ast|txt|tjs|md)$/iu;

/** The title to show for a scene descriptor of the story index. */
export function sceneTitleOf(scene: {id: string; title?: string}): string {
  const title = scene.title?.trim() ?? "";
  if (title === "" || fileTitle.test(title)) return scene.id;
  return title;
}
