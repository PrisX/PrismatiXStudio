import * as React from "react";
import {ArrowRight, FolderPlus, Plus, Trash2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {useProject} from "@/lib/project/store";
import {isSafePath, patchSetting} from "@/lib/project-settings/manifest";
import {
  confirmationOperations, isCasesRule, kindPattern, optionBinds, optionNamePattern, transitionPresets, uiDataKeyPattern,
  voiceProfilePattern, volumeChannels, type CasesRule, type Confirmation, type PlayerOption, type ProfileCondition,
  type Splash, type TitleBgmRule, type VoiceProfiles,
} from "@/lib/project-settings/player";
import {
  cleanTransitions, duplicateStems, freeRoutePair, musicStem, playerRoutes, routeOverrideProblems, transitionMoments,
  type PresentationTransitions, type RouteOverride, type TransitionMoment, type TransitionPreset,
} from "@/lib/project-settings/player-media";
import {NumberInput, Picker, SwitchInput, TextInput} from "@/components/studio/fields";
import {Segmented} from "@/components/studio/primitives";
import {Slider} from "@/components/ui/slider";
import {Switch} from "@/components/ui/switch";
import {CellInput, Chips, IssueLine, JsonValueEditor, ListEditor, MiniButton, PageHeader, PathPicker, Row, TextButton, useFileOptions} from "@/components/studio/form-bits";
import {ConditionInput, SettingGroup, useSetting} from "./player-parts";
import {direction as directionMessages} from "@/lib/i18n/messages/direction";
import {directionSetting, directionParts, type DirectionPart} from "@/lib/project-settings/direction";

const audioFilter = (_path: string, kind: string) => kind === "audio";
const fontFilter = (_path: string, kind: string) => kind === "font";

export function PlayerSection() {
  const t = useT(messages);
  const manifest = useProject((state) => state.manifest);
  if (!manifest) return null;
  return (
    <div className="pb-10">
      <PageHeader title={t("player.title")} description={t("player.description")} />
      <DirectionGroup />
      <OptionsGroup />
      <ConfirmationsGroup />
      <VolumesGroup />
      <VoiceProfilesGroup />
      <TitleBgmGroup />
      <MusicTracksGroup />
      <SplashesGroup />
      <TransitionsGroup />
      <ProfileUiDataGroup />
      <FontsGroup />
      <SoundsGroup />
      <SavesGroup />
      <OtherSettingsGroup />
    </div>
  );
}

// Automatic direction (engine 923dc056) ------------------------------------------

/** player.direction: one switch for all of it, and its three parts while it is on. */
function DirectionGroup() {
  const t = useT(directionMessages);
  const [value, setValue] = useSetting<unknown>("player.direction");
  const parts = directionParts(value);
  const on = parts.focus || parts.camera || parts.motion;
  const set = (part: DirectionPart | "all", next: boolean) => setValue(directionSetting(parts, part, next));
  return (
    <SettingGroup title={t("settings.title")} description={t("settings.description")} keys={["player.direction"]}>
      <Row label={t("settings.all")} settingKey="player.direction" hint={t("settings.all.hint")}>
        <SwitchInput value={on} onCommit={(next) => set("all", next)} />
      </Row>
      {on && (["focus", "camera", "motion"] as const).map((part) => (
        <Row key={part} label={t(`settings.${part}`)} settingKey={part} hint={t(`settings.${part}.hint`)}>
          <SwitchInput value={parts[part]} onCommit={(next) => set(part, next)} />
        </Row>
      ))}
    </SettingGroup>
  );
}

// Options -----------------------------------------------------------------------

function OptionsGroup() {
  const t = useT(messages);
  const [options = {}, setOptions] = useSetting<Record<string, PlayerOption>>("player.options");
  const entries = Object.entries(options);
  const bindCounts = new Map<string, number>();
  for (const [, option] of entries) if (option.binds) bindCounts.set(option.binds, (bindCounts.get(option.binds) ?? 0) + 1);

  const update = (name: string, change: Partial<PlayerOption> | null, rename?: string) => {
    const next: Record<string, PlayerOption> = {};
    for (const [key, option] of entries) {
      if (key !== name) next[key] = option;
      else if (change !== null) {
        const merged: PlayerOption = {...option, ...change};
        for (const field of Object.keys(merged) as (keyof PlayerOption)[]) if (merged[field] === undefined) delete merged[field];
        next[rename ?? key] = merged;
      }
    }
    setOptions(Object.keys(next).length === 0 ? undefined : next);
  };
  const add = () => {
    let index = entries.length + 1;
    while (`option${index}` in options) index += 1;
    setOptions({...options, [`option${index}`]: {default: 50, min: 0, max: 100}});
  };

  return (
    <SettingGroup
      title={t("player.options")}
      description={t("player.options.description")}
      keys={["player.options"]}
      actions={<TextButton icon={Plus} onClick={add}>{t("player.options.add")}</TextButton>}
    >
      {entries.length === 0 ? (
        <p className="px-3 py-4 text-xs text-faint-foreground">{t("player.options.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[47.5rem] text-sm">
            <thead>
              <tr className="text-left text-xs text-faint-foreground">
                <th className="px-2 py-2 font-medium">{t("player.options.name")}</th>
                <th className="w-20 px-1 py-2 font-medium">{t("player.options.default")}</th>
                <th className="w-20 px-1 py-2 font-medium">{t("player.options.min")}</th>
                <th className="w-20 px-1 py-2 font-medium">{t("player.options.max")}</th>
                <th className="px-1 py-2 font-medium">{t("player.options.choices")}</th>
                <th className="w-44 px-1 py-2 font-medium">{t("player.options.binds")}</th>
                <th className="w-16 px-1 py-2 font-medium">{t("player.options.scale")}</th>
                <th className="w-16 px-1 py-2 font-medium">{t("player.options.offset")}</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {entries.map(([name, option]) => {
                const problems: string[] = [];
                if (!optionNamePattern.test(name)) problems.push(t("player.options.badName"));
                const hasRange = option.min !== undefined || option.max !== undefined;
                const hasChoices = Array.isArray(option.choices) && option.choices.length > 0;
                if (!hasRange && !hasChoices) problems.push(t("player.options.needRange"));
                if (option.min !== undefined && option.max !== undefined && option.min > option.max) problems.push(t("player.options.minMax"));
                if (option.default !== undefined && hasChoices && !option.choices!.includes(option.default)) problems.push(t("player.options.defaultChoice"));
                if (option.default !== undefined && hasRange && ((option.min !== undefined && option.default < option.min) || (option.max !== undefined && option.default > option.max))) problems.push(t("player.options.defaultRange"));
                if (option.binds && (bindCounts.get(option.binds) ?? 0) > 1) problems.push(t("player.options.sharedBind", {binds: option.binds}));
                const int = (value: number | undefined) => (value === undefined ? undefined : Math.round(value));
                return (
                  <React.Fragment key={name}>
                    <tr className="group/row align-middle">
                      <td className="px-1 py-1"><CellInput mono value={name} invalid={!optionNamePattern.test(name)} onCommit={(value) => value && value !== name && !(value in options) && update(name, {}, value)} /></td>
                      <td className="px-1 py-1"><NumberInput value={option.default} onCommit={(value) => update(name, {default: int(value)})} /></td>
                      <td className="px-1 py-1"><NumberInput value={option.min} onCommit={(value) => update(name, {min: int(value)})} /></td>
                      <td className="px-1 py-1"><NumberInput value={option.max} onCommit={(value) => update(name, {max: int(value)})} /></td>
                      <td className="px-1 py-1">
                        <Chips
                          items={(option.choices ?? []).map(String)}
                          validate={(item) => /^-?\d+$/u.test(item)}
                          placeholder="1, 2, 3"
                          onChange={(items) => update(name, {choices: items.length === 0 ? undefined : items.map(Number)})}
                        />
                      </td>
                      <td className="px-1 py-1">
                        <Picker
                          value={option.binds}
                          emptyLabel={t("player.options.noBind")}
                          placeholder={t("player.options.noBind")}
                          options={optionBinds.map((bind) => ({value: bind, label: bind, detail: t(`player.bind.${bind}`), keywords: t(`player.bind.${bind}`)}))}
                          onCommit={(value) => update(name, {binds: value as PlayerOption["binds"]})}
                          className="font-mono"
                        />
                      </td>
                      <td className="px-1 py-1"><NumberInput value={option.scale} step={0.1} placeholder="1" onCommit={(value) => update(name, {scale: value})} /></td>
                      <td className="px-1 py-1"><NumberInput value={option.offset} placeholder="0" onCommit={(value) => update(name, {offset: value})} /></td>
                      <td className="px-1 py-1 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
                        <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => update(name, null)} />
                      </td>
                    </tr>
                    {(option.binds || problems.length > 0) && (
                      <tr>
                        <td colSpan={9} className="px-3 pb-2">
                          {option.binds && (
                            <p className="text-xs text-faint-foreground">
                              {t("player.options.receives", {bind: option.binds, what: t(`player.bind.${option.binds}`)})}
                              {option.default !== undefined && ` · ${t("player.options.effective", {value: option.default * (option.scale ?? 1) + (option.offset ?? 0)})}`}
                            </p>
                          )}
                          {problems.map((problem) => <IssueLine key={problem} level="error">{problem}</IssueLine>)}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </SettingGroup>
  );
}

// Confirmations ----------------------------------------------------------------------

function ConfirmationsGroup() {
  const t = useT(messages);
  const [confirmations = {}, setConfirmations] = useSetting<Record<string, Confirmation>>("player.confirmations");
  const [options = {}] = useSetting<Record<string, PlayerOption>>("player.options");
  const optionNames = Object.keys(options);
  const write = (operation: string, value: Confirmation | null) => {
    const next = {...confirmations};
    if (value === null) delete next[operation];
    else next[operation] = value;
    setConfirmations(Object.keys(next).length === 0 ? undefined : next);
  };
  return (
    <SettingGroup title={t("player.confirmations")} description={t("player.confirmations.description")} keys={["player.confirmations"]}>
      <div className="divide-y divide-white/[0.04]">
        {confirmationOperations.map((operation) => {
          const entry = confirmations[operation];
          const listed = entry !== undefined;
          const missingOption = entry?.dontAskOption && !optionNames.includes(entry.dontAskOption);
          return (
            <div key={operation} className="grid grid-cols-[minmax(10.625rem,13.75rem)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 px-3 py-1.5">
              <label className="flex items-center gap-2">
                <Switch checked={listed} onCheckedChange={(on) => write(operation, on ? {} : null)} className="scale-90" />
                <span className="min-w-0">
                  <span className="block font-mono text-xs text-foreground">{operation}</span>
                  <span className="block truncate text-xs text-faint-foreground">{t(`player.confirm.${operation}`)}</span>
                </span>
              </label>
              {listed ? (
                <>
                  <div>
                    <TextInput
                      mono
                      value={entry.kind}
                      placeholder={t("player.confirmations.kind", {operation})}
                      onCommit={(value) => write(operation, {...entry, kind: value.trim() || undefined})}
                    />
                    {entry.kind && !kindPattern.test(entry.kind) && <IssueLine level="error">{t("player.confirmations.badKind")}</IssueLine>}
                  </div>
                  <div>
                    <Picker
                      value={entry.dontAskOption}
                      emptyLabel={t("player.confirmations.alwaysAsk")}
                      placeholder={t("player.confirmations.alwaysAsk")}
                      allowCustom
                      options={optionNames.map((name) => ({value: name, label: name}))}
                      onCommit={(value) => write(operation, {...entry, dontAskOption: value})}
                      className="font-mono"
                    />
                    {missingOption && <IssueLine level="error">{t("player.confirmations.undeclared", {option: entry.dontAskOption!})}</IssueLine>}
                  </div>
                </>
              ) : (
                <span className="col-span-2 text-xs text-faint-foreground">{t("player.confirmations.runsAtOnce")}</span>
              )}
            </div>
          );
        })}
      </div>
    </SettingGroup>
  );
}

// Volumes and voices ---------------------------------------------------------------------

function VolumesGroup() {
  const t = useT(messages);
  const [volumes, setVolumes] = useSetting<Partial<Record<typeof volumeChannels[number], number>>>("player.defaultVolumes");
  const write = (channel: typeof volumeChannels[number], value: number | undefined) => {
    const next = {...volumes};
    if (value === undefined) delete next[channel];
    else next[channel] = Math.max(0, Math.min(100, value));
    setVolumes(Object.keys(next).length === 0 ? undefined : next);
  };
  return (
    <SettingGroup title={t("player.volumes")} description={t("player.volumes.description")} keys={["player.defaultVolumes"]}>
      {volumeChannels.map((channel) => {
        const value = volumes?.[channel];
        return (
          <Row key={channel} label={t(`player.volume.${channel}`)} settingKey={channel}>
            <div className="flex items-center gap-3">
              <Slider
                value={[value ?? 100]}
                min={0}
                max={100}
                step={1}
                onValueChange={([next]) => write(channel, next)}
                className={cn("flex-1", value === undefined && "opacity-50")}
              />
              <NumberInput value={value} min={0} max={100} unit="%" placeholder={t("player.volume.engine")} onCommit={(next) => write(channel, next)} className="w-28" />
            </div>
          </Row>
        );
      })}
    </SettingGroup>
  );
}

function VoiceProfilesGroup() {
  const t = useT(messages);
  const [profiles, setProfiles] = useSetting<VoiceProfiles>("player.voiceProfiles");
  const ids = profiles?.ids ?? [];
  const prefixes = Object.entries(profiles?.fallbackByFilePrefix ?? {});
  const write = (next: VoiceProfiles) => {
    const cleaned: VoiceProfiles = {...next};
    if (!cleaned.ids || cleaned.ids.length === 0) delete cleaned.ids;
    if (!cleaned.fallbackByFilePrefix || Object.keys(cleaned.fallbackByFilePrefix).length === 0) delete cleaned.fallbackByFilePrefix;
    setProfiles(Object.keys(cleaned).length === 0 ? undefined : cleaned);
  };
  const setPrefix = (index: number, prefix: string | null, profile?: string) => {
    const entries = [...prefixes];
    if (prefix === null) entries.splice(index, 1);
    else entries[index] = [prefix, profile ?? entries[index]?.[1] ?? ids[0] ?? "other"];
    write({...profiles, fallbackByFilePrefix: Object.fromEntries(entries)});
  };
  return (
    <SettingGroup title={t("player.voices")} description={t("player.voices.description")} keys={["player.voiceProfiles"]}>
      <Row label={t("player.voices.ids")} settingKey="ids" hint={t("player.voices.ids.hint")}>
        <Chips items={ids} validate={(item) => voiceProfilePattern.test(item)} placeholder="hikari, guide, other" onChange={(items) => write({...profiles, ids: items})} />
      </Row>
      <Row label={t("player.voices.prefixes")} settingKey="fallbackByFilePrefix" hint={t("player.voices.prefixes.hint")}>
        <div className="space-y-1">
          {prefixes.map(([prefix, profile], index) => (
            <div key={`${prefix}-${index}`} className="flex items-center gap-1.5">
              <CellInput mono value={prefix} placeholder="npc_" onCommit={(value) => value && setPrefix(index, value)} className="w-40" />
              <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
              <Picker value={profile} allowCustom options={ids.map((id) => ({value: id, label: id}))} onCommit={(value) => value && setPrefix(index, prefix, value)} className="flex-1 font-mono" />
              <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => setPrefix(index, null)} />
            </div>
          ))}
          <TextButton icon={Plus} onClick={() => setPrefix(prefixes.length, `prefix${prefixes.length + 1}_`)}>{t("player.voices.addPrefix")}</TextButton>
        </div>
      </Row>
    </SettingGroup>
  );
}

// Title music --------------------------------------------------------------------------

function TitleBgmGroup() {
  const t = useT(messages);
  // Always a list of rules (one track is a list of one rule without a condition).
  const [titleBgm, setTitleBgm] = useSetting<TitleBgmRule[]>("player.titleBgm");
  const rules = Array.isArray(titleBgm) ? titleBgm : [];
  const oneTrack = rules.length === 0 || (rules.length === 1 && rules[0]!.when === undefined);
  const [wantRules, setWantRules] = React.useState(false);
  const mode = !oneTrack || wantRules ? "rules" : "single";
  const single = oneTrack ? rules[0]?.path : undefined;
  const writeRules = (next: TitleBgmRule[]) => setTitleBgm(next.length === 0 ? undefined : next);
  return (
    <SettingGroup title={t("player.titleBgm")} description={t("player.titleBgm.description")} keys={["player.titleBgm"]}>
      <Row label={t("player.titleBgm.mode")} settingKey="player.titleBgm">
        <Segmented
          value={mode}
          options={[{value: "single", label: t("player.titleBgm.single")}, {value: "rules", label: t("player.titleBgm.rules")}]}
          onChange={(next) => {
            if (next === mode) return;
            setWantRules(next === "rules");
            if (next === "single" && !oneTrack) {
              const last = rules.at(-1)?.path;
              writeRules(last ? [{path: last}] : []);
            }
          }}
        />
      </Row>
      {mode === "single" ? (
        <Row label={t("player.titleBgm.track")} hint={t("player.titleBgm.track.hint")} warning={single !== undefined && !isSafePath(single) ? t("common.unsafePath") : undefined}>
          <PathPicker value={single} filter={audioFilter} emptyLabel={t("common.none")} onCommit={(value) => writeRules(value ? [{path: value}] : [])} />
        </Row>
      ) : (
        <div className="space-y-1.5 p-3">
          <p className="text-xs text-faint-foreground">{t("player.titleBgm.rules.hint")}</p>
          {rules.map((rule, index) => (
            <div key={index} className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1.3fr)_1.75rem] items-start gap-2">
              <span className="pt-1.5 text-right font-mono text-xs text-faint-foreground">{index + 1}</span>
              <ConditionInput
                value={rule.when}
                placeholder={t("player.titleBgm.always")}
                onCommit={(when) => writeRules(rules.map((item, other) => (other === index ? (when === undefined ? {path: item.path} : {...item, when}) : item)))}
              />
              <PathPicker value={rule.path} filter={audioFilter} onCommit={(path) => path && writeRules(rules.map((item, other) => (other === index ? {...item, path} : item)))} />
              <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => writeRules(rules.filter((_, other) => other !== index))} />
            </div>
          ))}
          {rules.length > 0 && rules.at(-1)?.when !== undefined && <IssueLine level="warning">{t("player.titleBgm.noFallback")}</IssueLine>}
          <TextButton icon={Plus} onClick={() => writeRules([...rules, {path: rules.at(-1)?.path ?? "Assets/Music/title.ogg"}])}>{t("player.titleBgm.addRule")}</TextButton>
        </div>
      )}
    </SettingGroup>
  );
}

// Music room -----------------------------------------------------------------------------

const maxMusicTracks = 256;

function MusicTracksGroup() {
  const t = useT(messages);
  const [tracks = [], setTracks] = useSetting<string[]>("player.musicTracks");
  const audioOptions = useFileOptions(audioFilter);
  const duplicates = duplicateStems(tracks);
  const write = (next: string[]) => setTracks(next.length === 0 ? undefined : next.slice(0, maxMusicTracks));
  // Folders holding audio, for adding a whole soundtrack at once.
  const folders = React.useMemo(() => {
    const byFolder = new Map<string, string[]>();
    for (const {value} of audioOptions) {
      const folder = value.includes("/") ? value.slice(0, value.lastIndexOf("/")) : ".";
      byFolder.set(folder, [...(byFolder.get(folder) ?? []), value]);
    }
    return byFolder;
  }, [audioOptions]);
  const addFolder = (folder: string | undefined) => {
    const files = folder ? folders.get(folder) : undefined;
    if (files) write([...tracks, ...files.filter((file) => !tracks.includes(file))]);
  };
  return (
    <SettingGroup title={t("player.music")} description={t("player.music.description")} keys={["player.musicTracks"]}>
      <Row label={t("player.music.tracks")} settingKey="player.musicTracks" hint={t("player.music.hint")} wide>
        <div className="space-y-1">
          <ListEditor
            items={tracks}
            addOptions={audioOptions}
            max={maxMusicTracks}
            addPlaceholder={t("player.music.add")}
            empty={t("player.music.empty")}
            label={(item) => {
              const slash = item.lastIndexOf("/");
              return (
                <>
                  {item.slice(slash + 1)}
                  {slash > 0 && <span className="ml-2 text-faint-foreground">{item.slice(0, slash)}</span>}
                </>
              );
            }}
            validate={(item) => {
              if (!isSafePath(item)) return t("common.unsafePath");
              const stem = musicStem(item);
              return duplicates.has(stem) ? t("player.music.duplicateStem", {stem}) : null;
            }}
            onChange={write}
          />
          {tracks.length < maxMusicTracks && folders.size > 0 && (
            <Picker
              value={undefined}
              options={[...folders].map(([folder, files]) => ({value: folder, label: folder, detail: t("player.music.folderCount", {count: files.length})}))}
              onCommit={addFolder}
              placeholder={t("player.music.addFolder")}
              renderValue={() => (
                <span className="flex items-center gap-1.5 text-faint-foreground">
                  <FolderPlus className="size-3" /> {t("player.music.addFolder")}
                </span>
              )}
            />
          )}
        </div>
      </Row>
    </SettingGroup>
  );
}

// Startup screens ------------------------------------------------------------------------

function SplashesGroup() {
  const t = useT(messages);
  const [splashes = [], setSplashes] = useSetting<Splash[]>("player.splashes");
  const [titleVoices = [], setTitleVoices] = useSetting<string[]>("player.titleVoiceVariants");
  const manifest = useProject((state) => state.manifest);
  const routeSources = Object.values(manifest?.uiEntryPoints ?? {});
  const audioOptions = useFileOptions(audioFilter);
  const write = (index: number, change: Partial<Splash> | null) => {
    const next = splashes.flatMap((splash, other) => {
      if (other !== index) return [splash];
      if (change === null) return [];
      const merged = {...splash, ...change};
      for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key];
      return [merged];
    });
    setSplashes(next.length === 0 ? undefined : next);
  };
  return (
    <SettingGroup
      title={t("player.splashes")}
      description={t("player.splashes.description")}
      keys={["player.splashes", "player.titleVoiceVariants"]}
      actions={<TextButton icon={Plus} onClick={() => setSplashes([...splashes, {scene: routeSources[0] ?? "Content/UI/Logo.tsx", minimumDuration: 3, skippable: true}])}>{t("player.splashes.add")}</TextButton>}
    >
      {splashes.length === 0 && <p className="px-3 py-3 text-xs text-faint-foreground">{t("player.splashes.empty")}</p>}
      {splashes.map((splash, index) => {
        const registered = routeSources.includes(splash.scene);
        return (
          <div key={index} className="space-y-2 px-3 py-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-faint-foreground">#{index + 1}</span>
              <PathPicker
                value={splash.scene}
                filter={(path) => /\.(tsx|pxui)$/u.test(path)}
                onCommit={(value) => value && write(index, {scene: value})}
                className="flex-1"
              />
              <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => write(index, null)} />
            </div>
            {!registered && <IssueLine level="error">{t("player.splashes.unregistered")}</IssueLine>}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 lg:grid-cols-4">
              <MiniField label={t("player.splashes.minimumDuration")}>
                <NumberInput value={splash.minimumDuration} min={0} step={0.1} unit="s" onCommit={(value) => write(index, {minimumDuration: value})} />
              </MiniField>
              <MiniField label={t("player.splashes.audioDelay")}>
                <NumberInput value={splash.audioDelay} min={0} step={0.1} unit="s" onCommit={(value) => write(index, {audioDelay: value})} />
              </MiniField>
              <MiniField label={t("player.splashes.transition")}>
                <Picker
                  value={splash.transitionPreset}
                  emptyLabel={t("common.default")}
                  placeholder={t("common.default")}
                  options={transitionPresets.map((preset) => ({value: preset, label: preset}))}
                  onCommit={(value) => write(index, {transitionPreset: value as Splash["transitionPreset"]})}
                />
              </MiniField>
              <MiniField label={t("player.splashes.transitionDuration")}>
                <NumberInput value={splash.transitionDuration} min={0} max={10} step={0.05} unit="s" onCommit={(value) => write(index, {transitionDuration: value})} />
              </MiniField>
              <MiniField label={t("player.splashes.skippable")}>
                <SwitchInput value={splash.skippable} onCommit={(value) => write(index, {skippable: value})} />
              </MiniField>
              <MiniField label={t("player.splashes.skipAfter")}>
                <NumberInput value={splash.skipAllowedAfter} min={0} step={0.1} unit="s" onCommit={(value) => write(index, {skipAllowedAfter: value})} />
              </MiniField>
              <MiniField label={t("player.splashes.enter")}>
                <TextInput mono value={splash.enterAnimation} onCommit={(value) => write(index, {enterAnimation: value.trim() || undefined})} />
              </MiniField>
              <MiniField label={t("player.splashes.exit")}>
                <TextInput mono value={splash.exitAnimation} onCommit={(value) => write(index, {exitAnimation: value.trim() || undefined})} />
              </MiniField>
            </div>
            <MiniField label={t("player.splashes.audio")}>
              <ListEditor
                items={splash.audioVariants ?? (splash.audio ? [splash.audio] : [])}
                addOptions={audioOptions}
                addPlaceholder={t("player.splashes.addAudio")}
                onChange={(items) => write(index, items.length <= 1
                  ? {audio: items[0], audioVariants: undefined}
                  : {audio: undefined, audioVariants: items})}
              />
            </MiniField>
          </div>
        );
      })}
      <Row label={t("player.titleVoices")} settingKey="player.titleVoiceVariants" hint={t("player.titleVoices.hint")}>
        <ListEditor items={titleVoices} addOptions={audioOptions} addPlaceholder={t("player.splashes.addAudio")} onChange={(items) => setTitleVoices(items.length === 0 ? undefined : items)} />
      </Row>
    </SettingGroup>
  );
}

function MiniField({label, children}: {label: React.ReactNode; children: React.ReactNode}) {
  return (
    <div className="min-w-0 space-y-1">
      <span className="block text-xs text-faint-foreground">{label}</span>
      {children}
    </div>
  );
}

// Screen transitions ------------------------------------------------------------------------

function TransitionsGroup() {
  const t = useT(messages);
  const [transitions = {}, setTransitions] = useSetting<PresentationTransitions>("player.presentationTransitions");
  const manifest = useProject((state) => state.manifest);
  const routes = playerRoutes(manifest?.uiEntryPoints);
  const overrides = transitions.routeOverrides ?? [];
  const problems = routeOverrideProblems(overrides, routes);
  const presetOptions = transitionPresets.map((preset) => ({value: preset, label: preset}));
  const routeOptions = routes.map((route) => ({value: route, label: route}));
  const write = (change: Partial<PresentationTransitions>) => setTransitions(cleanTransitions({...transitions, ...change}));
  const writeOverride = (index: number, change: Partial<RouteOverride> | null) => write({
    routeOverrides: overrides.flatMap((item, other) => (other !== index ? [item] : change === null ? [] : [{...item, ...change}])),
  });
  const problemText = (problem: NonNullable<typeof problems[number]>) =>
    problem.kind === "unknown" ? t("player.transitions.unknownRoute", {route: problem.route})
      : problem.kind === "same" ? t("player.transitions.sameRoute") : t("player.transitions.duplicate");
  return (
    <SettingGroup title={t("player.transitions")} description={t("player.transitions.description")} keys={["player.presentationTransitions"]}>
      {transitionMoments.map((moment: TransitionMoment) => {
        const fallback = moment === "load" ? t("player.transitions.sameAsRoute") : t("common.default");
        return (
          <Row key={moment} label={t(`player.transitions.${moment}`)} settingKey={`${moment}Preset`} hint={t(`player.transitions.${moment}.hint`)}>
            <div className="flex items-center gap-2">
              <Picker
                value={transitions[`${moment}Preset`]}
                emptyLabel={fallback}
                placeholder={fallback}
                options={presetOptions}
                onCommit={(value) => write({[`${moment}Preset`]: value as TransitionPreset | undefined})}
                className="flex-1"
              />
              <NumberInput
                value={transitions[`${moment}Duration`]}
                min={0}
                max={10}
                step={0.05}
                unit="s"
                placeholder={fallback}
                onCommit={(value) => write({[`${moment}Duration`]: value === undefined ? undefined : Math.max(0, Math.min(10, value))})}
                className="w-28"
              />
            </div>
          </Row>
        );
      })}
      <Row label={t("player.transitions.overrides")} settingKey="routeOverrides" hint={t("player.transitions.overrides.hint")} wide>
        <div className="space-y-1.5">
          {overrides.map((item, index) => (
            <div key={index}>
              <div className="grid grid-cols-[minmax(0,1fr)_0.875rem_minmax(0,1fr)_minmax(0,1fr)_6rem_1.75rem] items-center gap-1.5">
                <Picker value={item.from} allowCustom options={routeOptions} onCommit={(value) => value && writeOverride(index, {from: value})} className="font-mono" />
                <ArrowRight className="size-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                <Picker value={item.to} allowCustom options={routeOptions} onCommit={(value) => value && writeOverride(index, {to: value})} className="font-mono" />
                <Picker value={item.preset} options={presetOptions} onCommit={(value) => value && writeOverride(index, {preset: value as TransitionPreset})} />
                <NumberInput value={item.duration} min={0} max={10} step={0.05} unit="s" onCommit={(value) => value !== undefined && writeOverride(index, {duration: Math.max(0, Math.min(10, value))})} />
                <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => writeOverride(index, null)} />
              </div>
              {problems[index] && <IssueLine level="error">{problemText(problems[index])}</IssueLine>}
            </div>
          ))}
          <TextButton
            icon={Plus}
            onClick={() => write({routeOverrides: [...overrides, {...freeRoutePair(overrides, routes), preset: transitions.routePreset ?? "crossfade", duration: transitions.routeDuration ?? 0.3}]})}
          >
            {t("player.transitions.addOverride")}
          </TextButton>
        </div>
      </Row>
    </SettingGroup>
  );
}

// Progress-dependent UI data ---------------------------------------------------------------

function ProfileUiDataGroup() {
  const t = useT(messages);
  const [rules = {}, setRules] = useSetting<Record<string, ProfileCondition | CasesRule>>("player.profileUiData");
  const entries = Object.entries(rules);
  const write = (key: string, value: ProfileCondition | CasesRule | null, rename?: string) => {
    const next: Record<string, ProfileCondition | CasesRule> = {};
    for (const [name, rule] of entries) {
      if (name !== key) next[name] = rule;
      else if (value !== null) next[rename ?? name] = value;
    }
    setRules(Object.keys(next).length === 0 ? undefined : next);
  };
  const add = () => {
    let index = entries.length + 1;
    while (`title.flag${index}` in rules) index += 1;
    setRules({...rules, [`title.flag${index}`]: "clear_a"});
  };
  return (
    <SettingGroup
      title={t("player.profileUi")}
      description={t("player.profileUi.description")}
      keys={["player.profileUiData"]}
      actions={<TextButton icon={Plus} onClick={add}>{t("player.profileUi.add")}</TextButton>}
    >
      {entries.length === 0 && <p className="px-3 py-3 text-xs text-faint-foreground">{t("player.profileUi.empty")}</p>}
      {entries.map(([key, rule]) => {
        const cases = isCasesRule(rule);
        return (
          <div key={key} className="space-y-2 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <CellInput mono value={key} invalid={!uiDataKeyPattern.test(key)} onCommit={(value) => value && value !== key && !(value in rules) && write(key, rule, value)} className="w-56" />
              <Segmented
                size="xs"
                value={cases ? "cases" : "flag"}
                options={[{value: "flag", label: t("player.profileUi.flag")}, {value: "cases", label: t("player.profileUi.cases")}]}
                onChange={(next) => {
                  if (next === "cases" && !cases) write(key, {cases: [{when: rule as ProfileCondition, value: 1}], default: 0});
                  if (next === "flag" && cases) write(key, (rule as CasesRule).cases[0]?.when ?? "flag");
                }}
              />
              <span className="flex-1 truncate text-xs text-faint-foreground">
                {cases ? t("player.profileUi.casesBinds", {key}) : t("player.profileUi.flagBinds", {key})}
              </span>
              <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => write(key, null)} />
            </div>
            {!cases ? (
              <ConditionInput value={rule as ProfileCondition} onCommit={(value) => write(key, value ?? "flag")} />
            ) : (
              <div className="space-y-1 pl-4">
                {(rule as CasesRule).cases.map((item, index) => (
                  <div key={index} className="grid grid-cols-[minmax(0,1fr)_6rem_1.75rem] items-start gap-2">
                    <ConditionInput
                      value={item.when}
                      onCommit={(when) => when !== undefined && write(key, {...(rule as CasesRule), cases: (rule as CasesRule).cases.map((other, at) => (at === index ? {...other, when} : other))})}
                    />
                    <NumberInput value={item.value} unit="=" onCommit={(value) => write(key, {...(rule as CasesRule), cases: (rule as CasesRule).cases.map((other, at) => (at === index ? {...other, value: Math.round(value ?? 0)} : other))})} />
                    <MiniButton
                      icon={Trash2}
                      tone="danger"
                      label={t("ui.remove")}
                      disabled={(rule as CasesRule).cases.length <= 1}
                      onClick={() => write(key, {...(rule as CasesRule), cases: (rule as CasesRule).cases.filter((_, at) => at !== index)})}
                    />
                  </div>
                ))}
                <div className="flex items-center gap-2">
                  <TextButton icon={Plus} onClick={() => write(key, {...(rule as CasesRule), cases: [...(rule as CasesRule).cases, {when: "flag", value: (rule as CasesRule).cases.length + 1}]})}>{t("player.profileUi.addCase")}</TextButton>
                  <span className="ml-auto text-xs text-faint-foreground">{t("player.profileUi.default")}</span>
                  <NumberInput
                    value={(rule as CasesRule).default}
                    placeholder="0"
                    onCommit={(value) => {
                      const next: CasesRule = {...(rule as CasesRule)};
                      if (value === undefined) delete next.default;
                      else next.default = Math.round(value);
                      write(key, next);
                    }}
                    className="w-24"
                  />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </SettingGroup>
  );
}

// Fonts, sounds, saves -------------------------------------------------------------------------

function FontsGroup() {
  const t = useT(messages);
  const [uiFont, setUiFont] = useSetting<string>("player.uiFont");
  const [fonts = [], setFonts] = useSetting<string[]>("player.fonts");
  const fontOptions = useFileOptions(fontFilter);
  return (
    <SettingGroup title={t("player.fonts")} description={t("player.fonts.description")} keys={["player.uiFont", "player.fonts"]}>
      <Row label={t("player.uiFont")} settingKey="player.uiFont" hint={t("player.uiFont.hint")}>
        <PathPicker value={uiFont} filter={fontFilter} emptyLabel={t("common.default")} placeholder={t("common.default")} onCommit={setUiFont} />
      </Row>
      <Row label={t("player.fontList")} settingKey="player.fonts" hint={t("player.fontList.hint")}>
        <ListEditor items={fonts} addOptions={fontOptions} max={64} addPlaceholder={t("player.fontList.add")} onChange={(items) => setFonts(items.length === 0 ? undefined : items)} />
      </Row>
    </SettingGroup>
  );
}

function SoundsGroup() {
  const t = useT(messages);
  const [hover, setHover] = useSetting<string>("player.uiHoverSound");
  const [activate, setActivate] = useSetting<string>("player.uiActivateSound");
  const [cancel, setCancel] = useSetting<string>("player.uiCancelSound");
  return (
    <SettingGroup title={t("player.sounds")} description={t("player.sounds.description")} keys={["player.uiHoverSound", "player.uiActivateSound", "player.uiCancelSound"]}>
      <Row label={t("player.sound.hover")} settingKey="player.uiHoverSound" hint={t("player.sound.hover.hint")}>
        <PathPicker value={hover} filter={audioFilter} emptyLabel={t("common.none")} placeholder={t("common.none")} onCommit={setHover} />
      </Row>
      <Row label={t("player.sound.activate")} settingKey="player.uiActivateSound" hint={t("player.sound.activate.hint")}>
        <PathPicker value={activate} filter={audioFilter} emptyLabel={t("common.none")} placeholder={t("common.none")} onCommit={setActivate} />
      </Row>
      <Row label={t("player.sound.cancel")} settingKey="player.uiCancelSound" hint={t("player.sound.cancel.hint")}>
        <PathPicker value={cancel} filter={audioFilter} emptyLabel={t("common.none")} placeholder={t("common.none")} onCommit={setCancel} />
      </Row>
    </SettingGroup>
  );
}

/** The engine's default for player.rollbackStepsInSaves. */
const defaultRollbackSteps = 24;

function SavesGroup() {
  const t = useT(messages);
  const [layout, setLayout] = useSetting<{pages?: number; slotsPerPage?: number; firstSlot?: number}>("player.saveLayout");
  const [touch, setTouch] = useSetting<"auto" | "on" | "off">("player.touchProfile");
  // How many rollback steps a save keeps (engine docs/shipping.md "Rolling back after a load"): 0 to 64, 24 when unset.
  const [rollback, setRollback] = useSetting<number>("player.rollbackStepsInSaves");
  const write = (key: "pages" | "slotsPerPage" | "firstSlot", value: number | undefined) => {
    const next = {...layout};
    if (value === undefined) delete next[key];
    else next[key] = Math.round(value);
    setLayout(Object.keys(next).length === 0 ? undefined : next);
  };
  return (
    <SettingGroup title={t("player.saves")} description={t("player.saves.description")} keys={["player.saveLayout", "player.touchProfile", "player.rollbackStepsInSaves"]}>
      <Row label={t("player.saves.pages")} settingKey="pages" hint={t("player.saves.pages.hint")}>
        <NumberInput value={layout?.pages} min={1} max={100} className="w-32" onCommit={(value) => write("pages", value)} />
      </Row>
      <Row label={t("player.saves.slots")} settingKey="slotsPerPage" hint={t("player.saves.slots.hint")}>
        <NumberInput value={layout?.slotsPerPage} min={1} max={32} className="w-32" onCommit={(value) => write("slotsPerPage", value)} />
      </Row>
      <Row label={t("player.saves.first")} settingKey="firstSlot" hint={t("player.saves.first.hint")}>
        <NumberInput value={layout?.firstSlot} min={0} max={999} className="w-32" onCommit={(value) => write("firstSlot", value)} />
      </Row>
      <Row label={t("player.saves.rollback")} settingKey="player.rollbackStepsInSaves" hint={t("player.saves.rollback.hint")}>
        <NumberInput
          value={rollback}
          min={0}
          max={64}
          placeholder={String(defaultRollbackSteps)}
          unit={t("player.saves.rollback.unit")}
          className="w-32"
          onCommit={(value) => setRollback(value === undefined || Math.round(value) === defaultRollbackSteps ? undefined : Math.min(64, Math.max(0, Math.round(value))))}
        />
      </Row>
      <Row label={t("player.touch")} settingKey="player.touchProfile" hint={t("player.touch.hint")}>
        <Segmented
          value={touch ?? "auto"}
          options={[{value: "auto", label: t("player.touch.auto")}, {value: "on", label: t("common.on")}, {value: "off", label: t("common.off")}]}
          onChange={(value) => setTouch(value === "auto" ? undefined : value)}
        />
      </Row>
    </SettingGroup>
  );
}

const coveredKeys = new Set([
  "player.options", "player.confirmations", "player.defaultVolumes", "player.voiceProfiles", "player.titleBgm",
  "player.splashes", "player.titleVoiceVariants", "player.profileUiData", "player.uiFont",
  "player.fonts", "player.uiHoverSound", "player.uiActivateSound", "player.uiCancelSound", "player.saveLayout",
  "player.touchProfile", "player.rollbackStepsInSaves", "authoring.actionContract", "player.musicTracks", "player.presentationTransitions",
  "player.direction",
]);

/** Every other `settings` key, edited as JSON. */
function OtherSettingsGroup() {
  const t = useT(messages);
  const manifest = useProject((state) => state.manifest);
  const settings = (manifest?.settings ?? {}) as Record<string, unknown>;
  const others = Object.keys(settings).filter((key) => !coveredKeys.has(key));
  const [newKey, setNewKey] = React.useState("");
  const known = ["player.uiData", "player.textureBudgetMiB", "player.navigation", "authoring.uiContract"];
  return (
    <SettingGroup title={t("player.other")} description={t("player.other.description")} keys={[]}>
      {others.map((key) => (
        <Row key={key} label={<code className="font-mono">{key}</code>} wide>
          <OtherValue settingKey={key} value={settings[key]} />
        </Row>
      ))}
      <div className="flex items-center gap-2 px-3 py-2.5">
        <Picker
          value={newKey || undefined}
          allowCustom
          placeholder={t("player.other.addKey")}
          options={known.filter((key) => !(key in settings)).map((key) => ({value: key, label: key}))}
          onCommit={(value) => setNewKey(value ?? "")}
          className="flex-1 font-mono"
        />
        <TextButton icon={Plus} disabled={!newKey || newKey in settings} onClick={() => {
          void patchSetting(newKey, {});
          setNewKey("");
        }}>{t("ui.add")}</TextButton>
      </div>
    </SettingGroup>
  );
}

function OtherValue({settingKey, value}: {settingKey: string; value: unknown}) {
  const lines = JSON.stringify(value, null, 2)?.split(/\n/u).length ?? 1;
  const height = Math.min(260, Math.max(64, lines * 19 + 20));
  return <JsonValueEditor value={value} height={height} onCommit={(next) => void patchSetting(settingKey, next)} />;
}
