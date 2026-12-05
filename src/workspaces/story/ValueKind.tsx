import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";

// How a typed value is stored, shown on the field where it could go either
// way (digits): 數字 or 文字, one click for the other. A value like `007` is
// kept as text, `１０` and `1,000` read as numbers; the author sees which and
// can change it (lib/story/value.ts, lib/story/collections.ts).

export function ValueKindToggle({kind, onFlip}: {kind: "text" | "number"; onFlip(): void}) {
  const t = useT(story);
  const other = t(kind === "number" ? "value.text" : "value.number");
  return (
    <button type="button" onClick={onFlip} title={t("value.flip", {kind: other})} aria-label={t("value.flip", {kind: other})}
      className="h-7 shrink-0 rounded-md border border-edge-strong px-2 text-xs text-muted-foreground hover:text-foreground">
      {t(kind === "number" ? "value.number" : "value.text")}
    </button>
  );
}
