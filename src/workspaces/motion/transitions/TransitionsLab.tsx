import * as React from "react";
import {Eye, Loader2, Sparkles, WandSparkles} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {fs} from "@/lib/host/bridge";
import {useStoryAssetNames} from "@/lib/project/assets";
import {addFileAction, historyStep} from "@/lib/project/history";
import {join, useProject} from "@/lib/project/store";
import {flashDuration, quakeDuration, restPose, sampleFlash, sampleShake, sampleTween} from "@/lib/motion/actions";
import {ease} from "@/lib/motion/easing";
import {loadImage} from "@/lib/motion/client";
import {compositeTransition, defaultVague, generateRule, ruleAlphaTable, ruleLevels, rulePatterns, type RulePattern} from "@/lib/motion/rule";
import {bgLine, cameraLine, effectParameter, flashLine, shakeLine, toneLine, transitionLine} from "@/lib/motion/story-lines";
import {parseEffect, type EffectDoc} from "@/lib/motion/effect";
import {ColorInput, NumberInput, SwitchInput} from "@/components/studio/fields";
import {Panel, PanelBody, PanelHeader, Section, Segmented} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {Slider} from "@/components/ui/slider";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {useElementSize} from "@/components/stage/StageView";
import {
  ControlRow, CurvePlot, EasePicker, ImagePicker, PreviewTransport, StageFrame, StoryLine, Thumb, useClock, useMotionT, useResolution,
} from "../shared";
import {motionHistory} from "../history";
import {useMotionUi} from "../state";
import {Backdrop, Sprite, useBackground, useDefaultSprite} from "../stage-parts";

// Whole-screen effects: [transition] and [bg rule=] drawn pixel by pixel the
// way Renderer2D dissolves through a rule image, [flash], both kinds of
// [shake], [tone] and [camera], each with the Story line that plays it.

/** Draws an image into an offscreen canvas the way a full-screen background fills the stage. */
function coverPixels(image: HTMLImageElement | null, width: number, height: number, stretch = false): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", {willReadFrequently: true})!;
  context.fillStyle = "#000";
  context.fillRect(0, 0, width, height);
  if (image) {
    if (stretch) context.drawImage(image, 0, 0, width, height);
    else {
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const drawnWidth = image.naturalWidth * scale;
      const drawnHeight = image.naturalHeight * scale;
      context.drawImage(image, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
    }
  }
  try {
    return context.getImageData(0, 0, width, height).data;
  } catch {
    return new Uint8ClampedArray(width * height * 4);
  }
}

function useRuleBrowser() {
  const names = useStoryAssetNames("rule");
  const manifest = useProject((state) => state.manifest);
  const hasRoot = (manifest?.storyAssets?.rule?.length ?? 0) > 0;
  // With a rule folder, only its images are rules; every other picture of
  // the project (backgrounds, sprites, UI) would also be listed by its path.
  const listed = hasRoot ? names.filter((item) => item.name !== item.rel) : names;
  return {rules: listed.map((item) => ({value: item.name, path: item.path})), hasRoot};
}

/** The project's transition shaders (.pxeffect with targetLayer transition) that are registered in prismatix.json. */
function useTransitionEffects(): EffectDoc[] {
  const manifest = useProject((state) => state.manifest);
  const root = useProject((state) => state.root);
  const files = useProject((state) => state.files);
  const [effects, setEffects] = React.useState<EffectDoc[]>([]);
  const sources = (manifest?.effects ?? []).map((item) => item.source).join("|");
  const stamp = files.filter((file) => file.path.endsWith(".pxeffect")).map((file) => `${file.path}:${file.mtime ?? ""}`).join("|");
  React.useEffect(() => {
    let alive = true;
    if (!root || !sources) {
      setEffects([]);
      return;
    }
    void Promise.all(sources.split("|").map((source) => fs.read(join(root, source)).then((text) => parseEffect(text).doc, () => null)))
      .then((docs) => alive && setEffects(docs.filter((doc): doc is EffectDoc => doc !== null && doc.targetLayer === "transition")));
    return () => {
      alive = false;
    };
  }, [root, sources, stamp]);
  return effects;
}

