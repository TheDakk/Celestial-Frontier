import { describe, expect, it } from 'vitest';
import { parseCatalogueText, type Catalogue, type Part } from '@cf/art-format';
import { assemble, compose } from '@cf/art-compose';
import { buildRecipe, type Recipe } from '@cf/art-recipe';
import { testCountsPackText, testPartsText, testSpeciesPackText } from '@cf/art-testparts';
import {
  checkPack, countFindings, fewerTipPoses, formatReport, numberedCopy, partViews, silhouetteTips, TIP_FAMILIES, type PackReport, type PartView,
} from '../tools/check-pack.mjs';
import { planted } from './support/placeholder-check';
import { poseSweepBudget } from './support/budget';

// A pose-sweep file: it drives the pack checker over the counts pack, once for each planted fault. Its tests take the pose-sweep budget, for the reason written at POSE_SWEEP_BUDGET_MS.
poseSweepBudget();

// The checker's counting checks: can a player count the eyes and the limbs in every pose? Each is shown both ways on
// the counts pack (packages/art-testparts/src/counts.txt), which is drawn so that every eye and limb can be counted:
// the pack as written is found sound, and one planted fault at a time is found, by the check that names it and by no other.
// The edges of each rule are held on views and tip lengths written by hand (countFindings, fewerTipPoses).
const SOUND = testCountsPackText();
const POSES = ['rest', 'approach', 'windup', 'strike', 'recover', 'hit', 'faint'];
const STANDING = ['rest', 'approach', 'windup', 'strike', 'recover'];
const OPEN_POSES = POSES.filter((pose) => pose !== 'faint');
const LABEL_BASE = 29; // the label of part 0 in a label picture (numberedCopy)

const linesOf = (r: PackReport, start: string): string[] => formatReport(r).split('\n').filter((l) => l.startsWith(start));
const posesOf = (found: readonly { pose: string }[]): string[] => POSES.filter((pose) => found.some((f) => f.pose === pose));
/** What the counting checks found, by check. */
const found = (r: PackReport): Record<string, number> => ({ eyes: r.coveredEyes.length, limbs: r.coveredLimbs.length, merged: r.mergedLimbs.length, tips: r.fewerTips.length, sunk: r.sunkFeatures.length });
const NOTHING = { eyes: 0, limbs: 0, merged: 0, tips: 0, sunk: 0 };

