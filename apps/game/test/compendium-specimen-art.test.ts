// @vitest-environment jsdom
// A specimen is cropped to its drawn pixels and drawn at the largest whole scale that fits its space.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { drawnBox, fitScale, specimenArt } from '../src/compendium';

/* jsdom has no canvas: each canvas here keeps the pixels put on it, and gives them back when read. */
type Image = { width: number; height: number; data: Uint8ClampedArray };
const held = new WeakMap<HTMLCanvasElement, Image>();
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    const canvas = this;
    return {
      createImageData: (width: number, height: number): Image => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
      putImageData(image: Image, x: number, y: number): void {
        if (x !== 0 || y !== 0 || image.width !== canvas.width || image.height !== canvas.height) throw new Error('painted off the canvas');
        held.set(canvas, image);
      },
      getImageData(x: number, y: number, width: number, height: number): Image {
        if (x !== 0 || y !== 0 || width !== canvas.width || height !== canvas.height) throw new Error('read off the canvas');
        return held.get(canvas) ?? { width, height, data: new Uint8ClampedArray(width * height * 4) };
      },
    } as unknown as CanvasRenderingContext2D;
  } as HTMLCanvasElement['getContext']);
});

const RED = 0xff0000, GREEN = 0x00ff00, BLUE = 0x0000ff;

/** A clear picture with one patch of `colour`, whose top left pixel is `corner`. */
function pictureOf(width: number, height: number, patch: { x: number; y: number; w: number; h: number } | null, colour = GREEN, corner = RED): Image {
  const data = new Uint8ClampedArray(width * height * 4);
  if (patch !== null) {
    for (let y = patch.y; y < patch.y + patch.h; y++) {
      for (let x = patch.x; x < patch.x + patch.w; x++) {
        const c = x === patch.x && y === patch.y ? corner : colour;
        data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], (y * width + x) * 4);
      }
    }
  }
  return { width, height, data };
}

function canvasOf(image: Image): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  held.set(canvas, image);
  return canvas;
}

/** The colour (0xRRGGBB) of a pixel of a canvas; null where it is clear. */
function pixel(canvas: HTMLCanvasElement, x: number, y: number): number | null {
  const image = held.get(canvas);
  if (image === undefined) return null;
  const i = (y * image.width + x) * 4;
  return image.data[i + 3] === 0 ? null : (image.data[i]! << 16) | (image.data[i + 1]! << 8) | image.data[i + 2]!;
}
const drawnCount = (canvas: HTMLCanvasElement): number => {
  const image = held.get(canvas);
  let count = 0;
  if (image !== undefined) for (let i = 3; i < image.data.length; i += 4) if (image.data[i] !== 0) count++;
  return count;
};

describe('drawnBox', () => {
  it('is the box of the drawn patch of a 96 by 64 picture', () => {
    expect(drawnBox(pictureOf(96, 64, { x: 30, y: 25, w: 40, h: 20 }))).toEqual({ x: 30, y: 25, w: 40, h: 20 });
    expect(drawnBox(pictureOf(96, 64, { x: 0, y: 0, w: 96, h: 64 }))).toEqual({ x: 0, y: 0, w: 96, h: 64 });
    expect(drawnBox(pictureOf(96, 64, { x: 95, y: 63, w: 1, h: 1 }))).toEqual({ x: 95, y: 63, w: 1, h: 1 });
  });

  it('spans pixels far apart, and counts the faintest pixel as drawn', () => {
    const picture = pictureOf(96, 64, { x: 5, y: 60, w: 1, h: 1 });
    picture.data[(2 * 96 + 90) * 4 + 3] = 1; // alpha 1 at (90, 2)
    expect(drawnBox(picture)).toEqual({ x: 5, y: 2, w: 86, h: 59 });
  });

  it('is null for a picture with nothing drawn, or of no size', () => {
    expect(drawnBox(pictureOf(96, 64, null))).toBeNull();
    expect(drawnBox({ width: 0, height: 0, data: new Uint8ClampedArray(0) })).toBeNull();
  });
});

