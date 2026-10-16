// Control names the stock Player looks up in each route, and the runtime
// types it expects (authoring-sdk/src/player-ui-contract.ts `namedNodes`,
// which the SDK does not export per route; the bridge's contract returns the
// flat list from playerLookupNames for drift checks).

const labels = ["Label", "RichTextLabel"];
const any: string[] = [];
const saveLoad = {Slots: ["GridView"], SlotButton: ["Button", "TextureButton"], SaveLoadConfirm: any, SaveLoadError: any, SlotComment: ["LineEdit"]};

export const playerNamesByRoute: Record<string, Record<string, string[]>> = {
  hud: {
    Speaker: labels, Dialogue: labels, NVLText: labels, ModeState: labels, ChapterNotice: labels, MusicNotice: labels,
    SkipHint: labels, Choices: ["VBoxContainer"], NoticePanel: ["EdgeRevealContainer"], EdgeToolbar: ["EdgeRevealContainer"],
    ChapterNumber: ["SpriteText"], ChapterBanner: any, ChoiceList: any, Face: ["TextureRect"], NVLPanel: any, ADVPanel: any,
    MessageWindow: any, DockArea: any, TextInput: ["LineEdit"],
  },
  save: saveLoad,
  load: saveLoad,
  settings: {
    Master: ["Slider"], BGM: ["Slider"], SE: ["Slider"], Voice: ["Slider"], TextSpeed: ["Slider"], Fullscreen: ["CheckBox"],
    HighContrast: ["CheckBox"], ReducedMotion: ["CheckBox"], SelfVoicing: ["CheckBox"], SkipRead: ["CheckBox"],
    Language: ["OptionButton"], MuteMasterLabel: labels, MuteBGMLabel: labels, MuteSELabel: labels, MuteVoiceLabel: labels,
  },
  gallery: {Items: ["GridView"]},
  backlog: {Entries: ["ListView"]},
  flowchart: {scenejumpButton: ["Button", "TextureButton"], FlowSelectedItem: labels, FlowSelectedHeading: labels, FlowSelectedDetails: labels},
  music: {MusicVolume: ["Slider"]},
  extra: {MusicVolume: ["Slider"]},
};

/** Found in whichever route is showing. */
export const anyRouteNames: Record<string, string[]> = {ConfirmDialog: any, DialogYes: any, TitleConfirm: any, SystemConfirm: any};
export const playerNamePrefixes = ["VoiceProfile_", "VoiceProfileValue_", "VoiceProfileMute_", "Slot"];

/** Whether the Player looks this control up by name on `route`. */
export function playerName(route: string | undefined, name: string): {types: string[]} | null {
  const routeNames = route ? playerNamesByRoute[route] : undefined;
  const types = routeNames?.[name] ?? anyRouteNames[name];
  if (types) return {types};
  if (route && ["save", "load"].includes(route) && name.startsWith("Slot") && /^Slot\d+$/u.test(name)) return {types: []};
  if (route === "settings" && playerNamePrefixes.slice(0, 3).some((prefix) => name.startsWith(prefix))) return {types: []};
  return null;
}

/** What the Player does with a named control, for the inspector hint. */
export const playerNameRoles: Record<string, string> = {
  Speaker: "speaker", Dialogue: "dialogue", NVLText: "nvl", ModeState: "mode", ChapterNotice: "chapter", MusicNotice: "music",
  Choices: "choices", ChoiceList: "choiceList", MessageWindow: "window", ADVPanel: "window", NVLPanel: "nvlPanel", DockArea: "dock",
  TextInput: "textInput", ConfirmDialog: "confirm", DialogYes: "dialogYes", Slots: "slots", SlotButton: "slotButton",
  SlotComment: "slotComment", Entries: "entries", Items: "galleryItems", Face: "face",
  Master: "volume", BGM: "volume", SE: "volume", Voice: "volume", TextSpeed: "textSpeed",
};

/** Runtime type a Studio node lowers to, to check a required name's type. */
export function runtimeTypeOf(type: string, props: Record<string, unknown>): string {
  switch (type) {
    case "Group": return "Control";
    case "VBox": return "VBoxContainer";
    case "HBox": return "HBoxContainer";
    case "Grid": case "ItemsGrid": return "GridView";
    case "ItemsList": return "ListView";
    case "ItemsPlaced": return "PlacedItemsView";
    case "Text": return "Label";
    case "RichTextLabel": return "RichTextLabel";
    case "Button": return "Button";
    case "TextureButton": case "KeyBindingButton": case "WheelBindingButton": return "TextureButton";
    case "Image": return "TextureRect";
    case "ColorRect": return "ColorRect";
    case "Motion": return "MotionRect";
    case "SpriteText": return "SpriteText";
    case "Slider": return "Slider";
    case "TextField": return "LineEdit";
    case "Toggle": case "Radio": case "Modal": return "Control";
    default: return typeof props.runtimeType === "string" ? props.runtimeType : "Control";
  }
}
