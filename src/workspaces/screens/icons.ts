import {
  AppWindow, ArrowDown, ArrowUp, Box, BringToFront, SendToBack, CaseSensitive, CircleDot, Clapperboard, Columns3, Frame, Grid3x3, Image, Images, Keyboard, LayoutGrid,
  List, ListOrdered, Mouse, PaintBucket, RectangleHorizontal, Rows3, SlidersHorizontal, TextCursorInput, TextQuote, ToggleRight,
  Type, type LucideIcon,
} from "lucide-react";
import type {NodeType} from "@/lib/screens/model";

export const nodeIcons: Record<NodeType, LucideIcon> = {
  Group: Frame, VBox: Rows3, HBox: Columns3, Grid: LayoutGrid, Control: Box,
  Text: Type, RichTextLabel: TextQuote, Button: RectangleHorizontal, TextureButton: Images,
  KeyBindingButton: Keyboard, WheelBindingButton: Mouse,
  Image, ColorRect: PaintBucket, Motion: Clapperboard, SpriteText: CaseSensitive,
  Slider: SlidersHorizontal, Toggle: ToggleRight, Radio: CircleDot, TextField: TextCursorInput,
  ItemsGrid: Grid3x3, ItemsList: List, ItemsPlaced: ListOrdered, Modal: AppWindow,
};

/** Layer order commands (top to bottom as menus list them), with their shortcuts. */
export const arrangeCommands = [
  ["front", "mod+shift+]", BringToFront], ["forward", "mod+]", ArrowUp], ["backward", "mod+[", ArrowDown], ["back", "mod+shift+[", SendToBack],
] as const;