function CreateRulesDialog({open, onOpenChange}: {open: boolean; onOpenChange(open: boolean): void}) {
  const t = useMotionT();
  const resolution = useResolution();
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const [chosen, setChosen] = React.useState<RulePattern[]>(["wipe-left", "iris-out", "noise"]);
  const [busy, setBusy] = React.useState(false);
  const folder = manifest?.storyAssets?.rule?.[0] ?? "Assets/Rules";
  const thumbs = React.useMemo(() => {
    const result: Partial<Record<RulePattern, string>> = {};
    for (const pattern of rulePatterns) {
      const canvas = document.createElement("canvas");
      canvas.width = 96;
      canvas.height = 54;
      canvas.getContext("2d")!.putImageData(new ImageData(generateRule(pattern, 96, 54) as Uint8ClampedArray<ArrayBuffer>, 96, 54), 0, 0);
      result[pattern] = canvas.toDataURL();
    }
    return result;
  }, []);
  const create = async () => {
    if (!root) return;
    setBusy(true);
    try {
      const written: {path: string; content: string}[] = [];
      for (const pattern of chosen) {
        const canvas = document.createElement("canvas");
        canvas.width = resolution.width;
        canvas.height = resolution.height;
        canvas.getContext("2d")!.putImageData(new ImageData(generateRule(pattern, resolution.width, resolution.height) as Uint8ClampedArray<ArrayBuffer>, resolution.width, resolution.height), 0, 0);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!blob) continue;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
        written.push({path: join(root, folder, `${pattern}.png`), content: btoa(binary)});
      }
      // One undo step: new images go to the project trash (ones written over stay), the search folder comes off.
      const fresh = written.map((item) => item.path).filter((path) => !useProject.getState().files.some((file) => file.path === path));
      await historyStep(motionHistory, t("rules.created", {count: written.length, folder}), async () => {
        await fs.writeBase64Many(written);
        let trashed: {trashed: string; original: string}[] = [];
        if (fresh.length > 0) addFileAction({
          undo: async () => {
            trashed = [];
            for (const path of fresh) trashed.push({trashed: (await fs.trash(path, root)).trashed, original: path});
          },
          redo: async () => {
            for (const item of trashed) await fs.restore(item.trashed, item.original);
          },
        });
        if (!(manifest?.storyAssets?.rule?.length)) {
          await useProject.getState().updateManifest((current) => ({...current, storyAssets: {...(current.storyAssets ?? {}), rule: [folder]}}));
        } else await useProject.getState().refreshFiles();
      });
      toast.success(t("rules.created", {count: written.length, folder}));
      onOpenChange(false);
    } catch (error) {
      toast.error(t("rules.failed"), {description: (error as Error).message});
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="glass-strong max-w-xl border-white/10 bg-popover">
        <DialogHeader>
          <DialogTitle className="text-sm">{t("rules.createTitle")}</DialogTitle>
          <DialogDescription className="text-xs">{t("rules.createDescription", {folder, width: resolution.width, height: resolution.height})}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-5 gap-2">
          {rulePatterns.map((pattern) => {
            const active = chosen.includes(pattern);
            return (
              <button key={pattern} type="button" onClick={() => setChosen((list) => (active ? list.filter((item) => item !== pattern) : [...list, pattern]))}
                className={cn("flex flex-col gap-1 rounded-md p-1 ring-1 ring-white/10 hover:bg-white/[0.05]", active && "bg-blue/10 ring-blue/60")}>
                <img src={thumbs[pattern]} alt="" className="aspect-video w-full rounded-[4px]" />
                <span className="truncate font-mono text-[10px] text-muted-foreground">{pattern}</span>
              </button>
            );
          })}
        </div>
        {!(manifest?.storyAssets?.rule?.length) && <p className="text-2xs text-faint-foreground">{t("rules.rootNote", {folder})}</p>}
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>{t("action.cancel")}</Button>
          <Button size="sm" onClick={() => void create()} disabled={busy || chosen.length === 0}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t("rules.create", {count: chosen.length})}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TransitionTab() {
  const t = useMotionT();
  const resolution = useResolution();
  const backgrounds = useStoryAssetNames("bg").map((item) => ({value: item.name, path: item.path}));
  const {rules, hasRoot} = useRuleBrowser();
  const [from, setFrom] = React.useState<string | undefined>();
  const [to, setTo] = React.useState<string | undefined>();
  const [rule, setRule] = React.useState<string | undefined>();
  const [vague, setVague] = React.useState(defaultVague);
  const [durationMs, setDuration] = React.useState(1000);
  const [mode, setMode] = React.useState<"transition" | "bg">("transition");
  const [wait, setWait] = React.useState(true);
  const [showMask, setShowMask] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  // A project transition shader instead of a rule image ([transition effect=]).
  const [shader, setShader] = React.useState<string | undefined>();
  const shaders = useTransitionEffects();
  const shaderDoc = shaders.find((item) => item.id === shader);
  const fromName = from ?? backgrounds[0]?.value;
  const toName = to ?? backgrounds[1]?.value ?? backgrounds[0]?.value;
  const fromPath = backgrounds.find((item) => item.value === fromName)?.path;
  const toPath = backgrounds.find((item) => item.value === toName)?.path;
  const rulePath = shaderDoc ? undefined : rules.find((item) => item.value === rule)?.path;
  const span = durationMs / 1000;
  const clock = useClock(span + 0.5, {autoplay: true});
  const restart = clock.restart;
  React.useEffect(() => restart(), [fromName, toName, rule, vague, durationMs, restart]);

  const [ref, size] = useElementSize<HTMLDivElement>();
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const previewWidth = Math.max(160, Math.min(960, Math.round(size.width)));
  const previewHeight = Math.round((previewWidth * resolution.height) / resolution.width);
  const [buffers, setBuffers] = React.useState<{from: Uint8ClampedArray; to: Uint8ClampedArray; rule: Uint8Array | null; width: number; height: number} | null>(null);

  React.useEffect(() => {
    let alive = true;
    if (size.width <= 0) return;
    void Promise.all([
      fromPath ? loadImage(fromPath) : Promise.resolve(null),
      toPath ? loadImage(toPath) : Promise.resolve(null),
      rulePath ? loadImage(rulePath) : Promise.resolve(null),
    ]).then(([a, b, r]) => {
      if (!alive) return;
      setBuffers({
        from: coverPixels(a, previewWidth, previewHeight),
        to: coverPixels(b, previewWidth, previewHeight),
        // The engine scales the rule to the logical screen size, ignoring its aspect.
        rule: r ? ruleLevels(coverPixels(r, previewWidth, previewHeight, true)) : null,
        width: previewWidth,
        height: previewHeight,
      });
    });
    return () => {
      alive = false;
    };
  }, [fromPath, toPath, rulePath, previewWidth, previewHeight, size.width]);

  const progress = Math.min(1, Math.max(0, clock.elapsed / Math.max(0.001, span)));
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !buffers) return;
    canvas.width = buffers.width;
    canvas.height = buffers.height;
    const context = canvas.getContext("2d")!;
    const frame = context.createImageData(buffers.width, buffers.height);
    if (showMask) {
      const table = buffers.rule ? ruleAlphaTable(progress, vague) : null;
      for (let pixel = 0; pixel < buffers.width * buffers.height; pixel += 1) {
        const level = table && buffers.rule ? table[buffers.rule[pixel]!]! : Math.round((1 - progress) * 255);
        frame.data[pixel * 4] = level;
        frame.data[pixel * 4 + 1] = level;
        frame.data[pixel * 4 + 2] = level;
        frame.data[pixel * 4 + 3] = 255;
      }
    } else compositeTransition(buffers.from, buffers.to, frame.data, progress, buffers.rule, vague);
    context.putImageData(frame, 0, 0);
  }, [buffers, progress, vague, showMask]);

  const line = shaderDoc
    ? transitionLine({durationMs, wait, effect: shaderDoc.id,
      parameters: Object.fromEntries(shaderDoc.uniforms.map((uniform) => [uniform.name, effectParameter(uniform.type, uniform.default)]))})
    : mode === "transition"
      ? transitionLine({durationMs, rule, vague: rule ? vague : undefined, wait})
      : bgLine(toName ?? "bg", {durationMs, rule, vague: rule ? vague : undefined});

  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader title={t("transitions.tab.transition")} subtitle={t("transitions.transition.subtitle")}>
          <button type="button" onClick={() => setShowMask((value) => !value)}
            className={cn("inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground", showMask && "bg-white/[0.09] text-foreground")}>
            <Eye className="size-3.5" strokeWidth={1.75} /> {t("transitions.showMask")}
          </button>
        </PanelHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          <div ref={ref} className="well relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md">
            <canvas ref={canvasRef} className="max-h-full max-w-full shadow-[0_0_0_1px_oklch(1_0_0/0.08)]" style={{aspectRatio: `${resolution.width} / ${resolution.height}`}} />
            {shaderDoc && (
              <p className="absolute top-2 left-2 rounded-md bg-black/70 px-2 py-1 text-2xs text-muted-foreground ring-1 ring-white/10">{t("transitions.shaderPreview")}</p>
            )}
          </div>
          <PreviewTransport clock={clock} duration={span} />
          {rule && !shaderDoc && (
            <div className="well rounded-md px-3 py-2">
              <p className="mb-1 text-2xs text-faint-foreground">{t("transitions.ruleCurve", {vague})}</p>
              <CurvePlot fn={(level) => ruleAlphaTable(progress, vague)[Math.round(level * 255)]! / 255} className="h-10 w-full" samples={128} />
            </div>
          )}
          <StoryLine line={line} hint={mode === "transition" || shaderDoc ? t("transitions.transition.hint") : undefined} />
        </div>
      </Panel>
      <Panel className="w-[340px] shrink-0">
        <PanelHeader title={t("actions.controls")} />
        <PanelBody>
          <Section title={t("transitions.scenes")}>
            <ControlRow label={t("transitions.from")}><ImagePicker value={fromName} options={backgrounds} onCommit={setFrom} /></ControlRow>
            <ControlRow label={t("transitions.to")}><ImagePicker value={toName} options={backgrounds} onCommit={setTo} /></ControlRow>
            <ControlRow label={t("transitions.write")}>
              <Segmented value={shaderDoc ? "transition" : mode} className="w-full" options={[{value: "transition", label: "[transition]"}, {value: "bg", label: "[bg … rule=]"}]} onChange={(value) => {
                setMode(value as "transition" | "bg");
                // [bg] takes only rule images; a shader is a [transition].
                if (value === "bg") setShader(undefined);
              }} />
            </ControlRow>
          </Section>
          <Section title={t("transitions.timing")}>
            <ControlRow label={t("actions.duration")}>
              <NumberInput value={durationMs} min={0} step={50} unit="ms" onCommit={(value) => setDuration(value ?? 500)} />
            </ControlRow>
            {(mode === "transition" || shaderDoc) && <ControlRow label={t("actions.wait")}><SwitchInput value={wait} onCommit={setWait} /></ControlRow>}
            <p className="text-2xs leading-snug text-faint-foreground">{t("transitions.timingHint")}</p>
          </Section>
          <Section title={t("transitions.rule")} actions={
            <button type="button" onClick={() => setCreating(true)} className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-2xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground">
              <Sparkles className="size-3" /> {t("rules.createShort")}
            </button>
          }>
            <div className="grid grid-cols-3 gap-1.5">
              <button type="button" onClick={() => {
                setRule(undefined);
                setShader(undefined);
              }}
                className={cn("flex flex-col gap-1 rounded-md p-1 text-left ring-1 ring-white/[0.06] hover:bg-white/[0.05]", !rule && !shaderDoc && "bg-blue/12 ring-blue/50")}>
                <span className="flex aspect-video w-full overflow-hidden rounded-[4px] ring-1 ring-white/10"><span className="flex-1 bg-black" /><span className="flex-1 bg-white/60" /></span>
                <span className="truncate text-[10px] text-muted-foreground">{t("transitions.crossfade")}</span>
              </button>
              {rules.map((item) => (
                <button key={item.value} type="button" title={item.value} onClick={() => {
                  setRule(item.value);
                  setShader(undefined);
                }}
                  className={cn("flex min-w-0 flex-col gap-1 rounded-md p-1 text-left ring-1 ring-white/[0.06] hover:bg-white/[0.05]", rule === item.value && !shaderDoc && "bg-blue/12 ring-blue/50")}>
                  <Thumb path={item.path} className="aspect-video w-full" />
                  <span className="truncate font-mono text-[10px] text-muted-foreground">{item.value}</span>
                </button>
              ))}
              {shaders.map((item) => (
                <button key={`effect:${item.id}`} type="button" title={t("transitions.shaderTitle", {id: item.id})} onClick={() => {
                  setShader(item.id);
                  setMode("transition");
                }}
                  className={cn("flex min-w-0 flex-col gap-1 rounded-md p-1 text-left ring-1 ring-white/[0.06] hover:bg-white/[0.05]", shaderDoc?.id === item.id && "bg-blue/12 ring-blue/50")}>
                  <span className="flex aspect-video w-full items-center justify-center rounded-[4px] bg-white/[0.04] ring-1 ring-white/10">
                    <WandSparkles className="size-4 text-faint-foreground" strokeWidth={1.75} />
                  </span>
                  <span className="truncate font-mono text-[10px] text-muted-foreground">{item.id}</span>
                </button>
              ))}
            </div>
            {rules.length === 0 && <p className="text-2xs leading-snug text-faint-foreground">{t("rules.none")}</p>}
            {rules.length > 0 && !hasRoot && <p className="text-2xs leading-snug text-faint-foreground">{t("rules.noRoot")}</p>}
            {shaderDoc && <p className="text-2xs leading-snug text-faint-foreground">{t("transitions.shaderHint")}</p>}
            {rule && !shaderDoc && (
              <ControlRow label="vague" hint={t("transitions.vagueHint")}>
                <div className="flex items-center gap-2">
                  <Slider min={0} max={255} step={1} value={[vague]} onValueChange={([value]) => value !== undefined && setVague(value)} className="min-w-0 flex-1" aria-label="vague" />
                  <NumberInput value={vague} min={0} max={255} step={1} onCommit={(value) => setVague(Math.round(value ?? defaultVague))} className="w-20" />
                </div>
              </ControlRow>
            )}
          </Section>
        </PanelBody>
      </Panel>
      <CreateRulesDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

