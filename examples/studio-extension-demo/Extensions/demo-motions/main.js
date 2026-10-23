// demo-motions: a PrismatiX runtime extension.
//
// This file runs inside the game's sandboxed JavaScript host (QuickJS), in
// the native Player and in Preview alike. Studio offers dropdowns for
// `motion` (keys of the model file's /motions) and `pose` (from the
// demo-inspector extension's Studio side); the game receives plain strings.

Engine.RegisterCommand("demoMotions.play", async ({model, motion, pose}) => {
  Engine.log("demoMotions.play", model, motion, pose);
  await Engine.WaitSeconds(0);
});
