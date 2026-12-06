import { vi } from 'vitest';

// jsdom lays nothing out and has no canvas, no ResizeObserver and no pixel ratio but 1. These stand in for them so a
// test can give a skin a box in device pixels and read what was painted on it.

/** Every observer made on the page, in order, with what each watches. */
export class StubObserver {
  static made: StubObserver[] = [];
  readonly watched = new Set<Element>();
  disconnected = false;
  constructor(readonly told: (entries: ResizeObserverEntry[]) => void) { StubObserver.made.push(this); }
  observe(el: Element): void { this.watched.add(el); }
  unobserve(el: Element): void { this.watched.delete(el); }
  disconnect(): void { this.disconnected = true; this.watched.clear(); }
  /** Tells the observer of an element it watches, as the browser would after laying it out. `device` is the browser's
   *  own count of device pixels, when it gives one. */
  tell(el: Element, device?: readonly [number, number]): void {
    if (!this.watched.has(el)) return;
    const box = el.getBoundingClientRect();
    this.told([{ target: el, contentRect: box, ...(device === undefined ? {} : { devicePixelContentBoxSize: [{ inlineSize: device[0], blockSize: device[1] }] }) } as unknown as ResizeObserverEntry]);
  }
}
/** Puts the stand-in observer on the page for the rest of the test file. Call before anything of the kit is made. */
export function stubObservers(): void {
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = StubObserver;
}
/** The observers that watch an element now. */
export const watching = (el: Element): StubObserver[] => StubObserver.made.filter((one) => one.watched.has(el));

export function setRatio(ratio: number): void {
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: ratio });
}

/** Gives an element a box of `w` by `h` DEVICE pixels at the page's ratio, with its corner at (`x`, `y`) device
 *  pixels, and tells every observer that watches it. */
export function box(el: Element, w: number, h: number, at: readonly [number, number] = [0, 0], device?: readonly [number, number]): void {
  const ratio = window.devicePixelRatio;
  const [left, top] = [at[0] / ratio, at[1] / ratio];
  const rect = { left, top, right: left + w / ratio, bottom: top + h / ratio, width: w / ratio, height: h / ratio, x: left, y: top, toJSON: () => ({}) };
  (el as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () => rect as DOMRect;
  for (const one of watching(el)) one.tell(el, device);
}

const filled = new WeakMap<HTMLCanvasElement, { w: number; h: number; rows: string[][]; paints: number }>();
/** Replaces getContext('2d') with a recorder of filled rectangles for the rest of the test file: each call starts a
 *  fresh picture of the canvas's size, as setting a canvas's size clears it. */
export function recordFills(): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    const picture = { w: this.width, h: this.height, rows: Array.from({ length: this.height }, () => new Array<string>(this.width).fill('')), paints: (filled.get(this)?.paints ?? 0) + 1 };
    filled.set(this, picture);
    return {
      fillStyle: '',
      fillRect(this: { fillStyle: string }, x: number, y: number, w: number, h: number): void {
        for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
          if (i < 0 || j < 0 || i >= picture.w || j >= picture.h) throw new Error('filled off the canvas');
          if (picture.rows[j]![i] !== '') throw new Error(`pixel ${i},${j} is filled twice`);
          picture.rows[j]![i] = this.fillStyle;
        }
      },
    } as unknown as CanvasRenderingContext2D;
  } as HTMLCanvasElement['getContext']);
}
/** What was painted on a canvas: its size, the colour of each pixel ('' where clear), and how often it was painted. */
export function fillsOf(canvas: HTMLCanvasElement): { w: number; h: number; rows: string[][]; paints: number } {
  const found = filled.get(canvas);
  if (found === undefined) throw new Error('nothing was painted on this canvas');
  return found;
}
export const paintsOf = (canvas: HTMLCanvasElement): number => filled.get(canvas)?.paints ?? 0;
