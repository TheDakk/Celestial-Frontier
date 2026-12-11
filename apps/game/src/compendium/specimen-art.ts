/* A specimen in a tile or a window, by rule: its picture is cropped to the box of its drawn pixels, then drawn at
   the largest whole number of kit pixels to the art pixel at which that box fits the space, never under 1. Each art
   pixel is copied to a whole block, so no scale is ever a fraction and nothing is smoothed, on any device. */

export interface PixelBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export interface PixelSpace { readonly w: number; readonly h: number }

/** The box of the pixels of a picture whose alpha is above 0; null when it has none. */
export function drawnBox(picture: { width: number; height: number; data: Uint8ClampedArray }): PixelBox | null {
  const { width, height, data } = picture;
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) === 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** The largest whole scale, at least 1, at which a box fits a space both ways; 1 when it does not fit even at 1. */
export function fitScale(box: PixelSpace, space: PixelSpace): number {
  const scale = Math.min(Math.floor(space.w / box.w), Math.floor(space.h / box.h));
  return Number.isFinite(scale) ? Math.max(1, scale) : 1;
}

const kit = (n: number): string => `calc(${n} * var(--kit-px))`;

/**
 * The specimen of a picture, for a space measured in kit pixels: a canvas of the space's size, one picture pixel to
 * the kit pixel, with the picture's drawn box at scale `fitScale` standing on the bottom middle (the odd column, if
 * there is one, at the right). A specimen too large at scale 1 shows its bottom middle. A picture with nothing drawn
 * gives the empty canvas. The specimen faces the way its picture does. The scale is told in `data-scale`, and the
 * drawn size at that scale in `data-wide` and `data-high`.
 */
export function specimenArt(picture: HTMLCanvasElement, space: PixelSpace): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'specimen-art';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = space.w;
  canvas.height = space.h;
  Object.assign(canvas.style, { width: kit(space.w), height: kit(space.h), imageRendering: 'pixelated', transform: picture.style.transform });
  const source = picture.width > 0 && picture.height > 0 ? picture.getContext('2d')?.getImageData(0, 0, picture.width, picture.height) : undefined;
  const box = source === undefined ? null : drawnBox(source);
  const context = canvas.getContext('2d');
  if (source === undefined || box === null || context === null || space.w <= 0 || space.h <= 0) return canvas;
  const scale = fitScale(box, space);
  canvas.dataset['scale'] = String(scale);
  // The specimen's own size as drawn: what stands under it (a shadow) and round it (a window) is measured from these.
  canvas.dataset['wide'] = String(box.w * scale);
  canvas.dataset['high'] = String(box.h * scale);
  const left = Math.floor((space.w - box.w * scale) / 2);
  const top = space.h - box.h * scale;
  const image = context.createImageData(space.w, space.h);
  for (let y = Math.max(0, top); y < space.h; y++) {
    const from = (box.y + Math.floor((y - top) / scale)) * source.width + box.x;
    for (let x = Math.max(0, left); x < Math.min(space.w, left + box.w * scale); x++) {
      const at = (from + Math.floor((x - left) / scale)) * 4;
      image.data.set(source.data.subarray(at, at + 4), (y * space.w + x) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
