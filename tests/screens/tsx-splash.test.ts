// A startup screen written with the typed animation API, as `prismatix
// create` and the Starter now write Splash.tsx (animate={fadeIn(...)},
// exit={fadeOut(...)}, no Splash.studio.json): the Studio lists it as a
// startup screen, keeps it as hand-owned code, and previews the enter and
// exit the Player plays from the compiled document.
// The compile needs the engine's Authoring SDK and CLI (PRISMATIX_ENGINE_ROOT
// or ../PrismatiXEngine); that part is skipped without it.
// Run: pnpm test

// A settings folder of its own (before any bridge module loads), where the test trusts the Starter.
import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import path from "node:path";
import {after, test} from "node:test";
import {listScreens, screenStatus, usesAuthoredAnimation} from "../../src/lib/screens/files.ts";
import {generateTsx} from "../../src/lib/screens/generate.ts";
import {importCanonical} from "../../src/lib/screens/import.ts";
import {readAnimations, reconcileSplashEntry, sampleClip, screenClips, splashEntryFor, splashNames} from "../../src/lib/screens/screen-motion.ts";
import {prismatixSplash} from "../../src/lib/library/splash.ts";
import {makeCtx} from "../../src/lib/library/kit.ts";
import type {FileEntry} from "../../src/lib/host/bridge.ts";
import type {ProjectManifest} from "../../src/lib/project/types.ts";

const studio = path.resolve(import.meta.dirname, "..", "..");
const engine = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(studio, "..", "PrismatiXEngine")]
  .find((candidate): candidate is string => !!candidate && existsSync(path.join(candidate, "packages", "authoring-sdk", "dist", "src", "index.js")));
const starter = engine ? path.join(engine, "Samples", "Starter") : null;
const splashPath = starter ? path.join(starter, "Content", "UI", "Splash.tsx") : null;
const skip = !splashPath || !existsSync(splashPath) ? "no built engine checkout with the Starter sample" : false;

// The engine's Starter splash, as `prismatix create` writes it.
const authored = `import {ColorRect, Group, Image, Scene, fadeIn, fadeOut} from "@prisx/prismatix-authoring-sdk";

// The engine logo on black. player.splashes plays animate, holds, then plays exit.
export default (
  <Scene name="Splash" width={1920} height={1080}>
    <Group name="SplashRoot" fill>
      <ColorRect name="Backdrop" fill color="#000000FF" />
      <Group name="Logo" fill animate={fadeIn(600, {ease: "linear"})} exit={fadeOut(700, {ease: "linear"})}>
        <Image name="LogoImage" position={[448, 380]} size={[1024, 320]}
          path="Content/UI/PrismatiX/PrismatiXEngine_Logo.png" scaleMode="Fit" />
      </Group>
    </Group>
  </Scene>
);
`;

test("the typed animation API marks a screen as hand-owned animated code", () => {
  assert.ok(usesAuthoredAnimation(authored));
  assert.ok(usesAuthoredAnimation(`<Button name="B"\n  states={{hover: {scale: 1.05}}} />`));
  assert.ok(usesAuthoredAnimation(`<Button name="B" on={{clicked: [wait(200)]}} />`));
  assert.ok(usesAuthoredAnimation(`<Scene name="S" animations={stateMachine({initial: "a", states: {}})}>`));
  // What the Studio generates from a layout (the old splash form) is not.
  const generated = generateTsx(prismatixSplash(makeCtx(1920, 1080, "en", "Test")), "Splash.studio.json").text;
  assert.ok(!usesAuthoredAnimation(generated));
  assert.ok(!usesAuthoredAnimation(`// animate={fadeIn()} is in a comment\nexport default <Scene name="S" />;`));
  assert.ok(!usesAuthoredAnimation(null));
});