function useSceneStage({children, filter, offset, camera, overlay}: {
  children?: React.ReactNode;
  filter?: string;
  offset?: [number, number];
  camera?: {x: number; y: number; zoom: number};
  overlay?: React.ReactNode;
}) {
  const resolution = useResolution();
  const [bg, setBg, bgOptions] = useBackground();
  const sprite = useDefaultSprite();
  const bgPath = bgOptions.find((item) => item.value === bg)?.path;
  const [ox, oy] = offset ?? [0, 0];
  const cam = camera ?? {x: 0, y: 0, zoom: 1};
  return {
    picker: <ImagePicker value={bg} options={bgOptions} onCommit={setBg} allowNone />,
    stage: (
      <StageFrame width={resolution.width} height={resolution.height} className="well min-h-0 flex-1 rounded-md" overlay={overlay}>
        <div
          className="absolute inset-0"
          style={{
            filter,
            transformOrigin: `${resolution.width / 2}px ${resolution.height / 2}px`,
            transform: `translate(${-cam.x - ox}px, ${-cam.y - oy}px) scale(${cam.zoom})`,
          }}
        >
          <Backdrop path={bgPath} />
          <Sprite src={sprite.path} doc={sprite.doc} x={resolution.width / 2} pose={restPose} height={resolution.height} />
          {children}
        </div>
      </StageFrame>
    ),
  };
}

