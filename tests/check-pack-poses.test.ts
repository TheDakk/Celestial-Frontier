import { describe, expect, it } from 'vitest';
import { parseCatalogueText, type Catalogue, type Part } from '@cf/art-format';
import { assemble, compose } from '@cf/art-compose';
import { buildRecipe, type Recipe } from '@cf/art-recipe';
import { testCountsPackText, testPartsText, testSpeciesPackText } from '@cf/art-testparts';
import {
  checkPack, countFindings, formatReport, lidContrast, numberedCopy, outlineSpurs, partViews, LID_CONTRAST, SPUR_EXCESS, type PackReport, type PartView,
} from '../tools/check-pack.mjs';
import { planted } from './support/placeholder-check';
import { poseSweepBudget } from './support/budget';

// A pose-sweep file: it drives the pack checker over the counts pack, once for each planted fault. Its tests take the pose-sweep budget, for the reason written at POSE_SWEEP_BUDGET_MS.
poseSweepBudget();

// The checker's pose measures: what a pose shows against rest, and what the finished picture shows of a closed eye.
// Each is shown both ways: the pack as written is found sound (the control), and one planted fault at a time is found,
// by the measure that names it. The generated creatures are those of the counts pack (packages/art-testparts/src/counts.txt);
// a named species in its own colours is the test bird of the placeholder species pack.
const SOUND = testCountsPackText();
const SPECIES = `${testPartsText()}\n${testSpeciesPackText()}`;
const POSES = ['rest', 'approach', 'windup', 'strike', 'recover', 'hit', 'faint'];
const STANDING = ['rest', 'approach', 'windup', 'strike', 'recover'];
const LABEL_BASE = 29; // the label of part 0 in a label picture (numberedCopy)

const linesOf = (r: PackReport, start: string): string[] => formatReport(r).split('\n').filter((l) => l.startsWith(start));
const posesOf = (found: readonly { pose: string }[]): string[] => POSES.filter((pose) => found.some((f) => f.pose === pose));
/** What every counting check and pose measure found, by name. */
const found = (r: PackReport): Record<string, number> => ({
  eyes: r.coveredEyes.length, limbs: r.coveredLimbs.length, merged: r.mergedLimbs.length, tips: r.fewerTips.length, sunk: r.sunkFeatures.length,
  undrawn: r.undrawnParts.length, lidMissing: r.missingLids.length, lidAcross: r.acrossLids.length, lidUnseen: r.unseenLids.length, spurs: r.poseSpurs.length,
});
const NOTHING = { eyes: 0, limbs: 0, merged: 0, tips: 0, sunk: 0, undrawn: 0, lidMissing: 0, lidAcross: 0, lidUnseen: 0, spurs: 0 };
/** The named species of a pack, checked without its generated scaffolds. */
const checkSpecies = (text: string): PackReport => checkPack(text, { sample: () => false, coverage: { first: 1, last: 1 } });

/** An eye kind for two eyes: two eyes of 16 pixels in one frame, a column apart; `closed` gives the rows of its closed frame, `more` further frames. */
const twoEyes = (closed: readonly string[] = ['.........', '.........', 'dddd.dddd', '.........'], more = ''): string =>
  `part quadruped/eyes/eye-2/medium/v0\nframe rest anchor=0,0\n${Array.from({ length: 4 }, () => 'dddd.dddd').join('\n')}\nframe closed anchor=0,0\n${closed.join('\n')}\n${more}`;
/** The counts pack with that eye kind: a creature of two eyes draws it. */
const withTwoEyes = (part: string): string => planted('\npart quadruped/eyes/pit/medium/v0', `\n${part}\npart quadruped/eyes/pit/medium/v0`, SOUND);
const TWO_EYES = 'quadruped/eyes/eye-2/medium/v0';
/** The counts pack with one more entry in its sturdy strike pose. */
const inStrike = (entry: string, text = SOUND): string => planted('pose strike contact=82,26\nentry torso 0 rest 1 0', `pose strike contact=82,26\nentry torso 0 rest 1 0\n${entry}`, text);
const inFaint = (entry: string, text = SOUND): string => planted('pose faint\nentry torso 0 rest 0 2\nentry eyes 0', `pose faint\nentry torso 0 rest 0 2\n${entry}\nentry eyes 0`, text);
/** The counts pack with one more frame in a part. */
const withFrame = (partId: string, frame: string, text = SOUND): string => planted(`part ${partId}\n`, `part ${partId}\n${frame}\n`, text);

/** The test bird (the placeholder species pack) with these frames for its eye part (each 6 by 4 at most, on the head); `open` is shown in strike and `shut` in faint, where the part has them. */
const bird = (frames: Record<string, readonly string[]>): string => {
  const part = Object.entries(frames).map(([name, rows]) => `frame ${name} anchor=3,1\n${rows.join('\n')}\n`).join('\n');
  let text = planted('part avian/eyes/testbird/medium/v0\nframe rest anchor=0,1\n76\nde\n', `part avian/eyes/testbird/medium/v0\n${part}`, SPECIES);
  if (frames['open'] !== undefined) text = inStrikeOfBird('entry head 0 rest 2 0\nentry eyes 0 open 0 0', text);
  if (frames['shut'] !== undefined) text = planted('pose faint\nentry torso 0 rest 0 2\nentry head 0 rest 0 1', 'pose faint\nentry torso 0 rest 0 2\nentry head 0 rest 0 1\nentry eyes 0 shut 0 0', text);
  return text;
};
/** The species pack with the test bird's strike pose given these entries after its torso's, in place of its head's. */
function inStrikeOfBird(entries: string, text: string): string {
  return planted('entry head 0 rest 2 0\npose recover\nentry torso 0 rest 0 0\nentry head 0 rest 1 -1', `${entries}\npose recover\nentry torso 0 rest 0 0\nentry head 0 rest 1 -1`, text);
}
/** The test bird with a closed frame of one row, shown when faint, its underside ramp given: the head is value 6 of its accent ramp (palette colour 6, 3a7bd9). */
const shut = (lid: string, under: string, colours = ''): string => planted('pose faint\nentry torso 0 rest 0 2\nentry head 0 rest 0 1', 'pose faint\nentry torso 0 rest 0 2\nentry head 0 rest 0 1\nentry eyes 0 shut 0 0',
  planted('part avian/eyes/testbird/medium/v0\n', `part avian/eyes/testbird/medium/v0\nframe shut anchor=0,1\n..\n${lid}\n`,
    planted('ramp testbird-under 9 10 11 12', `colour 200 3a7bd8\ncolour 201 101018\n${colours}ramp testbird-under ${under}`, SPECIES)));
/** The test bird's torso with `n` bristles (six at most) under its belly, as a frame of this name; `text` is the species pack it goes in. */
const bristledBird = (name: string, n: number, text = SPECIES): string => {
  const rows = Array.from({ length: 12 }, (_, y) => (y < 6 ? '3' : y < 11 ? '2' : 'a').repeat(20)).join('\n');
  const bristles = Array.from({ length: 20 }, (_, x) => ([1, 3, 5, 14, 16, 18].slice(0, n).includes(x) ? 'a' : '.')).join('');
  return planted('part avian/torso/testbird/medium/v0\n', `part avian/torso/testbird/medium/v0\nframe ${name} anchor=0,0 attach=head:17,2,tail:2,4,wing:9,3,far0:8,12,near0:11,12\n${rows}\n${bristles}\n`, text);
};
/** The test bird with `n` bristles under its belly in strike, which rest has not. */
const strikingBird = (n: number, text = SPECIES): string => planted('pose strike contact=62,25\nentry torso 0 rest 1 0\nentry head 0 rest 2 0\npose recover', 'pose strike contact=62,25\nentry torso 0 bristled 1 0\nentry head 0 rest 2 0\npose recover', bristledBird('bristled', n, text));
/** The species pack with five single pixels standing out of the test bird's head in strike (three on its right side, two under it), drawn by the head itself. */
const STALKS = ['.........', '........x', '.........', '........x', '.........', '........x', '.........', '....x.x..'];
const stalkedHead = (text = SPECIES): string => inStrikeOfBird('entry head 0 stalked 2 0',
  planted('part avian/head/testbird/medium/v0\n', `part avian/head/testbird/medium/v0\nframe stalked anchor=0,3 attach=eye0:4,2,feature:3,-1\n${STALKS.map((row, y) => (y < 7 ? `66666666${row.slice(8)}` : row).replaceAll('x', '6')).join('\n')}\n`, text));
