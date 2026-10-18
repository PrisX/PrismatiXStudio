// The library's three visual styles. Every screen of a style draws from the
// same few tokens, so a title, a HUD and a save screen of one style read as
// one game:
//
//   noir   clean dark minimal: near-black, white at a few opacities, hairlines
//   paper  soft light: warm paper, ink, a sepia accent, gentle shadows
//   glass  glassy modern: deep indigo, frosted panels, the prism's colours

import type {ButtonLook, Surface} from "./kit.ts";

export type StyleId = "noir" | "paper" | "glass";
export const styleIds: StyleId[] = ["noir", "paper", "glass"];

export interface Style {
  id: StyleId;
  /** Full-screen backdrop of menus shown without the game behind. */
  backdrop: {color: string; gradient?: string};
  /** Dims the game under in-game menus (save, settings, backlog). */
  scrim: string;
  /** Strong text, secondary text, hints. */
  ink: string;
  muted: string;
  faint: string;
  /** Hairline rules and quiet borders. */
  line: string;
  accent: string;
  /** Cards and dialogs. */
  panel: Surface;
  /** A panel's inset well: list rows, empty slots. */
  well: Surface;
  /** The message window. */
  window: Surface;
  /** The speaker's name plate (text colour is the plate's text). */
  plate: Surface;
  primary: Surface;
  secondary: Surface;
  /** Text-only buttons: menus and quick menus. */
  quiet: Surface;
  choice: Surface;
  field: Surface;
  /** Slider skin folder under Content/UI/Library/. */
  skin: string;
  radius: number;
}

const noir: Style = {
  id: "noir",
  backdrop: {color: "#0A0A0BFF", gradient: "#141417FF"},
  scrim: "#09090BEB",
  ink: "#EDEDEDFF",
  muted: "#A1A1A6FF",
  faint: "#FFFFFF5C",
  line: "#FFFFFF1F",
  accent: "#EDEDEDFF",
  panel: {backgroundColor: "#111113F7", cornerRadius: 12, borderWidth: 1, borderColor: "#FFFFFF1F", shadowColor: "#000000B3", shadowBlur: 60, shadowOffsetY: 24},
  well: {backgroundColor: "#FFFFFF08", cornerRadius: 10, borderWidth: 1, borderColor: "#FFFFFF14", hoverBackgroundColor: "#FFFFFF12", hoverBorderColor: "#FFFFFF4D"},
  window: {backgroundColor: "#0A0A0B00", gradientColor: "#0A0A0BF2", gradientDirection: "vertical"},
  plate: {backgroundColor: "#00000000", textColor: "#EDEDEDFF"},
  primary: {backgroundColor: "#EDEDEDFF", hoverBackgroundColor: "#FFFFFFFF", cornerRadius: 8, textColor: "#0A0A0BFF", hoverTextColor: "#000000FF"},
  secondary: {backgroundColor: "#00000000", hoverBackgroundColor: "#FFFFFF0F", cornerRadius: 8, borderWidth: 1, borderColor: "#FFFFFF2E",
    hoverBorderColor: "#FFFFFF66", textColor: "#EDEDEDFF", hoverTextColor: "#FFFFFFFF"},
  quiet: {backgroundColor: "#00000000", hoverBackgroundColor: "#FFFFFF0D", cornerRadius: 6, textColor: "#A1A1A6FF", hoverTextColor: "#FFFFFFFF"},
  choice: {backgroundColor: "#111113E6", hoverBackgroundColor: "#1C1C20F2", cornerRadius: 10, borderWidth: 1, borderColor: "#FFFFFF24",
    hoverBorderColor: "#FFFFFF80", textColor: "#EDEDEDFF", hoverTextColor: "#FFFFFFFF"},
  field: {backgroundColor: "#FFFFFF0A", cornerRadius: 8, borderWidth: 1, borderColor: "#FFFFFF29", textColor: "#EDEDEDFF"},
  skin: "Noir",
  radius: 12,
};