test("a startup screen is used without a route, and stays code without a layout", () => {
  const root = "C:/game";
  const manifest = {
    id: "game", uiEntryPoints: {title: "Content/UI/Title.tsx"},
    settings: {"player.splashes": [{scene: "Content/UI/Splash.tsx", minimumDuration: 2.8, skippable: true, skipAllowedAfter: 0.4}]},
  } as unknown as ProjectManifest;
  const file = (rel: string): FileEntry => ({path: `${root}/${rel}`, name: rel.split("/").pop()!, kind: "file", size: 1, mtime: 0} as FileEntry);
  const entries = listScreens(root, manifest, [file("Content/UI/Title.tsx"), file("Content/UI/Splash.tsx"), file("Content/UI/Shared.tsx")]);
  const splash = entries.find((entry) => entry.source === "Content/UI/Splash.tsx")!;
  assert.equal(splash.registered, true);
  assert.equal(splash.startup, true);
  assert.equal(splash.route, undefined);
  assert.equal(entries.find((entry) => entry.source === "Content/UI/Shared.tsx")!.registered, false);
  assert.equal(screenStatus(splash, authored), "code");
});

after(async () => {
  const {stopCliWorkers} = await import("../../bridge/cli-workers.ts");
  await stopCliWorkers();
});

test("the Starter's TSX splash previews the enter and exit the Player plays", {skip}, async () => {
  assert.equal(readFileSync(splashPath!, "utf8").replaceAll("\r\n", "\n"), authored);
  const previous = process.env.PRISMATIX_ENGINE_ROOT;
  process.env.PRISMATIX_ENGINE_ROOT = engine!;
  // A screen is the project's code: the bridge compiles it only for a project
  // the author trusted, and the engine's own sample is no exception.
  trustProject(starter!, "bundled");
  try {
    const {methods} = await import("../../bridge/methods-screens.ts");
    const compile = methods["screens.compile"] as (params: {projectRoot: string; path: string}) => Promise<{
      document: unknown; diagnostics: {severity: string; code: string; message: string}[]; seeds?: unknown; documentIdentity?: unknown;
    }>;
    const compiled = await compile({projectRoot: starter!, path: splashPath!});
    assert.deepEqual(compiled.diagnostics.filter((item) => item.severity === "error"), []);
    assert.ok(compiled.document);
    const imported = importCanonical(compiled.document as never, {seeds: compiled.seeds as never, documentIdentity: compiled.documentIdentity as never});
    const doc = imported.document;

    const manifest = JSON.parse(readFileSync(path.join(starter!, "prismatix.json"), "utf8")) as {settings: Record<string, unknown>};
    const found = splashEntryFor(manifest.settings, ["Content/UI/Splash.tsx"]);
    assert.ok(found, "the Starter shows Splash.tsx as a startup screen");
    // Its entry already names states the screen has: nothing to rewrite.
    assert.equal(reconcileSplashEntry(found.entry, doc), found.entry);

    const clips = screenClips(readAnimations(doc), {splash: splashNames(found.entry)});
    assert.ok(clips.enter && clips.exit, "enter and exit clips");
    assert.ok(Math.abs(clips.enter.clip.duration - 0.6) < 1e-9);
    assert.ok(Math.abs(clips.exit.clip.duration - 0.7) < 1e-9);
    // Both fade the Logo group, linearly.
    let logo: string | undefined;
    const visit = (nodes: typeof doc.nodes) => nodes.forEach((node) => {
      if (node.props.name === "Logo") logo = (node.props.id as string | undefined) ?? node.id;
      visit(node.children);
    });
    visit(doc.nodes);
    assert.ok(logo);
    const opacity = (clip: typeof clips.enter.clip, at: number) => [...sampleClip(clip, at).values()][0]?.opacity;
    assert.ok(clips.enter.clip.tracks.every((track) => track.nodeId === logo), "enter targets Logo");
    assert.ok(clips.exit.clip.tracks.every((track) => track.nodeId === logo), "exit targets Logo");
    assert.equal(opacity(clips.enter.clip, 0), 0);
    assert.ok(Math.abs(opacity(clips.enter.clip, 0.3)! - 0.5) < 1e-6);
    assert.equal(opacity(clips.enter.clip, 0.6), 1);
    assert.equal(opacity(clips.exit.clip, 0.7), 0);
  } finally {
    if (previous === undefined) delete process.env.PRISMATIX_ENGINE_ROOT;
    else process.env.PRISMATIX_ENGINE_ROOT = previous;
  }
});