/** A picture from rows of text: any character but `.` is drawn. */
function drawn(rows: readonly string[]): { w: number; h: number; pixels: Uint8Array } {
  const w = Math.max(...rows.map((row) => row.length));
  const pixels = new Uint8Array(w * rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') pixels[y * w + x] = 1; }));
  return { w, h: rows.length, pixels };
}
/** A comb: `prongs` prongs 3 wide and 10 tall, 2 apart, on a bar 6 tall, in a margin of empty pixels; `joined` fills the gap after the first prong. */
function comb(prongs: number, joined = false): { w: number; h: number; pixels: Uint8Array } {
  const width = prongs * 5 - 2;
  const prong = Array.from({ length: width }, (_, x) => (x % 5 < 3 || (joined && x < 8) ? '#' : '.')).join('');
  const rows = [...Array.from({ length: 10 }, () => prong), ...Array.from({ length: 6 }, () => '#'.repeat(width))];
  return drawn(['', ...rows.map((row) => `.${row}.`), '']);
}

/** A sturdy creature of the pack `text` (four legs unless `limbs` says otherwise), its recipe, and its label pictures at rest. */
function creature(text: string, genes: { limbs?: number; eyes?: number } = {}): { catalogue: Catalogue; recipe: Recipe; top: { w: number; h: number; pixels: Uint8Array }; bottom: Uint8Array; finished: Uint8Array; cache: Map<string, Part> } {
  const catalogue = parseCatalogueText(text);
  const genome = { kingdom: 'fauna', body: 0, loco: 0, habitat: 0, size: 2, head: 0, tail: 1, limbs: genes.limbs ?? 1, eyes: genes.eyes ?? 0, pattern: 0, skin: 3, color: 0, accent: 0, lumin: false, seed: 1 };
  const recipe = buildRecipe(genome, [], catalogue);
  expect(recipe.scaffoldId).toBe('quadruped/sturdy/medium');
  const cache = new Map<string, Part>();
  const all = numberedCopy(recipe, catalogue, cache, () => 'label');
  const top = assemble(all.recipe, 'rest', all.catalogue).buffer;
  const bottom = assemble({ ...all.recipe, parts: [...all.recipe.parts].reverse() }, 'rest', all.catalogue).buffer.pixels;
  return { catalogue, recipe, top, bottom, finished: compose(recipe, 'rest', catalogue).buffer.pixels, cache };
}
const partAt = (recipe: Recipe, slot: string, index: number): number => recipe.parts.findIndex((p) => p.slot === slot && p.index === index);

/** A limb's view written by hand: `reach` of `span` showing, touching the parts of `touch` (part number to places). */
const limb = (k: number, slot: string, reach: number, span: number, touch: [number, number][] = []): PartView =>
  ({ k, slot, index: k, partId: `p${k}`, frame: 'rest', drawn: span * 3, span, shown: reach * 3, reach, touch: new Map(touch) });
/** An eye's view written by hand, from its pieces as [shown, drawn]. */
const eye = (k: number, pieces: [number, number][]): PartView =>
  ({ k, slot: 'eyes', index: k, partId: `p${k}`, frame: 'rest', drawn: pieces.reduce((n, p) => n + p[1], 0), span: 4, shown: pieces.reduce((n, p) => n + p[0], 0), pieces: pieces.map(([shown, drawn]) => ({ shown, drawn })) });

describe('silhouetteTips: the separate tips a player can count on a silhouette', () => {
  it('counts each prong of a comb, at any number of prongs', () => {
    for (const prongs of [2, 3, 5, 8]) expect(silhouetteTips(comb(prongs), 6).count).toBe(prongs);
  });

  it('counts two prongs drawn with no gap between them as one', () => {
    expect(silhouetteTips(comb(5, true), 6).count).toBe(4);
  });

  it('does not count a tip shorter than the least length: the same comb has no prong long enough at 12', () => {
    // each prong stands 10 above the bar: at a least length of 12 only the two ends of the whole shape are left
    expect(silhouetteTips(comb(5), 12).count).toBeLessThan(5);
    expect(silhouetteTips(comb(5), 6).count).toBe(5);
  });

  it('gives no tip for an empty picture, and names a pixel of the silhouette for each tip it counts', () => {
    expect(silhouetteTips(drawn(['....', '....']), 6)).toEqual({ count: 0, tips: [], lengths: [] });
    const picture = comb(5);
    const { count, tips, lengths } = silhouetteTips(picture, 6);
    expect(tips).toHaveLength(count);
    // each prong stands 10 above the bar: its length is measured back to where it parts from its neighbour, 8 or more
    expect(lengths).toHaveLength(count);
    expect(lengths.every((length) => length >= 8)).toBe(true);
    expect(lengths.filter((length) => length <= 12)).toHaveLength(count - 1);
    // every tip is at the top of a prong: the first drawn row
    expect(tips.map((i) => Math.floor(i / picture.w))).toEqual([1, 1, 1, 1, 1]);
  });
});

describe('fewerTipPoses: like is counted with like, and a pose must show fewer tips by both counts', () => {
  const least = 6;
  const tips = (poses: Record<string, number[]>): Map<string, number[]> => new Map(Object.entries(poses));

  it('lists a pose that lost a limb: fewer tips of full length and fewer tips in all', () => {
    expect(fewerTipPoses(tips({ rest: [10, 10, 10, 10, 10], strike: [10, 10, 10, 10] }), least)).toEqual([{ pose: 'strike', tips: 4, rest: 5, allTips: 4, allRest: 5 }]);
  });

  it('does not list a pose whose limb only draws shorter: one count falls, the other does not', () => {
    // the fifth tip is 5 long in strike: under the least length, and still a tip
    expect(fewerTipPoses(tips({ rest: [10, 10, 10, 10, 10], strike: [10, 10, 10, 10, 5] }), least)).toEqual([]);
  });

  it('does not list a pose that lost a tip rest never counted at full length', () => {
    // rest has a sixth, short tip (a claw\'s notch); strike has not: fewer in all, as many of full length
    expect(fewerTipPoses(tips({ rest: [10, 10, 10, 10, 10, 4], strike: [10, 10, 10, 10, 10] }), least)).toEqual([]);
  });

  it('holds rest and pose to the same least length: a tip exactly as long as the least counts as full length in both', () => {
    expect(fewerTipPoses(tips({ rest: [6, 6, 6], hit: [6, 6, 5.5] }), least)).toEqual([]);
    expect(fewerTipPoses(tips({ rest: [6, 6, 6], hit: [6, 6] }), least)).toEqual([{ pose: 'hit', tips: 2, rest: 3, allTips: 2, allRest: 3 }]);
  });

  it('lists nothing for rest itself, for a pose with as many or more tips, or without a rest pose', () => {
    expect(fewerTipPoses(tips({ rest: [10, 10], windup: [10, 10], strike: [10, 10, 10] }), least)).toEqual([]);
    expect(fewerTipPoses(tips({ windup: [10], strike: [] }), least)).toEqual([]);
  });
});

describe('countFindings: the edges of each rule, on views written by hand', () => {
  it('an eye needs half its pixels, rounded up: 3 of 5, and exactly half of an even count is enough', () => {
    const needs = (shown: number, of: number): number[] => countFindings([eye(0, [[shown, of]])], 'medium').eyes.map((e) => e.needed);
    expect(needs(2, 5)).toEqual([3]); // half of 5 is 2.5: two pixels are under half
    expect(needs(3, 5)).toEqual([]);
    expect(needs(2, 4)).toEqual([]); // exactly half shows: not covered
    expect(needs(1, 4)).toEqual([2]);
    expect(needs(0, 1)).toEqual([1]);
    expect(needs(0, 0)).toEqual([]); // a frame that draws nothing owes nothing here (the hidden-part rule holds an eye to one pixel)
  });

  it('each eye of a part that draws several is held to half of its own pixels: one of two wholly hidden is found', () => {
    // half of the part's pixels show, all of them the first eye's
    const f = countFindings([eye(7, [[8, 8], [0, 8]])], 'medium');
    expect(f.eyes).toEqual([{ partId: 'p7', index: 7, piece: 2, pieces: 2, shown: 0, drawn: 8, needed: 4 }]);
    expect(countFindings([eye(7, [[8, 8], [4, 8]])], 'medium').eyes).toEqual([]);
  });

  it('a limb must show a piece 3 pixels long times the scale, and a short limb only half its own length', () => {
    const needed = (tier: 'small' | 'medium' | 'large' | 'guardian', reach: number, span: number): number[] => countFindings([limb(0, 'farLimbs', reach, span)], tier).limbs.map((l) => l.needed);
    expect([needed('small', 2, 40), needed('medium', 5, 40), needed('large', 8, 40), needed('guardian', 14, 40)]).toEqual([[3], [6], [9], [15]]);
    expect([needed('small', 3, 40), needed('medium', 6, 40), needed('large', 9, 40), needed('guardian', 15, 40)]).toEqual([[], [], [], []]);
    // a limb 8 long at the medium tier cannot be asked for much more than itself: half of it (4) is enough, 3 is not
    expect(needed('medium', 4, 8)).toEqual([]);
    expect(needed('medium', 3, 8)).toEqual([4]);
    // half is rounded up: of a limb 7 long, 4
    expect(needed('medium', 3, 7)).toEqual([4]);
    // a limb twice the least length or longer is held to the least length, never to more
    expect([needed('medium', 5, 12), needed('medium', 6, 12), needed('medium', 6, 99)]).toEqual([[6], [], []]);
  });

  it('a leg merges with a leg and a wing with a wing, never a wing with a leg', () => {
    const merged = (a: string, b: string): number => countFindings([limb(0, a, 8, 20, [[1, 8]]), limb(1, b, 20, 20, [[0, 8]])], 'medium').merged.length;
    expect([merged('farLimbs', 'nearLimbs'), merged('farWings', 'nearWings'), merged('nearLimbs', 'nearLimbs')]).toEqual([1, 1, 1]);
    expect([merged('farWings', 'nearLimbs'), merged('nearLimbs', 'nearWings'), merged('farLimbs', 'farWings')]).toEqual([0, 0, 0]);
  });

  it('merged needs the touch all the way along the showing piece: one place short is two limbs', () => {
    const merged = (touch: number): number => countFindings([limb(0, 'farLimbs', 8, 20, [[1, touch]]), limb(1, 'nearLimbs', 20, 20, [[0, touch]])], 'medium').merged.length;
    expect([merged(7), merged(8), merged(9)]).toEqual([0, 1, 1]);
  });

  it('a pair merged into each other is listed once, under the shorter piece, then the earlier part', () => {
    const pair = (reachA: number, reachB: number): string[] => countFindings([limb(0, 'farLimbs', reachA, 20, [[1, 12]]), limb(1, 'nearLimbs', reachB, 20, [[0, 12]])], 'medium').merged.map((m) => `${m.slot} with ${m.withSlot}`);
    expect(pair(10, 12)).toEqual(['farLimbs with nearLimbs']);
    expect(pair(12, 10)).toEqual(['nearLimbs with farLimbs']);
    expect(pair(12, 12)).toEqual(['farLimbs with nearLimbs']);
  });

  it('a covered limb is a covered limb and nothing more: it is not also listed as merged', () => {
    // 5 long where 6 are needed, lying against its neighbour all the way
    const f = countFindings([limb(0, 'farLimbs', 5, 20, [[1, 5]]), limb(1, 'nearLimbs', 20, 20, [[0, 5]])], 'medium');
    expect(f.limbs.map((l) => l.slot)).toEqual(['farLimbs']);
    expect(f.merged).toEqual([]);
  });
});

describe('partViews: what each eye, limb and feature shows in a picture', () => {
  it('a piece of a limb is joined corner to corner as well as side to side: a stair of six pixels is six long', () => {
    const { catalogue, recipe, top } = creature(SOUND);
    const k = partAt(recipe, 'farLimbs', 0);
    const label = k + LABEL_BASE;
    const own = [...top.pixels.keys()].filter((i) => top.pixels[i] === label);
    expect(own.length).toBeGreaterThan(20);
    const before = partViews(recipe, 'rest', catalogue, top).find((v) => v.k === k)!;
    expect([before.shown, before.reach]).toEqual([33, 11]);
    // all of the leg wiped but a stair down and to the left, one pixel a step, in empty canvas beside it
    const pixels = Uint8Array.from(top.pixels, (v) => (v === label ? 0 : v));
    const start = own[0]! - 10;
    for (let step = 0; step < 6; step++) {
      const i = start + step * (top.w - 1);
      expect(pixels[i]).toBe(0);
      pixels[i] = label;
    }
    const stair = partViews(recipe, 'rest', catalogue, { ...top, pixels }).find((v) => v.k === k)!;
    expect([stair.shown, stair.reach]).toEqual([6, 6]);
  });

  it('counts a touch only edge to edge, and with a finished picture only where the two pixels are one colour', () => {
    const { catalogue, recipe, top, bottom, finished } = creature(planted('far0:1,9,', 'far0:4,9,', SOUND));
    const far = partAt(recipe, 'farLimbs', 0);
    const near = partAt(recipe, 'nearLimbs', 0);
    const touch = (picture?: Uint8Array): number => partViews(recipe, 'rest', catalogue, top, bottom, picture).find((v) => v.k === far)!.touch!.get(near) ?? 0;
    // the far leg's column showing is 10 long beside the near leg and stands on its foot: 11 places, none at a corner
    expect(touch()).toBe(11);
    // the legs are drawn in different shades (2 and 3): in the finished picture no place has one colour on both sides
    expect(touch(finished)).toBe(0);
    // a picture of one flat colour: every place counts
    expect(touch(new Uint8Array(finished.length).fill(1))).toBe(11);
  });

  it('reads each eye of a part that draws two: the one under another part shows nothing, the other all of itself', () => {
    // an eye kind for two eyes: two eyes of 16 pixels in one frame, a column apart
    const two = 'part quadruped/eyes/eye-2/medium/v0\nframe rest anchor=0,0\n' + Array.from({ length: 4 }, () => 'dddd.dddd').join('\n') + '\nframe closed anchor=0,0\n.........\n.........\ndddd.dddd\n.........\n';
    const { catalogue, recipe, top, cache } = creature(planted('\npart quadruped/eyes/pit/medium/v0', `\n${two}\npart quadruped/eyes/pit/medium/v0`, SOUND));
    const eyes = recipe.parts.filter((p) => p.slot === 'eyes');
    expect(eyes.map((p) => p.partId)).toEqual(['quadruped/eyes/eye-2/medium/v0']);
    const k = partAt(recipe, 'eyes', 0);
    const view = (pixels: Uint8Array): PartView => partViews(recipe, 'rest', catalogue, { ...top, pixels }, undefined, undefined, cache).find((v) => v.k === k)!;
    expect(view(top.pixels).pieces).toEqual([{ drawn: 16, shown: 16 }, { drawn: 16, shown: 16 }]);
    expect(countFindings([view(top.pixels)], 'medium').eyes).toEqual([]);
    // the head drawn over the right-hand eye: half the part's pixels still show, and the 4-pixel rule is content
    const head = partAt(recipe, 'head', 0) + LABEL_BASE;
    const own = [...top.pixels.keys()].filter((i) => top.pixels[i] === k + LABEL_BASE);
    const left = Math.min(...own.map((i) => i % top.w));
    const covered = Uint8Array.from(top.pixels, (v, i) => (v === k + LABEL_BASE && (i % top.w) - left >= 5 ? head : v));
    expect(view(covered).shown).toBe(16);
    expect(view(covered).pieces).toEqual([{ drawn: 16, shown: 16 }, { drawn: 16, shown: 0 }]);
    expect(countFindings([view(covered)], 'medium').eyes).toEqual([{ partId: 'quadruped/eyes/eye-2/medium/v0', index: 0, piece: 2, pieces: 2, shown: 0, drawn: 16, needed: 8 }]);
  });
});

describe('checkPack counts eyes and limbs in every pose', () => {
  it('the counts pack as written is sound: every eye and limb can be counted, and the checks did look', () => {
    const r = checkPack(SOUND);
    expect(r.parseError).toBeNull();
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(linesOf(r, 'warning:')).toEqual([]);
    expect(r.ok).toBe(true);
    expect(found(r)).toEqual(NOTHING);
    for (const kind of ['covered', 'merged', 'fewer', 'sunk']) expect(linesOf(r, `info: ${kind}`)).toEqual([]);
    // not sound by default: this is what was measured. 413 pictures; each eye of each (2,569); each leg (1,708); the
    // ridge of the 14 creatures with scaled skin; and the silhouettes of the anemone alone (70): the sturdy body is of
    // no family that draws its own limbs, with legs or without.
    expect(r.counted).toEqual({ pictures: 413, eyes: 2569, limbs: 1708, features: 14, silhouettes: 70 });
    expect(TIP_FAMILIES).toEqual(['crustacean', 'tentacled', 'radial', 'gelatinous']);
    expect(linesOf(r, 'counted: 413 pictures, 2569 eyes, 1708 limbs, 14 head features and back parts, 70 silhouettes; found 0 covered eyes, 0 covered limbs (0 a near limb or a wing while standing), 0 merged limbs, 0 poses with fewer limb tips, 0 sunk features. Counted: ')).toHaveLength(1);
  });

  it('what it adds is on a line of its own: the composed line says what the code branch\'s says', () => {
    const r = checkPack(SOUND);
    const composed = linesOf(r, 'composed: ');
    expect(composed).toHaveLength(1);
    expect(composed[0]).toBe(`composed: ${r.composed} creature poses (${r.variants} forced variants). Sampled: ${r.sampled}`);
    for (const word of ['covered', 'merged', 'tips', 'sunk', 'counted']) expect(r.sampled.toLowerCase(), word).not.toContain(word);
    expect(r.sampled.endsWith('its parts take no part in the sampling above.')).toBe(true);
  });

  it('a limb or an eye with no frame for a pose is reported, not a crash: the frame gap is named and the rest of the report stands', () => {
    for (const [slot, id] of [['farLimbs', 'quadruped/farLimbs/leg/medium/v0'], ['eyes', 'quadruped/eyes/eye/medium/v0']] as const) {
      const r = checkPack(planted(`part ${id}\nframe rest `, `part ${id}\nframe stand `, SOUND));
      expect(r.parseError, slot).toBeNull();
      expect(r.ok, slot).toBe(false);
      expect(linesOf(r, `error: gap frame:${id}:rest (x`), slot).toHaveLength(1);
      expect(new Set(r.hidden.map((h) => h.partId)).has(id), slot).toBe(true);
      expect(formatReport(r).split('\n')[0], slot).toMatch(/^check-pack: FAIL \(\d+ distinct errors\)$/);
      // the part that draws nothing is not measured: the counting checks say nothing of it
      expect([...r.coveredEyes, ...r.coveredLimbs].filter((f) => f.partId === id), slot).toEqual([]);
      expect(linesOf(r, 'counted: '), slot).toHaveLength(1);
    }
  });

  it('a hidden eye: an eye half under its neighbour is found in every pose it is open in, though it still shows 7 pixels', () => {
    // eye 1 is drawn one pixel right of and below eye 0, so eye 0 shows an L of 7 of its 16 pixels: enough for the
    // 4-pixel rule (no hidden part), too little to read as an eye
    const r = checkPack(planted('eye1:6,1,', 'eye1:2,2,', SOUND));
    expect(r.hidden).toEqual([]);
    expect(found(r)).toEqual({ ...NOTHING, eyes: r.coveredEyes.length });
    expect(r.coveredEyes.length).toBeGreaterThan(0);
    expect(new Set(r.coveredEyes.map((e) => `${e.partId} ${e.index} piece ${e.piece} of ${e.pieces} shows ${e.shown} of ${e.drawn}, needs ${e.needed}`))).toEqual(new Set([
      'quadruped/eyes/eye/medium/v0 0 piece 1 of 1 shows 7 of 16, needs 8',
      'quadruped/eyes/pit/medium/v0 0 piece 1 of 1 shows 7 of 16, needs 8',
    ]));
    // open in six poses; when faint both lids show whole (they lie on different rows)
    expect(posesOf(r.coveredEyes)).toEqual(OPEN_POSES);
    // never a one-eyed creature: it has no second eye to cover the first
    expect(r.coveredEyes.every((e) => e.genome['eyes'] !== 4)).toBe(true);
    expect(linesOf(r, 'info: covered eye')).toHaveLength(2);
    expect(linesOf(r, 'info: covered eye')[0]).toMatch(/^info: covered eye quadruped\/eyes\/eye\/medium\/v0 \(eye 0\) on quadruped\/sturdy\/medium in \d+ creature poses \(poses: rest, approach, windup, strike, recover, hit\), e\.g\. .* pose rest: shows 7 of the 16 pixels it draws, needs 8$/);
  });

  it('a closed eye must show too: a lid under its neighbour\'s lid is found when faint, and in no other pose', () => {
    // the lid of eye 1 is moved four pixels left when faint, onto three of the four pixels of the lid of eye 0
    const r = checkPack(planted('entry eyes 1 closed 0 0', 'entry eyes 1 closed -4 0', SOUND));
    expect(found(r)).toEqual({ ...NOTHING, eyes: r.coveredEyes.length });
    expect(posesOf(r.coveredEyes)).toEqual(['faint']);
    expect(new Set(r.coveredEyes.map((e) => `${e.index} shows ${e.shown} of ${e.drawn}, needs ${e.needed}`))).toEqual(new Set(['0 shows 1 of 4, needs 2']));
  });

  it('a covered limb: a far leg hung so high that six pixels of its foot show is found, though the 4-pixel rule passes it', () => {
    // far leg 0 hangs from the top of the torso: the torso covers ten of its twelve rows, and a foot 3 wide and 2 tall shows
    const r = checkPack(planted('far0:1,9,', 'far0:1,0,', SOUND));
    expect(r.hidden).toEqual([]);
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(r.ok).toBe(true);
    expect(found(r)).toEqual({ ...NOTHING, limbs: r.coveredLimbs.length });
    expect(r.coveredLimbs.length).toBeGreaterThan(0);
    expect(new Set(r.coveredLimbs.map((l) => `${l.slot} ${l.index} reach ${l.reach} of ${l.needed}, shows ${l.shown} of ${l.drawn}`))).toEqual(new Set(['farLimbs 0 reach 3 of 6, shows 6 of 36']));
    expect(posesOf(r.coveredLimbs)).toEqual(POSES);
    // a far leg: information in every pose, one line
    expect(linesOf(r, 'info: covered limb')).toHaveLength(1);
    expect(linesOf(r, 'info: covered limb')[0]).toMatch(/^info: covered limb farLimbs 0 \(quadruped\/farLimbs\/leg\/medium\/v0\) on quadruped\/sturdy\/medium in \d+ creature poses \(poses: rest, approach, windup, strike, recover, hit, faint\), e\.g\. .* pose rest: its largest piece showing is 3 pixels long \(6 of its 36 pixels show\), needs 6$/);
  });

  it('a near limb covered while the creature stands is an error; the same limb when hit or faint is information', () => {
    // near leg 3 hangs from above the head: the head covers nine of its rows, and three rows of it show above
    const r = checkPack(planted('near3:29,9', 'near3:35,-2', SOUND));
    expect(r.hidden).toEqual([]);
    expect(found(r)).toEqual({ ...NOTHING, limbs: r.coveredLimbs.length });
    expect(new Set(r.coveredLimbs.map((l) => `${l.slot} ${l.index} needs ${l.needed}`))).toEqual(new Set(['nearLimbs 3 needs 6']));
    expect(r.coveredLimbs.every((l) => l.reach < l.needed && l.shown >= 4)).toBe(true);
    expect(posesOf(r.coveredLimbs)).toEqual(POSES);
    expect(r.ok).toBe(false);
    expect(formatReport(r).split('\n')[0]).toBe('check-pack: FAIL (1 distinct errors)');
    const errors = linesOf(r, 'error: ');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^error: covered limb \(near or wing, standing\) nearLimbs 3 \(quadruped\/nearLimbs\/leg\/medium\/v0\) on quadruped\/sturdy\/medium in \d+ creature poses \(poses: rest, approach, windup, strike, recover\), e\.g\. /);
    const info = linesOf(r, 'info: covered limb');
    expect(info).toHaveLength(1);
    expect(info[0]).toMatch(/^info: covered limb nearLimbs 3 \(quadruped\/nearLimbs\/leg\/medium\/v0\) on quadruped\/sturdy\/medium in \d+ creature poses \(poses: hit, faint\), e\.g\. /);
    // every standing pose is in the error, hit and faint are not
    expect(STANDING.every((pose) => r.coveredLimbs.some((l) => l.pose === pose))).toBe(true);
  });

  it('a limb fully behind another: the far leg under the near leg is a covered limb, as it is a hidden part', () => {
    const r = checkPack(planted('near0:5,9,', 'near0:1,9,', SOUND));
    expect(found(r)).toEqual({ ...NOTHING, limbs: r.coveredLimbs.length });
    expect(new Set(r.coveredLimbs.map((l) => `${l.slot} ${l.index} reach ${l.reach} of ${l.needed}, shows ${l.shown} of ${l.drawn}`))).toEqual(new Set(['farLimbs 0 reach 0 of 6, shows 0 of 36']));
    expect(posesOf(r.coveredLimbs)).toEqual(POSES);
    // the old rule sees this one too: nothing of the leg shows
    expect(new Set(r.hidden.map((h) => h.partId))).toEqual(new Set(['quadruped/farLimbs/leg/medium/v0']));
  });

  it('two limbs side by side in different shades are two limbs; drawn in one shade they are merged into one mass', () => {
    // far leg 0 stands one column left of near leg 0: its one column showing, ten pixels long, lies against the near leg
    // all the way down and stands on its foot. The legs are drawn in different shades: the player sees two.
    const sideBySide = planted('far0:1,9,', 'far0:4,9,', SOUND);
    expect(found(checkPack(sideBySide))).toEqual(NOTHING);
    // the far leg redrawn in the near leg's shade: nothing but a guess tells them apart
    const oneShade = planted(`part quadruped/farLimbs/leg/medium/v0\nframe rest anchor=0,0\n${Array.from({ length: 11 }, () => '222').join('\n')}\n`, `part quadruped/farLimbs/leg/medium/v0\nframe rest anchor=0,0\n${Array.from({ length: 11 }, () => '333').join('\n')}\n`, sideBySide);
    const r = checkPack(oneShade);
    expect(r.hidden).toEqual([]);
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(found(r)).toEqual({ ...NOTHING, merged: r.mergedLimbs.length });
    expect(r.mergedLimbs.length).toBeGreaterThan(0);
    expect(new Set(r.mergedLimbs.map((m) => `${m.slot} ${m.index} with ${m.withSlot} ${m.withIndex}: ${m.touch} along ${m.reach}`))).toEqual(new Set(['farLimbs 0 with nearLimbs 0: 10 along 10']));
    expect(posesOf(r.mergedLimbs)).toEqual(POSES);
    expect(linesOf(r, 'info: merged limbs')).toHaveLength(1);
    expect(linesOf(r, 'info: merged limbs')[0]).toMatch(/^info: merged limbs farLimbs 0 and nearLimbs 0 on quadruped\/sturdy\/medium in \d+ creature poses \(poses: rest, approach, windup, strike, recover, hit, faint\), e\.g\. .* pose rest: the piece of farLimbs 0 showing, 10 pixels long, lies edge to edge with nearLimbs 0 in one colour at 10 places$/);
    // in one shade and apart, as the sound pack stands them, they are two legs again
    expect(found(checkPack(planted('far0:4,9,', 'far0:1,9,', oneShade)))).toEqual(NOTHING);
  });

  describe('limbs a body draws itself', () => {
    const frame = (rows: readonly string[]): string => `frame reach anchor=11,8\n${[...rows, ...Array.from({ length: 6 }, () => '2'.repeat(23))].join('\n')}`;
    /** The counts pack with the anemone's strike drawn from a frame of its own, the prong rows given. */
    const striking = (rows: readonly string[]): string => planted('pose strike contact=70,30\nentry torso 0 rest 1 0', 'pose strike contact=70,30\nentry torso 0 reach 1 0',
      planted('\n\npart radial/torso/fallback/medium/v0', `\n${frame(rows)}\n\npart radial/torso/fallback/medium/v0`, SOUND));
    /** Ten prong rows with the middle arm `tall` rows tall. */
    const middleArm = (tall: number): string[] => [...Array.from({ length: 10 - tall }, () => '222..222.......222..222'), ...Array.from({ length: tall }, () => '222..222..222..222..222')];

    it('a strike frame with two arms drawn as one shows fewer tips than rest, in that pose only', () => {
      const r = checkPack(striking(Array.from({ length: 10 }, () => '22222222..222..222..222')));
      expect(linesOf(r, 'error:')).toEqual([]);
      expect(found(r)).toEqual({ ...NOTHING, tips: r.fewerTips.length });
      expect(r.fewerTips.length).toBeGreaterThan(0);
      expect(new Set(r.fewerTips.map((t) => `${t.scaffold} ${t.pose}: ${t.tips} of ${t.rest}, ${t.allTips} of ${t.allRest}`))).toEqual(new Set(['radial/anemone/medium strike: 4 of 5, 4 of 5']));
      expect(linesOf(r, 'info: fewer limb tips')).toHaveLength(1);
      // one line of counts, whatever the number of scaffolds: a silhouette says that tips went, not which limb
      expect(linesOf(r, 'info: fewer limb tips')[0]).toBe(`info: fewer limb tips than rest in ${r.fewerTips.length} creature poses on 1 scaffolds: radial/anemone/medium ${r.fewerTips.length} (strike)`);
    });

    it('an arm that draws shorter is still an arm; one shorter than two thirds of the least length is lost', () => {
      // An arm's length is measured from where it parts from its neighbours: two pixels less than it stands here.
      // The middle arm stands 6 tall where the others stand 10: 4 long, under the least length of 6 and just two thirds
      // of it: one count falls, not the other.
      expect(found(checkPack(striking(middleArm(6))))).toEqual(NOTHING);
      // 5 tall: 3 long, half the least length and under two thirds of it, so no tip at all, by either count
      const short = checkPack(striking(middleArm(5)));
      expect(new Set(short.fewerTips.map((t) => `${t.scaffold} ${t.pose}: ${t.tips} of ${t.rest}, ${t.allTips} of ${t.allRest}`))).toEqual(new Set(['radial/anemone/medium strike: 4 of 5, 4 of 5']));
    });

    it('only the families that draw their own limbs are counted: the same body in a family with none is not', () => {
      // the legless four-legged body is no such body: its tail, drawn away in strike, is no lost limb
      const tailless = checkPack(planted('pose strike contact=82,26\nentry torso 0 rest 1 0', 'pose strike contact=82,26\nentry torso 0 rest 1 0\nentry tail 0 rest 6 2', SOUND));
      expect(tailless.fewerTips).toEqual([]);
      expect(tailless.counted.silhouettes).toBe(70);
    });

    it('a named species is such a body by its template, whatever its family is called: its tips are counted, and a lost one is found', () => {
      // the test urchin with three arms 2 wide and 8 long under its body, drawn in the torso frame; in strike the middle one is gone
      const arms = (rows: string): string => `${Array.from({ length: 9 }, () => '3'.repeat(18)).join('\n')}\n${Array.from({ length: 8 }, () => '2'.repeat(18)).join('\n')}\n${'a'.repeat(18)}\n${Array.from({ length: 8 }, () => rows).join('\n')}`;
      const armed = planted('pose strike contact=62,25\nentry torso 0 rest 1 0\npose recover\nentry torso 0 rest 0 0\npose hit\nentry torso 0 rest 0 1\npose faint\nentry torso 0 rest 0 2\n\npart gastropod', 'pose strike contact=62,25\nentry torso 0 two 1 0\npose recover\nentry torso 0 rest 0 0\npose hit\nentry torso 0 rest 0 1\npose faint\nentry torso 0 rest 0 2\n\npart gastropod',
        planted(`part radial/torso/testurchin/medium/v0\nframe rest anchor=0,0 attach=eye0:12,6,back:9,-1\n${arms('').trimEnd()}\n`, `part radial/torso/testurchin/medium/v0\nframe rest anchor=0,0 attach=eye0:12,6,back:9,-1\n${arms('.aa.....aa.....aa.')}\nframe two anchor=0,0 attach=eye0:12,6,back:9,-1\n${arms('.aa............aa.')}\n`, `${testPartsText()}\n${testSpeciesPackText()}`));
      /** The urchin in a family of the given name, with the given template (none: its family's name is its template). */
      const inFamily = (family: string, template: string): string => `${planted('species testurchin radial medium legs=0 eyes=1 iris=1 tail=0 head=0', `species testurchin ${family} medium legs=0 eyes=1 iris=1 tail=0 head=0${template}`, armed)
        .replaceAll(/\bradial\/(\w+)\/testurchin\//g, `${family}/$1/testurchin/`).replace('scaffold radial/testurchin/medium', `scaffold ${family}/testurchin/medium`)}\npart ${family}/torso/fallback/medium/v0\nframe rest anchor=1,1\n222\n222\n222\n\nfallback ${family} ${family}/torso/fallback/medium/v0\n`;
      const check = (text: string): PackReport => checkPack(text, { sample: () => false, coverage: { first: 1, last: 1 } });
      const tips = (r: PackReport): string[] => r.fewerTips.map((f) => `${f.scaffold} ${f.pose}: ${f.tips} of ${f.rest}`);
      // in the family the generated urchins are of, as before
      const radial = check(armed);
      expect(linesOf(radial, 'error:')).toEqual([]);
      expect([radial.counted.silhouettes, tips(radial)]).toEqual([7, ['radial/testurchin/medium strike: 2 of 3']]);
      // in a family of species only, named for the template it is drawn on
      const earth = check(inFamily('earth-radial', ' template=radial'));
      expect(linesOf(earth, 'error:')).toEqual([]);
      expect([earth.counted.silhouettes, tips(earth)]).toEqual([7, ['earth-radial/testurchin/medium strike: 2 of 3']]);
      expect(linesOf(earth, 'info: fewer limb tips')).toEqual(['info: fewer limb tips than rest in 1 creature poses on 1 scaffolds: earth-radial/testurchin/medium 1 (strike)']);
      // the template decides, not the family's name: the same drawing on a template whose bodies have limb parts is not counted
      const other = check(inFamily('earth-radial', ' template=quadruped'));
      expect([other.counted.silhouettes, tips(other)]).toEqual([0, []]);
      // and so in the family of the generated urchins too: a species there on a template with limb parts is not counted
      const limbed = check(planted('species testurchin radial medium legs=0 eyes=1 iris=1 tail=0 head=0', 'species testurchin radial medium legs=0 eyes=1 iris=1 tail=0 head=0 template=quadruped', armed));
      expect([limbed.counted.silhouettes, tips(limbed)]).toEqual([0, []]);
    });
  });

  it('a back part that stands clear at rest and lies sunk in the body when faint is found, though every pixel of it shows', () => {
    // the ridge is drawn eight pixels lower when faint: inside the torso, on top of it, all 30 pixels showing
    const r = checkPack(planted('pose faint\nentry torso 0 rest 0 2\nentry eyes 0', 'pose faint\nentry torso 0 rest 0 2\nentry back 0 rest 0 8\nentry eyes 0', SOUND));
    expect(r.hidden).toEqual([]);
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(found(r)).toEqual({ ...NOTHING, sunk: r.sunkFeatures.length });
    expect(new Set(r.sunkFeatures.map((f) => `${f.slot} ${f.index} ${f.partId} ${f.pose}: stands ${f.stands}, ${f.rest} at rest`))).toEqual(new Set(['back 0 quadruped/back/ridge-sturdy/medium/v0 faint: stands 0, 30 at rest']));
    expect(linesOf(r, 'info: sunk feature')).toHaveLength(1);
    expect(linesOf(r, 'info: sunk feature')[0]).toMatch(/^info: sunk feature back 0 \(quadruped\/back\/ridge-sturdy\/medium\/v0\) on quadruped\/sturdy\/medium in 2 creature poses \(poses: faint\), e\.g\. .* pose faint: stands out by 0 pixels, 30 at rest, needs half of that$/);
    // half sunk (three rows of it still above the back: 15 of 30) it stands out enough; with two rows left (10 of 30) it is sunk
    expect(found(checkPack(planted('pose faint\nentry torso 0 rest 0 2\nentry eyes 0', 'pose faint\nentry torso 0 rest 0 2\nentry back 0 rest 0 3\nentry eyes 0', SOUND)))).toEqual(NOTHING);
    const twoRows = checkPack(planted('pose faint\nentry torso 0 rest 0 2\nentry eyes 0', 'pose faint\nentry torso 0 rest 0 2\nentry back 0 rest 0 4\nentry eyes 0', SOUND));
    expect(new Set(twoRows.sunkFeatures.map((f) => `${f.pose}: stands ${f.stands}, ${f.rest} at rest`))).toEqual(new Set(['faint: stands 10, 30 at rest']));
    // a low ridge, two rows of it (10 pixels at rest, under the 12 that make a feature stand out), sunk the same way: it
    // gains and loses a pixel from pose to pose in any pack, and is no feature to lose
    const low = planted(`part quadruped/back/ridge-sturdy/medium/v0\nframe rest anchor=2,5\n${Array.from({ length: 6 }, () => '33333').join('\n')}\n`, 'part quadruped/back/ridge-sturdy/medium/v0\nframe rest anchor=2,1\n33333\n33333\n',
      planted('pose faint\nentry torso 0 rest 0 2\nentry eyes 0', 'pose faint\nentry torso 0 rest 0 2\nentry back 0 rest 0 8\nentry eyes 0', SOUND));
    const lowReport = checkPack(low);
    expect(lowReport.hidden).toEqual([]);
    expect(found(lowReport)).toEqual(NOTHING);
    // the same ridge drawn in bone, sunk in the hide: every pixel of it is a colour the body beside it has not, and it stands out
    const bone = planted(`part quadruped/back/ridge-sturdy/medium/v0\nframe rest anchor=2,5\n${Array.from({ length: 6 }, () => '33333').join('\n')}\n`, `part quadruped/back/ridge-sturdy/medium/v0\nframe rest anchor=2,5\n${Array.from({ length: 6 }, () => 'mmmmm').join('\n')}\n`,
      planted('ramp iris0 0 1 1 1', 'ramp bone 0 1 1 1\nramp iris0 0 1 1 1', planted('pose faint\nentry torso 0 rest 0 2\nentry eyes 0', 'pose faint\nentry torso 0 rest 0 2\nentry back 0 rest 0 8\nentry eyes 0', SOUND)));
    expect(found(checkPack(bone))).toEqual(NOTHING);

  });

  it('a level for one call: an information finding raised to an error fails the pack, to a warning does not; a misspelt check or level is refused', () => {
    const faults: Record<string, string> = {
      coveredEye: planted('eye1:6,1,', 'eye1:2,2,', SOUND),
      coveredLimb: planted('far0:1,9,', 'far0:1,0,', SOUND),
      sunkFeature: planted('pose faint\nentry torso 0 rest 0 2\nentry eyes 0', 'pose faint\nentry torso 0 rest 0 2\nentry back 0 rest 0 8\nentry eyes 0', SOUND),
    };
    for (const [check, text] of Object.entries(faults)) {
      const asWritten = checkPack(text);
      expect(Object.values(found(asWritten)).reduce((a, b) => a + b), check).toBeGreaterThan(0);
      expect(asWritten.ok, check).toBe(true);
      expect(formatReport(asWritten).split('\n')[0], check).toBe('check-pack: OK');
      expect(linesOf(asWritten, 'error:'), check).toEqual([]);
      expect(linesOf(asWritten, 'warning:'), check).toEqual([]);
      const raised = checkPack(text, { countLevels: { [check]: 'error' } });
      expect(raised.ok, check).toBe(false);
      expect(formatReport(raised).split('\n')[0], check).toMatch(/^check-pack: FAIL \(\d+ distinct errors\)$/);
      expect(linesOf(raised, 'error: ').length, check).toBeGreaterThan(0);
      const warned = checkPack(text, { countLevels: { [check]: 'warning' } });
      expect(warned.ok, check).toBe(true);
      expect(linesOf(warned, 'warning: ').length, check).toBeGreaterThan(0);
    }
    // the near-limb error lowered to information fails nothing
    const near = planted('near3:29,9', 'near3:35,-2', SOUND);
    expect(checkPack(near, { countLevels: { coveredNearLimb: 'info' } }).ok).toBe(true);
    // a level raised on a sound pack fails nothing: there is no finding to raise
    expect(checkPack(SOUND, { countLevels: { coveredEye: 'error', coveredNearLimb: 'error', coveredLimb: 'error', mergedLimbs: 'error', fewerTips: 'error', sunkFeature: 'error' } }).ok).toBe(true);
    // a misspelt level or check is refused, never read as information
    expect(() => checkPack(SOUND, { countLevels: { coveredEye: 'eror' as 'error' } })).toThrow(new RangeError("countLevels: no level 'eror' for coveredEye (error, warning, info)"));
    expect(() => checkPack(SOUND, { countLevels: { coveredEyes: 'error' } as Record<string, 'error'> })).toThrow(/^countLevels: no counting check 'coveredEyes' \(coveredEye, coveredNearLimb, coveredLimb, mergedLimbs, fewerTips, sunkFeature, undrawnLimbSpecies, undrawnLimbGenerated, undrawnEyeSpecies, undrawnEyeGenerated, lidMissingSpecies, lidMissingGenerated, lidAcrossSpecies, lidAcrossGenerated, lidUnseenSpecies, lidUnseenGenerated, poseSpursSpecies\)$/);
  });
});