function FlashTab() {
  const t = useMotionT();
  const [color, setColor] = React.useState("#FFFFFF");
  const [alpha, setAlpha] = React.useState(1);
  const [durationMs, setDuration] = React.useState(200);
  const [loop, setLoop] = React.useState(1);
  const total = flashDuration(durationMs, loop);
  const clock = useClock(total + 0.4, {autoplay: true});
  const restart = clock.restart;
  React.useEffect(() => restart(), [color, alpha, durationMs, loop, restart]);
  const level = sampleFlash(durationMs, alpha, loop, clock.elapsed);
  const scene = useSceneStage({overlay: <div className="pointer-events-none absolute inset-0" style={{background: color, opacity: level}} />});
  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader title={t("transitions.tab.flash")} subtitle={t("transitions.flash.subtitle")} />
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          {scene.stage}
          <PreviewTransport clock={clock} duration={total} />
          <div className="well rounded-md px-3 py-2">
            <CurvePlot fn={(time) => sampleFlash(durationMs, alpha, loop, time)} from={0} to={Math.max(total, 0.001)} playhead={Math.min(clock.elapsed, total)} className="h-10 w-full" samples={200} />
          </div>
          <StoryLine line={flashLine({color, alpha, durationMs, loop})} />
        </div>
      </Panel>
      <Panel className="w-[340px] shrink-0">
        <PanelHeader title={t("actions.controls")} />
        <PanelBody>
          <Section title={t("transitions.tab.flash")}>
            <ControlRow label={t("actions.background")}>{scene.picker}</ControlRow>
            <ControlRow label={t("transitions.color")}><ColorInput value={color} onCommit={(value) => setColor((value ?? "#FFFFFF").slice(0, 7))} swatches={["#FFFFFF", "#000000", "#AF4154", "#F2E6C9", "#7FB4FF"]} /></ControlRow>
            <ControlRow label={t("transitions.alpha")}><NumberInput value={alpha} min={0} max={1} step={0.05} onCommit={(value) => setAlpha(value ?? 1)} /></ControlRow>
            <ControlRow label={t("actions.duration")} hint={t("transitions.flashDurationHint")}><NumberInput value={durationMs} min={1} step={10} unit="ms" onCommit={(value) => setDuration(value ?? 200)} /></ControlRow>
            <ControlRow label={t("actions.loop")}><NumberInput value={loop} min={1} max={99} step={1} onCommit={(value) => setLoop(Math.round(value ?? 1))} /></ControlRow>
            <p className="text-2xs leading-snug text-faint-foreground">{t("transitions.flash.hint")}</p>
          </Section>
        </PanelBody>
      </Panel>
    </>
  );
}

