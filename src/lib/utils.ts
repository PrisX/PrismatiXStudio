import {clsx, type ClassValue} from "clsx";
import {extendTailwindMerge} from "tailwind-merge";

// The Studio's own type sizes (styles/globals.css): without them `text-meta`
// would read as a colour and be dropped next to `text-muted-foreground`.
const twMerge = extendTailwindMerge({extend: {theme: {text: ["meta", "prose"]}}});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Whether a key press belongs to an input method (choosing a Chinese or
 * Japanese candidate) rather than to the page. WebKit (the macOS window) ends
 * the composition before the confirming Enter arrives, so `isComposing` is
 * already false then; its keyCode is still 229.
 */
export function isImeKey(event: {nativeEvent?: {isComposing?: boolean}; isComposing?: boolean; keyCode: number}): boolean {
  return (event.nativeEvent?.isComposing ?? event.isComposing ?? false) || event.keyCode === 229;
}
