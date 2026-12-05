/* Where the words of a map stand, in whole art pixels: the same inputs give the same places on every device. */

/** The words of a caption on as few lines as fit `max`, broken at its spaces; `widthOf` measures one line. A single
 *  word wider than `max` keeps a line to itself. */
export function wrapWords(text: string, widthOf: (line: string) => number, max: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.length - 1;
    const joined = `${lines[last]} ${word}`;
    if (last >= 0 && widthOf(joined) <= max) lines[last] = joined;
    else lines.push(word);
  }
  return lines;
}

export interface Box { x: number; y: number; w: number; h: number }
export interface Disc { x: number; y: number; r: number }
export type Side = 'below' | 'above' | 'right' | 'left';

/** Words to stand by a body. `x`, `y` is the body's centre and `clear` how far from it the words keep: the game's own
 *  offset, or past the body's ring where that is farther. `side` is where the game letters them; `centre` words lie on
 *  the point itself. A lower `rank` is placed sooner; within a rank the larger body (`size`, its radius) goes first. */
export interface LabelSpec { text: string; w: number; h: number; x: number; y: number; clear: number; side: Side | 'centre'; rank: number; size: number }
export interface PlacedLabel extends Box { text: string; side: Side | 'centre' }
/** What words must keep off (`keepOut`: the top bar and the dock) and would rather keep off (`discs`: every body drawn, and
 *  each pixel of a line drawn across the map as a disc of radius 1). With `apart`, two labels on one line stand at
 *  least that many pixels from each other, so two names never read as one. With `solid` (the star and the worlds of a
 *  system) words never lie on one of those: see `placeLabels`. */
export interface Surroundings { view: { w: number; h: number }; keepOut: readonly Box[]; discs: readonly Disc[]; apart?: number; solid?: readonly Disc[] }

const SIDES = ['below', 'above', 'right', 'left'] as const;
/** Among solid bodies, words beside their body keep this many pixels off its edge: letters fill their box to its
 *  sides, where over and under a body the line's own height keeps them off it. */
export const BESIDE_GAP = 4;

/** Two boxes share a pixel. */
export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
/** A box reaches inside a disc. */
export function reaches(box: Box, disc: Disc): boolean {
  const dx = disc.x - Math.min(Math.max(disc.x, box.x), box.x + box.w);
  const dy = disc.y - Math.min(Math.max(disc.y, box.y), box.y + box.h);
  return dx * dx + dy * dy < disc.r * disc.r;
}

/** The box of a label's words on a side of its body. Words over, under or on a body that is in the view are slid
 *  sideways to stay in the view, when they fit it. */
function boxOn(spec: LabelSpec, side: Side | 'centre', view: { w: number; h: number }, beside = 0): Box {
  const { w, h } = spec;
  const slides = spec.x >= 0 && spec.x < view.w && w <= view.w;
  const across = spec.x - (w >> 1);
  const x = slides ? Math.min(Math.max(across, 0), view.w - w) : across;
  if (side === 'below') return { x, y: spec.y + spec.clear, w, h };
  if (side === 'above') return { x, y: spec.y - spec.clear - h, w, h };
  if (side === 'centre') return { x, y: spec.y - (h >> 1), w, h };
  return { x: side === 'right' ? spec.x + spec.clear + beside : spec.x - spec.clear - beside - w, y: spec.y - (h >> 1), w, h };
}

/**
 * Stands each label by its body: on the game's own side when that is free, else on the next of below, above, right
 * and left. A side is free when the words there overlap no words already placed (nor, with `apart`, come nearer than
 * that to words on their own line, unless no side is that clear) and neither the top bar nor the dock;
 * a side that also lies wholly in the view and off every body is taken before one that does not. A label with no free
 * side is left out. The nearest and largest bodies are placed first: by rank, then the larger body, then the one nearer
 * the middle of the view, then the text. Whole numbers in, whole numbers out.
 *
 * With `solid` bodies, words never lie on one of them: not their own body, not another, not the star. A side that
 * reaches one is not free. Words beside their body keep `BESIDE_GAP` off it. Where no side at the game's own offset is
 * wholly in the view, the words stand farther out on the side that needs the least of it, as far as the largest of
 * those bodies is wide; a line across the map (a comet's tail) is crossed before the words are moved out, and they are
 * moved out before they are left partly outside the view. Words that can stand nowhere off those bodies are left out.
 */
export function placeLabels(specs: readonly LabelSpec[], around: Surroundings): PlacedLabel[] {
  const { view } = around;
  const from = (spec: LabelSpec): number => {
    const dx = 2 * spec.x - view.w;
    const dy = 2 * spec.y - view.h;
    return dx * dx + dy * dy;
  };
  const order = specs.map((spec, index) => ({ spec, index })).sort((a, b) =>
    a.spec.rank - b.spec.rank || b.spec.size - a.spec.size || from(a.spec) - from(b.spec)
    || (a.spec.text < b.spec.text ? -1 : a.spec.text > b.spec.text ? 1 : 0) || a.index - b.index);
  const placed: PlacedLabel[] = [];
  const apart = around.apart ?? 0;
  const widened = (box: Box): Box => ({ x: box.x - apart, y: box.y, w: box.w + 2 * apart, h: box.h });
  const { solid } = around;
  const beside = solid === undefined ? 0 : BESIDE_GAP;
  const offSolid = (box: Box): boolean => solid === undefined || !solid.some((disc) => reaches(box, disc));
  const inView = (box: Box): boolean => box.x >= 0 && box.y >= 0 && box.x + box.w <= view.w && box.y + box.h <= view.h;
  const offDiscs = (box: Box): boolean => !around.discs.some((disc) => reaches(box, disc));
  // Words are moved out no farther than past the widest body they could lie on.
  const farthest = solid === undefined ? 0 : 2 * Math.max(0, ...solid.map((disc) => disc.r)) + 2;
  for (const { spec } of order) {
    const sides = [spec.side, ...SIDES.filter((side) => side !== spec.side)];
    const clear = (box: Box, near: (box: Box) => Box): boolean => !placed.some((other) => overlaps(near(box), other)) && !around.keepOut.some((bar) => overlaps(box, bar));
    const boxes = sides.map((side) => ({ side, box: boxOn(spec, side, view, beside) })).filter(({ box }) => offSolid(box));
    // A name that can stand nowhere a space clear of the others stands where it only does not overlap them.
    const spaced = boxes.filter(({ box }) => clear(box, widened));
    const free = spaced.length > 0 || apart === 0 ? spaced : boxes.filter(({ box }) => clear(box, (same) => same));
    let best = free.find(({ box }) => inView(box) && offDiscs(box));
    if (solid === undefined) best ??= free[0];
    else {
      best ??= free.find(({ box }) => inView(box));
      // Farther out, a pixel at a time, on the side that needs the least of it: off every line first, then across one.
      for (const offLines of [true, false]) {
        for (let out = 1; best === undefined && out <= farthest; out++) {
          best = sides.filter((side) => side !== 'centre').map((side) => ({ side, box: boxOn({ ...spec, clear: spec.clear + out }, side, view, beside) }))
            .find(({ box }) => offSolid(box) && inView(box) && clear(box, widened) && (!offLines || offDiscs(box)));
        }
      }
      best ??= free[0];
    }
    if (best !== undefined) placed.push({ text: spec.text, side: best.side, ...best.box });
  }
  return placed;
}
