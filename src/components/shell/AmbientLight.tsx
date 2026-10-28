import {useEffect, useRef, useState} from "react";
import {useAppearance} from "@/lib/appearance";
import {usePageActivity} from "@/lib/use-page-activity";
import {drawBeam, swayAllowed, swayDegrees, swayStepMs} from "@/lib/ambient-light";

// The prism light behind every workspace (lib/ambient-light.ts): a static
// spotlight and grain (CSS), and the beam, drawn once into a canvas and
// turned a little once a second while someone is using the window.

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const list = matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

interface BatteryLike extends EventTarget {
  charging: boolean;
}

/** True on a laptop running from its battery (where the browser can tell). */
function useOnBattery(): boolean {
  const [onBattery, setOnBattery] = useState(false);
  useEffect(() => {
    const getBattery = (navigator as Navigator & {getBattery?: () => Promise<BatteryLike>}).getBattery;
    if (typeof getBattery !== "function") return;
    let battery: BatteryLike | null = null;
    let live = true;
    const update = () => battery && setOnBattery(!battery.charging);
    getBattery.call(navigator).then((value) => {
      if (!live) return;
      battery = value;
      update();
      battery.addEventListener("chargingchange", update);
    }).catch(() => undefined);
    return () => {
      live = false;
      battery?.removeEventListener("chargingchange", update);
    };
  }, []);
  return onBattery;
}

export function AmbientLight() {
  const ambient = useAppearance((state) => state.ambient);
  const beam = useRef<HTMLCanvasElement>(null);
  const visible = usePageActivity((state) => state.visible);
  const focused = usePageActivity((state) => state.focused);
  const idle = usePageActivity((state) => state.idle);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const onBattery = useOnBattery();
  /** Seconds of drift so far: it pauses where it is and goes on from there. */
  const drift = useRef(0);

  // The beam is drawn for the window's size, again after a resize settles.
  useEffect(() => {
    const canvas = beam.current;
    const context = canvas?.getContext("2d");
    if (!ambient || !canvas || !context) return;
    let drawn = "";
    const draw = () => {
      const size = `${window.innerWidth}x${window.innerHeight}`;
      if (size === drawn) return;
      drawn = size;
      drawBeam(context, window.innerWidth, window.innerHeight);
    };
    draw();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const resized = () => {
      clearTimeout(timer);
      timer = setTimeout(draw, 150);
    };
    window.addEventListener("resize", resized);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", resized);
    };
  }, [ambient]);

  const sway = swayAllowed({ambient, visible, focused, idle, reducedMotion, onBattery});
  useEffect(() => {
    const canvas = beam.current;
    if (!canvas) return;
    if (reducedMotion) {
      canvas.style.transform = "none";
      return;
    }
    const place = () => (canvas.style.transform = `rotate(${swayDegrees(drift.current).toFixed(3)}deg)`);
    place();
    if (!sway) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      drift.current += (now - last) / 1000;
      last = now;
      place();
    }, swayStepMs);
    return () => clearInterval(timer);
  }, [sway, reducedMotion]);

  return (
    <div className="prism-field" aria-hidden>
      <canvas ref={beam} className="prism-beam" />
      <div className="prism-grain" />
    </div>
  );
}