/** The counts pack with `n` bristles on the sturdy back in strike, which rest has not. */
const striking = (n: number): string => {
  const attach = `attach=head:31,2,tail:1,2,back:16,0,${[1, 9, 17, 25].map((x, i) => `far${i}:${x},10`).join(',')},${[5, 13, 21, 29].map((x, i) => `near${i}:${x},10`).join(',')}`;
  const body = [...Array.from({ length: 9 }, () => '2'.repeat(33)), '1'.repeat(33)].join('\n');
  const bristled = `frame bristled anchor=0,1 ${attach}\n${Array.from({ length: 33 }, (_, x) => (x % 2 === 1 && x < 2 * n ? '2' : '.')).join('')}\n${body}`;
  return planted('pose strike contact=82,26\nentry torso 0 rest 1 0', 'pose strike contact=82,26\nentry torso 0 bristled 1 0', withFrame('quadruped/torso/sturdy/medium/v0', bristled));
};

/** A sturdy creature of a pack, and its pictures in a pose: the label picture, the same stacked in reverse, the finished picture. */
function creature(text: string, genes: { limbs?: number; eyes?: number } = {}): { catalogue: Catalogue; recipe: Recipe; cache: Map<string, Part>; pictures: (pose: string, recipe?: Recipe) => { top: { w: number; h: number; pixels: Uint8Array }; bottom: Uint8Array; finished: Uint8Array } } {
  const catalogue = parseCatalogueText(text);
  const genome = { kingdom: 'fauna', body: 0, loco: 0, habitat: 0, size: 2, head: 0, tail: 1, limbs: genes.limbs ?? 1, eyes: genes.eyes ?? 0, pattern: 0, skin: 3, color: 0, accent: 0, lumin: false, seed: 1 };
  const recipe = buildRecipe(genome, [], catalogue);
  expect(recipe.scaffoldId).toBe('quadruped/sturdy/medium');
  const cache = new Map<string, Part>();
  const pictures = (pose: string, of: Recipe = recipe) => {
    const all = numberedCopy(of, catalogue, cache, () => 'label');
    return {
      top: assemble(all.recipe, pose, all.catalogue).buffer,
      bottom: assemble({ ...all.recipe, parts: [...all.recipe.parts].reverse() }, pose, all.catalogue).buffer.pixels,
      finished: compose(of, pose, catalogue).buffer.pixels,
    };
  };
  return { catalogue, recipe, cache, pictures };
}
const partAt = (recipe: Recipe, slot: string, index: number): number => recipe.parts.findIndex((p) => p.slot === slot && p.index === index);

/** A picture from rows of text: `.` is empty, `o` the outline, any other character a drawn pixel. */
function drawn(rows: readonly string[]): { top: { w: number; h: number; pixels: Uint8Array }; finished: Uint8Array } {
  const w = Math.max(...rows.map((row) => row.length));
  const finished = new Uint8Array(w * rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { finished[y * w + x] = ch === '.' ? 0 : ch === 'o' ? 16 : 2; }));
  // the label picture: `L` is a pixel of part 1 (a limb, in these tests), any other drawn pixel of part 0
  const pixels = new Uint8Array(w * rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { pixels[y * w + x] = ch === '.' || ch === 'o' ? 0 : ch === 'L' ? LABEL_BASE + 1 : LABEL_BASE; }));
  return { top: { w, h: rows.length, pixels }, finished };
}
const spursOf = (rows: readonly string[], counts?: (label: number) => boolean): number => { const p = drawn(rows); return outlineSpurs(p.top, p.finished, counts); };

/** A limb's view written by hand, against rest. */
const limb = (k: number, slot: string, drawnHere: number, restDrawn: number, more: Partial<PartView> = {}): PartView =>
  ({ k, slot, index: k, partId: `p${k}`, frame: 'strike', drawn: drawnHere, span: 12, shown: drawnHere, reach: 12, touch: new Map(), restDrawn, restSpan: 12, ...more });
/** An eye part's view written by hand, against rest. */
const eye = (more: Partial<PartView>): PartView =>
  ({ k: 0, slot: 'eyes', index: 0, partId: 'p0', frame: 'f', drawn: 8, span: 4, shown: 8, pieces: [{ drawn: 8, shown: 8 }], restDrawn: 8, shut: false, eyes: 1, restEyes: 1, lids: 1, lidSide: 4, restSide: 4, ...more });

describe('the pose measures: the edges of each rule, on views written by hand', () => {
  it('a limb is undrawn under a quarter of its rest frame, where rest draws 8 pixels or more, and it is shorter than a limb must show', () => {
    // (a medium limb must show 6 pixels of length, or half its rest frame's where that is less; these rest frames are 12 long)
    const undrawn = (here: number, rest: number, span = 1, restSpan = 12): number => countFindings([limb(0, 'nearLimbs', here, rest, { span, restSpan })], 'medium').undrawn.length;
    expect([undrawn(0, 36, 0), undrawn(1, 36), undrawn(8, 36, 5)]).toEqual([1, 1, 1]);
    expect([undrawn(9, 36), undrawn(36, 36), undrawn(60, 36)]).toEqual([0, 0, 0]); // exactly a quarter is drawn
    expect([undrawn(1, 8), undrawn(2, 8)]).toEqual([1, 0]);
    expect([undrawn(0, 7, 0), undrawn(1, 7)]).toEqual([0, 0]); // a limb of 7 pixels at rest is too small to hold to a share
    // a limb folded under the body: few of its pixels, and as long as a limb must show
    expect([undrawn(8, 36, 5), undrawn(8, 36, 6), undrawn(8, 36, 8)]).toEqual([1, 0, 0]);
    // a short limb is held to half its own length at rest: 4 of a rest frame 8 long
    expect([undrawn(3, 16, 3, 8), undrawn(3, 16, 4, 8)]).toEqual([1, 0]);
    // a long limb is held to the least length, not to half its own: 6 of a rest frame 20 long
    expect([undrawn(12, 80, 5, 20), undrawn(12, 80, 6, 20), undrawn(12, 80, 9, 20)]).toEqual([1, 0, 0]);
    // under a tenth of its pixels it is a line where rest has a leg, however long: 7 of 175, 7 long
    expect([undrawn(7, 175, 7, 20), undrawn(17, 175, 7, 20), undrawn(18, 175, 7, 20), undrawn(10, 100, 10, 20), undrawn(9, 100, 10, 20)]).toEqual([1, 1, 0, 0, 1]);
    expect(countFindings([limb(3, 'farWings', 2, 40, { span: 2 })], 'medium').undrawn).toEqual([{ slot: 'farWings', index: 3, partId: 'p3', frame: 'strike', drawn: 2, restDrawn: 40 }]);
    // a view with no rest frame is not measured
    expect(countFindings([{ ...limb(0, 'nearLimbs', 0, 36, { span: 0 }), restDrawn: undefined, restSpan: undefined }], 'medium').undrawn).toEqual([]);
  });

  it('an eye part is undrawn when an open pose draws fewer eyes than rest; when shut it is held to its lids instead', () => {
    const f = (more: Partial<PartView>) => countFindings([eye(more)], 'medium');
    expect(f({ eyes: 1, restEyes: 2 }).undrawn).toEqual([{ slot: 'eyes', index: 0, partId: 'p0', frame: 'f', drawn: 8, restDrawn: 8, eyes: 1, restEyes: 2 }]);
    expect(f({ eyes: 2, restEyes: 2 }).undrawn).toEqual([]);
    expect(f({ eyes: 3, restEyes: 2 }).undrawn).toEqual([]);
    // shut: fewer eyes than rest is what a closed eye is; the lids are counted
    const shut = f({ shut: true, eyes: 0, restEyes: 2, lids: 2 });
    expect([shut.undrawn, shut.lidMissing, shut.lidAcross]).toEqual([[], [], []]);
  });

  it('fewer lids than eyes is a missing lid, unless one lid is as long as the eyes are spread, less a pixel: then it is one lid across them', () => {
    const f = (more: Partial<PartView>) => { const got = countFindings([eye({ shut: true, eyes: 0, restEyes: 2, restSide: 9, ...more })], 'medium'); return [got.lidMissing.length, got.lidAcross.length]; };
    expect(f({ lids: 2, lidSide: 4 })).toEqual([0, 0]);
    expect(f({ lids: 1, lidSide: 4 })).toEqual([1, 0]);
    expect(f({ lids: 1, lidSide: 7 })).toEqual([1, 0]);
    expect(f({ lids: 1, lidSide: 8 })).toEqual([0, 1]);
    expect(f({ lids: 1, lidSide: 9 })).toEqual([0, 1]);
    expect(f({ lids: 0, lidSide: 0 })).toEqual([1, 0]); // no lid at all is never a lid across
    // one eye and no lid: missing; one eye is never "across"
    expect(f({ restEyes: 1, restSide: 4, lids: 0, lidSide: 0 })).toEqual([1, 0]);
  });

  it('a lid is unseen under the least contrast, when the part draws a lid and shows it', () => {
    const unseen = (more: Partial<PartView>) => countFindings([eye({ shut: true, ...more })], 'medium').lidUnseen;
    expect(unseen({ lid: LID_CONTRAST - 0.5 })).toEqual([{ slot: 'eyes', index: 0, partId: 'p0', frame: 'f', contrast: LID_CONTRAST - 1, needed: LID_CONTRAST }]);
    expect(unseen({ lid: LID_CONTRAST })).toEqual([]);
    expect(unseen({ lid: 0 })).toHaveLength(1);
    // open, not measured (no finished picture), no lid drawn (a missing lid, said once) or nothing showing (a covered eye)
    expect(countFindings([eye({ shut: false, lid: 0 })], 'medium').lidUnseen).toEqual([]);
    expect(unseen({})).toEqual([]);
    expect(unseen({ lid: 0, lids: 0 })).toEqual([]);
    expect(unseen({ lid: 0, shown: 0 })).toEqual([]);
  });
});