function ShakeTab() {
  const t = useMotionT();
  const [durationMs, setDuration] = React.useState(630);
  const [amplitude, setAmplitude] = React.useState(6);
  const [dir, setDir] = React.useState<"" | "h" | "v" | "r">("r");
  const [count, setCount] = React.useState(10);
  const [target, setTarget] = React.useState<"stage" | "window">("stage");
  const request = {durationMs, amplitude, dir: dir || undefined, count};
  const total = dir ? quakeDuration({axis: dir, amplitude, swingSeconds: durationMs / 1000 / (count + 0.5), count}) : durationMs / 1000;
  const clock = useClock(total + 0.4, {autoplay: true});
  const restart = clock.restart;
  React.useEffect(() => restart(), [durationMs, amplitude, dir, count, target, restart]);
  const [sx, sy] = sampleShake(request, clock.elapsed);
  const resolution = useResolution();
  const windowBox = (
    <div className="absolute rounded-[0.6em] bg-black/60 ring-1 ring-white/12"
      style={{left: "4%", right: "4%", bottom: "4%", height: "22%", transform: target === "window" ? `translate(${(sx / resolution.width) * 100}%, ${(sy / resolution.height) * 100}%)` : undefined}} />
  );
  const scene = useSceneStage({offset: target === "stage" ? [sx, sy] : [0, 0], overlay: windowBox});
  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader title={t("transitions.tab.shake")} subtitle={t("transitions.shake.subtitle")} />
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          {scene.stage}
          <PreviewTransport clock={clock} duration={total} />
          <div className="well grid grid-cols-2 gap-3 rounded-md px-3 py-2">
            <div>
              <p className="mb-1 text-2xs text-faint-foreground">x</p>
              <CurvePlot fn={(time) => sampleShake(request, time)[0]} from={0} to={Math.max(total, 0.001)} playhead={Math.min(clock.elapsed, total)} className="h-10 w-full" samples={240} />
            </div>
            <div>
              <p className="mb-1 text-2xs text-faint-foreground">y</p>
              <CurvePlot fn={(time) => sampleShake(request, time)[1]} from={0} to={Math.max(total, 0.001)} playhead={Math.min(clock.elapsed, total)} className="h-10 w-full" samples={240} />
            </div>
          </div>
          <StoryLine line={shakeLine({durationMs, amplitude, dir: dir || undefined, count: dir ? count : undefined, target})} />
        </div>
      </Panel>
      <Panel className="w-[340px] shrink-0">
        <PanelHeader title={t("actions.controls")} />
        <PanelBody>
          <Section title={t("transitions.tab.shake")}>
            <ControlRow label={t("actions.background")}>{scene.picker}</ControlRow>
            <ControlRow label={t("actions.duration")}><NumberInput value={durationMs} min={0} step={10} unit="ms" onCommit={(value) => setDuration(value ?? 400)} /></ControlRow>
            <ControlRow label={t("transitions.amplitude")}><NumberInput value={amplitude} min={0} step={1} unit="px" onCommit={(value) => setAmplitude(value ?? 12)} /></ControlRow>
            <ControlRow label={t("transitions.dir")}>
              <Segmented value={dir} className="w-full" size="xs" options={[
                {value: "", label: t("transitions.dir.none")}, {value: "h", label: "h"}, {value: "v", label: "v"}, {value: "r", label: "r"},
              ]} onChange={(value) => setDir(value as typeof dir)} />
            </ControlRow>
            {dir && <ControlRow label={t("transitions.count")}><NumberInput value={count} min={1} max={100} step={1} onCommit={(value) => setCount(Math.round(value ?? 10))} /></ControlRow>}
            <ControlRow label={t("transitions.target")}>
              <Segmented value={target} className="w-full" options={[{value: "stage", label: t("transitions.target.stage")}, {value: "window", label: t("transitions.target.window")}]} onChange={(value) => setTarget(value as "stage" | "window")} />
            </ControlRow>
            <p className="text-2xs leading-snug text-faint-foreground">{dir ? t("transitions.shake.quakeHint") : t("transitions.shake.simpleHint")}</p>
          </Section>
        </PanelBody>
      </Panel>
    </>
  );
}

