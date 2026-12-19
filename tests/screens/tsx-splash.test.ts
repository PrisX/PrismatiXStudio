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

// A splash written with the typed animation API, as `prismatix create` wrote it at 280d9258.
const authored = `import {ColorRect, Group, Image, Scene, fade, fadeOut, tween} from "@prisx/prismatix-authoring-sdk";

// The engine logo on black, timed to the chime player.splashes plays
// 0.5 s in (its strikes sound at 500 ms and 620 ms).
// player.splashes plays animate, holds, then plays exit. With reduced motion
// it shows the screen as written, so what only animates is written unseen
// (opacity={0}) and the logo still. See docs/ui-reference.md.
export default (
  <Scene name="Splash" width={1920} height={1080}>
    <Group name="SplashRoot" fill>
      <ColorRect name="Backdrop" fill color="#000000FF" />
      <Group name="Mark" fill exit={fadeOut(600, {ease: "easeIn"})}>
        {/* A line of light draws out from the centre and, on the first strike, spreads and fades. */}
        <Group name="LineOpen" fill animate={tween({opacity: 1, scale: [1, 1]}, {opacity: 0, scale: [1.3, 1]},
          {delay: 500, duration: 450, ease: "easeOut"})}>
          <ColorRect name="Line" position={[448, 712]} size={[1024, 2]} color="#FFFFFFE6" style={{opacity: 0}}
            animate={tween({opacity: 0, scale: [0.02, 1]}, {opacity: 1, scale: [1, 1]},
              {duration: 500, ease: "easeInOut"})} />
        </Group>
        {/* On the first strike the logo rises from the line; it drifts closer until the end. */}
        <Group name="Drift" fill animate={tween({scale: 1}, {scale: 1.025}, {duration: 3000, ease: "linear"})}>
          <Image name="Logo" position={[448, 380]} size={[1024, 320]}
            path="Content/UI/PrismatiX/PrismatiXEngine_Logo.png" scaleMode="Fit"
            animate={tween({opacity: 0, offset: [0, 18]}, {opacity: 1, offset: [0, 0]},
              {delay: 500, duration: 700, ease: "easeOut"})} />
          {/* On the second strike a faint copy swells away from the logo. */}
          <Group name="EchoGate" fill animate={fade({from: 0, to: 1, delay: 620, duration: 16, ease: "step"})}>
            <Image name="Echo" position={[448, 380]} size={[1024, 320]}
              path="Content/UI/PrismatiX/PrismatiXEngine_Logo.png" scaleMode="Fit" opacity={0}
              animate={tween({opacity: 0.35, scale: 1}, {opacity: 0, scale: 1.05},
                {delay: 620, duration: 600, ease: "easeOut"})} />
          </Group>
        </Group>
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
  // The engine's own splash (since acaab5c8 a prism of light, written with the same typed API) is hand-owned code too.
  const engineSplash = readFileSync(splashPath!, "utf8").replaceAll("\r\n", "\n");
  assert.ok(usesAuthoredAnimation(engineSplash));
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
    // The exit takes 0.6 s and ends with the logo gone; the enter draws the X and the letters, then shows the logo.
    assert.ok(Math.abs(clips.exit.clip.duration - 0.6) < 1e-9);
    let logo: string | undefined;
    const visit = (nodes: typeof doc.nodes) => nodes.forEach((node) => {
      if (node.props.name === "Logo") logo = (node.props.id as string | undefined) ?? node.id;
      visit(node.children);
    });
    visit(doc.nodes);
    assert.ok(logo);
    assert.ok(clips.exit.clip.tracks.some((track) => track.nodeId === logo), "the exit moves the logo");
    assert.equal(sampleClip(clips.exit.clip, 0.6).get(logo!)?.opacity, 0);
    assert.ok(clips.enter.clip.duration >= 2, "the reveal lasts until the logo settles");
  } finally {
    if (previous === undefined) delete process.env.PRISMATIX_ENGINE_ROOT;
    else process.env.PRISMATIX_ENGINE_ROOT = previous;
  }
});
