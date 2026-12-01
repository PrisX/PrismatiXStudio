import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {compact, record, type JsonValue} from "@/lib/screens/model";
import {
  autoItalic, darker, gradientValue, isEffectColor, maxFauxBold, maxFauxItalic, maxOutlineSize, maxShadowBlur, shadowDefaults, textGradientOf,
} from "@/lib/screens/text-effects";
import {Field, NumberInput, SwitchInput} from "@/components/studio/fields";
import {Segmented} from "@/components/studio/primitives";
import {ColorField} from "./fields";

// The text effects as inspector fields: outline, drop shadow, gradient fill,
// faux bold and faux italic. The Screens inspector edits a Text's props with
// them and the Cast edits a character's nameStyle, which takes the same forms.

export type TextEffectKey = "outlineSize" | "outlineColor" | "textShadow" | "textGradient" | "bold" | "italic";
export type TextEffectValues = Partial<Record<TextEffectKey, JsonValue | undefined>>;

const indent = "pl-[6rem]";

export function TextEffectFields({values, onChange, fillColor, outline = true}: {
  values: TextEffectValues;
  /** `coalesce` merges a run of edits to one field (dragging a number) into one undo step. */
  onChange(key: TextEffectKey, value: JsonValue | undefined, coalesce?: boolean): void;
  /** The text colour a new gradient starts from. */
  fillColor?: string;
  outline?: boolean;
}) {
  const t = useT(screens);
  const shadow = record(values.textShadow);
  const gradient = textGradientOf(values.textGradient);
  const setShadow = (part: string, value: JsonValue | undefined) => shadow && onChange("textShadow", compact({...shadow, [part]: value}) as JsonValue, part !== "color");
  return (
    <>
      {outline && (
        <Field label={t("text.outline")}>
          <div className="grid grid-cols-[4rem_1fr] gap-1.5">
            <NumberInput value={typeof values.outlineSize === "number" ? values.outlineSize : undefined} placeholder="0" min={0} max={maxOutlineSize}
              onCommit={(value) => onChange("outlineSize", value, true)} />
            <ColorField value={values.outlineColor} onCommit={(value) => onChange("outlineColor", value)} />
          </div>
        </Field>
      )}
      <Field label={t("text.shadow")}>
        <ColorField value={shadow?.color} onCommit={(value) => onChange("textShadow", value ? compact({...(shadow ?? {}), color: value}) as JsonValue : undefined)} />
      </Field>
      {shadow && (
        <div className={`grid grid-cols-3 gap-1.5 ${indent}`}>
          <NumberInput value={typeof shadow.x === "number" ? shadow.x : undefined} placeholder={String(shadowDefaults.x)} unit="x" onCommit={(value) => setShadow("x", value)} />
          <NumberInput value={typeof shadow.y === "number" ? shadow.y : undefined} placeholder={String(shadowDefaults.y)} unit="y" onCommit={(value) => setShadow("y", value)} />
          <NumberInput value={typeof shadow.blur === "number" ? shadow.blur : undefined} placeholder={String(shadowDefaults.blur)} unit={t("look.blur")} min={0} max={maxShadowBlur}
            onCommit={(value) => setShadow("blur", value)} />
        </div>
      )}
      <Field label={t("text.gradient")} hint={gradient ? t("text.gradientHint") : undefined}>
        <div className="flex items-center gap-1.5">
          <SwitchInput value={!!gradient} onCommit={(on) => {
            const from = isEffectColor(fillColor) ? fillColor : "#FFFFFFFF";
            onChange("textGradient", on ? [from, darker(from)] : undefined);
          }} />
          {gradient && (
            <Segmented
              size="xs"
              value={gradient.direction}
              options={[{value: "vertical", label: t("look.vertical")}, {value: "horizontal", label: t("look.horizontal")}]}
              onChange={(direction) => onChange("textGradient", gradientValue({...gradient, direction}))}
            />
          )}
        </div>
      </Field>
      {gradient && (
        <div className={`grid grid-cols-2 gap-1.5 ${indent}`}>
          <ColorField value={gradient.from} onCommit={(value) => value && onChange("textGradient", gradientValue({...gradient, from: value}))} />
          <ColorField value={gradient.to} onCommit={(value) => value && onChange("textGradient", gradientValue({...gradient, to: value}))} />
        </div>
      )}
      <FauxField
        label={t("text.bold")}
        hint={t("text.boldHint")}
        value={values.bold}
        unit="px"
        min={0}
        max={maxFauxBold}
        step={0.5}
        custom={1}
        onChange={(value, coalesce) => onChange("bold", value, coalesce)}
      />
      <FauxField
        label={t("text.italic")}
        value={values.italic}
        unit="°"
        min={-maxFauxItalic}
        max={maxFauxItalic}
        step={1}
        custom={autoItalic}
        onChange={(value, coalesce) => onChange("italic", value, coalesce)}
      />
    </>
  );
}

/** Off / auto (`true`) / a number, for faux bold and italic. */
function FauxField({label, hint, value, unit, min, max, step, custom, onChange}: {
  label: string;
  hint?: string;
  value: JsonValue | undefined;
  unit: string;
  min: number;
  max: number;
  step: number;
  /** The number a switch to "custom" starts at. */
  custom: number;
  onChange(value: JsonValue | undefined, coalesce?: boolean): void;
}) {
  const t = useT(screens);
  const mode = value === true ? "auto" : typeof value === "number" ? "custom" : "off";
  return (
    <Field label={label} hint={mode === "off" ? undefined : hint}>
      <div className="flex items-center gap-1.5">
        <Segmented
          size="xs"
          value={mode}
          options={[{value: "off", label: t("text.effectOff")}, {value: "auto", label: t("text.effectAuto")}, {value: "custom", label: t("text.effectCustom")}]}
          onChange={(next) => onChange(next === "auto" ? true : next === "custom" ? custom : undefined)}
        />
        {typeof value === "number" && (
          <NumberInput value={value} unit={unit} min={min} max={max} step={step} className="w-16 shrink-0" onCommit={(next) => onChange(next ?? custom, true)} />
        )}
      </div>
    </Field>
  );
}