describe('lidContrast: how clearly a closed eye shows in the finished picture', () => {
  // a field 9 wide and 5 tall of value 1, the eye part's pixels given by index; `differ` is the difference of the values
  const field = (marks: Record<number, number>): Uint8Array => { const p = new Uint8Array(45).fill(1); for (const [i, v] of Object.entries(marks)) p[Number(i)] = v; return p; };
  const differ = (a: number, b: number): number => Math.abs(a - b) * 10;
  const at = (x: number, y: number): number => y * 9 + x;

  it('a mark of one value on a plain field differs from all of it', () => {
    const own = [at(3, 2), at(4, 2), at(5, 2)];
    expect(lidContrast(own, 9, 5, field({ [own[0]!]: 5, [own[1]!]: 5, [own[2]!]: 5 }), differ)).toBe(40);
    // in the field's own value there is no difference at all
    expect(lidContrast(own, 9, 5, field({}), differ)).toBe(0);
  });

  it('is the difference a quarter of the way up: a lid that runs into its own colour at one end is seen, one with it all round is not', () => {
    const own = [at(3, 2), at(4, 2), at(5, 2)];
    const lid = { [own[0]!]: 5, [own[1]!]: 5, [own[2]!]: 5 };
    // the 3-pixel lid has 32 pixels within 2 of it; 8 of its own value among them is a quarter: the 9th least difference decides
    const same = (n: number): Record<number, number> => Object.fromEntries([at(1, 0), at(1, 1), at(1, 2), at(1, 3), at(1, 4), at(2, 0), at(2, 4), at(7, 0), at(7, 4)].slice(0, n).map((i) => [i, 5]));
    expect(lidContrast(own, 9, 5, field({ ...lid, ...same(8) }), differ)).toBe(40);
    expect(lidContrast(own, 9, 5, field({ ...lid, ...same(9) }), differ)).toBe(0);
  });

  it('takes the clearest mark, a mark of 2 pixels of one value before any other, and never an empty pixel', () => {
    // two marks: one of value 2 (difference 10), one of value 7 (difference 60), apart
    const own = [at(1, 1), at(2, 1), at(6, 3), at(7, 3)];
    expect(lidContrast(own, 9, 5, field({ [own[0]!]: 2, [own[1]!]: 2, [own[2]!]: 7, [own[3]!]: 7 }), differ)).toBe(60);
    // a mark of two pixels of one value beside a single pixel that differs more: the single pixel is no mark
    expect(lidContrast([at(1, 1), at(2, 1), at(7, 3)], 9, 5, field({ [at(1, 1)]: 2, [at(2, 1)]: 2, [at(7, 3)]: 9 }), differ)).toBe(10);
    // a part that shows one pixel has that pixel for its mark
    expect(lidContrast([at(4, 2)], 9, 5, field({ [at(4, 2)]: 4 }), differ)).toBe(30);
    // pixels joined at a corner are one mark
    expect(lidContrast([at(3, 1), at(4, 2)], 9, 5, field({ [at(3, 1)]: 6, [at(4, 2)]: 6 }), differ)).toBe(50);
    // empty pixels round a mark are not compared: a mark with nothing drawn round it is seen
    const alone = new Uint8Array(45); alone[at(3, 2)] = 5; alone[at(4, 2)] = 5;
    expect(lidContrast([at(3, 2), at(4, 2)], 9, 5, alone, differ)).toBeGreaterThanOrEqual(LID_CONTRAST);
    // a lid at the edge of the drawing: the empty half of what lies round it says nothing, whatever an empty pixel would differ by
    const edge = field({ [at(3, 2)]: 5, [at(4, 2)]: 5 }); for (let x = 0; x < 9; x++) { edge[at(x, 0)] = 0; edge[at(x, 1)] = 0; }
    expect(lidContrast([at(3, 2), at(4, 2)], 9, 5, edge, (a, b) => (b === 0 ? 0 : differ(a, b)))).toBe(40);
    expect(lidContrast([], 9, 5, field({}), differ)).toBe(0);
  });

  it('a lid drawn in two shades is measured, not given 0: dark on a pale face it is seen, and it is seen as its least seen shade is', () => {
    const lid = [at(3, 2), at(4, 2)];
    // two near-blacks (values 8 and 9) on the pale field: each differs from every pixel round the lid
    expect(lidContrast(lid, 9, 5, field({ [lid[0]!]: 8, [lid[1]!]: 9 }), differ)).toBe(70);
    // the two pixels are one lid: neither is counted among the pixels round the other
    const ringed = new Uint8Array(45); ringed[lid[0]!] = 8; ringed[lid[1]!] = 9;
    expect(lidContrast(lid, 9, 5, ringed, differ)).toBeGreaterThanOrEqual(LID_CONTRAST);
    // one shade the face's own: half the lid cannot be told from the face, and the lid is as unseen as that half
    expect(lidContrast(lid, 9, 5, field({ [lid[0]!]: 1, [lid[1]!]: 9 }), differ)).toBe(0);
    expect(lidContrast(lid, 9, 5, field({ [lid[0]!]: 3, [lid[1]!]: 9 }), differ)).toBe(20);
    // three shades in a row, and four pixels each of its own value in two pieces: the clearer piece decides
    expect(lidContrast([at(3, 2), at(4, 2), at(5, 2)], 9, 5, field({ [at(3, 2)]: 6, [at(4, 2)]: 4, [at(5, 2)]: 9 }), differ)).toBe(30);
    const own = [at(1, 1), at(2, 1), at(6, 3), at(7, 3)];
    expect(lidContrast(own, 9, 5, field({ [own[0]!]: 2, [own[1]!]: 3, [own[2]!]: 7, [own[3]!]: 8 }), differ)).toBe(60);
    // two pixels of one value drawn apart (two one-pixel lids): each is a mark
    expect(lidContrast([at(2, 2), at(6, 2)], 9, 5, field({ [at(2, 2)]: 5, [at(6, 2)]: 5 }), differ)).toBe(40);
  });
});