describe('fitScale', () => {
  const TILE = { w: 64, h: 48 }, WINDOW = { w: 150, h: 90 };

  it('is the largest whole scale at which the box fits a 64 by 48 tile', () => {
    // small (a 48 by 32 picture) drawn 30 by 20: 64 / 30 = 2.13, 48 / 20 = 2.4: both allow 2.
    expect(fitScale({ w: 30, h: 20 }, TILE)).toBe(2);
    // small, drawn to its edges, 48 by 32: 64 / 48 = 1.33, 48 / 32 = 1.5: 1.
    expect(fitScale({ w: 48, h: 32 }, TILE)).toBe(1);
    // medium (96 by 64) drawn 60 by 40: 64 / 60 = 1.07, 48 / 40 = 1.2: 1.
    expect(fitScale({ w: 60, h: 40 }, TILE)).toBe(1);
    // large (144 by 96) drawn 100 by 70, and guardian (240 by 160) drawn 200 by 130: neither fits at 1; 1 all the same.
    expect(fitScale({ w: 100, h: 70 }, TILE)).toBe(1);
    expect(fitScale({ w: 200, h: 130 }, TILE)).toBe(1);
    // A seed of 8 by 6: 64 / 8 = 8, 48 / 6 = 8.
    expect(fitScale({ w: 8, h: 6 }, TILE)).toBe(8);
  });

  it('is the largest whole scale at which the box fits a 150 by 90 window', () => {
    // small drawn 30 by 20: 150 / 30 = 5, 90 / 20 = 4.5: the height allows 4.
    expect(fitScale({ w: 30, h: 20 }, WINDOW)).toBe(4);
    // small to its edges, 48 by 32: 150 / 48 = 3.1, 90 / 32 = 2.8: 2.
    expect(fitScale({ w: 48, h: 32 }, WINDOW)).toBe(2);
    // medium drawn 60 by 40: 150 / 60 = 2.5, 90 / 40 = 2.25: 2. Drawn 50 by 30: 3 and 3: 3.
    expect(fitScale({ w: 60, h: 40 }, WINDOW)).toBe(2);
    expect(fitScale({ w: 50, h: 30 }, WINDOW)).toBe(3);
    // large drawn 100 by 70: 1.5 and 1.29: 1. Guardian drawn 200 by 130: does not fit; 1.
    expect(fitScale({ w: 100, h: 70 }, WINDOW)).toBe(1);
    expect(fitScale({ w: 200, h: 130 }, WINDOW)).toBe(1);
    expect(fitScale({ w: 8, h: 6 }, WINDOW)).toBe(15); // 150 / 8 = 18.75, 90 / 6 = 15
  });

  it('takes the side that fits least, and an exact fit', () => {
    expect(fitScale({ w: 32, h: 24 }, TILE)).toBe(2); // exactly twice
    expect(fitScale({ w: 33, h: 24 }, TILE)).toBe(1); // one pixel too wide for twice
    expect(fitScale({ w: 16, h: 48 }, TILE)).toBe(1); // four across, but only once in height
    expect(fitScale({ w: 64, h: 12 }, TILE)).toBe(1); // four in height, but only once across
  });

  it('is 1 for a box larger than the space, and for a box or space of no size', () => {
    expect(fitScale({ w: 240, h: 160 }, TILE)).toBe(1);
    expect(fitScale({ w: 65, h: 10 }, TILE)).toBe(1);
    expect(fitScale({ w: 0, h: 0 }, TILE)).toBe(1);
    expect(fitScale({ w: 30, h: 20 }, { w: 0, h: 0 })).toBe(1);
  });
});

