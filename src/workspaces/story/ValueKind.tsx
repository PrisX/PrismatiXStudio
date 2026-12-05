import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";

// How a typed value is stored, shown on the field where it could go either
// way (digits): 整數 or 小數 (a decimal point makes it a decimal: `1.0` is
// one, as the engine reads a default since bfd31802) or 文字, one click for
// text or back. A value like `007` is kept as text, `１０` and `1,000` read as
// numbers; the author sees which and can change it (lib/story/value.ts,
// lib/story/collections.ts).

export function ValueKindToggle({kind, value, onFlip}: {kind: "text" | "number"; value?: string; onFlip(): void}) {
  const t = useT(story);
  const decimal = kind === "number" && value !== undefined && /\./u.test(value);
  const other = t(kind === "number" ? "value.text" : "value.number");
  const label = kind === "text" ? t("value.text") : value === undefined ? t("value.number") : decimal ? t("value.decimal") : t("value.integer");
  return (
    <button type="button" onClick={onFlip} title={t("value.flip", {kind: other})} aria-label={`${label} · ${t("value.flip", {kind: other})}`}
      className="h-7 shrink-0 rounded-md border border-edge-strong px-2 text-xs text-muted-foreground hover:text-foreground">
      {label}
    </button>
  );
}