describe('outlineSpurs: single pixels standing out of the outline', () => {
  it('counts a pixel on a flat run of three, a spike two long, and nothing wider or at a corner', () => {
    expect(spursOf(['.......', '#######', '#######'])).toBe(0);
    expect(spursOf(['...#...', '#######', '#######'])).toBe(1);
    expect(spursOf(['.#.#.#.', '#######', '#######'])).toBe(3);
    // a spike two long: one spur, not two
    expect(spursOf(['...#...', '...#...', '#######', '#######'])).toBe(1);
    // a bump two wide, a step, a pixel at the end of the run (a corner), a pixel in a notch: none is a single pixel on a flat edge
    expect(spursOf(['..##...', '#######', '#######'])).toBe(0);
    expect(spursOf(['...####', '#######', '#######'])).toBe(0);
    expect(spursOf(['#......', '#######', '#######'])).toBe(0);
    // a line three long is a whisker or a leg, not a spur
    expect(spursOf(['...#...', '...#...', '...#...', '#######', '#######'])).toBe(0);
    // on any side
    expect(spursOf(['##.', '###', '##.'])).toBe(1);
    expect(spursOf(['.##', '###', '.##'])).toBe(1);
    expect(spursOf(['###', '###', '.#.'])).toBe(1);
  });

  it('reads the silhouette without the outline the finishing pass adds, and skips the parts it is told to', () => {
    expect(spursOf(['..ooo..', 'ooo#ooo', '#######', '#######'])).toBe(1);
    // a spur that is a limb's pixel is not counted when limbs are left out
    const limbs = (label: number): boolean => label !== LABEL_BASE + 1;
    expect(spursOf(['.#...L.', '#######', '#######'], limbs)).toBe(1);
    expect(spursOf(['.#...L.', '#######', '#######'])).toBe(2);
  });
});

