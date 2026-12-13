// No imports: node tests run it.
// The camera as a frame on the stage picture ---------------------------------------------------
//
// The engine draws a source point p at centre + zoom * (p - centre) + (x, y)
// (StageView does the same). What the camera shows is therefore a frame of
// width/zoom by height/zoom centred at centre - (x, y) / zoom: dragging that
// frame over the whole stage sets x and y (the Inspector's 拖曳取景).

export interface CameraShot {
  x: number;
  y: number;
  zoom: number;
}

/** The part of the stage a shot shows, in stage pixels: its top-left corner and size. */
export function cameraFrame(shot: CameraShot, width: number, height: number): {left: number; top: number; width: number; height: number} {
  const zoom = shot.zoom > 0 ? shot.zoom : 1;
  const frameWidth = width / zoom;
  const frameHeight = height / zoom;
  return {left: width / 2 - shot.x / zoom - frameWidth / 2, top: height / 2 - shot.y / zoom - frameHeight / 2, width: frameWidth, height: frameHeight};
}

/** The shot whose frame is centred on a point of the stage (stage pixels), at the same zoom; whole pixels. */
export function shotCentredOn(point: {x: number; y: number}, zoom: number, width: number, height: number): {x: number; y: number} {
  const scale = zoom > 0 ? zoom : 1;
  return {x: Math.round((width / 2 - point.x) * scale) || 0, y: Math.round((height / 2 - point.y) * scale) || 0};
}