const paper: Style = {
  id: "paper",
  backdrop: {color: "#F4EFE7FF", gradient: "#E9E1D4FF"},
  scrim: "#F2ECE3F2",
  ink: "#2B2521FF",
  muted: "#6F635AFF",
  faint: "#2B252170",
  line: "#2B25211F",
  accent: "#A0714BFF",
  panel: {backgroundColor: "#FBF8F3FF", cornerRadius: 16, borderWidth: 1, borderColor: "#2B25211A", shadowColor: "#5A46322E", shadowBlur: 48, shadowOffsetY: 16},
  well: {backgroundColor: "#FFFFFFB3", cornerRadius: 12, borderWidth: 1, borderColor: "#2B25211A", hoverBackgroundColor: "#FFFFFFFF", hoverBorderColor: "#A0714B99"},
  window: {backgroundColor: "#FBF8F3EB", cornerRadius: 18, borderWidth: 1, borderColor: "#2B25211A", shadowColor: "#3A2A1C33", shadowBlur: 40, shadowOffsetY: 12},
  plate: {backgroundColor: "#A0714BFF", cornerRadius: 999, textColor: "#FFFBF5FF"},
  primary: {backgroundColor: "#2B2521FF", hoverBackgroundColor: "#46392FFF", cornerRadius: 999, textColor: "#FBF8F3FF", hoverTextColor: "#FFFFFFFF"},
  secondary: {backgroundColor: "#FFFFFF80", hoverBackgroundColor: "#FFFFFFFF", cornerRadius: 999, borderWidth: 1, borderColor: "#2B252133",
    hoverBorderColor: "#A0714BCC", textColor: "#2B2521FF", hoverTextColor: "#2B2521FF"},
  quiet: {backgroundColor: "#00000000", hoverBackgroundColor: "#2B25210D", cornerRadius: 999, textColor: "#6F635AFF", hoverTextColor: "#2B2521FF"},
  choice: {backgroundColor: "#FBF8F3F2", hoverBackgroundColor: "#FFFFFFFF", cornerRadius: 999, borderWidth: 1, borderColor: "#2B252126",
    hoverBorderColor: "#A0714BFF", textColor: "#2B2521FF", hoverTextColor: "#7A5232FF"},
  field: {backgroundColor: "#FFFFFFFF", cornerRadius: 10, borderWidth: 1, borderColor: "#2B252133", textColor: "#2B2521FF"},
  skin: "Paper",
  radius: 16,
};

const glass: Style = {
  id: "glass",
  backdrop: {color: "#0B1026FF", gradient: "#211A4DFF"},
  scrim: "#0B1026E0",
  ink: "#F5F7FFFF",
  muted: "#C3CAEBFF",
  faint: "#E6EAFF73",
  line: "#FFFFFF24",
  accent: "#9FD8FFFF",
  panel: {backgroundColor: "#FFFFFF14", cornerRadius: 22, borderWidth: 1, borderColor: "#FFFFFF33", shadowColor: "#05081A99", shadowBlur: 64, shadowOffsetY: 24},
  well: {backgroundColor: "#FFFFFF0D", cornerRadius: 16, borderWidth: 1, borderColor: "#FFFFFF1F", hoverBackgroundColor: "#FFFFFF1F", hoverBorderColor: "#9FD8FFB3"},
  window: {backgroundColor: "#141A3DD9", gradientColor: "#0F1430E6", gradientDirection: "vertical", cornerRadius: 26, borderWidth: 1, borderColor: "#FFFFFF2E",
    shadowColor: "#05081A99", shadowBlur: 48, shadowOffsetY: 16},
  plate: {backgroundColor: "#C3B2FFFF", gradientColor: "#7FD6EEFF", gradientDirection: "horizontal", cornerRadius: 999, textColor: "#0B1026FF"},
  primary: {backgroundColor: "#C3B2FFFF", gradientColor: "#7FD6EEFF", gradientDirection: "horizontal", hoverBackgroundColor: "#E3DBFFFF",
    cornerRadius: 14, textColor: "#0B1026FF", hoverTextColor: "#05081AFF"},
  secondary: {backgroundColor: "#FFFFFF14", hoverBackgroundColor: "#FFFFFF29", cornerRadius: 14, borderWidth: 1, borderColor: "#FFFFFF33",
    hoverBorderColor: "#9FD8FFCC", textColor: "#F5F7FFFF", hoverTextColor: "#FFFFFFFF"},
  quiet: {backgroundColor: "#00000000", hoverBackgroundColor: "#FFFFFF17", cornerRadius: 12, textColor: "#C3CAEBFF", hoverTextColor: "#FFFFFFFF"},
  choice: {backgroundColor: "#151B40E6", hoverBackgroundColor: "#262E63F2", cornerRadius: 18, borderWidth: 1, borderColor: "#FFFFFF33",
    hoverBorderColor: "#9FD8FFFF", textColor: "#F5F7FFFF", hoverTextColor: "#FFFFFFFF", shadowColor: "#05081A80", shadowBlur: 24, shadowOffsetY: 8},
  field: {backgroundColor: "#FFFFFF12", cornerRadius: 12, borderWidth: 1, borderColor: "#FFFFFF38", textColor: "#F5F7FFFF"},
  skin: "Glass",
  radius: 22,
};

export const styles: Record<StyleId, Style> = {noir, paper, glass};

export const look = (surface: Surface, size: number, align?: "Left" | "Center"): ButtonLook => ({surface, size, align});