describe('checkPack measures each pose against rest', () => {
  it('the counts pack as written is sound by every pose measure, on a line of its own; the counted line stays as it was', () => {
    const r = checkPack(SOUND);
    expect(r.ok).toBe(true);
    expect(found(r)).toEqual(NOTHING);
    for (const kind of ['undrawn', 'closed eye', 'pose spurs']) expect(linesOf(r, `info: ${kind}`)).toEqual([]);
    expect(linesOf(r, 'measured: found 0 undrawn parts, 0 closed eyes missing, 0 closed eyes across, 0 closed eyes unseen, 0 poses with spurs. Measured: ')).toHaveLength(1);
    expect(linesOf(r, 'counted: 413 pictures, 2569 eyes, 1708 limbs, 14 head features and back parts, 70 silhouettes; found 0 covered eyes, 0 covered limbs (0 a near limb or a wing while standing), 0 merged limbs, 0 poses with fewer limb tips, 0 sunk features. Counted: ')).toHaveLength(1);
    // the control of the two-eye tests below: the counts pack with a two-eye part and its two lids is sound too
    expect(found(checkPack(withTwoEyes(twoEyes())))).toEqual(NOTHING);
  });

  it('an eye not drawn in a pose: one eye of two erased from the strike frame is found, in strike only', () => {
    const one = `frame one anchor=0,0\n${Array.from({ length: 4 }, () => 'dddd.....').join('\n')}\n`;
    // (eye 0 of every other creature is the eye part or the pit: each gets a frame of that name that is its rest frame again)
    const same = (text: string): string => withFrame('quadruped/eyes/eye/medium/v0', 'frame one anchor=0,0\ndddd\ndedd\ndddd\ndddd', withFrame('quadruped/eyes/pit/medium/v0', 'frame one anchor=0,0\ndddd\ndddd\ndddd\ndddd', text));
    const r = checkPack(inStrike('entry eyes 0 one 0 0', same(withTwoEyes(twoEyes(undefined, one)))));
    expect(r.hidden).toEqual([]);
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(r.ok).toBe(true);
    expect(found(r)).toEqual({ ...NOTHING, undrawn: r.undrawnParts.length });
    expect(r.undrawnParts.length).toBeGreaterThan(0);
    expect(new Set(r.undrawnParts.map((u) => `${u.partId} ${u.pose}: ${u.eyes} of ${u.restEyes} eyes, ${u.drawn} of ${u.restDrawn} pixels`))).toEqual(new Set([`${TWO_EYES} strike: 1 of 2 eyes, 16 of 32 pixels`]));
    expect(linesOf(r, 'info: undrawn part')).toHaveLength(1);
    expect(linesOf(r, 'info: undrawn part')[0]).toMatch(/^info: undrawn part eyes 0 \(quadruped\/eyes\/eye-2\/medium\/v0\) on quadruped\/sturdy\/medium in \d+ creature poses \(poses: strike\), e\.g\. .* pose strike: frame one draws 1 of the 2 eyes it draws at rest, 16 pixels, 32 at rest$/);
  });

  it('an eye reduced to one pixel in a pose is no eye: found, though every pixel it draws shows', () => {
    // (eye 0 is the eye part, or the pit of a creature with no eyes: both get the frame)
    const both = (frame: string): string => withFrame('quadruped/eyes/eye/medium/v0', frame, withFrame('quadruped/eyes/pit/medium/v0', frame));
    const r = checkPack(inStrike('entry eyes 0 dot 0 0', both('frame dot anchor=0,0\nd...\n....')));
    expect(r.hidden).toEqual([]);
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(r.ok).toBe(true);
    expect(found(r)).toEqual({ ...NOTHING, undrawn: r.undrawnParts.length });
    expect(new Set(r.undrawnParts.map((u) => `${u.partId} eye ${u.index} ${u.pose}: ${u.eyes} of ${u.restEyes} eyes, ${u.drawn} of ${u.restDrawn} pixels`))).toEqual(new Set([
      'quadruped/eyes/eye/medium/v0 eye 0 strike: 0 of 1 eyes, 1 of 16 pixels',
      'quadruped/eyes/pit/medium/v0 eye 0 strike: 0 of 1 eyes, 1 of 16 pixels',
    ]));
    // a quarter of the eye is still an eye (4 of 16 pixels: the small far eye of a turned face); a pixel under that is not
    expect(found(checkPack(inStrike('entry eyes 0 small 0 0', both('frame small anchor=0,0\ndd..\ndd..'))))).toEqual(NOTHING);
    const under = checkPack(inStrike('entry eyes 0 under 0 0', both('frame under anchor=0,0\ndd..\nd...')));
    expect(found(under)).toEqual({ ...NOTHING, undrawn: under.undrawnParts.length });
    expect(new Set(under.undrawnParts.map((u) => `${u.eyes} of ${u.restEyes} eyes, ${u.drawn} of ${u.restDrawn} pixels`))).toEqual(new Set(['0 of 1 eyes, 3 of 16 pixels']));
  });

  it('what an eye part draws beside its eye is no eye: a bill, a stripe behind the eye; a small far eye with no highlight is one', () => {
    const eyeLines = (r: PackReport): string[] => [
      ...r.undrawnParts.map((u) => `undrawn ${u.pose}: ${u.eyes} of ${u.restEyes} eyes`),
      ...r.missingLids.map((l) => `missing ${l.pose}: ${l.lids} lids for ${l.restEyes} eyes spread over ${l.restSide}`),
      ...r.acrossLids.map((l) => `across ${l.pose}`),
    ];
    // the curlew's shape: at rest the eye and two pixels along the bill, in the iris values; in strike the eye alone. The eye is there in every pose.
    const curlew = checkSpecies(bird({ rest: ['ed....', '.d....', '....5.', '.....5'], open: ['ed', '.d'] }));
    expect(linesOf(curlew, 'error:')).toEqual([]);
    expect(eyeLines(curlew)).toEqual([]);
    // the heron's shape: at rest a stripe of five pixels in the eye's dark value and the eye of two with its highlight; one lid when faint
    const heron = checkSpecies(bird({ rest: ['.d....', 'dddd..', '......', '....ed'], shut: ['......', '......', '......', '..9999'] }));
    expect(linesOf(heron, 'error:')).toEqual([]);
    expect(eyeLines(heron)).toEqual([]);
    // two eyes under such a stripe and one lid: a lid is missing, for two eyes and not three, spread as the eyes are
    const twoUnderStripe = checkSpecies(bird({ rest: ['.d....', 'dddd..', '......', 'ed..ed'], shut: ['......', '......', '......', '99....'] }));
    expect(eyeLines(twoUnderStripe)).toEqual(['missing faint: 1 lids for 2 eyes spread over 6']);
    // the kinkajou's shape: a far eye of one pixel, no highlight, beside a near eye of four. It is an eye: left out of strike, it is found
    const farEye = checkSpecies(bird({ rest: ['d..dd', '...de'], open: ['...dd', '...de'] }));
    expect(linesOf(farEye, 'error:')).toEqual([]);
    expect(eyeLines(farEye)).toEqual(['undrawn strike: 1 of 2 eyes']);
    // in a pose's frame too: the near eye and a speck of the bill in strike are one eye, and the far eye is found missing
    const speck = checkSpecies(bird({ rest: ['d..dd', '...de'], open: ['...dd', '5..de'] }));
    expect(linesOf(speck, 'error:')).toEqual([]);
    expect(eyeLines(speck)).toEqual(['undrawn strike: 1 of 2 eyes']);
    // a part that draws no eye value at all (a pit, a blind eye) is counted by its pieces, as before
    const pits = checkSpecies(bird({ rest: ['99..99', '99..99'], open: ['99....', '99....'] }));
    expect(eyeLines(pits)).toEqual(['undrawn strike: 1 of 2 eyes']);
  });

  it('a limb not drawn in a pose fails the pack: a near leg whose strike or faint frame is one pixel, or empty, is found in that pose only; a leg folded short is a leg', () => {
    const leg = 'quadruped/nearLimbs/leg/medium/v0';
    const stub = withFrame(leg, 'frame stub anchor=1,0\n.3..');
    for (const [pose, text] of [['strike', inStrike('entry nearLimbs 0 stub 0 0', stub)], ['faint', inFaint('entry nearLimbs 0 stub 0 0', stub)]] as const) {
      const r = checkPack(text);
      expect(r.ok, pose).toBe(false);
      expect(linesOf(r, 'error:'), pose).toHaveLength(1);
      expect(linesOf(r, 'error:')[0], pose).toMatch(new RegExp(`^error: undrawn part nearLimbs 0 \\(quadruped/nearLimbs/leg/medium/v0\\) on quadruped/sturdy/medium in \\d+ creature poses \\(poses: ${pose}\\), e\\.g\\. .* pose ${pose}: frame stub draws 1 pixels, 37 at rest$`));
      expect(found(r), pose).toEqual({ ...NOTHING, undrawn: r.undrawnParts.length });
      expect(new Set(r.undrawnParts.map((u) => `${u.slot} ${u.index} ${u.pose}: frame ${u.frame} draws ${u.drawn} of ${u.restDrawn}`)), pose).toEqual(new Set([`nearLimbs 0 ${pose}: frame stub draws 1 of 37`]));
    }
    // an empty frame
    const empty = checkPack(inFaint('entry nearLimbs 0 gone 0 0', withFrame(leg, 'frame gone anchor=1,0\n....')));
    expect(empty.ok).toBe(false);
    expect(found(empty)).toEqual({ ...NOTHING, undrawn: empty.undrawnParts.length });
    expect(new Set(empty.undrawnParts.map((u) => `${u.slot} ${u.index} ${u.pose}: frame ${u.frame} draws ${u.drawn} of ${u.restDrawn}`))).toEqual(new Set(['nearLimbs 0 faint: frame gone draws 0 of 37']));
    // a leg drawn shorter, a third of itself, is a leg (12 of 37 pixels)
    const short = checkPack(inStrike('entry nearLimbs 0 short 0 0', withFrame(leg, 'frame short anchor=1,0\n.333\n.333\n.333\n.333')));
    expect([short.ok, short.undrawnParts]).toEqual([true, []]);
    // the wildcat's shape: when faint the leg lies folded under the body, 8 of its 37 pixels in a piece 8 long. Under a quarter of its pixels, and a leg
    const folded = checkPack(inFaint('entry nearLimbs 0 folded 0 0', withFrame(leg, 'frame folded anchor=1,0\n33333333')));
    expect(linesOf(folded, 'error:')).toEqual([]);
    expect([folded.ok, folded.undrawnParts]).toEqual([true, []]);
    // the same eight pixels in a piece 4 long are no leg: shorter than a medium limb must show
    const lump = checkPack(inFaint('entry nearLimbs 0 lump 0 0', withFrame(leg, 'frame lump anchor=1,0\n3333\n3333')));
    expect(new Set(lump.undrawnParts.map((u) => `${u.slot} ${u.index} ${u.pose}: frame ${u.frame} draws ${u.drawn} of ${u.restDrawn}`))).toEqual(new Set(['nearLimbs 0 faint: frame lump draws 8 of 37']));
    // a leg cut to a line: three pixels in a box 7 long, under a tenth of the leg. Long enough, and no leg
    const line = checkPack(inFaint('entry nearLimbs 0 line 0 0', withFrame(leg, 'frame line anchor=1,0\n.3\n.3\n..\n..\n..\n..\n.3')));
    expect(new Set(line.undrawnParts.map((u) => `${u.slot} ${u.index} ${u.pose}: frame ${u.frame} draws ${u.drawn} of ${u.restDrawn}`))).toEqual(new Set(['nearLimbs 0 faint: frame line draws 3 of 37']));
    expect(line.ok).toBe(false);
  });

  it('a closed eye missing: a two-eye part that draws one lid when faint is found; one lid drawn across both eyes is listed apart', () => {
    const missing = checkPack(withTwoEyes(twoEyes(['.........', '.........', 'dddd.....', '.........'])));
    expect(linesOf(missing, 'error:')).toEqual([]);
    expect(found(missing)).toEqual({ ...NOTHING, lidMissing: missing.missingLids.length });
    expect(new Set(missing.missingLids.map((l) => `${l.partId} ${l.pose}: ${l.lids} lids for ${l.restEyes} eyes, ${l.lidSide} long, eyes over ${l.restSide}`))).toEqual(new Set([`${TWO_EYES} faint: 1 lids for 2 eyes, 4 long, eyes over 9`]));
    expect(linesOf(missing, 'info: closed eye missing')).toHaveLength(1);
    expect(linesOf(missing, 'info: closed eye missing')[0]).toMatch(/^info: closed eye missing quadruped\/eyes\/eye-2\/medium\/v0 \(eye 0\) on quadruped\/sturdy\/medium in \d+ creature poses \(poses: faint\), e\.g\. .* pose faint: frame closed draws 1 lid marks \(4 pixels in 1 pieces\) for the 2 eyes it draws at rest, the longest 4 pixels long, the eyes spread over 9$/);
    // one line across both eyes: not a missing lid, and not passed in silence
    const across = checkPack(withTwoEyes(twoEyes(['.........', '.........', 'ddddddddd', '.........'])));
    expect(found(across)).toEqual({ ...NOTHING, lidAcross: across.acrossLids.length });
    expect(across.acrossLids.length).toBeGreaterThan(0);
    expect(posesOf(across.acrossLids)).toEqual(['faint']);
    expect(linesOf(across, 'info: closed eye across')).toHaveLength(1);
    expect(linesOf(across, 'info: closed eye missing')).toEqual([]);
    // a lid of one stray pixel beside a real one is no second lid
    const speck = checkPack(withTwoEyes(twoEyes(['.........', '.........', 'dddd...d.', '.........'])));
    expect(found(speck)).toEqual({ ...NOTHING, lidMissing: speck.missingLids.length });
    expect(new Set(speck.missingLids.map((l) => `${l.lids} lids, ${l.drawn} pixels in ${l.framePieces} pieces`))).toEqual(new Set(['1 lids, 5 pixels in 2 pieces']));
  });

  it('a closed eye unseen, generated creature: a lid of the very value of the head round it is found (the old rule calls the part hidden); any other value is not judged', () => {
    // the head redrawn in the hide's value 3, so that a lid can be drawn in it (an eye part's 5 to 8 are shown as the iris)
    const head = (text: string): string => { expect(text.split('6'.repeat(21))).toHaveLength(11); return text.replaceAll('6'.repeat(21), '3'.repeat(21)); };
    const lid = (value: string, text: string): string => { const from = 'frame closed anchor=0,0\n....\n....\ndddd\n....'; expect(text.split(from)).toHaveLength(3); return text.replaceAll(from, from.replace('dddd', value.repeat(4))); };
    // control: the head in value 3 and the lid in the eye's value
    expect(found(checkPack(head(SOUND)))).toEqual(NOTHING);
    const r = checkPack(lid('3', head(SOUND)));
    // taking such a lid away changes no pixel, so the hidden-part rule fails the pack already: the measure says why
    expect(linesOf(r, 'error:').every((l) => l.startsWith('error: hidden part quadruped/eyes/'))).toBe(true);
    expect(found(r)).toEqual({ ...NOTHING, lidUnseen: r.unseenLids.length });
    expect(r.unseenLids.length).toBeGreaterThan(0);
    expect(posesOf(r.unseenLids)).toEqual(['faint']);
    expect(new Set(r.unseenLids.map((l) => `${l.contrast} of ${l.needed}`))).toEqual(new Set([`0 of ${LID_CONTRAST}`]));
    expect(linesOf(r, 'info: closed eye unseen')[0]).toMatch(/^info: closed eye unseen quadruped\/eyes\/\w+\/medium\/v0 \(eye \d\) on quadruped\/sturdy\/medium in \d+ creature poses \(poses: faint\), e\.g\. .* pose faint: its clearest mark differs by 0 from the pixels round it, needs 32$/);
    // a lid one shade off the head (value 2 on 3): the colours of a generated creature are its genes', so it is not judged
    const shade = checkPack(lid('2', head(SOUND)));
    expect(shade.ok).toBe(true);
    expect(found(shade)).toEqual(NOTHING);
  });

  it('with no colours known, a lid is unseen only where a quarter of the pixels round it have its very value', () => {
    const { catalogue, recipe, cache, pictures } = creature(SOUND, { eyes: 4 });
    const k = partAt(recipe, 'eyes', 0);
    const head = partAt(recipe, 'head', 0) + LABEL_BASE;
    const { top, bottom, finished } = pictures('faint');
    const lidOf = (picture: Uint8Array): number | undefined => partViews(recipe, 'faint', catalogue, top, bottom, picture, cache).find((v) => v.k === k)!.lid;
    // the lid (4 pixels of the eye's value) on the head (another value): by value alone it is seen
    expect(lidOf(finished)).toBeGreaterThanOrEqual(LID_CONTRAST);
    // the same picture with the head shown in the lid's own value: nothing tells the lid from the head
    const lidValue = finished[[...top.pixels.keys()].find((i) => top.pixels[i] === k + LABEL_BASE)!]!;
    expect(lidOf(Uint8Array.from(finished, (v, i) => (top.pixels[i] === head ? lidValue : v)))).toBe(0);
    // an open pose has no lid to measure, and neither has a call without the finished picture
    const rest = pictures('rest');
    expect(partViews(recipe, 'rest', catalogue, rest.top, rest.bottom, rest.finished, cache).find((v) => v.k === k)!.lid).toBeUndefined();
    expect(partViews(recipe, 'faint', catalogue, top, bottom, undefined, cache).find((v) => v.k === k)!.lid).toBeUndefined();
  });

  it('a closed eye unseen, named species: measured in the species\' own colours, a lid close to the face is found and a dark one is not', () => {
    const unseen = (r: PackReport) => r.unseenLids.filter((l) => l.genome['species'] === 'testbird');
    // the lid in a blue a hair off the head's
    const close = checkSpecies(shut('99', '200 200 200 200'));
    expect(unseen(close).map((l) => `${l.partId} ${l.pose}`)).toEqual(['avian/eyes/testbird/medium/v0 faint']);
    expect(unseen(close)[0]!.contrast).toBeLessThan(5);
    expect(linesOf(close, 'info: closed eye unseen avian/eyes/testbird/medium/v0 (eye 0) on avian/testbird/medium in 1 creature poses (poses: faint), e.g. species testbird pose faint: its clearest mark differs by ')).toHaveLength(1);
    // the same lid, the same pixel value, in a near-black: seen
    expect(unseen(checkSpecies(shut('99', '201 201 201 201')))).toEqual([]);
    // a lid of the head's own lightness in another hue (an orange of the blue's L*): a difference of colour is seen as one of light and dark is
    expect(unseen(checkSpecies(shut('99', '203 203 203 203', 'colour 203 c75d20\n')))).toEqual([]);
    // each side of the least contrast: a darker blue 31.8 from the head's is unseen, one 32.3 from it is seen
    expect(unseen(checkSpecies(shut('99', '204 204 204 204', 'colour 204 204477\n'))).map((l) => `${l.contrast} of ${l.needed}`)).toEqual(['31 of 32']);
    expect(unseen(checkSpecies(shut('99', '204 204 204 204', 'colour 204 1f4275\n')))).toEqual([]);
    // a lid of two pixels in two shades. Both near-black on the blue head: seen
    expect(unseen(checkSpecies(shut('9a', '201 202 202 202', 'colour 202 181820\n')))).toEqual([]);
    // one pixel near-black, the other a hair off the head's blue: half a lid, found, with what was measured
    const half = checkSpecies(shut('9a', '201 200 200 200'));
    expect(unseen(half).map((l) => `${l.partId} ${l.pose}`)).toEqual(['avian/eyes/testbird/medium/v0 faint']);
    expect(unseen(half)[0]!.contrast).toBeLessThan(5);
  });

  it('pose spurs, named species: five bristles under the belly in strike that rest has not are found; four are not, nor bristles that rest has too', () => {
    const spurs = (r: PackReport): string[] => r.poseSpurs.map((s) => `${s.scaffold} ${s.pose}: ${s.spurs - s.rest} more than rest`);
    const r = checkSpecies(strikingBird(SPUR_EXCESS));
    expect(linesOf(r, 'error:')).toEqual([]);
    expect(spurs(r)).toEqual(['avian/testbird/medium strike: 5 more than rest']);
    expect(linesOf(r, 'info: pose spurs')).toHaveLength(1);
    expect(linesOf(r, 'info: pose spurs')[0]).toMatch(/^info: pose spurs on avian\/testbird\/medium in 1 creature poses \(poses: strike\), e\.g\. species testbird pose strike: \d+ single pixels stand out of its outline, \d+ at rest$/);
    // one fewer is under the count that lists a pose
    expect(spurs(checkSpecies(strikingBird(SPUR_EXCESS - 1)))).toEqual([]);
    // bristles on a leg are not counted (a claw, a toe, a feather of a wing are a limb's own): six on the near leg in strike
    const leg = `frame bristly anchor=1,0\n${Array.from({ length: 8 }, (_, y) => (y === 0 || y === 7 ? '.aa.' : y % 2 === 1 ? 'aaa.' : '.aaa')).join('\n')}\n`;
    const bristly = checkSpecies(inStrikeOfBird('entry head 0 rest 2 0\nentry nearLimbs 0 bristly 0 0', planted('part avian/nearLimbs/hind-testbird/medium/v0\n', `part avian/nearLimbs/hind-testbird/medium/v0\n${leg}`, SPECIES)));
    expect(linesOf(bristly, 'error:')).toEqual([]);
    expect(spurs(bristly)).toEqual([]);
    // honest spurs: six bristles under the belly in every pose, rest included (the rest frame is the bristled one)
    const honest = bristledBird('rest', 6, planted('part avian/torso/testbird/medium/v0\nframe rest ', 'part avian/torso/testbird/medium/v0\nframe smooth ', SPECIES));
    expect(spurs(checkSpecies(honest))).toEqual([]);
    // and five more on the head in strike are still found on such a bird
    const both = checkSpecies(stalkedHead(honest));
    expect(spurs(both)).toEqual(['avian/testbird/medium strike: 5 more than rest']);
    expect(both.poseSpurs[0]!.rest).toBeGreaterThanOrEqual(6);
  });

  it('pose spurs are not measured on a generated creature: five bristles on its back in strike list nothing', () => {
    const r = checkPack(striking(SPUR_EXCESS));
    expect(r.ok).toBe(true);
    expect(found(r)).toEqual(NOTHING);
    expect(linesOf(r, 'info: pose spurs')).toEqual([]);
  });

  it('pose spurs are counted on the body, not on an eye part, and only against a rest pose', () => {
    const spurs = (r: PackReport): string[] => r.poseSpurs.map((s) => `${s.scaffold} ${s.pose}: ${s.spurs - s.rest} more than rest`);
    // drawn by the head they are the head's spurs
    const onHead = checkSpecies(stalkedHead());
    expect(linesOf(onHead, 'error:')).toEqual([]);
    expect(spurs(onHead)).toEqual(['avian/testbird/medium strike: 5 more than rest']);
    // the same five pixels drawn by the eye part (eye stalks, lashes) are the eye's own: not counted
    const eyeRows = STALKS.map((row, y) => (y === 1 ? `....76${row.slice(6)}` : y === 2 ? `....de${row.slice(6)}` : row).replaceAll('x', 'd'));
    const onEye = checkSpecies(inStrikeOfBird('entry head 0 rest 2 0\nentry eyes 0 stalked 0 0', planted('part avian/eyes/testbird/medium/v0\n', `part avian/eyes/testbird/medium/v0\nframe stalked anchor=4,2\n${eyeRows.join('\n')}\n`, SPECIES)));
    expect(linesOf(onEye, 'error:')).toEqual([]);
    expect(spurs(onEye)).toEqual([]);
    // a scaffold with no rest pose has nothing to hold a pose against: its missing pose is the fault, and no pose is listed for spurs
    const noRest = checkSpecies(planted('scaffold avian/testbird/medium origin=28,22\npose rest\nentry torso 0 rest 0 0\n', 'scaffold avian/testbird/medium origin=28,22\n', stalkedHead()));
    expect(linesOf(noRest, 'error:')).toEqual(['error: scaffold avian/testbird/medium: missing pose rest (species testbird, template biped-bird, needs rest, approach, windup, strike, recover, hit, faint)']);
    expect(spurs(noRest)).toEqual([]);
  });

  it('each pose measure has its level: an undrawn limb fails a pack, every other is information; and a key of its own for a limb and an eye, a named species and a generated creature', () => {
    // one planted fault for every level key of the pose measures: a generated creature of the counts pack, or the test bird
    const dot = 'frame dot anchor=0,0\nd...\n....';
    // the sturdy head in value 3 with the two rows a lid is drawn on in value 6: a lid of value 3 changes the picture there, and nothing tells it from the rows beside it
    const striped = (text: string): string => planted(Array.from({ length: 10 }, () => '6'.repeat(21)).join('\n'), Array.from({ length: 10 }, (_, y) => (y === 3 || y === 8 ? '6' : '3').repeat(21)).join('\n'), text);
    const lidOf3 = (text: string): string => { const from = 'frame closed anchor=0,0\n....\n....\ndddd\n....'; expect(text.split(from)).toHaveLength(3); return text.replaceAll(from, from.replace('dddd', '3333')); };
    const birdStub = inStrikeOfBird('entry head 0 rest 2 0\nentry nearLimbs 0 stub 0 0', planted('part avian/nearLimbs/hind-testbird/medium/v0\n', 'part avian/nearLimbs/hind-testbird/medium/v0\nframe stub anchor=0,0\na.\n', SPECIES));
    type Levels = Record<string, 'error' | 'warning' | 'info'>;
    const faults: Record<string, { line: string; report: (levels?: Levels) => PackReport }> = {};
    const generated = (check: string, line: string, text: string): void => { faults[check] = { line, report: (countLevels = {}) => checkPack(text, { countLevels }) }; };
    const species = (check: string, line: string, text: string): void => { faults[check] = { line, report: (countLevels = {}) => checkPack(text, { sample: () => false, coverage: { first: 1, last: 1 }, countLevels }) }; };
    generated('undrawnLimbGenerated', 'undrawn part nearLimbs', inStrike('entry nearLimbs 0 stub 0 0', withFrame('quadruped/nearLimbs/leg/medium/v0', 'frame stub anchor=1,0\n.3..')));
    generated('undrawnEyeGenerated', 'undrawn part eyes', inStrike('entry eyes 0 dot 0 0', withFrame('quadruped/eyes/eye/medium/v0', dot, withFrame('quadruped/eyes/pit/medium/v0', dot))));
    generated('lidMissingGenerated', 'closed eye missing', withTwoEyes(twoEyes(['.........', '.........', 'dddd.....', '.........'])));
    generated('lidAcrossGenerated', 'closed eye across', withTwoEyes(twoEyes(['.........', '.........', 'ddddddddd', '.........'])));
    generated('lidUnseenGenerated', 'closed eye unseen', lidOf3(striped(SOUND)));
    species('undrawnLimbSpecies', 'undrawn part nearLimbs', birdStub);
    species('undrawnEyeSpecies', 'undrawn part eyes', bird({ rest: ['d..dd', '...de'], open: ['...dd', '...de'] }));
    species('lidMissingSpecies', 'closed eye missing', bird({ rest: ['ed..ed'], shut: ['99....'] }));
    species('lidAcrossSpecies', 'closed eye across', bird({ rest: ['ed..ed'], shut: ['999999'] }));
    species('lidUnseenSpecies', 'closed eye unseen', shut('99', '200 200 200 200'));
    species('poseSpursSpecies', 'pose spurs', strikingBird(SPUR_EXCESS));
    // the levels as they stand, and a fault here for every one of the keys: a key added without one fails this
    const levels = checkPack(SOUND).countLevels as Levels;
    const keys = Object.keys(levels).filter((check) => /Species$|Generated$/.test(check));
    expect(Object.fromEntries(keys.map((check) => [check, levels[check]]))).toEqual({
      undrawnLimbSpecies: 'error', undrawnLimbGenerated: 'error', undrawnEyeSpecies: 'info', undrawnEyeGenerated: 'info', lidMissingSpecies: 'info', lidMissingGenerated: 'info',
      lidAcrossSpecies: 'info', lidAcrossGenerated: 'info', lidUnseenSpecies: 'info', lidUnseenGenerated: 'info', poseSpursSpecies: 'info',
    });
    expect(Object.keys(faults).sort()).toEqual([...keys].sort());
    for (const [check, { line, report }] of Object.entries(faults)) {
      /** The verdict on the report's first line: OK or FAIL. */
      const first = (r: PackReport): string => formatReport(r).split('\n')[0]!.split(' ')[1]!;
      const measured = (r: PackReport, level: string): number => linesOf(r, `${level}: ${line} `).length;
      const at = (level: 'error' | 'warning' | 'info'): number[] => ['error', 'warning', 'info'].map((l) => (l === level ? n : 0));
      // as written, at the key's own level: it fails the pack only where that is error
      const asWritten = report();
      const n = measured(asWritten, levels[check]!);
      expect(n, check).toBeGreaterThan(0);
      expect([asWritten.ok, first(asWritten)], check).toEqual(levels[check] === 'error' ? [false, 'FAIL'] : [true, 'OK']);
      // as information it passes, and its lines say so
      const told = report({ [check]: 'info' });
      expect([told.ok, first(told), linesOf(told, 'error:')], check).toEqual([true, 'OK', []]);
      expect(['error', 'warning', 'info'].map((l) => measured(told, l)), check).toEqual(at('info'));
      // as an error it fails the pack, and its lines say so
      const raised = report({ [check]: 'error' });
      expect([raised.ok, first(raised), linesOf(raised, 'error:').length], check).toEqual([false, 'FAIL', n]);
      expect(['error', 'warning', 'info'].map((l) => measured(raised, l)), check).toEqual(at('error'));
      // as a warning it passes, and its lines say so
      const warned = report({ [check]: 'warning' });
      expect([warned.ok, first(warned), linesOf(warned, 'error:')], check).toEqual([true, 'OK', []]);
      expect(['error', 'warning', 'info'].map((l) => measured(warned, l)), check).toEqual(at('warning'));
      // every other key an error and this one information: its lines stay information, and the pack passes. The level is this key's alone
      const others = report({ ...Object.fromEntries(keys.map((other) => [other, 'error' as const])), [check]: 'info' });
      expect(['error', 'warning', 'info'].map((l) => measured(others, l)), check).toEqual(at('info'));
      // (the urchin and the snail of the species pack have closed eyes of their own that are unseen: those lines are the other key's)
      expect(others.ok, check).toBe(linesOf(others, 'error:').length === 0);
      expect(linesOf(others, 'error:').every((l) => l.startsWith('error: closed eye unseen ') && check !== 'lidUnseenSpecies' && check.endsWith('Species')), check).toBe(true);
    }
    expect(checkPack(SOUND, { countLevels: Object.fromEntries(keys.map((check) => [check, 'error' as const])) }).ok).toBe(true);
  });
});

