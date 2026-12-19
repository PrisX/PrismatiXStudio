import * as React from "react";
import {AlertTriangle, CheckCircle2, CircleAlert, Cpu, FilePlus2, Loader2, Plus, WandSparkles, X} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {historyStep} from "@/lib/project/history";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {basename, dirname, join, useDocument, useProject} from "@/lib/project/store";
import {useExtensions} from "@/lib/extensions/discover";
import {motionBridge, type SdkDiagnostic} from "@/lib/motion/client";
import {
  componentCount, components, defaultFor, newEffect, parseEffect, serializeEffect, shaderTemplate, validateEffect,
  type EffectDoc, type EffectUniform, type TargetLayer, type UniformType,
} from "@/lib/motion/effect";
import {identifierPattern} from "@/lib/motion/model";
import {effectLine, effectParameter, transitionLine} from "@/lib/motion/story-lines";
import {ColorInput, Field, NumberInput, Picker, TextInput, inputClass} from "@/components/studio/fields";
import {EmptyState, IconButton, Panel, PanelBody, PanelHeader, Pill, Section, Segmented, ToolbarDivider} from "@/components/studio/primitives";
import {OpenExternalButton} from "@/components/studio/open-external";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {StoryLine, useMotionT} from "../shared";
import {motionHistory, useMotionHistory} from "../history";
import {useMotionUi} from "../state";
import {CodeEditor} from "./CodeEditor";
import {ConflictBanner} from "@/components/studio/document-conflict";

// .pxeffect descriptors and their HLSL: the descriptor's identity, target
// layer and uniforms (checked as the SDK checks them when packing), the
// project registration and graphics tier it needs, and the shader source.

function toHex(values: number[]): string {
  const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value ?? 0)) * 255).toString(16).padStart(2, "0").toUpperCase();
  return `#${channel(values[0]!)}${channel(values[1]!)}${channel(values[2]!)}${channel(values[3] ?? 1)}`;
}

function fromHex(hex: string | undefined): number[] | null {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/iu.exec(hex ?? "");
  if (!match) return null;
  return [match[1], match[2], match[3], match[4] ?? "ff"].map((part) => Math.round((parseInt(part!, 16) / 255) * 1000) / 1000);
}

function UniformRow({uniform, issues, onChange, onRemove}: {
  uniform: EffectUniform;
  issues: string[];
  onChange(next: EffectUniform): void;
  onRemove(): void;
}) {
  const t = useMotionT();
  const values = components(uniform);
  return (
    <div className={cn("space-y-2 rounded-md p-2 ring-1 ring-white/[0.06]", issues.length > 0 && "ring-danger/40")}>
      <div className="flex items-center gap-1.5">
        <span className="w-5 shrink-0 text-center font-mono text-xs text-faint-foreground" title={t("effects.slot")}>#{uniform.slot}</span>
        <TextInput value={uniform.name} mono onCommit={(name) => onChange({...uniform, name: name.trim()})} className="h-7 flex-1" />
        <Segmented size="xs" value={uniform.type} options={[{value: "number", label: "num"}, {value: "vec2", label: "vec2"}, {value: "color", label: "color"}]}
          onChange={(type) => onChange({...uniform, type: type as UniformType, default: defaultFor(type as UniformType)})} />
        <IconButton icon={X} label={t("effects.removeUniform")} tone="danger" onClick={onRemove} />
      </div>
      <div className="grid grid-cols-[3.25rem_1fr] items-center gap-1.5">
        <span className="text-xs text-faint-foreground">{t("effects.default")}</span>
        {uniform.type === "color" ? (
          <ColorInput alpha value={toHex(values)} onCommit={(hex) => {
            const parsed = fromHex(hex);
            if (parsed) onChange({...uniform, default: parsed});
          }} />
        ) : (
          <div className="grid gap-1.5" style={{gridTemplateColumns: `repeat(${componentCount(uniform.type)}, minmax(0, 1fr))`}}>
            {Array.from({length: componentCount(uniform.type)}, (_, component) => (
              <NumberInput key={component} value={values[component]} step={0.01} unit={uniform.type === "vec2" ? (component === 0 ? "x" : "y") : undefined}
                onCommit={(value) => {
                  if (value === undefined) return;
                  if (uniform.type === "number") onChange({...uniform, default: value});
                  else onChange({...uniform, default: values.map((item, position) => (position === component ? value : item))});
                }} />
            ))}
          </div>
        )}
        <span className="text-xs text-faint-foreground">{t("effects.range")}</span>
        <div className="grid grid-cols-3 gap-1.5">
          <NumberInput value={uniform.minimum} placeholder="0" step={0.1} unit="min" onCommit={(minimum) => onChange({...uniform, minimum})} />
          <NumberInput value={uniform.maximum} placeholder="1" step={0.1} unit="max" onCommit={(maximum) => onChange({...uniform, maximum})} />
          <NumberInput value={uniform.slot} min={0} max={7} step={1} unit="slot" onCommit={(slot) => slot !== undefined && onChange({...uniform, slot: Math.round(slot)})} />
        </div>
      </div>
      {issues.map((issue) => <p key={issue} className="flex items-center gap-1 text-sm text-danger"><CircleAlert className="size-3" />{issue}</p>)}
    </div>
  );
}

