import * as React from "react";
import {Loader2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useProject, join} from "@/lib/project/store";
import {imageSize} from "@/lib/motion/client";
import {identifierPattern, serializeMotion} from "@/lib/motion/model";
import {sampleMotion} from "@/lib/motion/sample";
import {buildTemplate, templateIds, type TemplateId} from "@/lib/motion/templates";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {inputClass} from "@/components/studio/fields";
import {ImagePicker, useMotionT, useProjectImages, useResolution} from "../shared";
import {useMotionUi} from "../state";

// Creating a clip from a template. Each template is a complete clip the
// author can play immediately; the chosen image becomes its main layer.

function TemplatePreview({template}: {template: TemplateId}) {
  const [time, setTime] = React.useState(0);
  React.useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setTime(((now - start) / 1000) % 2.2);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  const doc = React.useMemo(() => buildTemplate(template, {id: "preview", canvas: {width: 160, height: 90}, imageSize: {width: 60, height: template === "characterBounce" ? 80 : 40}}), [template]);
  const pose = sampleMotion(doc, Math.min(time, doc.loop ? time : doc.duration));
  return (
    <svg viewBox="0 0 160 90" className="block w-full rounded-[5px] bg-black/60">
      {pose.drawOrder.map((index) => {
        const layer = pose.layers[index]!;
        if (layer.layer.kind === "group" || !layer.visible) return null;
        const {a, b, c, d, tx, ty} = layer.transform;
        return (
          <rect key={index} width={layer.layer.width} height={layer.layer.height} rx={template === "characterBounce" ? 10 : 4}
            transform={`matrix(${a} ${b} ${c} ${d} ${tx} ${ty})`} opacity={layer.opacity} fill="oklch(0.74 0.13 275 / 0.85)" />
        );
      })}
    </svg>
  );
}

export function NewClipDialog({open, onOpenChange, initialTemplate}: {open: boolean; onOpenChange(open: boolean): void; initialTemplate?: TemplateId}) {
  const t = useMotionT();
  const root = useProject((state) => state.root);
  const files = useProject((state) => state.files);
  const images = useProjectImages();
  const resolution = useResolution();
  const [template, setTemplate] = React.useState<TemplateId>(initialTemplate ?? "fadeInLogo");
  const [id, setId] = React.useState("");
  const [image, setImage] = React.useState<string | undefined>();
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    setTemplate(initialTemplate ?? "fadeInLogo");
    setId("");
    setImage(images.find((item) => !/room|hill|bg|background/iu.test(item.value))?.value ?? images[0]?.value);
  }, [open, initialTemplate]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = id.trim() || `${template === "empty" ? "motion" : template.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}`;
  const path = root ? join(root, "Content/Motion", `${name}.pxmotion`) : "";
  const exists = files.some((file) => file.path === path);
  const error = !identifierPattern.test(name) ? t("new.badId") : exists ? t("new.exists") : null;

  const create = async () => {
    if (!root || error) return;
    setBusy(true);
    try {
      const size = image ? await imageSize(join(root, image)) : null;
      const doc = buildTemplate(template, {id: name, canvas: resolution, image, imageSize: size ?? undefined});
      useProject.getState().setText(path, serializeMotion(doc), {immediate: true});
      await useProject.getState().saveAll();
      await useProject.getState().refreshFiles();
      useMotionUi.getState().openClip(path);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="glass-strong max-w-2xl border-white/10 bg-popover">
        <DialogHeader>
          <DialogTitle className="text-sm">{t("new.title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("new.description")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-5 gap-2">
          {templateIds.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTemplate(item)}
              className={cn("flex flex-col gap-1.5 rounded-lg p-1.5 text-left ring-1 ring-white/10 transition-colors hover:bg-white/[0.05]", template === item && "bg-iris/10 ring-iris/60")}
            >
              <TemplatePreview template={item} />
              <span className="px-0.5 text-xs text-foreground">{t(`template.${item}`)}</span>
              <span className="px-0.5 text-2xs leading-snug text-faint-foreground">{t(`template.${item}.hint`)}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5">
            <span className="text-xs text-muted-foreground">{t("new.name")}</span>
            <input
              autoFocus
              value={id}
              placeholder={name}
              spellCheck={false}
              onChange={(event) => setId(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) void create();
              }}
              className={cn(inputClass, "h-8 font-mono", error && "border-danger/60")}
            />
            <p className={cn("text-2xs", error ? "text-danger" : "text-faint-foreground")}>{error ?? `Content/Motion/${name}.pxmotion`}</p>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs text-muted-foreground">{t("new.image")}</span>
            <ImagePicker value={image} options={images} onCommit={setImage} allowNone={template === "empty"} />
            <p className="text-2xs text-faint-foreground">{t("new.imageHint")}</p>
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>{t("action.cancel")}</Button>
          <Button size="sm" onClick={() => void create()} disabled={busy || !!error || !root}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t("new.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