describe('the counting checks, where the first tests left a rule unheld', () => {
  it('a far wing covered while the creature stands is an error, as a near limb is', () => {
    // the test bird's far wing hung lower and to the left: four columns and two rows of it show beside the near wing, above the body
    const sound = checkSpecies(SPECIES);
    expect(sound.coveredLimbs).toEqual([]);
    expect(sound.ok).toBe(true);
    const r = checkSpecies(planted('part avian/farWings/testbird/medium/v0\nframe rest anchor=6,7', 'part avian/farWings/testbird/medium/v0\nframe rest anchor=6,5', SPECIES));
    expect(r.hidden).toEqual([]);
    expect(new Set(r.coveredLimbs.map((l) => `${l.slot} ${l.index} reach ${l.reach} of ${l.needed}, shows ${l.shown} of ${l.drawn}`))).toEqual(new Set(['farWings 0 reach 4 of 5, shows 8 of 80']));
    expect(posesOf(r.coveredLimbs)).toEqual(POSES);
    expect(r.ok).toBe(false);
    const errors = linesOf(r, 'error: ');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^error: covered limb \(near or wing, standing\) farWings 0 \(avian\/farWings\/testbird\/medium\/v0\) on avian\/testbird\/medium in 5 creature poses \(poses: rest, approach, windup, strike, recover\), e\.g\. /);
    expect(STANDING.every((pose) => r.coveredLimbs.some((l) => l.pose === pose))).toBe(true);
    expect(linesOf(r, 'info: covered limb farWings 0 (avian/farWings/testbird/medium/v0) on avian/testbird/medium in 2 creature poses (poses: hit, faint)')).toHaveLength(1);
  });

  it('a head feature can sink as a back part can: a crest laid into the head when faint is found', () => {
    // a crest of 16 pixels standing clear above the head; when faint it is drawn five rows lower, inside the head, in the head's own ramp
    const crest = planted('part avian/headFeature/testbird/medium/v0\nframe rest anchor=1,2\n888\n888\n888', 'part avian/headFeature/testbird/medium/v0\nframe rest anchor=1,3\n8888\n8888\n8888\n8888', SPECIES);
    expect(checkSpecies(crest).sunkFeatures).toEqual([]);
    const r = checkSpecies(planted('pose faint\nentry torso 0 rest 0 2\nentry head 0 rest 0 1', 'pose faint\nentry torso 0 rest 0 2\nentry head 0 rest 0 1\nentry headFeature 0 rest 0 5', crest));
    expect(r.hidden).toEqual([]);
    expect(r.sunkFeatures.map((f) => `${f.slot} ${f.index} ${f.partId} ${f.pose}: stands ${f.stands}, ${f.rest} at rest`)).toEqual(['headFeature 0 avian/headFeature/testbird/medium/v0 faint: stands 0, 16 at rest']);
  });

  it('a feature sunk in a standing pose is found there: the check reads every pose, not the faint one alone', () => {
    const r = checkPack(inStrike('entry back 0 rest 0 8'));
    expect(r.hidden).toEqual([]);
    expect(found(r)).toEqual({ ...NOTHING, sunk: r.sunkFeatures.length });
    expect(posesOf(r.sunkFeatures)).toEqual(['strike']);
    expect(new Set(r.sunkFeatures.map((f) => `${f.slot} ${f.pose}: stands ${f.stands}, ${f.rest} at rest`))).toEqual(new Set(['back strike: stands 0, 30 at rest']));
  });

  it('pixels of an eye frame joined at a corner are one piece: a lid drawn as a diagonal is one lid', () => {
    const { catalogue, recipe, cache, pictures } = creature(withTwoEyes(twoEyes(['d........', '.d.......', '..d......', '...d.....'])));
    const k = partAt(recipe, 'eyes', 0);
    expect(recipe.parts[k]!.partId).toBe(TWO_EYES);
    const { top, bottom, finished } = pictures('faint');
    const view = partViews(recipe, 'faint', catalogue, top, bottom, finished, cache).find((v) => v.k === k)!;
    expect(view.pieces).toEqual([{ drawn: 4, shown: 4 }]);
    expect([view.lids, view.lidSide]).toEqual([1, 4]);
  });

  it('where a two-eye frame lands is read for each pose and each head shift, though one cache serves them all', () => {
    const { catalogue, recipe, cache, pictures } = creature(withTwoEyes(twoEyes()));
    const k = partAt(recipe, 'eyes', 0);
    const whole = [{ drawn: 16, shown: 16 }, { drawn: 16, shown: 16 }];
    const pieces = (pose: string, of: Recipe): PartView['pieces'] => { const p = pictures(pose, of); return partViews(of, pose, catalogue, p.top, p.bottom, p.finished, cache).find((v) => v.k === k)!.pieces; };
    // rest, then hit: the torso, and the head and eyes on it, are drawn a row lower
    expect(pieces('rest', recipe)).toEqual(whole);
    expect(pieces('hit', recipe)).toEqual(whole);
    expect(pieces('approach', recipe)).toEqual(whole);
    // the head shifted by its seeded shift: the eyes go with it
    for (const head of [[1, 0], [0, 1], [-1, -1]] as const) expect(pieces('rest', { ...recipe, shift: { head, tail: [0, 0] } }), String(head)).toEqual(whole);
    expect(pieces('rest', recipe)).toEqual(whole);
  });
});
