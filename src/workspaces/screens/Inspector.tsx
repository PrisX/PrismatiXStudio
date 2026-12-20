import {useCallback, useEffect, useMemo, useState, type ReactNode} from "react";
import {useScannedVariables} from "./variable-data";
import {placeLabel, placeNames, placeOfName, stockSlot} from "@/lib/screens/ui-slots";
import {slotLocale} from "./PlacesSection";
import {useStoryData} from "@/lib/variables/store";
import {shownName} from "./layer-label";
import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter,
  AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, ArrowDownToLine, ArrowUpToLine,
  CircleCheck, CircleDashed, FoldVertical, Link2, Scan, ShieldCheck, TriangleAlert, Unlink2,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useProject} from "@/lib/project/store";
import {SpeakerOverrides} from "./SpeakerOverrides";
import {useScreenContract, uiDataOf} from "@/lib/screens/client";
import {useScreenEditor} from "@/lib/screens/editor";
import {controlTypes, pressableTypes, stateFields, stateLook, type ControlState} from "@/lib/screens/control-states";
import {union, type Rect} from "@/lib/screens/layout";
import {imageSize, imageSizes} from "@/lib/cast/host";
import {fitTypes} from "@/lib/screens/text-fit";
import {keepsAspect, maxContentPadding, nodeName, nodeSpecs, paddingSides, pair, record, str, type JsonValue, type Props, type StudioDocument, type StudioNode} from "@/lib/screens/model";
import {fileUrl} from "@/lib/host/bridge";
import {VariableSection} from "./VariableSection";
import {MenuRowSection} from "./MenuRowSection";
import {screenActions} from "@/lib/i18n/messages/screen-actions";
import {align, arrange, arrangeable, distribute, setAnchor, setProps, setRects, type AlignEdge} from "@/lib/screens/ops";
import {playerName, playerNameRoles, playerNamesByRoute, runtimeTypeOf} from "@/lib/screens/player-names";
import type {Box, ResolvedScene} from "@/lib/screens/resolve";
import {isHudScreen} from "@/lib/screens/hud-states";
import {hasWayOut} from "@/lib/screens/hud-checks";
import {
  allowedRoles, applyRole, bandIssues, derivedRole, isTopLayer, layerBand, layerCondition, layerRole, layerSection, putInBand, roleDrift, swapPartner,
  type LayerRole,
} from "@/lib/screens/layer-roles";
import {useActionCatalog} from "@/lib/screens/use-action-catalog";
import {builtinInputActions} from "@/lib/project-settings/game";
import {Field, NumberInput, Picker, SwitchInput, TextInput, inputClass} from "@/components/studio/fields";
import {IconButton, Pill, Section, Segmented, ShortcutKeys} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {OpenExternalButton} from "@/components/studio/open-external";
import {arrangeCommands, nodeIcons} from "./icons";
import {AnimationSection} from "./AnimationSection";
import {ScreenAnimationSection} from "./ScreenAnimationSection";
import type {PlaybackContext, ScreenClips} from "@/lib/screens/screen-motion";
import {
  ColorField, ConditionField, DataPathField, FileField, Hint, ImagePathField, PairField, RectField, SidesField, conditionItemFields, itemFieldsFor,
} from "./fields";
import {ActionField, type ActionValue} from "./ActionField";
import {facePadding, opaqueRows, type OpaqueRows} from "./opaque-bounds";
import {TextEffectFields, type TextEffectKey} from "./TextEffects";
import {RoleBadge} from "./layer-ui";

const textEffectKeys: TextEffectKey[] = ["outlineSize", "outlineColor", "textShadow", "textGradient", "bold", "italic"];

const mixed = Symbol("mixed");
type Value = JsonValue | undefined | typeof mixed;

/** Props shared by every selected node; differing values are `mixed`. */
function commonProps(nodes: StudioNode[]): Record<string, Value> {
  const keys = new Set(nodes.flatMap((node) => Object.keys(node.props)));
  const result: Record<string, Value> = {};
  for (const key of keys) {
    const first = JSON.stringify(nodes[0]!.props[key]);
    result[key] = nodes.every((node) => JSON.stringify(node.props[key]) === first) ? nodes[0]!.props[key] : mixed;
  }
  return result;
}

const val = <T extends JsonValue>(value: Value, guard: (input: unknown) => input is T): T | undefined => (value !== mixed && guard(value) ? value : undefined);
const isNum = (value: unknown): value is number => typeof value === "number";
const isStr = (value: unknown): value is string => typeof value === "string";
const isBool = (value: unknown): value is boolean => typeof value === "boolean";

interface EditApi {
  ids: string[];
  props: Record<string, Value>;
  style: Record<string, Value>;
  set(key: string, value: JsonValue | undefined, coalesce?: boolean): void;
  setStyle(key: string, value: JsonValue | undefined, coalesce?: boolean): void;
  patch(change: (props: Props, node: StudioNode) => Props, key?: string): void;
}

function useEditApi(nodes: StudioNode[]): EditApi {
  const update = useScreenEditor((state) => state.update);
  const ids = nodes.map((node) => node.id);
  const props = commonProps(nodes);
  const style = commonProps(nodes.map((node) => ({...node, props: (record(node.props.style) ?? {}) as Props})));
  const key = ids.join(",");
  return {
    ids, props, style,
    set: (name, value, coalesce) => update((doc) => setProps(doc, ids, (current) => ({...current, [name]: value})), {coalesce: coalesce ? `${key}:${name}` : undefined}),
    setStyle: (name, value, coalesce) => update((doc) => setProps(doc, ids, (current) => {
      const next = {...(record(current.style) ?? {}), [name]: value} as Record<string, JsonValue | undefined>;
      for (const entry of Object.keys(next)) if (next[entry] === undefined) delete next[entry];
      return {...current, style: Object.keys(next).length > 0 ? next as JsonValue : undefined};
    }), {coalesce: coalesce ? `${key}:style.${name}` : undefined}),
    patch: (change, name) => update((doc) => setProps(doc, ids, change), {coalesce: name ? `${key}:${name}` : undefined}),
  };
}

function MixedNote({value}: {value: Value}) {
  const t = useT(screens);
  return value === mixed ? <span className="text-xs text-faint-foreground italic">{t("field.mixed")}</span> : null;
}

export function Inspector({doc, scene, route, editable, routes, tsxPath, studioPath, playback, clips, restore, notice}: {
  /** Gives a customised built-in screen back to the Player (asks first). */
  restore?: ReactNode;
  /** Said above the selected control's fields (what its code decides, on a hand-written screen). */
  notice?: ReactNode;
  doc: StudioDocument;
  scene: ResolvedScene;
  route?: string;
  editable: boolean;
  routes: string[];
  tsxPath: string;
  studioPath?: string;
  /** How the Player shows the screen, and the clips it plays by itself. */
  playback: PlaybackContext;
  clips: ScreenClips;
}) {
  const selection = useScreenEditor((state) => state.selection);
  const boxes = selection.map((id) => scene.byId.get(id)).filter((box): box is Box => !!box);
  if (boxes.length === 0) return <ScreenInspector doc={doc} scene={scene} route={route} editable={editable} tsxPath={tsxPath} studioPath={studioPath} playback={playback} clips={clips} restore={restore} />;
  return (
    <>
      {notice}
      <NodeInspector key={selection.join(",")} boxes={boxes} doc={doc} scene={scene} route={route} editable={editable} routes={routes} playback={playback} clips={clips} />
    </>
  );
}

