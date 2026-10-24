import {create} from "zustand";
import {app} from "@/lib/host/bridge";
import {defaultView, readView, type Density, type EditorView} from "@/lib/story/editor-view";

// The Story editor's column width and density for this user, kept in their
// Studio settings (~/.prismatix-studio/settings.json, beside the recent
// projects) so every project opens the same way. Read once, written a moment
// after the last change (a drag writes once it settles).

const settingsKey = "storyEditor";

interface ViewState extends EditorView {
  loaded: boolean;
  setWidth(width: number | null): void;
  setDensity(density: Density): void;
}

let timer: ReturnType<typeof setTimeout> | undefined;

function persist() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const {width, density} = useEditorView.getState();
    void app.readSettings()
      .then((settings) => app.writeSettings({...settings, [settingsKey]: {width, density}}))
      .catch(() => undefined);
  }, 400);
}

export const useEditorView = create<ViewState>((set) => ({
  ...defaultView,
  loaded: false,
  setWidth(width) {
    set({width, loaded: true});
    persist();
  },
  setDensity(density) {
    set({density, loaded: true});
    persist();
  },
}));

let loading: Promise<void> | null = null;

/** Loads the stored preference once (the editor shows the defaults until then). */
export function loadEditorView(): Promise<void> {
  loading ??= app.readSettings()
    .then((settings) => {
      // A change made before the settings arrived wins.
      if (useEditorView.getState().loaded) return;
      useEditorView.setState({...readView(settings[settingsKey]), loaded: true});
    })
    .catch(() => useEditorView.setState({loaded: true}));
  return loading;
}
