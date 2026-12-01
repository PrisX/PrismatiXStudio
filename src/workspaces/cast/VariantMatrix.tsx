import * as React from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {Check, Grid3x3, Loader2, Plus, Sparkles, X} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {fileUrl, fs} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import type {CharacterDocument, CharacterExpression, CharacterInfo} from "@/lib/project/types";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {NumberInput, inputClass} from "@/components/studio/fields";
import {EmptyState, IconButton, Pill} from "@/components/studio/primitives";
import {isPortrait, lookupKeys, slugify, uniqueKey} from "@/lib/cast/character";
import {changeCharacter, characterFolder, undoText, type CharacterHandle} from "@/lib/cast/edit";
import {imageSizes, portraitText} from "@/lib/cast/host";
import {
  combine, faceLabel, bodyLabel, partKey, splitPortrait, type PortraitDocument, type PortraitLayer, type PortraitPart,
} from "@/lib/cast/portrait";
import {ImagePicker} from "./pickers";
import {PortraitSvg, useFileVersions} from "./shared";
import {useCastUi} from "./state";

// 差分: bodies (sets of `base` layers) × faces (sets of `expression` layers).
// Every role-tagged portrait of the character contributes its body and its
// face; new ones can be added from images. Checked cells become one
// .pxportrait each plus an expression whose alias is `<body>_<face>`.

interface Part extends PortraitPart {
  /** Added in this session from an image (not yet in any portrait). */
  added?: boolean;
}

function aliasFor(body: Part, face: Part): string {
  const raw = `${body.label}_${face.label}`.replace(/\+/gu, "-");
  return slugify(raw) ?? "variant";
}

