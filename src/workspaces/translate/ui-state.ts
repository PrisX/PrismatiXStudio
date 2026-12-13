import {create} from "zustand";
import type {UnitState} from "@/lib/l10n/engine";

export type TranslateTab = "overview" | "translate";
export type UnitFilter = UnitState | "all";

/** What the Languages workspace shows; kept while other workspaces are open. */
export const useTranslateUi = create<{
  tab: TranslateTab;
  filter: UnitFilter;
  /** A Story or UI file's lines only ("" for all). */
  file: string;
  query: string;
  /** A line to show and edit (from a problem of a translator's file). */
  focus: {id: string} | null;
}>(() => ({tab: "overview", filter: "missing", file: "", query: "", focus: null}));
