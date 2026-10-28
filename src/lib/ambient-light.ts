// The prism light behind the Studio (globals.css `.prism-field`): one cool
// spotlight from the upper left, a soft beam falling from it, and film grain.
//
// The beam used to be a CSS conic gradient under `filter: blur(28px)` with an
// endless 40 s rotation, which made the GPU blur the whole window and the
// compositor redraw it on every display frame, even with nobody at the
// keyboard. It is now drawn once (blurred, at a quarter of its size) into a
// canvas, and its drift is a rotation stepped once a second, only while the
// window is visible, focused and in use, motion is not reduced and the
// computer is not on battery. A step moves the beam's far edge by a pixel or
// two of an already blurred, nearly transparent light: nothing to see, and one
// redraw a second instead of one per frame.

/** One way of the drift, from -amplitude to +amplitude (the CSS animation's 40 s alternate). */
export const swaySeconds = 40;
export const swayAmplitude = 2.5;
/** How often the drift moves while it runs. */
export const swayStepMs = 1000;

/** The beam's angle after `seconds` of drift: an eased back-and-forth starting at -amplitude. */
export function swayDegrees(seconds: number): number {
  return -swayAmplitude * Math.cos((Math.PI * seconds) / swaySeconds);
}

export interface SwayConditions {
  ambient: boolean;
  visible: boolean;
  focused: boolean;
  idle: boolean;
  reducedMotion: boolean;
  onBattery: boolean;
}

/** The drift runs only for someone looking at a lit, focused window on mains power. */
export function swayAllowed(conditions: SwayConditions): boolean {
  return conditions.ambient && conditions.visible && conditions.focused && !conditions.idle && !conditions.reducedMotion && !conditions.onBattery;
}

/** The beam box relative to the window (globals.css `.prism-beam`). */
export const beamBox = {left: -0.3, top: -0.6, width: 1.2, height: 1.6} as const;
/** Canvas pixels per CSS pixel: the light is a blur, so a quarter is plenty. */
export const beamScale = 0.25;
const blurPx = 28;

/** The conic gradient's stops: [degrees from the start angle, alpha]. */
export const beamStops: readonly (readonly [number, number])[] = [[0, 0], [10, 0.055], [17, 0.085], [26, 0.04], [36, 0], [360, 0]];

/** The canvas size for a window, in canvas pixels. */
export function beamCanvasSize(windowWidth: number, windowHeight: number): {width: number; height: number} {
  return {
    width: Math.max(1, Math.round(windowWidth * beamBox.width * beamScale)),
    height: Math.max(1, Math.round(windowHeight * beamBox.height * beamScale)),
  };
}

interface BeamContext {
  canvas: {width: number; height: number};
  filter: string;
  fillStyle: unknown;
  clearRect(x: number, y: number, width: number, height: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  createConicGradient(startAngle: number, x: number, y: number): {addColorStop(offset: number, color: string): void};
}

/**
 * Draws the beam: `conic-gradient(from 128deg at 30% 30%, ...)` blurred by
 * 28px, as the CSS drew it. CSS angles start at twelve o'clock, canvas
 * angles at three; stops fade to the light's own colour at zero alpha, so
 * the edges do not darken.
 */
export function drawBeam(context: BeamContext, windowWidth: number, windowHeight: number) {
  const {width, height} = beamCanvasSize(windowWidth, windowHeight);
  context.canvas.width = width;
  context.canvas.height = height;
  context.clearRect(0, 0, width, height);
  const gradient = context.createConicGradient(((128 - 90) * Math.PI) / 180, width * 0.3, height * 0.3);
  for (const [degrees, alpha] of beamStops) gradient.addColorStop(degrees / 360, `rgba(225, 232, 255, ${alpha})`);
  context.filter = `blur(${blurPx * beamScale}px)`;
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  context.filter = "none";
}