function NodeInspector({boxes, doc, scene, route, editable, routes, playback, clips}: {
  boxes: Box[];
  doc: StudioDocument;
  scene: ResolvedScene;
  route?: string;
  editable: boolean;
  routes: string[];
  playback: PlaybackContext;
  clips: ScreenClips;
}) {
  const t = useT(screens);
  const nodes = boxes.map((box) => box.node);
  const edit = useEditApi(nodes);
  const single = boxes.length === 1 ? boxes[0]! : null;
  const types = new Set(nodes.map((node) => node.type));
  const type = types.size === 1 ? nodes[0]!.type : null;
  const spec = type ? nodeSpecs[type] : null;
  const allText = nodes.every((node) => nodeSpecs[node.type].text);
  const Icon = type ? nodeIcons[type] : null;
  const settings = useProject((state) => state.manifest?.settings);
  const uiData = useMemo(() => uiDataOf(settings as Record<string, unknown> | undefined), [settings]);
  const extensionData = useScreenContract((state) => state.contract.extensionData);
  const scannedVariables = useScannedVariables();
  const {meta: variableMeta, catalogues} = useStoryData();
  // A list's catalogue's own fields (price, weight…): item.fields.<name> in its item design.
  const catalogueFields = useCallback((name: string) => {
    const variable = scannedVariables.find((candidate) => candidate.name.normalize("NFKC") === name.normalize("NFKC"));
    const catalog = variable?.meta?.catalog ?? variableMeta[variable?.name ?? name]?.catalog;
    return catalog ? [...new Set((catalogues[catalog] ?? []).flatMap((record) => Object.keys(record.fields ?? {})))] : [];
  }, [scannedVariables, variableMeta, catalogues]);

  // Inside an item template, bindings can use item.<field>.
  const itemFields = useMemo(() => {
    if (!single) return [];
    let cursor: Box | undefined = single;
    while (cursor) {
      if (nodeSpecs[cursor.node.type].flow === "items") return itemFieldsFor(str(record(cursor.node.props.items)?.path), uiData, extensionData, catalogueFields);
      cursor = cursor.parentId ? scene.byId.get(cursor.parentId) : undefined;
    }
    return [];
  }, [single, scene, uiData, extensionData, catalogueFields]);
  // $index/$key action arguments work anywhere inside an item template, known fields or not.
  const inTemplate = useMemo(() => {
    if (!single) return false;
    for (let cursor = single.parentId ? scene.byId.get(single.parentId) : undefined; cursor; cursor = cursor.parentId ? scene.byId.get(cursor.parentId) : undefined)
      if (nodeSpecs[cursor.node.type].flow === "items") return true;
    return false;
  }, [single, scene]);

  const name = single ? nodeName(single.node) : "";
  const required = single ? playerName(route, name) : null;
  const hud = useMemo(() => isHudScreen(doc, route), [doc, route]);
  // The screen's single root stands for the screen: its own animations are edited with it.
  const screenRoot = single?.placement === "root" && doc.nodes.length === 1;
  const typeMismatch = required && single && required.types.length > 0 && !required.types.includes(runtimeTypeOf(single.node.type, single.node.props));

  return (
    <fieldset disabled={!editable} className="min-w-0">
      <div className="hairline-b space-y-2 px-3 py-3">
        <div className="flex items-center gap-2">
          {Icon && <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
          {single ? (
            <TextInput value={name} onCommit={(value) => value.trim() && edit.set("name", value.trim())} className="h-7 font-medium" aria-label={t("inspector.name")} />
          ) : (
            <span className="text-sm text-foreground">{t("inspector.many", {count: boxes.length})}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {type && <Pill>{t(`type.${type}`)}</Pill>}
          {required && <Pill><ShieldCheck className="size-3" strokeWidth={1.75} />{t("inspector.playerNamePill")}</Pill>}
          {single?.placement === "flow" && <Pill>{t("inspector.inFlow")}</Pill>}
          {inTemplate && <Pill>{t("inspector.inTemplate")}</Pill>}
        </div>
        {required && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t("inspector.playerNameHint", {role: t(`role.${playerNameRoles[name] ?? "generic"}` as "role.generic")})}
          </p>
        )}
        {typeMismatch && (
          <p className="flex gap-1.5 text-sm leading-relaxed text-warning">
            <TriangleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />
            {t("inspector.typeMismatch", {types: required!.types.join(" / ")})}
          </p>
        )}
        {!editable && <p className="text-xs leading-relaxed text-faint-foreground">{t("inspector.readOnly")}</p>}
      </div>

      {single && <VariableSection node={single.node} />}
      {single && <MenuRowSection doc={doc} nodeId={single.id} editable={editable} />}
      {single && hud && isTopLayer(doc, single.id) && <LayerRoleSection node={single.node} doc={doc} editable={editable} />}
      <LayoutSection boxes={boxes} edit={edit} scene={scene} />
      <ArrangeSection boxes={boxes} doc={doc} scene={scene} />
      {single && route && placeOfName(single.node.props.name) && <PlaceSection route={route} place={placeOfName(single.node.props.name)!} />}
      {spec?.flow === "vbox" || spec?.flow === "hbox" || spec?.flow === "grid" ? <ContainerSection edit={edit} type={type!} /> : null}
      {single && hud && single.node.props.name === "Speaker" && <SpeakerOverrides />}
      {(allText || type === "TextField" || type === "SpriteText") && <TextSection edit={edit} type={type} itemFields={itemFields} boxes={boxes} />}
      <AppearanceSection edit={edit} type={type} theme={doc.scene.extra?.theme} />
      {type && ["Image", "TextureButton", "KeyBindingButton", "WheelBindingButton", "Toggle", "Radio", "Slider", "Motion", "SpriteText"].includes(type) && <MediaSection edit={edit} type={type} boxes={boxes} scene={scene} />}
      {type && ["ItemsGrid", "ItemsList", "ItemsPlaced"].includes(type) && <ItemsSection edit={edit} type={type} />}
      {type === "Modal" && <ModalSection edit={edit} routes={routes} />}
      <BehaviourSection edit={edit} type={type} routes={routes} inTemplate={inTemplate} itemFields={itemFields} />
      <DataSection edit={edit} itemFields={itemFields} type={type} />
      {screenRoot && <ScreenAnimationSection doc={doc} clips={clips} context={playback} editable={editable} />}
      <AnimationSection nodes={nodes} scene={scene} editable={editable} screen={screenRoot ? undefined : {doc, clips}} edit={{
        ids: edit.ids, set: edit.set, patch: (change, key) => edit.patch((props) => change(props), key),
        get: (key) => (edit.props[key] === mixed ? undefined : edit.props[key] as JsonValue | undefined),
      }} />
      <AccessibilitySection edit={edit} />
      {single && <AdvancedSection edit={edit} node={single.node} />}
    </fieldset>
  );
}

// A place for controls ----------------------------------------------------------------

/** A place the screen marks (slot:<place>): its name under Places; a stock place keeps the engine's. */
function PlaceSection({route, place}: {route: string; place: string}) {
  const t = useT(screens);
  const locale = useLocale((state) => state.locale);
  const manifest = useProject((state) => state.manifest);
  const slot = `${route}.${place}`;
  const stock = stockSlot(slot);
  const names = placeNames(manifest);
  const rename = (value: string) => void useProject.getState().updateManifest((current) => {
    const next = {...placeNames(current)};
    if (value.trim()) next[slot] = value.trim();
    else delete next[slot];
    return {...current, settings: {...current.settings, "studio.placeNames": next}};
  });
  return (
    <Section title={t("insert.place")}>
      <Field label={t("place.name")} hint={t("place.name.hint")}>
        {stock ? <span className="truncate text-sm text-foreground">{placeLabel(slot, slotLocale(locale))}</span>
          : <TextInput value={names[slot] ?? ""} placeholder={place.replaceAll("-", " ")} onCommit={rename} />}
      </Field>
    </Section>
  );
}

// Layer role ---------------------------------------------------------------------

/** A HUD's top-level layer: what it is for, the props that keeps consistent, and its place in the stack. */
function LayerRoleSection({node, doc, editable}: {node: StudioNode; doc: StudioDocument; editable: boolean}) {
  const t = useT(screens);
  const update = useScreenEditor((state) => state.update);
  const {role, explicit} = layerRole(node, doc);
  const derived = derivedRole({...node, editor: undefined}, doc);
  const allowed = allowedRoles(node);
  const section = layerSection(node, doc);
  const condition = layerCondition(node, doc);
  const drift = explicit ? roleDrift(node, role) : [];
  const band = layerBand(node, doc);
  const outOfBand = bandIssues(doc).find((issue) => issue.nodeId === node.id);
  const partner = role === "swap" ? swapPartner(node, doc) : null;
  const playerNamespaces = useActionCatalog().playerNamespaces;
  const noExit = role === "modal" && !hasWayOut(node, (id) => playerNamespaces.has(id.slice(0, Math.max(0, id.indexOf(".")))));
  const separator = t("check.listSeparator");
  const pick = (next: LayerRole | null) => update((current) => applyRole(current, node.id, next), {select: [node.id]});
  return (
    <Section title={t("section.layerRole")} actions={<RoleBadge role={role} explicit={explicit} />}>
      <div className="flex items-center gap-1.5">
        <Segmented
          size="xs"
          className="min-w-0 flex-1"
          value={explicit ? role : undefined}
          options={allowed.map((value) => ({value, label: t(`layerRole.${value}`), title: t(`layerRole.${value}.hint`)}))}
          onChange={(value) => editable && pick(value)}
        />
        <button
          type="button"
          disabled={!editable || !explicit}
          aria-pressed={!explicit}
          title={t("layerRole.autoHint", {role: t(`layerRole.${derived}`)})}
          onClick={() => pick(null)}
          className={cn("h-6 shrink-0 rounded-md border px-2 text-sm transition-colors", !explicit ? "border-edge-strong bg-surface-3 text-foreground" : "border-transparent text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
        >
          {t("layerRole.auto")}
        </button>
      </div>
      <Hint>{t(`layerRole.${role}.hint`)} {explicit ? null : t("layerRole.autoHint", {role: t(`layerRole.${derived}`)})}</Hint>
      {node.type === "Modal" && <Hint>{t("layerRole.modalOnly")}</Hint>}
      <Field label={t("layerRole.shows")}>
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-foreground">
          <span className="truncate">{t(`layers.section.${section}`)}</span>
          {condition && <span className="truncate font-mono text-xs text-faint-foreground" title={condition}>{condition}</span>}
        </span>
      </Field>
      <Field label={t("layerRole.sets")}>
        <span className="block text-sm leading-snug text-muted-foreground">{t(`layerRole.sets.${role === "swap" ? "base" : role}`)}</span>
      </Field>
      {role === "swap" && (
        <Field label={t("layerRole.swap")}>
          <span className="block truncate text-sm text-muted-foreground">{partner ? t("layerRole.partner", {name: shownName(partner)}) : t("layerRole.noPartner")}</span>
        </Field>
      )}
      <Field label={t("layerRole.band")}>
        <span className="block text-sm leading-snug text-muted-foreground">{t(`layerRole.band.${band}` as "layerRole.band.0")}</span>
      </Field>
      {drift.length > 0 && (
        <RoleWarning
          text={t("layerRole.drift", {keys: drift.join(separator), role: t(`layerRole.${role}`)})}
          action={editable ? {label: t("layerRole.reapply"), run: () => pick(role)} : undefined}
        />
      )}
      {noExit && <RoleWarning text={t("layerRole.noExit")} />}
      {outOfBand && (
        <RoleWarning
          text={t("layerRole.outOfBand", {names: t("check.names", {names: outOfBand.over.map((item) => item.name).join(separator)})})}
          action={editable ? {label: t("layerRole.putBack"), run: () => update((current) => putInBand(current, node.id), {select: [node.id]})} : undefined}
        />
      )}
    </Section>
  );
}

function RoleWarning({text, action}: {text: string; action?: {label: string; run(): void}}) {
  return (
    <div className="flex items-start gap-1.5 rounded-md bg-warning/[0.07] px-2 py-1.5 text-sm leading-relaxed text-warning" data-testid="role-warning">
      <TriangleAlert className="mt-0.5 size-3 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1">{text}</span>
      {action && <Button size="xs" variant="ghost" className="-my-0.5 h-5 shrink-0 px-1.5 text-sm text-warning hover:text-warning" onClick={action.run}>{action.label}</Button>}
    </div>
  );
}

// Layout ------------------------------------------------------------------------

const anchorGrid = [["top-left", "top", "top-right"], ["left", "center", "right"], ["bottom-left", "bottom", "bottom-right"]] as const;

function anchorOf(props: Record<string, Value>): string {
  if (props.fill === true) return "fill";
  return typeof props.anchor === "string" ? props.anchor : "top-left";
}

function LayoutSection({boxes, edit, scene}: {boxes: Box[]; edit: EditApi; scene: ResolvedScene}) {
  const t = useT(screens);
  const update = useScreenEditor((state) => state.update);
  const single = boxes.length === 1 ? boxes[0]! : null;
  const bounds = union(boxes.map((box) => box.rect))!;
  const parent = single?.parentId ? scene.byId.get(single.parentId) : undefined;
  const origin = single ? single.parentRect : {x: 0, y: 0, w: scene.width, h: scene.height};
  const free = boxes.every((box) => box.placement === "free");
  const flow = boxes.every((box) => box.placement === "flow");
  const root = boxes.some((box) => box.placement === "root");

  const setBounds = (patch: Partial<Rect>) => {
    const next = {...bounds, ...patch};
    const sx = next.w / Math.max(1, bounds.w);
    const sy = next.h / Math.max(1, bounds.h);
    const rects = new Map(boxes.map((box) => [box.id, {
      x: next.x + (box.rect.x - bounds.x) * sx, y: next.y + (box.rect.y - bounds.y) * sy, w: box.rect.w * sx, h: box.rect.h * sy,
    }]));
    update((doc) => setRects(doc, scene, rects), {coalesce: `${edit.ids.join(",")}:rect`});
  };
  const alignTo = (edge: AlignEdge) => update((doc) => align(doc, scene, edit.ids, edge));
  // Pictures keep their proportions (W follows H) unless unlinked.
  const images = boxes.every((box) => box.node.type === "Image" && (str(box.node.props.path) || Array.isArray(box.node.props.region)));
  const keepRatio = images && boxes.every((box) => keepsAspect(box.node));
  const setSize = (axis: "w" | "h", value: number) => {
    const next = Math.max(1, value);
    if (!keepRatio || bounds.w <= 0 || bounds.h <= 0) return setBounds({[axis]: next});
    setBounds(axis === "w" ? {w: next, h: Math.max(1, Math.round(next * bounds.h / bounds.w))} : {h: next, w: Math.max(1, Math.round(next * bounds.w / bounds.h))});
  };
  const originals = useOriginalSizes(images ? boxes : []);

  return (
    <Section title={t("section.layout")}>
      {free && (
        <div className="flex items-center gap-0.5">
          {([["left", AlignStartVertical], ["hcenter", AlignCenterVertical], ["right", AlignEndVertical], ["top", AlignStartHorizontal], ["vcenter", AlignCenterHorizontal], ["bottom", AlignEndHorizontal]] as const).map(([edge, Icon]) => (
            <IconButton key={edge} icon={Icon} label={t(`align.${edge}`)} onClick={() => alignTo(edge)} />
          ))}
          {boxes.length >= 3 && (
            <>
              <IconButton icon={AlignHorizontalDistributeCenter} label={t("align.distributeX")} onClick={() => update((doc) => distribute(doc, scene, edit.ids, "x"))} />
              <IconButton icon={AlignVerticalDistributeCenter} label={t("align.distributeY")} onClick={() => update((doc) => distribute(doc, scene, edit.ids, "y"))} />
            </>
          )}
        </div>
      )}
      {!flow && !root && (
        <div className="grid grid-cols-2 gap-1.5">
          <NumberInput value={round(bounds.x - origin.x)} unit="X" onCommit={(value) => value !== undefined && setBounds({x: origin.x + value})} />
          <NumberInput value={round(bounds.y - origin.y)} unit="Y" onCommit={(value) => value !== undefined && setBounds({y: origin.y + value})} />
        </div>
      )}
      {images ? (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1">
          <NumberInput value={round(bounds.w)} unit="W" min={1} onCommit={(value) => value !== undefined && setSize("w", value)} />
          <IconButton
            icon={keepRatio ? Link2 : Unlink2}
            label={keepRatio ? t("layout.ratioLocked") : t("layout.ratioFree")}
            active={keepRatio}
            onClick={() => edit.set("lockAspectRatio", keepRatio ? false : undefined)}
          />
          <NumberInput value={round(bounds.h)} unit="H" min={1} onCommit={(value) => value !== undefined && setSize("h", value)} />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-1.5">
          <NumberInput value={round(bounds.w)} unit="W" min={1} onCommit={(value) => value !== undefined && setBounds({w: Math.max(1, value)})} />
          <NumberInput value={round(bounds.h)} unit="H" min={1} onCommit={(value) => value !== undefined && setBounds({h: Math.max(1, value)})} />
        </div>
      )}
      {images && !root && (
        <div className="flex items-center gap-2">
          <Button
            size="xs"
            variant="ghost"
            disabled={originals.size === 0 || boxes.every((box) => {
              const size = originals.get(box.id);
              return !size || (Math.round(box.rect.w) === size.width && Math.round(box.rect.h) === size.height);
            })}
            onClick={() => update((doc) => setRects(doc, scene, new Map(boxes.flatMap((box) => {
              const size = originals.get(box.id);
              return size ? [[box.id, {...box.rect, w: size.width, h: size.height}] as const] : [];
            }))))}
          >
            <Scan />{t("layout.originalSize")}
          </Button>
          {single && originals.get(single.id) && (
            <span className="ml-auto font-mono text-xs text-faint-foreground tabular-nums">{originals.get(single.id)!.width} × {originals.get(single.id)!.height}</span>
          )}
        </div>
      )}
      {flow && single && parent && <Hint>{t("layout.flowHint", {parent: shownName(parent.node)})}</Hint>}
      {root && <Hint>{t("layout.rootHint")}</Hint>}
      {flow && (
        <Field label={t("layout.align")}>
          <Segmented
            size="xs"
            value={typeof edit.props.align === "string" ? edit.props.align as "start" : undefined}
            options={(["start", "center", "end", "fill"] as const).map((value) => ({value, label: t(`layout.align.${value}`)}))}
            onChange={(value) => edit.set("align", value === "start" ? undefined : value)}
          />
        </Field>
      )}
      {single && free && (
        <Field label={t("layout.anchor")} hint={t("layout.anchorHint")}>
          <div className="flex items-start gap-2">
            <div className="well grid grid-cols-3 gap-0.5 rounded-md p-1">
              {anchorGrid.flat().map((preset) => {
                const active = anchorOf(edit.props) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    title={t(`anchor.${preset}`)}
                    onClick={() => update((doc) => setAnchor(doc, scene, single.id, preset))}
                    className={cn("flex size-5 items-center justify-center rounded-[3px] transition-colors hover:bg-white/10")}
                  >
                    <span className={cn("size-1.5 rounded-full", active ? "bg-blue" : "bg-white/25")} />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => update((doc) => setAnchor(doc, scene, single.id, anchorOf(edit.props) === "fill" ? null : "fill"))}
              className={cn("h-7 rounded-md px-2 text-sm transition-colors", anchorOf(edit.props) === "fill" ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground")}
            >
              {t("anchor.fill")}
            </button>
          </div>
        </Field>
      )}
      {single && (
        <details className="group/advanced">
          <summary className="cursor-pointer list-none text-xs text-faint-foreground hover:text-foreground">{t("layout.more")}</summary>
          <div className="mt-2 space-y-2">
            <Field label={t("layout.pivot")}><PairField value={pair(edit.props.pivot as JsonValue)} labels={["x", "y"]} step={0.05} onCommit={(value) => edit.set("pivot", value)} /></Field>
            <Field label={t("layout.margin")}><NumberInput value={val(edit.props.margin, isNum)} onCommit={(value) => edit.set("margin", value)} /></Field>
            <Field label={t("layout.clip")}><SwitchInput value={val(edit.props.clipContent, isBool)} onCommit={(value) => edit.set("clipContent", value || undefined)} /></Field>
            <Field label={t("layout.sizeRule")}>
              <Segmented
                size="xs"
                value={str(record(edit.props.layout as JsonValue)?.sizeRule) as "fixed" | undefined}
                options={(["fixed", "fill", "content"] as const).map((value) => ({value, label: t(`layout.sizeRule.${value}`)}))}
                onChange={(value) => edit.patch((props) => ({...props, layout: {...(record(props.layout) ?? {}), sizeRule: value}}))}
              />
            </Field>
          </div>
        </details>
      )}
    </Section>
  );
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Pixel size of each image's picture (its atlas cell when it shows one). */
function useOriginalSizes(boxes: Box[]): Map<string, {width: number; height: number}> {
  const root = useProject((state) => state.root) ?? "";
  const revision = useProject((state) => state.revision);
  const wanted = boxes.map((box) => {
    const region = Array.isArray(box.node.props.region) ? box.node.props.region as number[] : undefined;
    const path = str(box.node.props.path);
    return {id: box.id, region, absolute: path ? (/^[A-Za-z]:|^\//u.test(path) ? path : `${root}/${path}`) : undefined};
  });
  const key = JSON.stringify(wanted);
  const [sizes, setSizes] = useState<Map<string, {width: number; height: number}>>(new Map());
  useEffect(() => {
    let cancelled = false;
    const paths = wanted.filter((item) => !item.region && item.absolute).map((item) => item.absolute!);
    void imageSizes(paths).then((found) => {
      if (cancelled) return;
      const next = new Map<string, {width: number; height: number}>();
      for (const item of wanted) {
        if (item.region && (item.region[2] ?? 0) > 0 && (item.region[3] ?? 0) > 0) next.set(item.id, {width: item.region[2]!, height: item.region[3]!});
        else if (item.absolute && found[item.absolute]) next.set(item.id, found[item.absolute]!);
      }
      setSizes(next);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [key, revision]); // eslint-disable-line react-hooks/exhaustive-deps
  return sizes;
}

// Arrange ---------------------------------------------------------------------------

/** Layer order: the same commands as the menu and shortcuts, one undo step each. */
function ArrangeSection({boxes, doc, scene}: {boxes: Box[]; doc: StudioDocument; scene: ResolvedScene}) {
  const t = useT(screens);
  const update = useScreenEditor((state) => state.update);
  if (boxes.every((box) => box.placement === "root")) return null;
  const ids = arrangeable(scene, boxes.map((box) => box.id));
  const locked = boxes.some((box) => box.locked);
  return (
    <Section title={t("section.arrange")}>
      <div className="grid grid-cols-2 gap-1">
        {arrangeCommands.map(([how, shortcut, Icon]) => {
          const disabled = ids.length === 0 || arrange(doc, ids, how) === doc;
          return (
            <Tooltip key={how}>
              <TooltipTrigger asChild>
                {/* The wrapper keeps the tooltip working on a disabled button. */}
                <span className="flex">
                  <Button size="xs" variant="outline" disabled={disabled} className="h-7 flex-1 justify-start gap-1.5 font-normal has-[>svg]:px-2"
                    onClick={() => update((current) => arrange(current, ids, how))}>
                    <Icon className="size-3.5" strokeWidth={1.75} />
                    <span className="truncate">{t(`cmd.${how}`)}</span>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="flex items-center gap-2">
                <span>{t(`cmd.${how}`)}</span>
                <ShortcutKeys shortcut={shortcut} />
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      {locked && <Hint>{ids.length === 0 ? t("arrange.locked") : t("arrange.someLocked")}</Hint>}
    </Section>
  );
}

function ContainerSection({edit, type}: {edit: EditApi; type: string}) {
  const t = useT(screens);
  const runtime = record(edit.props.runtimeProperties === mixed ? undefined : edit.props.runtimeProperties as JsonValue) ?? {};
  const setRuntime = (key: string, value: JsonValue | undefined) => edit.patch((props) => {
    const next = {...(record(props.runtimeProperties) ?? {}), [key]: value} as Record<string, JsonValue | undefined>;
    if (value === undefined) delete next[key];
    return {...props, runtimeProperties: Object.keys(next).length > 0 ? next as JsonValue : undefined};
  }, `runtime.${key}`);
  const gap = pair(runtime.gap);
  return (
    <Section title={t("section.container")}>
      {type === "Grid" ? (
        <>
          <Field label={t("container.columns")}><NumberInput value={typeof runtime.columns === "number" ? runtime.columns : undefined} placeholder="2" min={1} onCommit={(value) => setRuntime("columns", value)} /></Field>
          <Field label={t("container.gap")}><PairField value={gap} labels={["x", "y"]} onCommit={(value) => setRuntime("gap", value ? {type: "vec2", x: value[0], y: value[1]} : undefined)} /></Field>
        </>
      ) : (
        <Field label={t("container.separation")}><NumberInput value={typeof runtime.separation === "number" ? runtime.separation : undefined} placeholder="10" unit="px" onCommit={(value) => setRuntime("separation", value)} /></Field>
      )}
      <Hint>{t("container.hint")}</Hint>
    </Section>
  );
}

// Text ----------------------------------------------------------------------------

const paddedButtons = ["Button", "TextureButton", "KeyBindingButton", "WheelBindingButton"];

/** A button's caption inset (`contentPadding`), and a one-click fix for art whose face is not the image's middle. */
/** Text that does not fit its box: shrink to a smallest size, then cut it or end it with "…", on at most so many lines (engine dff69300). */
function TextFitFields({edit}: {edit: EditApi}) {
  const t = useT(screens);
  const overflow = val(edit.props.textOverflow, isStr) === "ellipsis" ? "ellipsis" : "clip";
  return (
    <>
      <Field label={t("text.minFontSize")} hint={t("text.fitHint")}>
        <NumberInput value={val(edit.props.minFontSize, isNum)} placeholder={t("text.minFontSizeOff")} unit="px" min={0} max={512} step={1}
          onCommit={(value) => edit.set("minFontSize", value === undefined || value <= 0 ? undefined : Math.round(value), true)} />
      </Field>
      <Field label={t("text.overflow")}>
        <Segmented
          size="xs"
          value={overflow}
          options={[{value: "clip", label: t("text.overflowClip")}, {value: "ellipsis", label: t("text.overflowEllipsis")}]}
          onChange={(value) => edit.set("textOverflow", value === "ellipsis" ? "ellipsis" : undefined)}
        />
      </Field>
      <Field label={t("text.maxLines")}>
        <NumberInput value={val(edit.props.maxLines, isNum)} placeholder={t("text.maxLinesAuto")} min={0} max={64} step={1}
          onCommit={(value) => edit.set("maxLines", value === undefined || value <= 0 ? undefined : Math.round(value), true)} />
      </Field>
    </>
  );
}

function ContentPaddingField({edit, boxes}: {edit: EditApi; boxes: Box[]}) {
  const t = useT(screens);
  const root = useProject((state) => state.root);
  const value = edit.props.contentPadding === mixed ? undefined : paddingSides(edit.props.contentPadding);
  const write = (change: (sides: [number, number, number, number]) => [number, number, number, number]) =>
    edit.patch((props) => {
      const next = change(paddingSides(props.contentPadding) ?? [0, 0, 0, 0]);
      return {...props, contentPadding: next.every((side) => side === 0) ? undefined : next};
    }, "contentPadding");
  // The face of a single image button: offered when its art is uneven.
  const single = boxes.length === 1 ? boxes[0]! : null;
  const normal = single && single.node.type !== "Button" ? str(single.node.props.normalPath) : undefined;
  const url = normal && root ? fileUrl(/^[A-Za-z]:|^\//u.test(normal) ? normal : `${root}/${normal}`) : undefined;
  const [rows, setRows] = useState<{url: string; rows: OpaqueRows | null} | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    void opaqueRows(url).then((result) => live && setRows({url, rows: result}));
    return () => {
      live = false;
    };
  }, [url]);
  const measured = rows && rows.url === url ? rows.rows : null;
  const face = single && measured ? facePadding(measured, single.rect, single.node.props) : undefined;
  const offered = face && ((value?.[1] ?? 0) !== face.top || (value?.[3] ?? 0) !== face.bottom) ? face : undefined;
  return (
    <Field label={t("text.padding")} hint={offered ? (
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <span>{t("text.paddingUneven", {top: offered.top, bottom: offered.bottom})}</span>
        <Button size="xs" variant="ghost" className="h-5 px-1.5 text-sm" title={t("text.paddingFromImageTitle")}
          onClick={() => write(([left, , right]) => [left, offered.top, right, offered.bottom])}>
          {t("text.paddingFromImage")}
        </Button>
      </span>
    ) : undefined}>
      <SidesField
        key={edit.ids.join(",")}
        value={value}
        max={maxContentPadding}
        linkedLabel={t("text.paddingLinked")}
        separateLabel={t("text.paddingSeparate")}
        sideLabels={[t("text.padLeft"), t("text.padTop"), t("text.padRight"), t("text.padBottom")]}
        onAll={(next) => write(() => [next ?? 0, next ?? 0, next ?? 0, next ?? 0])}
        onSide={(index, next) => write((sides) => sides.map((side, at) => (at === index ? next ?? 0 : side)) as [number, number, number, number])}
      />
    </Field>
  );
}

function TextSection({edit, type, itemFields, boxes}: {edit: EditApi; type: string | null; itemFields: string[]; boxes: Box[]}) {
  const t = useT(screens);
  const contract = useScreenContract((state) => state.contract);
  const bind = record(edit.props.bind === mixed ? undefined : edit.props.bind as JsonValue);
  const binding = bind?.text;
  const source: "text" | "key" | "data" = edit.props.textKey !== undefined ? "key" : binding !== undefined ? "data" : "text";
  const setSource = (next: "text" | "key" | "data") => edit.patch((props) => {
    const result = {...props};
    const nextBind = {...(record(result.bind) ?? {})};
    if (next !== "key") delete result.textKey;
    if (next !== "data") delete nextBind.text;
    if (next === "key") result.textKey = contract.localeStrings[0] ?? "";
    if (next === "data") nextBind.text = itemFields.length > 0 ? `item.${itemFields.includes("text") ? "text" : itemFields[0]}` : "dialogue.text";
    result.bind = Object.keys(nextBind).length > 0 ? nextBind : undefined;
    return result;
  });
  const isButton = type === "Button" || type === "TextureButton";
  const textual = type !== "TextField" && type !== "SpriteText";
  return (
    <Section title={t("section.text")}>
      {textual && (
        <Segmented
          size="xs"
          className="w-full"
          value={source}
          options={[{value: "text", label: t("text.source.text")}, {value: "key", label: t("text.source.key")}, {value: "data", label: t("text.source.data")}]}
          onChange={setSource}
        />
      )}
      {(source === "text" || !textual) && type !== "SpriteText" && (
        <Field label={type === "TextField" ? t("text.initial") : t("text.content")} stacked>
          <textarea
            key={String(edit.props.text === mixed ? "mixed" : edit.props.text)}
            defaultValue={val(edit.props.text, isStr) ?? ""}
            placeholder={edit.props.text === mixed ? t("field.mixed") : undefined}
            rows={2}
            onBlur={(event) => event.target.value !== (val(edit.props.text, isStr) ?? "") && edit.set("text", event.target.value === "" && !isButton ? undefined : event.target.value)}
            className={cn(inputClass, "h-auto min-h-14 resize-y py-1.5 leading-relaxed")}
          />
        </Field>
      )}
      {type === "TextField" && <Field label={t("text.placeholder")}><TextInput value={val(edit.props.placeholder, isStr)} onCommit={(value) => edit.set("placeholder", value || undefined)} /></Field>}
      {type === "SpriteText" && <Field label={t("text.content")}><TextInput value={val(edit.props.text, isStr)} onCommit={(value) => edit.set("text", value || undefined)} /></Field>}
      {source === "key" && (
        <Field label={t("text.key")} hint={t("text.keyHint")}>
          <Picker
            value={val(edit.props.textKey, isStr)}
            options={contract.localeStrings.map((key) => ({value: key, label: key, detail: contract.strings[key]}))}
            allowCustom
            onCommit={(value) => edit.set("textKey", value ?? "")}
          />
        </Field>
      )}
      {source === "data" && (
        <Field label={t("text.binding")} hint={t("text.bindingHint")}>
          <DataPathField value={typeof binding === "string" ? binding : str(record(binding)?.path)} allowNegate={false} itemFields={itemFields}
            onCommit={(value) => edit.patch((props) => ({...props, bind: {...(record(props.bind) ?? {}), text: value ?? ""}}))} />
        </Field>
      )}
      {type !== "SpriteText" && type !== "TextField" && (
        <>
          <Field label={t("text.font")}>
            <FileField kind="font" value={val(edit.props.font, isStr)} emptyLabel={t("text.themeFont")} onCommit={(value) => edit.set("font", value)} />
          </Field>
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput value={val(edit.props.fontSize, isNum)} placeholder="18" unit="px" min={1} onCommit={(value) => edit.set("fontSize", value, true)} />
            <NumberInput value={val(edit.props.letterSpacing, isNum)} placeholder="0" unit={t("text.spacingUnit")} step={0.5} onCommit={(value) => edit.set("letterSpacing", value, true)} />
          </div>
          <Field label={t("text.color")}><ColorField value={edit.style.textColor === mixed ? undefined : edit.style.textColor as JsonValue} placeholder="#FFFFFFE6" onCommit={(value) => edit.setStyle("textColor", value)} /></Field>
          {isButton && <Field label={t("text.hoverColor")}><ColorField value={edit.style.hoverTextColor === mixed ? undefined : edit.style.hoverTextColor as JsonValue} onCommit={(value) => edit.setStyle("hoverTextColor", value)} /></Field>}
          {type !== "TextField" && (
            <div className="flex items-center gap-1.5">
              <Segmented
                size="xs"
                value={val(edit.props.horizontalAlignment, isStr) as "Left" | undefined ?? (isButton ? "Center" : "Left")}
                options={[{value: "Left", label: "", icon: AlignLeft, title: t("text.left")}, {value: "Center", label: "", icon: AlignCenter, title: t("text.center")}, {value: "Right", label: "", icon: AlignRight, title: t("text.right")}]}
                onChange={(value) => edit.set("horizontalAlignment", value)}
              />
              <Segmented
                size="xs"
                value={val(edit.props.verticalAlignment, isStr) as "Top" | undefined ?? (isButton ? "Center" : "Top")}
                options={[{value: "Top", label: "", icon: ArrowUpToLine, title: t("text.top")}, {value: "Center", label: "", icon: FoldVertical, title: t("text.middle")}, {value: "Bottom", label: "", icon: ArrowDownToLine, title: t("text.bottom")}]}
                onChange={(value) => edit.set("verticalAlignment", value)}
              />
            </div>
          )}
          {type && paddedButtons.includes(type) && <ContentPaddingField edit={edit} boxes={boxes} />}
          {type && fitTypes.has(type) && <TextFitFields edit={edit} />}
          {(type === "Text" || type === "RichTextLabel") && (
            <>
              <Field label={t("text.wrap")}><SwitchInput value={val(edit.props.wrap, isBool)} onCommit={(value) => edit.set("wrap", value || undefined)} /></Field>
              {/* The Player recolours only the HUD's Speaker label with the character's name colour (engine d707182f). */}
              {(edit.props.name === "Speaker" || edit.props.keepColor === true) && (
                <Field label={t("text.keepColor")} hint={t("text.keepColorHint")}>
                  <SwitchInput value={val(edit.props.keepColor, isBool)} onCommit={(value) => edit.set("keepColor", value || undefined)} />
                </Field>
              )}
              <TextEffectFields
                values={Object.fromEntries(textEffectKeys.map((key) => [key, edit.props[key] === mixed ? undefined : edit.props[key] as JsonValue | undefined]))}
                fillColor={val(edit.style.textColor, isStr)}
                onChange={(key, value, coalesce) => edit.set(key, value, coalesce)}
              />
            </>
          )}
          {type === "RichTextLabel" && (
            <Field label={t("text.lineHeight")}>
              <NumberInput value={val(edit.props.lineHeight, isNum)} placeholder={t("text.lineHeightAuto")} unit="×" min={0} max={4} step={0.05}
                onCommit={(value) => edit.set("lineHeight", value === undefined || value <= 0 ? undefined : value, true)} />
            </Field>
          )}
          {type === "RichTextLabel" && (
            <Field label={t("text.vertical")}>
              <div className="flex items-center gap-2">
                <SwitchInput value={val(edit.props.vertical, isBool)} onCommit={(value) => edit.set("vertical", value || undefined)} />
                {edit.props.vertical === true && <NumberInput value={val(edit.props.verticalRows, isNum)} unit={t("text.rows")} onCommit={(value) => edit.set("verticalRows", value)} />}
              </div>
            </Field>
          )}
        </>
      )}
      <MixedNote value={edit.props.text} />
    </Section>
  );
}

// Appearance --------------------------------------------------------------------

/**
 * Hover, pressed and disabled looks: a state's fill, border and text colour.
 * Picking a state shows the selected control in it on the canvas; an empty
 * field shows (greyed) the colour the Player makes for it.
 */
function StateLooks({edit, pressable}: {edit: EditApi; pressable: boolean}) {
  const t = useT(screens);
  const interaction = useScreenEditor((state) => state.settings.interaction);
  const setSettings = useScreenEditor((state) => state.setSettings);
  const style = edit.style;
  const color = (key: string) => (style[key] === mixed ? undefined : style[key] as JsonValue);
  const states: ControlState[] = pressable ? ["hover", "pressed", "disabled"] : ["hover", "disabled"];
  const [own, setOwn] = useState<ControlState>("hover");
  const shown: ControlState = interaction !== "none" && states.includes(interaction) ? interaction : own;
  const fields = stateFields[shown];
  const plain = Object.fromEntries(Object.entries(style).filter((entry): entry is [string, JsonValue] => entry[1] !== mixed));
  const made = stateLook(plain, shown);
  const authored = states.some((state) => Object.values(stateFields[state]).some((key) => style[key] !== undefined));
  return (
    <details open={authored || interaction !== "none"} data-testid="state-looks">
      <summary className="cursor-pointer list-none text-xs text-faint-foreground hover:text-foreground">{t("look.states")}</summary>
      <div className="mt-2 space-y-2">
        <Segmented size="xs" value={shown} options={states.map((state) => ({value: state, label: t(`look.state.${state}`)}))}
          onChange={(value) => {
            setOwn(value as ControlState);
            // Seen on the selected control at once.
            setSettings({interaction: value as ControlState});
          }} />
        <Field label={t("look.fill")}><ColorField value={color(fields.fill)} placeholder={made.fill} onCommit={(value) => edit.setStyle(fields.fill, value)} /></Field>
        <Field label={t("look.border")}><ColorField value={color(fields.border)} placeholder={made.border} onCommit={(value) => edit.setStyle(fields.border, value)} /></Field>
        <Field label={t("text.color")}><ColorField value={color(fields.text)} placeholder={made.text} onCommit={(value) => edit.setStyle(fields.text, value)} /></Field>
        {shown === "disabled" && (
          <Field label={t("look.disabledOpacity")}><NumberInput value={val(style.disabledOpacity, isNum)} placeholder="0.5" min={0} max={1} step={0.05} onCommit={(value) => edit.setStyle("disabledOpacity", value, true)} /></Field>
        )}
        <Field label={t("look.focus")}><ColorField value={color("focusColor")} onCommit={(value) => edit.setStyle("focusColor", value)} /></Field>
        <Hint>{t("look.statesHint")}</Hint>
      </div>
    </details>
  );
}

function AppearanceSection({edit, type, theme}: {edit: EditApi; type: string | null; theme: JsonValue | undefined}) {
  const t = useT(screens);
  const style = edit.style;
  const color = (key: string) => (style[key] === mixed ? undefined : style[key] as JsonValue);
  const gradient = style.gradientColor !== undefined && style.gradientColor !== mixed && style.gradientColor !== null;
  const tokens = Array.isArray(theme) ? theme.map((item) => record(item)).filter(Boolean) as Record<string, JsonValue>[] : [];
  const interactive = type === null || controlTypes.has(type);
  return (
    <Section title={t("section.appearance")}>
      {type === "ColorRect" && <Field label={t("look.color")}><ColorField value={edit.props.color === mixed ? undefined : edit.props.color as JsonValue} onCommit={(value) => edit.set("color", value ?? "#000000FF")} /></Field>}
      <Field label={t("look.fill")}>
        <ColorField value={color("backgroundColor")} onCommit={(value) => edit.setStyle("backgroundColor", value)} />
      </Field>
      <Field label={t("look.gradient")}>
        <div className="flex items-center gap-1.5">
          <SwitchInput value={gradient} onCommit={(on) => edit.setStyle("gradientColor", on ? "#00000000" : undefined)} />
          {gradient && (
            <Segmented
              size="xs"
              value={style.gradientDirection === "horizontal" ? "horizontal" : "vertical"}
              options={[{value: "vertical", label: t("look.vertical")}, {value: "horizontal", label: t("look.horizontal")}]}
              onChange={(value) => edit.setStyle("gradientDirection", value === "vertical" ? undefined : value)}
            />
          )}
        </div>
      </Field>
      {gradient && <Field label={t("look.gradientTo")}><ColorField value={color("gradientColor")} onCommit={(value) => edit.setStyle("gradientColor", value)} /></Field>}
      <Field label={t("look.radius")}><NumberInput value={val(style.cornerRadius, isNum)} placeholder="0" min={0} unit="px" onCommit={(value) => edit.setStyle("cornerRadius", value, true)} /></Field>
      <Field label={t("look.border")}>
        <div className="grid grid-cols-[4rem_1fr] gap-1.5">
          <NumberInput value={val(style.borderWidth, isNum)} placeholder="0" min={0} onCommit={(value) => edit.setStyle("borderWidth", value, true)} />
          <ColorField value={color("borderColor")} onCommit={(value) => edit.setStyle("borderColor", value)} />
        </div>
      </Field>
      <Field label={t("look.shadow")}>
        <ColorField value={color("shadowColor")} onCommit={(value) => edit.patch((props) => {
          const next = {...(record(props.style) ?? {})} as Record<string, JsonValue | undefined>;
          next.shadowColor = value;
          if (value && next.shadowBlur === undefined) Object.assign(next, {shadowBlur: 24, shadowOffsetX: 0, shadowOffsetY: 8});
          if (!value) for (const key of ["shadowColor", "shadowBlur", "shadowOffsetX", "shadowOffsetY"]) delete next[key];
          return {...props, style: next as JsonValue};
        })} />
      </Field>
      {style.shadowColor !== undefined && style.shadowColor !== mixed && (
        <div className="grid grid-cols-3 gap-1.5 pl-[6rem]">
          <NumberInput value={val(style.shadowBlur, isNum)} unit={t("look.blur")} min={0} onCommit={(value) => edit.setStyle("shadowBlur", value, true)} />
          <NumberInput value={val(style.shadowOffsetX, isNum)} unit="x" onCommit={(value) => edit.setStyle("shadowOffsetX", value, true)} />
          <NumberInput value={val(style.shadowOffsetY, isNum)} unit="y" onCommit={(value) => edit.setStyle("shadowOffsetY", value, true)} />
        </div>
      )}
      <Field label={t("look.opacity")}><NumberInput value={val(style.opacity, isNum)} placeholder="1" min={0} max={1} step={0.05} onCommit={(value) => edit.setStyle("opacity", value, true)} /></Field>
      {interactive && <StateLooks edit={edit} pressable={type === null || pressableTypes.has(type)} />}
      {tokens.length > 0 && (
        <Field label={t("look.token")}>
          <Picker value={val(style.styleToken, isStr)} emptyLabel={t("field.none")} options={tokens.map((token) => ({value: String(token.id), label: String(token.name ?? token.id), icon: <span className="size-3 rounded-[3px] ring-1 ring-white/20" style={{background: String(token.value)}} />}))}
            onCommit={(value) => edit.setStyle("styleToken", value)} />
        </Field>
      )}
    </Section>
  );
}

// Images and controls ------------------------------------------------------------

function MediaSection({edit, type, boxes, scene}: {edit: EditApi; type: string; boxes: Box[]; scene: ResolvedScene}) {
  const t = useT(screens);
  const contract = useScreenContract((state) => state.contract);
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root) ?? "";
  const path = (key: string) => val(edit.props[key], isStr);
  const scale = (
    <Field label={t("media.scale")}>
      <Segmented size="xs" value={path("scaleMode") as "Fit" | undefined ?? (type === "Image" ? "Fit" : "Stretch")}
        options={(["Stretch", "Fit", "Fill", "Original"] as const).map((value) => ({value, label: t(`media.scale.${value}`)}))}
        onChange={(value) => edit.set("scaleMode", value)} />
    </Field>
  );
  // An empty image frame takes its first picture at the picture's size (as inserting one does).
  const choosePicture = async (value: string | undefined) => {
    const box = boxes.length === 1 ? boxes[0]! : null;
    if (!value || !box || str(box.node.props.path) || Array.isArray(box.node.props.region) || box.placement === "root") return edit.set("path", value);
    const natural = await imageSize(/^[A-Za-z]:|^\//u.test(value) ? value : `${root}/${value}`).catch(() => null);
    if (!natural) return edit.set("path", value);
    const frame = box.parentRect;
    const fit = Math.min(1, frame.w / natural.width, frame.h / natural.height);
    const rect = {...box.rect, w: Math.max(1, Math.round(natural.width * fit)), h: Math.max(1, Math.round(natural.height * fit))};
    // Size first: placing the box rewrites its props from the scene's copy.
    useScreenEditor.getState().update((doc) => setProps(setRects(doc, scene, new Map([[box.id, rect]])), [box.id], {path: value}));
  };
  if (type === "Image") {
    const region = Array.isArray(edit.props.region) ? edit.props.region as number[] : undefined;
    return (
      <Section title={t("section.image")}>
        <Field label={t("media.image")}><ImagePathField value={path("path")} onCommit={(value) => void choosePicture(value)} /></Field>
        {scale}
        <Field label={t("media.region")} hint={t("media.regionHint")}>
          <div className="space-y-1.5">
            <SwitchInput value={region !== undefined} onCommit={(on) => edit.set("region", on ? [0, 0, 128, 128] : undefined)} />
            {region && <RectField value={region} onCommit={(value) => edit.set("region", value)} />}
          </div>
        </Field>
        <Field label={t("media.imageOpacity")}><NumberInput value={val(edit.props.opacity, isNum)} placeholder="1" min={0} max={1} step={0.05} onCommit={(value) => edit.set("opacity", value)} /></Field>
      </Section>
    );
  }
  if (type === "TextureButton" || type === "KeyBindingButton" || type === "WheelBindingButton") {
    const normal = path("normalPath");
    const stem = normal ? /^(.*)-normal(\.[a-z0-9]+)$/iu.exec(normal) : null;
    const fillStates = () => {
      if (!stem) return;
      const exists = (state: string) => files.some((file) => file.path === `${root}/${stem[1]}-${state}${stem[2]}`);
      edit.patch((props) => ({
        ...props,
        hoverPath: exists("hover") ? `${stem[1]}-hover${stem[2]}` : props.hoverPath,
        pressedPath: exists("pressed") ? `${stem[1]}-pressed${stem[2]}` : exists("hover") ? `${stem[1]}-hover${stem[2]}` : props.pressedPath,
        disabledPath: exists("disabled") ? `${stem[1]}-disabled${stem[2]}` : props.disabledPath,
      }));
    };
    return (
      <Section title={t("section.states")}>
        {(["normalPath", "hoverPath", "pressedPath", "disabledPath"] as const).map((key) => (
          <Field key={key} label={t(`media.${key}`)}><ImagePathField value={path(key)} onCommit={(value) => edit.set(key, value)} /></Field>
        ))}
        {stem && <button type="button" onClick={fillStates} className="text-sm text-blue hover:underline">{t("media.fillStates", {stem: stem[1]!.split("/").pop() ?? ""})}</button>}
        <Hint>{t("media.skinHint")}</Hint>
        {scale}
        {type !== "TextureButton" && (
          <>
            <Field label={t("media.bindingAction")}>
              <Picker value={path("bindingAction")} options={[...new Set([...contract.inputActions, ...builtinInputActions])].map((id) => ({value: id, label: id}))} allowCustom onCommit={(value) => edit.set("bindingAction", value ?? "")} />
            </Field>
            <Field label={t("media.bindingPrompt")}><TextInput value={path("bindingPrompt")} onCommit={(value) => edit.set("bindingPrompt", value || (type === "WheelBindingButton" ? "Scroll up or down" : undefined))} /></Field>
            <Field label={t("media.unboundText")}><TextInput value={path("unboundText")} onCommit={(value) => edit.set("unboundText", value || undefined)} /></Field>
            {type === "KeyBindingButton" && (
              <>
                {(["selectableBindingKeys", "addCapturedBinding", "confirmSharedBinding", "deleteClearsBinding"] as const).map((key) => (
                  <Field key={key} label={t(`media.${key}`)}><SwitchInput value={val(edit.props[key], isBool)} onCommit={(value) => edit.set(key, value || undefined)} /></Field>
                ))}
              </>
            )}
            {type === "WheelBindingButton" && (
              <Field label={t("media.wheelThreshold")}><NumberInput value={val(edit.props.wheelThreshold, isNum)} min={0} max={100} step={0.5} onCommit={(value) => edit.set("wheelThreshold", value)} /></Field>
            )}
          </>
        )}
      </Section>
    );
  }
  if (type === "Toggle" || type === "Radio") {
    const optionNames = Object.keys(contract.options);
    const byOption = edit.props.option !== undefined;
    return (
      <Section title={t("section.control")}>
        {type === "Toggle" ? (
          <>
            <Field label={t("media.on")}><ImagePathField allowStem value={path("on")} onCommit={(value) => edit.set("on", value ?? "")} /></Field>
            <Field label={t("media.off")}><ImagePathField allowStem value={path("off")} onCommit={(value) => edit.set("off", value ?? "")} /></Field>
            <Segmented size="xs" className="w-full" value={byOption ? "option" : "checked"} options={[{value: "option", label: t("media.byOption")}, {value: "checked", label: t("media.byData")}]}
              onChange={(value) => edit.patch((props) => value === "option"
                ? {...props, option: optionNames[0] ?? "", checked: undefined, action: undefined}
                : {...props, option: undefined, onValue: undefined, offValue: undefined, checked: "settings.muted.bgm", action: {id: "set.mute.bgm", arguments: {}}})} />
            {byOption ? (
              <Field label={t("media.option")}><Picker value={path("option")} options={optionNames.map((name) => ({value: name, label: name}))} allowCustom onCommit={(value) => edit.set("option", value ?? "")} /></Field>
            ) : (
              <Field label={t("media.checked")}><DataPathField value={path("checked")} allowNegate={false} onCommit={(value) => edit.set("checked", value ?? "")} /></Field>
            )}
          </>
        ) : (
          <>
            <Field label={t("media.radioSkin")}><ImagePathField allowStem value={path("skin")} onCommit={(value) => edit.set("skin", value ?? "")} /></Field>
            <Field label={t("media.radioSelected")}><ImagePathField allowStem value={path("selected")} onCommit={(value) => edit.set("selected", value ?? "")} /></Field>
            <Field label={t("media.option")}><Picker value={path("option")} options={optionNames.map((name) => ({value: name, label: name}))} allowCustom onCommit={(value) => edit.set("option", value ?? "")} /></Field>
            <Field label={t("media.value")}><NumberInput value={val(edit.props.value, isNum)} onCommit={(value) => edit.set("value", Math.round(value ?? 0))} /></Field>
          </>
        )}
        <Hint>{type === "Toggle" ? t("media.toggleHint") : t("media.radioHint")}</Hint>
      </Section>
    );
  }
  if (type === "Slider") {
    return (
      <Section title={t("section.control")}>
        <Field label={t("media.option")} hint={t("media.sliderHint")}>
          <Picker value={path("option")} emptyLabel={t("media.sliderByName")} options={Object.keys(contract.options).map((name) => ({value: name, label: name}))} allowCustom onCommit={(value) => edit.set("option", value)} />
        </Field>
        <div className="grid grid-cols-2 gap-1.5">
          <NumberInput value={val(edit.props.minimum, isNum)} unit={t("media.min")} onCommit={(value) => edit.set("minimum", value)} />
          <NumberInput value={val(edit.props.maximum, isNum)} unit={t("media.max")} onCommit={(value) => edit.set("maximum", value)} />
          <NumberInput value={val(edit.props.step, isNum)} unit={t("media.step")} onCommit={(value) => edit.set("step", value)} />
          <NumberInput value={val(edit.props.value, isNum)} unit={t("media.value")} onCommit={(value) => edit.set("value", value, true)} />
        </div>
        <Field label={t("media.rail")}><ImagePathField value={path("railPath")} onCommit={(value) => edit.set("railPath", value)} /></Field>
        <Field label={t("media.knob")}><ImagePathField value={path("knobPath")} onCommit={(value) => edit.set("knobPath", value)} /></Field>
        <div className="grid grid-cols-2 gap-1.5">
          <NumberInput value={val(edit.props.railHeight, isNum)} unit={t("media.railHeight")} onCommit={(value) => edit.set("railHeight", value)} />
          <NumberInput value={val(edit.props.knobSize, isNum)} unit={t("media.knobSize")} onCommit={(value) => edit.set("knobSize", value)} />
        </div>
        <Field label={t("media.fillRail")}><SwitchInput value={val(edit.props.fillRailToValue, isBool)} onCommit={(value) => edit.set("fillRailToValue", value || undefined)} /></Field>
      </Section>
    );
  }
  if (type === "Motion") {
    return (
      <Section title={t("section.motion")}>
        <Field label={t("media.motion")}><FileField kind="motion" value={path("path")} onCommit={(value) => edit.set("path", value ?? "")} /></Field>
        <Field label={t("media.autoplay")}><SwitchInput value={val(edit.props.autoplay, isBool)} onCommit={(value) => edit.set("autoplay", value)} /></Field>
        <Field label={t("media.speed")}><NumberInput value={val(edit.props.speed, isNum)} placeholder="1" step={0.1} onCommit={(value) => edit.set("speed", value)} /></Field>
      </Section>
    );
  }
  if (type === "SpriteText") {
    const glyphs = Array.isArray(edit.props.glyphs) ? edit.props.glyphs : [];
    return (
      <Section title={t("section.glyphs")}>
        <Field label={t("media.advance")}><NumberInput value={val(edit.props.advance, isNum)} placeholder="0" onCommit={(value) => edit.set("advance", value)} /></Field>
        <JsonField label={t("media.glyphs", {count: glyphs.length})} value={edit.props.glyphs === mixed ? undefined : edit.props.glyphs as JsonValue} onCommit={(value) => edit.set("glyphs", value ?? [])} />
      </Section>
    );
  }
  return null;
}

function ItemsSection({edit, type}: {edit: EditApi; type: string}) {
  const t = useT(screens);
  const contract = useScreenContract((state) => state.contract);
  const items = record(edit.props.items === mixed ? undefined : edit.props.items as JsonValue) ?? {};
  const setItems = (patch: Record<string, JsonValue | undefined>) => edit.patch((props) => {
    const next = {...(record(props.items) ?? {path: "", key: "key"}), ...patch} as Record<string, JsonValue | undefined>;
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    return {...props, items: next as JsonValue};
  });
  const arrays = ["saveLoad.slots", "dialogue.choices", "backlog.entries", "gallery.items", ...contract.authorDataPaths];
  const layout = record(edit.props.choiceLayout === mixed ? undefined : edit.props.choiceLayout as JsonValue);
  return (
    <Section title={t("section.items")}>
      <Field label={t("items.source")} hint={t("items.sourceHint")}>
        <DataPathField value={str(items.path)} allowNegate={false} filter={(path) => arrays.includes(path) || path.endsWith("s")} onCommit={(value) => setItems({path: value ?? ""})} />
      </Field>
      <Field label={t("items.key")}><TextInput value={str(items.key)} mono onCommit={(value) => setItems({key: value || "key"})} /></Field>
      {type === "ItemsPlaced" ? (
        <>
          <Field label={t("items.placement")}><TextInput value={str(items.placement)} mono onCommit={(value) => setItems({placement: value || "rect"})} /></Field>
          {str(items.path) === "dialogue.choices" && (
            <>
              <Field label={t("items.choiceArea")} hint={t("items.choiceAreaHint")}>
                <RectField value={Array.isArray(layout?.area) ? layout!.area as number[] : undefined} onCommit={(value) => edit.set("choiceLayout", {...(layout ?? {}), area: value ?? [0, 0, 100, 40]})} />
              </Field>
              <Field label={t("items.pitch")}><NumberInput value={typeof layout?.pitch === "number" ? layout.pitch : undefined} onCommit={(value) => edit.set("choiceLayout", {...(layout ?? {area: [0, 0, 100, 40]}), pitch: value ?? 0})} /></Field>
            </>
          )}
        </>
      ) : (
        <>
          {type === "ItemsGrid" && <Field label={t("container.columns")}><NumberInput value={val(edit.props.columns, isNum)} min={1} onCommit={(value) => edit.set("columns", value)} /></Field>}
          <Field label={t("items.extent")}><PairField value={pair(edit.props.itemExtent as JsonValue)} labels={["w", "h"]} onCommit={(value) => edit.set("itemExtent", value)} /></Field>
          <Field label={t("container.gap")}><PairField value={pair(edit.props.gap as JsonValue)} labels={["x", "y"]} onCommit={(value) => edit.set("gap", value)} /></Field>
        </>
      )}
      <Hint>{t("items.templateHint")}</Hint>
    </Section>
  );
}

function ModalSection({edit, routes}: {edit: EditApi; routes: string[]}) {
  const t = useT(screens);
  const panel = record(edit.props.panel === mixed ? undefined : edit.props.panel as JsonValue);
  return (
    <Section title={t("section.modal")}>
      <Field label={t("modal.panel")}>
        <RectField value={panel ? [Number(panel.x), Number(panel.y), Number(panel.width), Number(panel.height)] : undefined}
          onCommit={(value) => value && edit.set("panel", {x: value[0]!, y: value[1]!, width: value[2]!, height: value[3]!})} />
      </Field>
      <Field label={t("modal.backdrop")}><ColorField value={edit.props.backdropColor === mixed ? undefined : edit.props.backdropColor as JsonValue} placeholder="#00000099" onCommit={(value) => edit.set("backdropColor", value)} /></Field>
      <Field label={t("modal.backdropImage")}><ImagePathField value={val(edit.props.backdropPath, isStr)} onCommit={(value) => edit.set("backdropPath", value)} /></Field>
      <Field label={t("modal.backdropAction")} stacked>
        <ActionField value={edit.props.backdropAction === mixed ? undefined : edit.props.backdropAction as unknown as ActionValue} routes={routes} onCommit={(value) => edit.set("backdropAction", value as JsonValue | undefined)} />
      </Field>
      <Hint>{t("modal.hint")}</Hint>
    </Section>
  );
}

// Behaviour and data ----------------------------------------------------------------

function BehaviourSection({edit, type, routes, inTemplate, itemFields}: {edit: EditApi; type: string | null; routes: string[]; inTemplate: boolean; itemFields: string[]}) {
  const t = useT(screens);
  const activates = type === null || nodeSpecs[type as keyof typeof nodeSpecs]?.activates || type === "Toggle";
  return (
    <Section title={t("section.behaviour")} defaultOpen={activates}>
      {activates && type !== "Toggle" && (
        <Field label={t("behaviour.action")} stacked hint={edit.props.action === undefined ? t("behaviour.actionHint") : undefined}>
          {edit.props.action === mixed ? <MixedNote value={mixed} /> : (
            <ActionField value={edit.props.action as unknown as ActionValue | undefined} routes={routes} inTemplate={inTemplate} onCommit={(value) => edit.set("action", value as JsonValue | undefined)} />
          )}
        </Field>
      )}
      {type === "Toggle" && edit.props.checked !== undefined && (
        <Field label={t("behaviour.toggleAction")} stacked>
          <ActionField value={edit.props.action as unknown as ActionValue | undefined} routes={routes} onCommit={(value) => edit.set("action", value as JsonValue | undefined)} />
        </Field>
      )}
      <Field label={t("behaviour.enabledWhen")} stacked>
        <ConditionField value={val(edit.props.enabledWhen, isStr)} itemFields={conditionItemFields(itemFields)} onCommit={(value) => edit.set("enabledWhen", value)} />
      </Field>
      {activates && (
        <>
          <Field label={t("behaviour.hoverSound")}><FileField kind="audio" value={val(edit.props.hoverSoundPath, isStr)} emptyLabel={t("field.none")} onCommit={(value) => edit.set("hoverSoundPath", value)} /></Field>
          <Field label={t("behaviour.activateSound")}><FileField kind="audio" value={val(edit.props.activateSoundPath, isStr)} emptyLabel={t("behaviour.defaultSound")} onCommit={(value) => edit.set("activateSoundPath", value)} /></Field>
        </>
      )}
      <Field label={t("behaviour.focus")}>
        <Segmented size="xs" value={val(edit.props.focusMode, isStr) as "All" | undefined} options={(["None", "Click", "All"] as const).map((value) => ({value, label: t(`behaviour.focus.${value}`)}))} onChange={(value) => edit.set("focusMode", value)} />
      </Field>
      <Field label={t("behaviour.mouse")}>
        <Segmented size="xs" value={val(edit.props.mouseFilter, isStr) as "Stop" | undefined} options={(["Stop", "Pass", "Ignore"] as const).map((value) => ({value, label: t(`behaviour.mouse.${value}`)}))} onChange={(value) => edit.set("mouseFilter", value)} />
      </Field>
    </Section>
  );
}

function DataSection({edit, itemFields, type}: {edit: EditApi; itemFields: string[]; type: string | null}) {
  const t = useT(screens);
  const tb = useT(screenActions);
  // What each bound property does, in words (C4): value, visible, enabled…
  const bindingKeyLabel = (key: string) => (["value", "visible", "enabled", "checked", "image", "path", "text"].includes(key) ? tb(`bind.${key}` as "bind.value") : key);
  const bind = record(edit.props.bind === mixed ? undefined : edit.props.bind as JsonValue) ?? {};
  const extra = Object.entries(bind).filter(([key]) => key !== "text");
  const setBind = (key: string, value: JsonValue | undefined) => edit.patch((props) => {
    const next = {...(record(props.bind) ?? {}), [key]: value} as Record<string, JsonValue | undefined>;
    if (value === undefined) delete next[key];
    return {...props, bind: Object.keys(next).length > 0 ? next as JsonValue : undefined};
  });
  const hasCondition = edit.props.visibleWhen !== undefined || extra.length > 0;
  return (
    <Section title={t("section.data")} defaultOpen={hasCondition}>
      <Field label={t("data.visibleWhen")} hint={t("data.visibleWhenHint")} stacked>
        <ConditionField value={val(edit.props.visibleWhen, isStr)} itemFields={conditionItemFields(itemFields)} onCommit={(value) => edit.set("visibleWhen", value)} />
      </Field>
      <Field label={t("data.startVisible")}><SwitchInput value={edit.props.visible !== false} onCommit={(value) => edit.set("visible", value ? undefined : false)} /></Field>
      {extra.map(([key, value]) => (
        <Field key={key} label={bindingKeyLabel(key)}>
          <div className="flex items-center gap-1">
            <DataPathField value={typeof value === "string" ? value : str(record(value)?.path)} itemFields={itemFields} onCommit={(next) => setBind(key, next)} />
          </div>
        </Field>
      ))}
      <Field label={t("data.addBinding")}>
        <Picker value={undefined} placeholder={t("data.property")} allowCustom
          options={(type === "Slider" ? ["value", "visible", "enabled"] : ["visible", "enabled", "value", "checked", "image", "path"]).filter((key) => !(key in bind)).map((key) => ({value: key, label: bindingKeyLabel(key), detail: key}))}
          onCommit={(key) => key && setBind(key, itemFields.length > 0 ? `item.${itemFields[0]}` : "")} />
      </Field>
      <Hint>{t("data.hint")}</Hint>
    </Section>
  );
}

const roles = ["button", "heading", "text", "group", "dialog", "window", "list", "listbox", "grid", "slider", "checkbox", "radio", "textbox", "image", "status", "log"];

function AccessibilitySection({edit}: {edit: EditApi}) {
  const t = useT(screens);
  return (
    <Section title={t("section.accessibility")} defaultOpen={false}>
      <Field label={t("a11y.role")}><Picker value={val(edit.props.accessibilityRole, isStr)} emptyLabel={t("field.none")} allowCustom options={roles.map((role) => ({value: role, label: role}))} onCommit={(value) => edit.set("accessibilityRole", value)} /></Field>
      <Field label={t("a11y.label")}><TextInput value={val(edit.props.accessibilityLabel, isStr)} onCommit={(value) => edit.set("accessibilityLabel", value || undefined)} /></Field>
      <Field label={t("a11y.description")}><TextInput value={val(edit.props.accessibilityDescription, isStr)} onCommit={(value) => edit.set("accessibilityDescription", value || undefined)} /></Field>
      <Field label={t("a11y.order")}><NumberInput value={val(edit.props.accessibilityFocusOrder, isNum)} min={0} onCommit={(value) => edit.set("accessibilityFocusOrder", value === undefined ? undefined : Math.round(value))} /></Field>
      <Hint>{t("a11y.hint")}</Hint>
    </Section>
  );
}

function JsonField({label, value, onCommit}: {label: string; value: JsonValue | undefined; onCommit(value: JsonValue | undefined): void}) {
  const t = useT(screens);
  return (
    <Field label={label} stacked>
      <textarea
        key={JSON.stringify(value)}
        defaultValue={value === undefined ? "" : JSON.stringify(value, null, 2)}
        spellCheck={false}
        rows={4}
        onBlur={(event) => {
          const text = event.target.value.trim();
          if (text === "") return onCommit(undefined);
          try {
            onCommit(JSON.parse(text) as JsonValue);
            event.target.setCustomValidity("");
          } catch {
            event.target.setCustomValidity(t("advanced.invalidJson"));
            event.target.reportValidity();
          }
        }}
        className={cn(inputClass, "h-auto min-h-20 resize-y py-1.5 font-mono text-xs leading-relaxed")}
      />
    </Field>
  );
}

function AdvancedSection({edit, node}: {edit: EditApi; node: StudioNode}) {
  const t = useT(screens);
  return (
    <Section title={t("section.advanced")} defaultOpen={false}>
      {node.type === "Control" && (
        <>
          <Field label="kind"><TextInput value={str(node.props.kind) ?? "control"} mono onCommit={(value) => edit.set("kind", value === "control" ? undefined : value)} /></Field>
          <Field label="runtimeType"><TextInput value={str(node.props.runtimeType) ?? "Control"} mono onCommit={(value) => edit.set("runtimeType", value === "Control" ? undefined : value)} /></Field>
        </>
      )}
      <Field label={t("advanced.stableId")} hint={t("advanced.stableIdHint")}><TextInput value={str(node.props.stableId)} mono onCommit={(value) => edit.set("stableId", value || undefined)} /></Field>
      <JsonField label="runtimeProperties" value={node.props.runtimeProperties} onCommit={(value) => edit.set("runtimeProperties", value && typeof value === "object" && Object.keys(value).length > 0 ? value : undefined)} />
      <Hint>{t("advanced.hint")}</Hint>
    </Section>
  );
}

// The screen itself ---------------------------------------------------------------

function ScreenInspector({doc, scene, route, editable, tsxPath, studioPath, playback, clips, restore}: {
  restore?: ReactNode;
  doc: StudioDocument;
  scene: ResolvedScene;
  route?: string;
  editable: boolean;
  tsxPath: string;
  studioPath?: string;
  playback: PlaybackContext;
  clips: ScreenClips;
}) {
  const t = useT(screens);
  const locale = useLocale((state) => state.locale);
  const manifest = useProject((state) => state.manifest);
  const update = useScreenEditor((state) => state.update);
  const settings = useScreenEditor((state) => state.settings);
  const setSettings = useScreenEditor((state) => state.setSettings);
  const resolution = manifest?.resolution;
  const mismatch = resolution && (resolution.width !== doc.scene.width || resolution.height !== doc.scene.height);
  const named = route ? playerNamesByRoute[route] : undefined;
  const present = new Map<string, Box>();
  for (const box of scene.byId.values()) present.set(nodeName(box.node), box);
  const backgrounds = useMemo(() => [
    {value: "checker", label: t("canvas.bg.checker")}, {value: "dark", label: t("canvas.bg.dark")}, {value: "light", label: t("canvas.bg.light")},
  ], [t]);
  const root = useProject((state) => state.root) ?? "";
  void locale;
  return (
    <fieldset className="min-w-0">
      <div className="hairline-b space-y-1 px-3 py-3">
        <p className="text-sm font-medium text-foreground">{doc.scene.name}</p>
        <p className="text-xs text-faint-foreground">{route ? t("screen.route", {route}) : t("screen.component")}</p>
      </div>
      <Section title={t("section.screen")}>
        <Field label={t("screen.name")}>
          <TextInput value={doc.scene.name} disabled={!editable} onCommit={(value) => value.trim() && update((current) => ({...current, scene: {...current.scene, name: value.trim()}}))} />
        </Field>
        <Field label={t("screen.size")}>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{doc.scene.width} × {doc.scene.height}</span>
        </Field>
        {mismatch && editable && (
          <div className="flex items-start gap-2 rounded-md bg-warning/10 p-2 text-sm text-warning">
            <TriangleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />
            <div className="space-y-1">
              <p>{t("screen.sizeMismatch", {width: resolution!.width, height: resolution!.height})}</p>
              <button type="button" className="text-foreground underline" onClick={() => update((current) => ({...current, scene: {...current.scene, width: resolution!.width, height: resolution!.height}}))}>{t("screen.matchSize")}</button>
            </div>
          </div>
        )}
        <Field label={t("screen.file")}>
          <div className="flex min-w-0 items-center gap-1">
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={tsxPath}>{tsxPath.slice(root.length + 1)}</span>
            <OpenExternalButton path={tsxPath} />
          </div>
        </Field>
        {studioPath && (
          <Field label={t("screen.layoutFile")}>
            <span className="block truncate font-mono text-xs text-muted-foreground" title={studioPath}>{studioPath.slice(root.length + 1)}</span>
          </Field>
        )}
        {restore}
      </Section>
      {doc.scene.kind === "scene" && <ScreenAnimationSection doc={doc} clips={clips} context={playback} editable={editable} />}
      {named && (
        <Section title={t("section.playerNames")}>
          <Hint>{t("screen.playerNamesHint")}</Hint>
          <ul className="space-y-1">
            {Object.entries(named).map(([name, types]) => {
              const box = present.get(name);
              const wrongType = box && types.length > 0 && !types.includes(runtimeTypeOf(box.node.type, box.node.props));
              return (
                <li key={name} className="flex items-center gap-2 text-sm">
                  {box ? wrongType ? <TriangleAlert className="size-3.5 text-warning" strokeWidth={1.75} /> : <CircleCheck className="size-3.5 text-success" strokeWidth={1.75} /> : <CircleDashed className="size-3.5 text-faint-foreground" strokeWidth={1.75} />}
                  <button type="button" disabled={!box} onClick={() => box && useScreenEditor.getState().select([box.id])} className={cn("font-mono", box ? "text-foreground hover:underline" : "text-faint-foreground")}>{name}</button>
                  <span className="ml-auto truncate text-xs text-faint-foreground">{t(`role.${playerNameRoles[name] ?? "generic"}` as "role.generic")}</span>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      <Section title={t("section.canvas")}>
        <Field label={t("canvas.background")}>
          <Picker
            value={settings.background}
            options={[...backgrounds, ...useBackgroundImages().map((path) => ({value: `${root}/${path}`, label: path.split("/").pop() ?? path, detail: t("canvas.bg.image")}))]}
            onCommit={(value) => setSettings({background: value ?? "checker"})}
          />
        </Field>
        <Field label={t("canvas.grid")}>
          <div className="flex items-center gap-2">
            <SwitchInput value={settings.showGrid} onCommit={(value) => setSettings({showGrid: value})} />
            <NumberInput className="flex-1" value={settings.grid} min={2} max={200} unit="px" onCommit={(value) => setSettings({grid: Math.max(2, Math.round(value ?? 8))})} />
          </div>
        </Field>
        <Field label={t("canvas.snapGrid")}><SwitchInput value={settings.snapGrid} onCommit={(value) => setSettings({snapGrid: value})} /></Field>
        <Field label={t("canvas.snapObjects")}><SwitchInput value={settings.snapObjects} onCommit={(value) => setSettings({snapObjects: value})} /></Field>
        <Field label={t("canvas.rulers")}><SwitchInput value={settings.rulers} onCommit={(value) => setSettings({rulers: value})} /></Field>
        <Field label={t("canvas.outlines")}><SwitchInput value={settings.outlines} onCommit={(value) => setSettings({outlines: value})} /></Field>
      </Section>
      {Array.isArray(doc.scene.extra?.theme) && (
        <Section title={t("section.theme")} defaultOpen={false}>
          <ul className="space-y-1">
            {(doc.scene.extra!.theme as JsonValue[]).map((token, index) => {
              const item = record(token) ?? {};
              return (
                <li key={index} className="flex items-center gap-2 text-sm">
                  <span className="checker size-4 overflow-hidden rounded-[4px] ring-1 ring-white/15"><span className="block size-full" style={{background: String(item.value)}} /></span>
                  <span className="text-foreground">{String(item.name ?? item.id)}</span>
                  <span className="ml-auto font-mono text-xs text-faint-foreground">{String(item.value)}</span>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
    </fieldset>
  );
}

function useBackgroundImages(): string[] {
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  return useMemo(() => files
    .filter((file) => file.kind === "file" && /\.(?:png|jpe?g|webp)$/iu.test(file.path) && !file.path.includes("/.prismatix") && !file.path.includes("/UI/"))
    .map((file) => file.path.slice(root.length + 1)).slice(0, 60), [files, root]);
}

export type {ReactNode};