function NewEffectDialog({open, onOpenChange}: {open: boolean; onOpenChange(open: boolean): void}) {
  const t = useMotionT();
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  const [id, setId] = React.useState("");
  const [target, setTarget] = React.useState<TargetLayer>("stage");
  const [enableTier, setEnableTier] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const name = id.trim() || "my-effect";
  const descriptor = `Effects/${name}.pxeffect`;
  const shader = `Effects/${name}.frag.hlsl`;
  const exists = root ? files.some((file) => file.path === join(root, descriptor)) || (manifest?.effects ?? []).some((item) => item.id === name) : false;
  const error = !identifierPattern.test(name) ? t("new.badId") : exists ? t("new.exists") : null;
  const create = async () => {
    if (!root || error) return;
    setBusy(true);
    try {
      const project = useProject.getState();
      // One undo step: both files and the manifest entry.
      await historyStep(motionHistory, t("history.newEffect", {name}), async () => {
        project.setText(join(root, shader), shaderTemplate(target), {immediate: true});
        project.setText(join(root, descriptor), serializeEffect(newEffect(name, shader, target)), {immediate: true});
        await project.saveAll();
        await project.updateManifest((current) => ({
          ...current,
          ...(enableTier ? {graphicsTier: "gpu-effects" as const} : {}),
          effects: [...(current.effects ?? []), {id: name, source: descriptor}],
        }));
      });
      useMotionUi.getState().openEffect(join(root, descriptor));
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="glass-strong max-w-md border-white/10 bg-popover">
        <DialogHeader>
          <DialogTitle className="text-sm">{t("effects.newTitle")}</DialogTitle>
          <DialogDescription className="text-sm">{t("effects.newDescription")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-sm text-muted-foreground">{t("new.name")}</span>
            <input autoFocus value={id} placeholder={name} spellCheck={false} onChange={(event) => setId(event.target.value)}
              className={cn(inputClass, "h-8 font-mono", error && "border-danger/60")} />
            <p className={cn("text-xs", error ? "text-danger" : "text-faint-foreground")}>{error ?? `${descriptor} · ${shader}`}</p>
          </label>
          <div className="space-y-1.5">
            <span className="text-sm text-muted-foreground">{t("effects.target")}</span>
            <Segmented value={target} className="w-full" options={(["stage", "node", "transition"] as const).map((value) => ({value, label: t(`effects.target.${value}`)}))}
              onChange={(value) => setTarget(value as TargetLayer)} />
          </div>
          {manifest?.graphicsTier !== "gpu-effects" && (
            <label className="flex items-start gap-2 text-sm text-muted-foreground">
              <Checkbox checked={enableTier} onCheckedChange={(checked) => setEnableTier(checked === true)} className="mt-0.5" />
              <span>{t("effects.enableTierToo")}</span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>{t("action.cancel")}</Button>
          <Button size="sm" onClick={() => void create()} disabled={busy || !!error}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t("new.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ShaderPane({path, shaders}: {path: string; shaders: string[]}) {
  const t = useMotionT();
  const entry = useDocument(path);
  const exists = shaders.includes(path);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setError(null);
    if (exists) void useProject.getState().loadText(path).catch((reason: Error) => setError(reason.message));
  }, [path, exists]);
  if (!exists && !entry) {
    return (
      <EmptyState icon={FilePlus2} title={t("effects.shaderMissing")} description={t("effects.shaderMissingHint", {path: basename(path)})}>
        <Button size="sm" onClick={() => useProject.getState().setText(path, shaderTemplate("stage"), {immediate: true})}>{t("effects.createShader")}</Button>
      </EmptyState>
    );
  }
  if (error) return <EmptyState icon={CircleAlert} title={t("effects.shaderUnreadable")} description={error} />;
  if (!entry) return <div className="flex flex-1 items-center justify-center"><Loader2 className="size-4 animate-spin text-faint-foreground" /></div>;
  // The code editor keeps its own undo while typing.
  return (
    <>
      <ConflictBanner path={path} />
      <CodeEditor value={entry.text} language="hlsl" onChange={(text) => useProject.getState().setText(path, text, {history: false})} className="min-h-0 flex-1 overflow-hidden" />
    </>
  );
}

function EffectEditor({path, shaders}: {path: string; shaders: string[]}) {
  const t = useMotionT();
  const root = useProject((state) => state.root) ?? "";
  const manifest = useProject((state) => state.manifest);
  const rel = useProject((state) => state.rel);
  const entry = useDocument(path);
  const history = useMotionHistory();
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [sdk, setSdk] = React.useState<{state: "idle" | "running" | "done" | "unavailable"; diagnostics: SdkDiagnostic[]}>({state: "idle", diagnostics: []});
  React.useEffect(() => {
    setLoadError(null);
    void useProject.getState().loadText(path).catch((reason: Error) => setLoadError(reason.message));
  }, [path]);
  const parsed = React.useMemo(() => (entry ? parseEffect(entry.text) : null), [entry?.text]); // eslint-disable-line react-hooks/exhaustive-deps
  const doc = parsed?.doc ?? null;
  const relPath = rel(path);
  // An extension's effect is registered in its own manifest (`effects`, sources beside it).
  const extensions = useExtensions();
  const extensionEffect = extensions.find((item) => item.registered && (item.manifest as {effects?: {id?: string; source?: string}[]} | null)?.effects
    ?.some((effect) => typeof effect.source === "string" && join(dirname(item.path), effect.source) === path));
  const extensionEntry = (extensionEffect?.manifest as {effects?: {id: string; source: string}[]} | undefined)?.effects
    ?.find((effect) => join(dirname(extensionEffect!.path), effect.source) === path);
  const issues = doc ? validateEffect(doc, manifest, relPath) : [];

  React.useEffect(() => {
    if (!doc || !root) return;
    const timer = setTimeout(() => {
      setSdk((state) => ({...state, state: "running"}));
      void motionBridge.validateDocument(root, "effect", doc, relPath)
        .then((result) => setSdk({state: result.available ? "done" : "unavailable", diagnostics: result.diagnostics}))
        .catch(() => setSdk({state: "unavailable", diagnostics: []}));
    }, 700);
    return () => clearTimeout(timer);
  }, [entry?.text, root]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loadError) return <Panel className="flex-1"><EmptyState icon={CircleAlert} title={t("effects.unreadable")} description={loadError} /></Panel>;
  if (!entry) return <Panel className="flex-1 items-center justify-center"><Loader2 className="size-4 animate-spin text-faint-foreground" /></Panel>;
  if (!doc) {
    return (
      <Panel className="flex-1">
        <EmptyState icon={CircleAlert} title={t("effects.unreadable")} description={parsed?.error}>
          <OpenExternalButton path={path} />
        </EmptyState>
      </Panel>
    );
  }

  const commit = (next: EffectDoc) => useProject.getState().setText(path, serializeEffect(next));
  const registered = manifest?.effects?.find((item) => item.source === relPath) ?? extensionEntry;
  // A shader path from the project folder, or (an extension's effect) beside the descriptor.
  const shaderPath = !doc.shader ? "" : !shaders.includes(join(root, doc.shader)) && shaders.includes(join(dirname(path), doc.shader))
    ? join(dirname(path), doc.shader) : join(root, doc.shader);
  const uniformIssues = (index: number) => issues.filter((issue) => issue.uniform === index).map((issue) => t(`issue.${issue.key}` as "issue.effectId"));
  const general = issues.filter((issue) => issue.uniform === undefined && !["graphicsTier", "effectUnregistered", "effectIdMismatch"].includes(issue.key));
  const usedSlots = new Set(doc.uniforms.map((uniform) => uniform.slot));
  const amountExample = doc.uniforms.map((uniform) => `${uniform.name}: ${JSON.stringify(uniform.default)}`).join(", ");
  // The Story line names every uniform with its default, ready to tune.
  const storyParameters = Object.fromEntries(doc.uniforms.map((uniform) => [uniform.name, effectParameter(uniform.type, uniform.default)]));

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-2">
      <Panel className="min-w-0 flex-1">
        <PanelHeader icon={Cpu} title={basename(doc.shader || "shader.hlsl")} subtitle={doc.shader}>
          <Pill>{t("effects.hlsl")}</Pill>
          {shaderPath && shaders.includes(shaderPath) && <OpenExternalButton path={shaderPath} />}
        </PanelHeader>
        {shaderPath ? <ShaderPane path={shaderPath} shaders={shaders} /> : <EmptyState icon={FilePlus2} title={t("effects.noShader")} />}
        <div className="hairline-t px-3 py-2 text-xs leading-relaxed text-faint-foreground">
          {doc.targetLayer === "transition" ? t("effects.interfaceTransition") : t("effects.interfaceStage")}
        </div>
      </Panel>
      <Panel className="w-[17.5rem] xl:w-[22.5rem] shrink-0">
        <PanelHeader icon={WandSparkles} title={doc.id} subtitle={relPath}>
          {sdk.state === "running" ? <Loader2 className="size-3.5 animate-spin text-faint-foreground" />
            : issues.length + sdk.diagnostics.length === 0 ? <Pill tone="success"><CheckCircle2 className="size-2.5" />{t("sdk.validShort")}</Pill>
            : <Pill tone="danger">{t("sdk.problems", {count: issues.length + sdk.diagnostics.length})}</Pill>}
          <OpenExternalButton path={path} />
          <ToolbarDivider />
          <HistoryButtons history={history} />
        </PanelHeader>
        <PanelBody>
          {manifest?.graphicsTier !== "gpu-effects" && (
            <div className="hairline-b flex items-start gap-2 bg-warning/[0.06] px-3 py-2.5">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-sm text-foreground">{t("effects.tierTitle")}</p>
                <p className="text-sm leading-snug text-muted-foreground">{t("effects.tierHint")}</p>
                <Button size="xs" onClick={() => void useProject.getState().updateManifest((current) => ({...current, graphicsTier: "gpu-effects"})).then(() => toast.success(t("effects.tierDone")))}>
                  {t("effects.enableTier")}
                </Button>
              </div>
            </div>
          )}
          {(!registered || registered.id !== doc.id) && (
            <div className="hairline-b flex items-start gap-2 bg-warning/[0.06] px-3 py-2.5">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-sm text-foreground">{registered ? t("issue.effectIdMismatch") : t("issue.effectUnregistered")}</p>
                <Button size="xs" onClick={() => void useProject.getState().updateManifest((current) => ({
                  ...current,
                  effects: registered
                    ? (current.effects ?? []).map((item) => (item.source === relPath ? {...item, id: doc.id} : item))
                    : [...(current.effects ?? []), {id: doc.id, source: relPath}],
                }))}>
                  {registered ? t("effects.fixRegistration") : t("effects.register")}
                </Button>
              </div>
            </div>
          )}
          <Section title={t("effects.descriptor")}>
            <Field label={t("inspector.id")}>
              <TextInput value={doc.id} mono onCommit={(id) => {
                const value = id.trim();
                commit({...doc, id: value});
                // Keep the project registration in step with a rename.
                if (registered && registered.id === doc.id && identifierPattern.test(value))
                  void useProject.getState().updateManifest((current) => ({...current, effects: (current.effects ?? []).map((item) => (item.source === relPath ? {...item, id: value} : item))}));
              }} />
            </Field>
            <Field label={t("effects.target")} hint={t(`effects.target.${doc.targetLayer}.hint`)}>
              <Segmented value={doc.targetLayer} className="w-full" options={(["stage", "node", "transition"] as const).map((value) => ({value, label: t(`effects.target.${value}`)}))}
                onChange={(targetLayer) => commit({...doc, targetLayer: targetLayer as TargetLayer})} />
            </Field>
            <Field label={t("effects.shader")}>
              <Picker value={doc.shader} allowCustom options={shaders.map((item) => ({value: rel(item), label: rel(item)}))} onCommit={(shader) => shader && commit({...doc, shader})} />
            </Field>
            {general.map((issue) => <p key={issue.key} className="flex items-center gap-1 text-sm text-danger"><CircleAlert className="size-3" />{t(`issue.${issue.key}` as "issue.effectId")}</p>)}
          </Section>
          <Section title={t("effects.uniforms")} actions={
            <button type="button" disabled={doc.uniforms.length >= 8}
              onClick={() => {
                const slot = [0, 1, 2, 3, 4, 5, 6, 7].find((value) => !usedSlots.has(value)) ?? 0;
                const names = new Set(doc.uniforms.map((uniform) => uniform.name));
                let name = "amount";
                for (let index = 2; names.has(name); index += 1) name = `param${index}`;
                commit({...doc, uniforms: [...doc.uniforms, {name, type: "number", slot, default: 0.5, minimum: 0, maximum: 1}]});
              }}
              className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-sm text-muted-foreground hover:bg-white/[0.07] hover:text-foreground disabled:opacity-40">
              <Plus className="size-3" /> {t("effects.addUniform")}
            </button>
          }>
            {doc.uniforms.map((uniform, index) => (
              <UniformRow key={index} uniform={uniform} issues={uniformIssues(index)}
                onChange={(next) => commit({...doc, uniforms: doc.uniforms.map((item, position) => (position === index ? next : item))})}
                onRemove={() => commit({...doc, uniforms: doc.uniforms.filter((_, position) => position !== index)})} />
            ))}
            {doc.uniforms.length === 0 && <p className="text-xs text-faint-foreground">{t("effects.noUniforms")}</p>}
            <p className="text-xs leading-snug text-faint-foreground">{t("effects.uniformsHint", {count: doc.uniforms.length})}</p>
          </Section>
          {sdk.diagnostics.length > 0 && (
            <Section title={t("clip.checks")}>
              {sdk.diagnostics.map((diagnostic, index) => (
                <p key={index} className="text-xs leading-snug text-danger">{diagnostic.message}{diagnostic.details ? ` — ${diagnostic.details}` : ""} <span className="font-mono text-faint-foreground">{diagnostic.code}</span></p>
              ))}
            </Section>
          )}
          <Section title={t("effects.use")}>
            {doc.targetLayer === "stage" && (
              <>
                <p className="text-xs leading-snug text-faint-foreground">{t("effects.useStage")}</p>
                <StoryLine line={effectLine(doc.id, {durationMs: 1000, parameters: storyParameters})} />
                <StoryLine line="[effect none]" />
              </>
            )}
            {doc.targetLayer === "transition" && (
              <>
                <p className="text-xs leading-snug text-faint-foreground">{t("effects.useTransition")}</p>
                <StoryLine line={transitionLine({durationMs: 1000, effect: doc.id, parameters: storyParameters})} />
              </>
            )}
            {doc.targetLayer === "node" && <p className="text-sm leading-snug text-warning">{t("effects.useNode")}</p>}
            <p className="text-xs leading-snug text-faint-foreground">{t("effects.useScript")}</p>
            <StoryLine line={doc.targetLayer === "transition"
              ? `await ctx.effects.wait(ctx.effects.play("${doc.id}", 0.8, {${amountExample}}));`
              : doc.targetLayer === "node"
                ? `ctx.stage.nodeEffect("portrait", "${doc.id}", 1, {${amountExample}});`
                : `ctx.stage.customEffect("${doc.id}", 1, {${amountExample}});`} />
            {doc.targetLayer === "stage" && (
              <>
                <p className="text-xs leading-snug text-faint-foreground">{t("effects.useTimeline")}</p>
                <StoryLine line={`{"binding": {"kind": "shader", "target": "stage", "property": "${doc.id}"}}`} />
              </>
            )}
            <p className="text-xs leading-snug text-faint-foreground">{t("effects.noPreview")}</p>
          </Section>
        </PanelBody>
      </Panel>
    </div>
  );
}

export default function EffectsEditor({shaders}: {shaders: string[]}) {
  const t = useMotionT();
  const path = useMotionUi((state) => state.effect);
  const files = useProject((state) => state.files);
  const creating = useMotionUi((state) => state.creating === "effects");
  const setCreating = (open: boolean) => useMotionUi.getState().setCreating(open ? "effects" : null);
  const exists = path ? files.some((file) => file.path === path) : false;
  return (
    <>
      {path && exists ? <EffectEditor key={path} path={path} shaders={shaders} /> : (
        <Panel className="flex-1">
          <EmptyState icon={WandSparkles} title={t("effects.emptyTitle")} description={t("effects.emptyDescription")}>
            <Button size="sm" onClick={() => setCreating(true)}><Plus className="size-3.5" /> {t("effects.new")}</Button>
          </EmptyState>
        </Panel>
      )}
      <NewEffectDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
