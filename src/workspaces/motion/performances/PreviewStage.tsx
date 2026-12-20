import * as React from "react";
import {depthBlur, depthTransform, swayOffset, type CameraState} from "@/lib/story/camera-depth";
import type {CharacterDocument} from "@/lib/project/types";
import {CoverLayers, MaskLayer, ParticleLayer, ToneLayers, toneFilter, toneLook, type ToneLook} from "@/components/stage/dressing";
import {StageFrame} from "../shared";
import {Backdrop, Sprite} from "../stage-parts";
import type {PreviewFrame} from "./simulate";

// The sample scene a performance plays on: a background and one or two
// characters, each layer drawn through the camera at its depth (the engine's
// 2.5D model), the stage shaken, toned, masked and letterboxed, a message
// window, and the flash over everything.

export interface CastMember {
  name: string;
  /** The picture: a character's default expression; none draws a figure. */
  src?: string;
  doc?: CharacterDocument | null;
  label: string;
}

/** Several tones fading into each other as one look (weights add up to at most 1). */
function mixLooks(tones: PreviewFrame["tones"]): ToneLook | undefined {
  if (tones.length === 0) return undefined;
  const look: {multiply: [number, number, number]; add: [number, number, number]; gray: number; sepia: number} = {multiply: [1, 1, 1], add: [0, 0, 0], gray: 0, sepia: 0};
  for (const {tone, weight} of tones) {
    const one = toneLook(tone, true);
    for (let channel = 0; channel < 3; channel += 1) {
      look.multiply[channel] += (one.multiply[channel]! - 1) * weight;
      look.add[channel] += one.add[channel]! * weight;
    }
    look.gray += one.gray * weight;
    look.sepia += one.sepia * weight;
  }
  return look;
}

/** A plain figure where the project has no character picture yet. */
function Figure({x, height, pose}: {x: number; height: number; pose: PreviewFrame["poses"][string]}) {
  const h = height * 0.78;
  const w = h * 0.42;
  return (
    <svg viewBox="0 0 42 100" className="absolute" aria-hidden
      style={{left: x - w / 2 + pose.x, top: height - h + pose.y, width: w, height: h, transformOrigin: "50% 100%",
        transform: `rotate(${pose.rotation}deg) scale(${pose.scale}, ${pose.scale * pose.scaleY})`}}>
      <defs>
        <linearGradient id="perf-figure" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#d8d8de" stopOpacity="0.9" />
          <stop offset="1" stopColor="#8a8a94" stopOpacity="0.85" />
        </linearGradient>
      </defs>
      <circle cx="21" cy="14" r="10" fill="url(#perf-figure)" />
      <path d="M4 100 C4 60 8 32 21 30 C34 32 38 60 38 100 Z" fill="url(#perf-figure)" />
    </svg>
  );
}

export function PreviewStage({frame, seconds, width, height, background, cast, className}: {
  frame: PreviewFrame;
  seconds: number;
  width: number;
  height: number;
  background: string | undefined;
  cast: readonly CastMember[];
  className?: string;
}) {
  const camera: CameraState = frame.camera;
  const sway = swayOffset(camera.sway, seconds, height);
  const layer = (depth: number, cover = false): React.CSSProperties => {
    const placed = depthTransform(camera, depth, width, height, {cover, extra: sway});
    const blur = depthBlur(camera, depth, height);
    return {transform: placed.transform, transformOrigin: "0 0", opacity: placed.opacity, filter: blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : undefined};
  };
  const look = mixLooks(frame.tones);
  const particles = (where: "front" | "back") => frame.particles.filter((item) => item.layer === where).map((item, index) => (
    <div key={`${where}-${index}`} className="pointer-events-none absolute inset-0" style={{...layer(frame.depths[`particles-${where}`] ?? 0), opacity: item.opacity}}>
      <ParticleLayer particles={item.particles} width={width} height={height} />
    </div>
  ));
  return (
    <StageFrame width={width} height={height} className={className}>
      <div className="absolute inset-0" style={{transform: `translate(${frame.shake.x}px, ${frame.shake.y}px)`}}>
        <div className="absolute inset-0 isolate overflow-hidden" style={{filter: toneFilter(look)}}>
          <div className="absolute inset-0" style={layer(frame.depths.bg ?? 0, true)}>
            {background ? <Backdrop path={background} /> : <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,#3a4150,#15171c_70%)]" />}
          </div>
          {particles("back")}
          {cast.map((member) => {
            const pose = frame.poses[member.name]!;
            const x = (frame.positions[member.name] ?? 0.5) * width;
            return (
              <div key={member.name} className="absolute inset-0" style={layer(frame.depths[member.name] ?? 0)}>
                {member.src ? <Sprite src={member.src} doc={member.doc} x={x} pose={pose} height={height} /> : <Figure x={x} height={height} pose={pose} />}
              </div>
            );
          })}
          {particles("front")}
          {look && <ToneLayers look={look} />}
        </div>
        {frame.masks.map((item, index) => (
          <MaskLayer key={index} mask={{...item.mask, amount: item.mask.amount * item.weight}} width={width} height={height} />
        ))}
        <CoverLayers dressing={{particles: {}, ...(frame.letterbox ? {letterbox: frame.letterbox} : {})}} height={height} />
      </div>
      {/* The message window: it stays put when the stage shakes; [shake target=window] shakes it. */}
      <div className="absolute rounded-[0.6em] bg-black/55 ring-1 ring-white/12"
        style={{left: "4%", right: "4%", bottom: "4%", height: "22%", transform: `translate(${frame.windowShake.x}px, ${frame.windowShake.y}px)`}} />
      {frame.flash && <div className="pointer-events-none absolute inset-0" style={{background: `#${frame.flash.color}`, opacity: frame.flash.level}} />}
    </StageFrame>
  );
}
