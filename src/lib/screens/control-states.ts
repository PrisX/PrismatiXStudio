// How a control looks in each state, as the Player draws it (engine
// Control::Draw, the UI adapter's button): hover, pressed (held down with the
// pointer over it) and disabled. A state's own colour wins; left out, pressed
// is the hover fill a shade denser and darker (so every styled button answers
// a click) with the hover border and text, and disabled is the control's own
// colours at disabledOpacity. The sketch draws these; the Inspector edits them.
// Pure, so tests hold it to the engine's rule.

import type {JsonValue} from "./model.ts";

export type ControlState = "hover" | "pressed" | "disabled";

/** The layers with hover, pressed and disabled looks. */
export const controlTypes: ReadonlySet<string> = new Set(["Button", "TextureButton", "KeyBindingButton", "WheelBindingButton", "TextField"]);

/** Layers that are held down (pressed): the buttons. */
export const pressableTypes: ReadonlySet<string> = new Set(["Button", "TextureButton", "KeyBindingButton", "WheelBindingButton"]);

/** The style fields of each state's look (Contracts/ui.schema.json appearance). */
export const stateFields = {
  hover: {fill: "hoverBackgroundColor", border: "hoverBorderColor", text: "hoverTextColor"},
  pressed: {fill: "pressedBackgroundColor", border: "pressedBorderColor", text: "pressedTextColor"},
  disabled: {fill: "disabledBackgroundColor", border: "disabledBorderColor", text: "disabledTextColor"},
} as const;

/** The engine's default disabledOpacity (Engine/SDK/Ui.h). */
export const defaultDisabledOpacity = 0.5;

interface Rgba {r: number; g: number; b: number; a: number}

function parse(value: JsonValue | undefined): Rgba | undefined {
  if (typeof value !== "string") return undefined;
  const hex = value.replace(/^#/u, "");
  if (!/^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(hex)) return undefined;
  const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex;
  const channel = (index: number) => Number.parseInt(full.slice(index * 2, index * 2 + 2), 16);
  return {r: channel(0), g: channel(1), b: channel(2), a: full.length === 8 ? channel(3) : 255};
}

function format(color: Rgba): string {
  return `#${[color.r, color.g, color.b, color.a].map((channel) => channel.toString(16).padStart(2, "0").toUpperCase()).join("")}`;
}

/** The pressed fill made from a hover fill: denser and darker (BoxDecoration::PressedShade). */
export function pressedShade(hover: string): string | undefined {
  const color = parse(hover);
  if (!color) return undefined;
  const darker = (channel: number) => Math.trunc((channel * 222 + 127) / 255);
  return format({r: darker(color.r), g: darker(color.g), b: darker(color.b), a: Math.min(255, color.a + Math.trunc(color.a * 4 / 5) + 4)});
}

/** A colour at `opacity` of its alpha, as a disabled control without its own colours is drawn. */
export function dimmed(value: JsonValue | undefined, opacity: number): string | undefined {
  const color = parse(value);
  return color ? format({...color, a: Math.trunc(color.a * opacity)}) : undefined;
}

const given = (value: JsonValue | undefined): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

/** The colours a control is drawn with in `state`: fill (and gradient end), border, text and shadow. */
export function stateLook(style: Record<string, JsonValue>, state: "normal" | ControlState): {fill?: string; gradient?: string; border?: string; text?: string; shadow?: string} {
  const fill = given(style.backgroundColor);
  const gradient = given(style.gradientColor);
  const border = given(style.borderColor);
  const text = given(style.textColor);
  const shadow = given(style.shadowColor);
  const hoverFill = given(style.hoverBackgroundColor);
  const hoverBorder = given(style.hoverBorderColor);
  const hoverText = given(style.hoverTextColor);
  switch (state) {
    case "normal": return {fill, gradient, border, text, shadow};
    case "hover": return {fill: hoverFill ?? fill, gradient: hoverFill ? undefined : gradient, border: hoverBorder ?? border, text: hoverText ?? text, shadow};
    case "pressed": {
      const pressedFill = given(style.pressedBackgroundColor) ?? (hoverFill ? pressedShade(hoverFill) : undefined);
      return {
        fill: pressedFill ?? fill, gradient: pressedFill ? undefined : gradient,
        border: given(style.pressedBorderColor) ?? hoverBorder ?? border,
        text: given(style.pressedTextColor) ?? hoverText ?? text, shadow,
      };
    }
    case "disabled": {
      const opacity = typeof style.disabledOpacity === "number" ? style.disabledOpacity : defaultDisabledOpacity;
      const disabledFill = given(style.disabledBackgroundColor);
      return {
        fill: disabledFill ?? dimmed(fill, opacity), gradient: disabledFill ? undefined : dimmed(gradient, opacity),
        border: given(style.disabledBorderColor) ?? dimmed(border, opacity),
        text: given(style.disabledTextColor) ?? dimmed(text ?? "#FFFFFFE6", opacity),
        shadow: dimmed(shadow, opacity),
      };
    }
  }
}
