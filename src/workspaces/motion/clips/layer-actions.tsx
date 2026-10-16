import {ArrowDownToLine, ArrowUpToLine, Copy, Folder, Image as ImageIcon, Trash2} from "lucide-react";
import {duplicateLayer, removeLayer, uniqueId, type MotionLayer} from "@/lib/motion/model";
import {DropdownMenuItem, DropdownMenuSeparator} from "@/components/ui/dropdown-menu";
import {useMotionT} from "../shared";
import {useClip} from "./store";

// Adding, duplicating, reordering and removing layers.

export function addLayer(kind: "image" | "group", parent?: string) {
  const store = useClip.getState();
  const doc = store.doc;
  if (!doc) return;
  const id = uniqueId(kind === "group" ? "group" : "image", doc.layers.map((layer) => layer.id));
  const topZ = Math.max(0, ...doc.layers.map((layer) => layer.z ?? 0));
  const layer: MotionLayer = kind === "group"
    ? {id, kind: "group", ...(parent ? {parent} : {x: Math.round(doc.canvas.width / 2), y: Math.round(doc.canvas.height / 2)})}
    : {
      id,
      image: doc.layers.find((item) => item.image)?.image ?? "Assets/image.png",
      width: 256,
      height: 256,
      anchorX: 0.5,
      anchorY: 0.5,
      z: topZ + 1,
      ...(parent ? {parent, x: 0, y: 0} : {x: Math.round(doc.canvas.width / 2), y: Math.round(doc.canvas.height / 2)}),
    };
  store.commit({...doc, layers: [...doc.layers, layer]});
  store.selectLayer(id);
  if (parent) store.toggleExpanded(parent, true);
}

export function LayerMenuItems({layerId}: {layerId: string}) {
  const t = useMotionT();
  const run = (action: () => void) => () => action();
  return (
    <>
      <DropdownMenuItem onSelect={run(() => addLayer("image", layerId))}><ImageIcon /> {t("layer.addChildImage")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={run(() => addLayer("group", layerId))}><Folder /> {t("layer.addChildGroup")}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={run(() => {
        const store = useClip.getState();
        if (!store.doc) return;
        const result = duplicateLayer(store.doc, layerId);
        store.commit(result.doc);
        store.selectLayer(result.id);
      })}><Copy /> {t("layer.duplicate")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={run(() => restack(layerId, "front"))}><ArrowUpToLine /> {t("layer.toFront")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={run(() => restack(layerId, "back"))}><ArrowDownToLine /> {t("layer.toBack")}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={run(() => {
        const store = useClip.getState();
        if (!store.doc) return;
        store.commit(removeLayer(store.doc, layerId));
        if (store.selectedLayer === layerId) store.selectLayer(null);
      })}><Trash2 /> {t("layer.delete")}</DropdownMenuItem>
    </>
  );
}

export function restack(layerId: string, where: "front" | "back") {
  const store = useClip.getState();
  const doc = store.doc;
  if (!doc) return;
  const others = doc.layers.filter((layer) => layer.id !== layerId).map((layer) => layer.z ?? 0);
  const z = where === "front" ? Math.max(0, ...others) + 1 : Math.min(0, ...others) - 1;
  store.commit({...doc, layers: doc.layers.map((layer) => (layer.id === layerId ? {...layer, z} : layer))});
}