describe('specimenArt', () => {
  it('draws the cropped patch at its whole scale, standing on the bottom middle of the space', () => {
    // A 30 by 20 patch of a small picture in a 64 by 48 tile: scale 2, so 60 by 40. 2 clear columns each side
    // ((64 - 60) / 2) and 8 clear rows above (48 - 40); its feet on the last row.
    const art = specimenArt(canvasOf(pictureOf(48, 32, { x: 9, y: 6, w: 30, h: 20 })), { w: 64, h: 48 });
    expect([art.width, art.height]).toEqual([64, 48]);
    expect(art.dataset['scale']).toBe('2');
    expect(drawnCount(art)).toBe(60 * 40);
    // The patch's corner pixel is a block of 2 by 2 at (2, 8).
    expect([pixel(art, 2, 8), pixel(art, 3, 8), pixel(art, 2, 9), pixel(art, 3, 9)]).toEqual([RED, RED, RED, RED]);
    expect([pixel(art, 4, 8), pixel(art, 2, 10), pixel(art, 4, 10)]).toEqual([GREEN, GREEN, GREEN]);
    expect([pixel(art, 1, 8), pixel(art, 2, 7), pixel(art, 62, 47), pixel(art, 1, 47)]).toEqual([null, null, null, null]);
    expect([pixel(art, 61, 47), pixel(art, 2, 47)]).toEqual([GREEN, GREEN]);
  });

  it('gives the left the odd column when the specimen cannot stand exactly in the middle', () => {
    // 21 by 16 in 150 by 90: 150 / 21 = 7.1, 90 / 16 = 5.6: scale 5, so 105 by 80. 45 clear columns: 22 at the left
    // and 23 at the right; 10 clear rows above. The corner pixel is a block of 5 by 5 at (22, 10).
    const art = specimenArt(canvasOf(pictureOf(48, 32, { x: 0, y: 0, w: 21, h: 16 })), { w: 150, h: 90 });
    expect(art.dataset['scale']).toBe('5');
    expect([pixel(art, 21, 10), pixel(art, 22, 10), pixel(art, 26, 14), pixel(art, 27, 10), pixel(art, 126, 89), pixel(art, 127, 89)])
      .toEqual([null, RED, RED, GREEN, GREEN, null]);
    expect(pixel(art, 22, 9)).toBeNull();
  });

  it('has a CSS size that is a whole number of kit pixels each way, and is drawn hard-edged', () => {
    const art = specimenArt(canvasOf(pictureOf(48, 32, { x: 9, y: 6, w: 30, h: 20 })), { w: 64, h: 48 });
    expect([art.style.width, art.style.height]).toEqual(['calc(64 * var(--kit-px))', 'calc(48 * var(--kit-px))']);
    const whole = /^calc\((\d+) \* var\(--kit-px\)\)$/;
    expect(Number.isInteger(Number(whole.exec(art.style.width)?.[1]))).toBe(true);
    expect(art.style.imageRendering).toBe('pixelated');
    expect(art.getAttribute('aria-hidden')).toBe('true');
    const wide = specimenArt(canvasOf(pictureOf(96, 64, { x: 3, y: 3, w: 60, h: 40 })), { w: 150, h: 90 });
    expect([wide.style.width, wide.style.height, wide.dataset['scale']]).toEqual(['calc(150 * var(--kit-px))', 'calc(90 * var(--kit-px))', '2']);
  });

  it('is an empty canvas of the space\'s size for a picture with nothing drawn', () => {
    const sizeless = document.createElement('canvas');
    [sizeless.width, sizeless.height] = [0, 0];
    for (const picture of [canvasOf(pictureOf(96, 64, null)), sizeless]) {
      const art = specimenArt(picture, { w: 64, h: 48 });
      expect([art.width, art.height]).toEqual([64, 48]);
      expect([art.style.width, art.style.height]).toEqual(['calc(64 * var(--kit-px))', 'calc(48 * var(--kit-px))']);
      expect(drawnCount(art)).toBe(0);
    }
  });

  it('shows the bottom middle of a specimen too large for the space, at scale 1', () => {
    // A guardian drawn to its edges, 240 by 160, in a 64 by 48 tile: columns 88 to 151 ((240 - 64) / 2 = 88) of rows 112 to 159.
    const picture = pictureOf(240, 160, { x: 0, y: 0, w: 240, h: 160 });
    picture.data.set([0, 0, 255, 255], (112 * 240 + 88) * 4);
    picture.data.set([0, 0, 255, 255], (159 * 240 + 151) * 4);
    const art = specimenArt(canvasOf(picture), { w: 64, h: 48 });
    expect(art.dataset['scale']).toBe('1');
    expect(drawnCount(art)).toBe(64 * 48);
    expect([pixel(art, 0, 0), pixel(art, 1, 0), pixel(art, 63, 47), pixel(art, 62, 47)]).toEqual([BLUE, GREEN, BLUE, GREEN]);
  });

  it('faces the way its picture faces', () => {
    const picture = canvasOf(pictureOf(48, 32, { x: 9, y: 6, w: 30, h: 20 }));
    expect(specimenArt(picture, { w: 64, h: 48 }).style.transform).toBe('');
    picture.style.transform = 'scaleX(-1)';
    expect(specimenArt(picture, { w: 64, h: 48 }).style.transform).toBe('scaleX(-1)');
  });

  it('leaves its picture as it was', () => {
    const image = pictureOf(48, 32, { x: 9, y: 6, w: 30, h: 20 });
    const before = image.data.slice();
    const picture = canvasOf(image);
    specimenArt(picture, { w: 64, h: 48 });
    expect([picture.width, picture.height]).toEqual([48, 32]);
    expect(image.data).toEqual(before);
  });
});