function ToneTab() {
  const t = useMotionT();
  const [mode, setMode] = React.useState<"gray" | "sepia" | "none">("sepia");
  const scene = useSceneStage({filter: mode === "gray" ? "grayscale(1)" : mode === "sepia" ? "sepia(0.85)" : undefined});
  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader title={t("transitions.tab.tone")} subtitle={t("transitions.tone.subtitle")} />
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          {scene.stage}
          <StoryLine line={toneLine(mode)} />
        </div>
      </Panel>
      <Panel className="w-[340px] shrink-0">
        <PanelHeader title={t("actions.controls")} />
        <PanelBody>
          <Section title={t("transitions.tab.tone")}>
            <ControlRow label={t("actions.background")}>{scene.picker}</ControlRow>
            <ControlRow label={t("transitions.tone")}>
              <Segmented value={mode} className="w-full" options={[{value: "gray", label: t("tone.gray")}, {value: "sepia", label: t("tone.sepia")}, {value: "none", label: t("tone.none")}]} onChange={(value) => setMode(value as typeof mode)} />
            </ControlRow>
            <p className="text-2xs leading-snug text-faint-foreground">{t("transitions.tone.hint")}</p>
          </Section>
        </PanelBody>
      </Panel>
    </>
  );
}

function CameraTab() {
  const t = useMotionT();
  const [x, setX] = React.useState<number | undefined>(120);
  const [y, setY] = React.useState<number | undefined>(-30);
  const [zoom, setZoom] = React.useState<number | undefined>(1.2);
  const [durationMs, setDuration] = React.useState(800);
  const [easeName, setEase] = React.useState("outCubic");
  const [wait, setWait] = React.useState(true);
  const span = durationMs / 1000;
  const clock = useClock(span + 0.6, {autoplay: true});
  const restart = clock.restart;
  React.useEffect(() => restart(), [x, y, zoom, durationMs, easeName, restart]);
  const camera = {
    x: sampleTween(0, x ?? 0, durationMs, easeName, clock.elapsed),
    y: sampleTween(0, y ?? 0, durationMs, easeName, clock.elapsed),
    zoom: sampleTween(1, zoom ?? 1, durationMs, easeName, clock.elapsed),
  };
  const scene = useSceneStage({camera});
  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader title={t("transitions.tab.camera")} subtitle={t("transitions.camera.subtitle")} />
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          {scene.stage}
          <PreviewTransport clock={clock} duration={span} />
          <div className="well rounded-md px-3 py-2">
            <CurvePlot fn={(time) => ease(easeName, time)} playhead={Math.min(1, clock.elapsed / Math.max(0.001, span))} className="h-10 w-full" />
          </div>
          <StoryLine line={cameraLine({x, y, zoom, durationMs, ease: easeName, wait})} />
        </div>
      </Panel>
      <Panel className="w-[340px] shrink-0">
        <PanelHeader title={t("actions.controls")} />
        <PanelBody>
          <Section title={t("transitions.tab.camera")}>
            <ControlRow label={t("actions.background")}>{scene.picker}</ControlRow>
            <ControlRow label="x"><NumberInput value={x} unit="px" onCommit={setX} placeholder="—" /></ControlRow>
            <ControlRow label="y"><NumberInput value={y} unit="px" onCommit={setY} placeholder="—" /></ControlRow>
            <ControlRow label="zoom"><NumberInput value={zoom} min={0.05} step={0.05} onCommit={setZoom} placeholder="—" /></ControlRow>
            <ControlRow label={t("actions.duration")}><NumberInput value={durationMs} min={0} step={50} unit="ms" onCommit={(value) => setDuration(value ?? 600)} /></ControlRow>
            <ControlRow label={t("actions.ease")}><EasePicker value={easeName} onCommit={(value) => setEase(value ?? "outCubic")} /></ControlRow>
            <ControlRow label={t("actions.wait")}><SwitchInput value={wait} onCommit={setWait} /></ControlRow>
            <p className="text-2xs leading-snug text-faint-foreground">{t("transitions.camera.hint")}</p>
          </Section>
        </PanelBody>
      </Panel>
    </>
  );
}

export default function TransitionsLab() {
  const tab = useMotionUi((state) => state.transitionsTab);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-2">
      {tab === "transition" && <TransitionTab />}
      {tab === "flash" && <FlashTab />}
      {tab === "shake" && <ShakeTab />}
      {tab === "tone" && <ToneTab />}
      {tab === "camera" && <CameraTab />}
    </div>
  );
}