export function VariantMatrix({info, handle, portraits}: {
  info: CharacterInfo;
  handle: CharacterHandle & {doc: CharacterDocument};
  portraits: Record<string, PortraitDocument | null>;
}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const versions = useFileVersions();
  const doc = handle.doc;
  const [extraBodies, setExtraBodies] = React.useState<Part[]>([]);
  const [extraFaces, setExtraFaces] = React.useState<Part[]>([]);
  const [chosen, setChosen] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);

  const {bodies, faces, existing} = React.useMemo(() => {
    const bodies = new Map<string, Part>();
    const faces = new Map<string, Part>();
    const existing = new Map<string, number>();
    doc.expressions.forEach((expression, index) => {
      if (!isPortrait(expression.assetPath)) return;
      const portrait = portraits[join(root, expression.assetPath!)];
      const split = portrait ? splitPortrait(portrait) : null;
      if (!split) return;
      if (!bodies.has(split.body.key)) bodies.set(split.body.key, split.body);
      if (!faces.has(split.face.key)) faces.set(split.face.key, split.face);
      existing.set(`${split.body.key}|${split.face.key}`, index);
    });
    for (const part of extraBodies) if (!bodies.has(part.key)) bodies.set(part.key, part);
    for (const part of extraFaces) if (!faces.has(part.key)) faces.set(part.key, part);
    const unique = (parts: Part[]) => {
      const seen = new Map<string, number>();
      return parts.map((part) => {
        const count = (seen.get(part.label) ?? 0) + 1;
        seen.set(part.label, count);
        return count > 1 ? {...part, label: `${part.label}-${count}`} : part;
      });
    };
    return {bodies: unique([...bodies.values()]), faces: unique([...faces.values()]), existing};
  }, [doc, portraits, root, extraBodies, extraFaces]);

  const folderDefault = React.useMemo(() => {
    const first = doc.expressions.find((expression) => isPortrait(expression.assetPath))?.assetPath;
    return first ? first.split("/").slice(0, -1).join("/") : `${characterFolder(doc, doc.aliases[0] ?? info.alias)}/portraits`;
  }, [doc, info.alias]);
  const [folder, setFolder] = React.useState(folderDefault);
  React.useEffect(() => setFolder(folderDefault), [folderDefault]);

  const cellKey = (body: Part, face: Part) => `${body.key}|${face.key}`;
  const toggle = (keys: string[], on?: boolean) => setChosen((current) => {
    const next = new Set(current);
    const value = on ?? !keys.every((key) => next.has(key));
    for (const key of keys) {
      if (value) next.add(key);
      else next.delete(key);
    }
    return next;
  });
  const missing = bodies.flatMap((body) => faces.map((face) => cellKey(body, face))).filter((key) => !existing.has(key));
  const selected = bodies.flatMap((body) => faces.map((face) => ({body, face, key: cellKey(body, face)})))
    .filter((cell) => chosen.has(cell.key) && !existing.has(cell.key));

  const template = faces.find((face) => face.layers.length > 0)?.layers[0];
  const addBody = async (rel: string) => {
    const size = (await imageSizes([join(root, rel)]))[join(root, rel)];
    if (!size) return;
    const canvas = bodies[0]?.canvas ?? size;
    const layers: PortraitLayer[] = [{path: rel, x: 0, y: Math.max(0, canvas.height - size.height), width: size.width, height: size.height, opacity: 255, role: "base"}];
    setExtraBodies((current) => [...current, {key: partKey(layers), label: bodyLabel(layers), layers, canvas: bodies.length > 0 ? canvas : size, added: true}]);
  };
  const addFace = async (rel: string) => {
    const size = (await imageSizes([join(root, rel)]))[join(root, rel)];
    if (!size) return;
    const layers: PortraitLayer[] = [{path: rel, x: template?.x ?? 0, y: template?.y ?? 0, width: size.width, height: size.height, opacity: 255, role: "expression"}];
    setExtraFaces((current) => [...current, {key: partKey(layers), label: faceLabel(layers), layers, canvas: size, added: true}]);
  };
  const moveFace = (key: string, x: number | undefined, y: number | undefined) => setExtraFaces((current) => current.map((part) => {
    if (part.key !== key) return part;
    const layers = part.layers.map((layer, index) => (index === 0 ? {...layer, x: x ?? layer.x, y: y ?? layer.y} : layer));
    return {...part, key: partKey(layers), layers};
  }));

  const generate = async () => {
    if (selected.length === 0) return;
    setBusy(true);
    const written: string[] = [];
    try {
      const taken = lookupKeys(doc);
      const files = new Set(useProject.getState().files.map((file) => file.path));
      const added: CharacterExpression[] = [];
      for (const {body, face} of selected) {
        const alias = uniqueKey(aliasFor(body, face), taken);
        taken.add(alias);
        const name = uniqueKey(`${doc.displayName} ${alias}`, taken);
        taken.add(name);
        let rel = `${folder.replace(/\/+$/u, "")}/${alias}.pxportrait`;
        for (let counter = 2; files.has(join(root, rel)); counter += 1) rel = `${folder.replace(/\/+$/u, "")}/${alias}-${counter}.pxportrait`;
        files.add(join(root, rel));
        const {text} = await portraitText(combine(body, face));
        await fs.write(join(root, rel), text);
        written.push(join(root, rel));
        added.push({name, aliases: [alias], assetPath: rel});
      }
      await changeCharacter(info.path, (current) => ({...current, expressions: [...current.expressions, ...added]}), {immediate: true});
      await useProject.getState().refreshFiles();
      setChosen(new Set());
      setExtraBodies([]);
      setExtraFaces([]);
      toast(t("variants.generated", {count: added.length}), {
        action: {
          label: t("action.undo"),
          onClick: () => void (async () => {
            undoText(info.path);
            for (const file of written) await fs.trash(file, root).catch(() => undefined);
            await useProject.getState().refreshFiles();
          })(),
        },
      });
    } catch (error) {
      showError(t("error.create", {message: errorText(error)}), error);
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <div className="hairline-b flex h-10 shrink-0 items-center gap-2 px-3">
      <span className="text-2xs text-faint-foreground">{t("variants.summary", {bodies: bodies.length, faces: faces.length, existing: existing.size})}</span>
      <div className="ml-auto flex items-center gap-1.5">
        <div className="w-44"><ImagePicker value={undefined} placeholder={t("variants.addBody")} onCommit={(value) => value && void addBody(value)} /></div>
        <div className="w-44"><ImagePicker value={undefined} placeholder={t("variants.addFace")} onCommit={(value) => value && void addFace(value)} /></div>
      </div>
    </div>
  );

  if (bodies.length === 0 && faces.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {header}
        <EmptyState icon={Grid3x3} title={t("variants.emptyTitle")} description={t("variants.emptyBody")}>
          <Button size="sm" variant="secondary" onClick={() => useCastUi.getState().set({tab: "layers"})}>{t("variants.toLayers")}</Button>
        </EmptyState>
      </div>
    );
  }

  const facePreview = (face: Part) => {
    const layer = face.layers[0];
    if (!layer) return null;
    const absolute = join(root, layer.path);
    return <img src={fileUrl(absolute, versions.get(absolute))} alt="" loading="lazy" className="size-full object-contain" />;
  };
  const bodyPreview = (body: Part) => (
    <PortraitSvg doc={{format: "PrismatiXLayeredPortrait", schemaRevision: 1, width: body.canvas.width, height: body.canvas.height, layers: body.layers}} className="size-full" version={versions} />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header}
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <table className="border-separate border-spacing-1 text-2xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-transparent" />
              {faces.map((face) => (
                <th key={face.key} className="w-14 align-bottom font-normal">
                  <button
                    type="button"
                    onClick={() => toggle(bodies.map((body) => cellKey(body, face)).filter((key) => !existing.has(key)))}
                    className="group flex w-14 flex-col items-center gap-1 text-muted-foreground hover:text-foreground"
                    title={t("variants.toggleColumn")}
                  >
                    <span className={cn("checker size-12 overflow-hidden rounded-md ring-1 ring-white/10", face.added && "ring-blue/60")}>{facePreview(face)}</span>
                    <span className="w-14 truncate font-mono" title={face.label}>{face.label}</span>
                  </button>
                  {face.added && (
                    <div className="mt-1 w-14 space-y-0.5">
                      <NumberInput value={face.layers[0]?.x} unit="x" onCommit={(value) => moveFace(face.key, value, undefined)} />
                      <NumberInput value={face.layers[0]?.y} unit="y" onCommit={(value) => moveFace(face.key, undefined, value)} />
                    </div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bodies.map((body) => (
              <tr key={body.key}>
                <th className="sticky left-0 z-10 pr-2 text-left font-normal">
                  <button
                    type="button"
                    onClick={() => toggle(faces.map((face) => cellKey(body, face)).filter((key) => !existing.has(key)))}
                    className="flex items-center gap-2 text-muted-foreground hover:text-foreground"
                    title={t("variants.toggleRow")}
                  >
                    <span className={cn("checker h-14 w-10 shrink-0 overflow-hidden rounded-md ring-1 ring-white/10", body.added && "ring-blue/60")}>{bodyPreview(body)}</span>
                    <span className="w-24 truncate text-left font-mono" title={body.label}>{body.label}</span>
                  </button>
                </th>
                {faces.map((face) => {
                  const key = cellKey(body, face);
                  const index = existing.get(key);
                  if (index !== undefined) {
                    const expression = doc.expressions[index];
                    return (
                      <td key={key} className="p-0">
                        <button
                          type="button"
                          title={expression?.aliases[0] ?? expression?.name}
                          onClick={() => useCastUi.setState({tab: "expressions", expression: index, multi: []})}
                          className="flex size-14 items-center justify-center rounded-md bg-success/10 text-success ring-1 ring-success/25 hover:bg-success/18"
                        >
                          <Check className="size-4" strokeWidth={2} />
                        </button>
                      </td>
                    );
                  }
                  const on = chosen.has(key);
                  return (
                    <td key={key} className="p-0">
                      <button
                        type="button"
                        onClick={() => toggle([key])}
                        aria-pressed={on}
                        title={aliasFor(body, face)}
                        className={cn(
                          "flex size-14 items-center justify-center rounded-md ring-1 transition-colors",
                          on ? "bg-surface-3 text-foreground ring-edge-hover" : "bg-white/[0.025] text-faint-foreground ring-white/[0.07] hover:bg-white/[0.06]",
                        )}
                      >
                        {on ? <Plus className="size-4" strokeWidth={2} /> : <span className="size-1 rounded-full bg-current" />}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {selected.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold text-foreground">{t("variants.preview", {count: selected.length})}</p>
            <div className="grid gap-2" style={{gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))"}}>
              {selected.slice(0, 60).map(({body, face, key}) => (
                <div key={key} className="overflow-hidden card rounded-lg">
                  <div className="checker relative aspect-[3/4]">
                    <PortraitSvg doc={combine(body, face)} className="size-full" version={versions} />
                    <button type="button" onClick={() => toggle([key], false)} className="absolute top-1 right-1 rounded bg-black/55 p-0.5 text-muted-foreground hover:text-foreground" aria-label={t("action.remove")}>
                      <X className="size-3" strokeWidth={1.75} />
                    </button>
                  </div>
                  <p className="truncate px-1.5 py-1 font-mono text-2xs text-muted-foreground">{aliasFor(body, face)}</p>
                </div>
              ))}
            </div>
            {selected.length > 60 && <p className="mt-2 text-2xs text-faint-foreground">{t("variants.more", {count: selected.length - 60})}</p>}
          </div>
        )}
      </div>
      <div className="hairline-t flex h-12 shrink-0 items-center gap-2 px-3">
        <label className="flex items-center gap-2 text-2xs text-muted-foreground">
          <Checkbox checked={missing.length > 0 && missing.every((key) => chosen.has(key))} onCheckedChange={(checked) => toggle(missing, checked === true)} />
          {t("variants.allMissing", {count: missing.length})}
        </label>
        <span className="ml-3 text-2xs text-faint-foreground">{t("variants.folder")}</span>
        <input value={folder} onChange={(event) => setFolder(event.target.value)} className={cn(inputClass, "w-64 font-mono")} spellCheck={false} />
        <div className="ml-auto flex items-center gap-2">
          {selected.length > 0 && <Pill tone="blue">{selected.length}</Pill>}
          {chosen.size > 0 && <IconButton icon={X} label={t("variants.clear")} onClick={() => setChosen(new Set())} />}
          <Button size="sm" onClick={() => void generate()} disabled={busy || selected.length === 0}>
            {busy ? <Loader2 className="animate-spin" strokeWidth={1.75} /> : <Sparkles strokeWidth={1.75} />}
            {t("variants.generate", {count: selected.length})}
          </Button>
        </div>
      </div>
    </div>
  );
}
