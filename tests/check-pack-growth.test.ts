import { describe, expect, it } from 'vitest';
import { testGrowthPackText } from '@cf/art-testparts';
import { checkPack, formatReport, type PackReport } from '../tools/check-pack.mjs';
import { errorsOf, PLACEHOLDER_TEXT, planted } from './support/placeholder-check';
import { poseSweepBudget } from './support/budget';

// A pose-sweep file: it drives the pack checker over the placeholder growth forms. Its tests take the pose-sweep budget.
poseSweepBudget();

// The checker's growth pass (growthFindings): a growth form is held to the contract written at the top of
// packages/art-recipe/src/growth.ts, and to none of the creature checks. Both ways: the placeholder forms pass, whole
// and one form alone, with both alternates and with v0 alone; each broken form fails with a line that says what is wrong.

const GROWTH_TEXT = testGrowthPackText();
/** The placeholder pack's palette: its text up to its first part. */
const PALETTE = PLACEHOLDER_TEXT.slice(0, PLACEHOLDER_TEXT.indexOf('\npart '));
const BLOCKS = GROWTH_TEXT.split('\n\n');
/** One form at one tier, and that tier's three stamps, with the palette: a small pack a fault is planted in. */
const formPack = (form: string, tier: string): string => [
  PALETTE,
  ...BLOCKS.filter((block) => new RegExp(`^(part growth/(torso|bodyFeature)/${form}/${tier}/|scaffold growth/${form}/${tier} |part growth/back/[a-z]+/${tier}/)`).test(block)),
].join('\n\n');
const SMALL = formPack('stalk-cap', 'small');
/** Checks a pack for what the whole pack says, sampling no creature and walking one seed: the growth pass runs whole. */
const check = (text: string): PackReport => checkPack(text, { sample: () => false, coverage: { first: 1, last: 1 } });
/** The text without the blocks (a part with its frames, or a scaffold with its poses) that start with `head`. */
const withoutBlock = (text: string, head: string): string => {
  const blocks = text.split('\n\n');
  const kept = blocks.filter((block) => !block.startsWith(head));
  expect(kept.length).toBeLessThan(blocks.length);
  return kept.join('\n\n');
};
const growthErrors = (text: string): string[] => check(text).structure;

describe('the growth pass on the placeholder forms (the real result, pinned)', () => {
  it('the placeholder pack with its growth forms checks OK: 57 forms, 1,824 pictures, and no creature check reads the growth family', () => {
    const r = check(`${PLACEHOLDER_TEXT}\n${GROWTH_TEXT}`);
    expect(r.parseError).toBeNull();
    expect(r.structure).toEqual([]);
    expect(r.unreachable).toEqual([]);
    expect(r.failures).toEqual([]);
    expect(errorsOf(r)).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.growth).toEqual({ forms: 57, pictures: 1824 });
    expect(r.summary).toMatchObject({ parts: 288 + 237, scaffolds: 30 + 57, fallbacks: 44, byFamily: { growth: 237 } });
    // The creature scaffolds are the thirty they were: no growth scaffold is offered for sampling.
    expect(r.partial).toHaveLength(30);
    expect(formatReport(r).split('\n').filter((l) => l.startsWith('growth:'))).toEqual([
      'growth: 57 growth forms (a form at a tier counts once), composed in 1824 pictures: each alternate in every pose of its scaffold, bare and with each mark on every site',
    ]);
  });

  it('a pack with no growth form has no growth line and no growth finding: its report is as it was', () => {
    const r = check(PLACEHOLDER_TEXT);
    expect(r.growth).toEqual({ forms: 0, pictures: 0 });
    expect(formatReport(r).split('\n').some((l) => l.startsWith('growth:'))).toBe(false);
    expect(r.ok).toBe(true);
  });

  it('one form alone, with the palette and its tier\'s stamps, checks OK: both alternates, 32 pictures', () => {
    const r = check(SMALL);
    expect(errorsOf(r)).toEqual([]);
    expect(r.ok).toBe(true);
    // v0 has two mark sites and v1 three; each alternate is drawn bare and with each of three marks, in four poses.
    expect(r.growth).toEqual({ forms: 1, pictures: 2 * 4 * 4 });
  });

  it('v0 alone is a whole form: without the second alternate it still checks OK', () => {
    const v0 = withoutBlock(withoutBlock(SMALL, 'part growth/torso/stalk-cap/small/v1'), 'part growth/bodyFeature/stalk-cap/small/v1');
    const r = check(v0);
    expect(errorsOf(r)).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.growth).toEqual({ forms: 1, pictures: 16 });
  });
});

describe('the growth pass on a broken form: each fault fails with a plain line', () => {
  const only = (text: string, line: string): void => {
    const r = check(text);
    expect(r.structure).toEqual([line]);
    expect(r.ok).toBe(false);
    expect(errorsOf(r)).toEqual([`error: ${line}`]);
  };

  it('a break in the mark site numbering', () => {
    only(planted('mark0:7,1,mark1:17,7', 'mark0:7,1,mark2:17,7', SMALL),
      'part growth/torso/stalk-cap/small/v0 frame rest: mark sites must be numbered from mark0 without a break: it has mark0, mark2 and lacks mark1, and the game stops at the first number missing');
  });

  it('more than eight mark sites', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `mark${i}:${2 + 2 * i},1`).join(',');
    expect(growthErrors(planted('mark0:7,1,mark1:17,7', nine, SMALL))).toContain('part growth/torso/stalk-cap/small/v0 frame rest: 9 mark sites: a support carries 8 at most (mark0 to mark7)');
  });

  it('a form drawn at v1 only: the game would draw the fallback and say nothing', () => {
    const v1 = withoutBlock(withoutBlock(SMALL, 'part growth/torso/stalk-cap/small/v0'), 'part growth/bodyFeature/stalk-cap/small/v0');
    only(v1, 'growth form stalk-cap at small: no support at v0 (growth/torso/stalk-cap/small/v0): the game draws the fallback, whatever else of the form the pack holds');
  });

  it('a support with no foliage, and foliage with no support', () => {
    only(withoutBlock(SMALL, 'part growth/bodyFeature/stalk-cap/small/v1'), 'growth form stalk-cap at small: its support at v1 has no foliage (growth/bodyFeature/stalk-cap/small/v1)');
    only(withoutBlock(SMALL, 'part growth/torso/stalk-cap/small/v1'), 'growth form stalk-cap at small: its foliage at v1 has no support (growth/torso/stalk-cap/small/v1): nothing asks for it');
  });

  it('a layer drawn in another layer\'s values', () => {
    only(planted('....3333.............\n..33333333...........', '....a333.............\n..33333333...........', SMALL),
      'part growth/bodyFeature/stalk-cap/small/v0 frame rest: draws value a: a foliage is drawn in the primary values 1 to 4 only');
    only(planted('frame rest anchor=1,1\n55\n55', 'frame rest anchor=1,1\n55\n51', SMALL),
      'part growth/back/spore/small/v0 frame rest: draws value 1: a mark stamp is drawn in the accent values 5 to 8 only');
    expect(growthErrors(planted('aaaaaaaaaaaaaaaaaaaa\n\npart growth/bodyFeature/stalk-cap/small/v0', 'aaaaaaaaaaaaaaaaaaa3\n\npart growth/bodyFeature/stalk-cap/small/v0', SMALL)))
      .toEqual(['part growth/torso/stalk-cap/small/v0 frame rest: draws value 3: a support is drawn in the underside values 9 to c only']);
  });

  it('a scaffold without one of the plant\'s four poses', () => {
    only(planted('\npose grow\nentry torso 0 rest 0 -1', '', SMALL),
      'scaffold growth/stalk-cap/small: missing pose grow (a growth form is held to the plant\'s poses: rest, disturb, harvest, grow)');
  });

  it('a form with no scaffold', () => {
    only(withoutBlock(SMALL, 'scaffold growth/stalk-cap/small'), 'growth form stalk-cap at small: no scaffold growth/stalk-cap/small: the game draws the fallback');
  });

  it('a support without its back point, and one with a point nothing uses', () => {
    const noBack = growthErrors(planted('attach=back:10,15,mark0:7,1', 'attach=mark0:7,1', SMALL));
    expect(noBack[0]).toBe('part growth/torso/stalk-cap/small/v0 frame rest: missing attach point back (where the foliage\'s anchor goes)');
    only(planted('attach=back:10,15,mark0:7,1', 'attach=back:10,15,head:3,3,mark0:7,1', SMALL),
      'part growth/torso/stalk-cap/small/v0 frame rest: attach point head is never used: a support carries back and mark0 to mark7');
  });

  it('a mark site off the canvas: the game would draw no stamp there and note no gap', () => {
    only(planted('mark0:7,1,mark1:17,7', 'mark0:7,-400,mark1:17,7', SMALL),
      'growth form stalk-cap at small v0: the stamp on mark site mark0 shows 0 of the 4 pixels it must: the site lies off the canvas or under another stamp (in 12 pictures, e.g. pose rest, fruit on every site)');
  });

  it('a foliage layer anchored off the canvas', () => {
    only(planted('part growth/bodyFeature/stalk-cap/small/v0\nframe rest anchor=11,18', 'part growth/bodyFeature/stalk-cap/small/v0\nframe rest anchor=911,18', SMALL),
      'growth form stalk-cap at small v0: its foliage (growth/bodyFeature/stalk-cap/small/v0) shows 0 of the 4 pixels it must: it lands off the canvas (in 16 pictures, e.g. pose rest, no marks)');
  });

  it('a form standing at the canvas edge', () => {
    // Two rows lower, its foot is one pixel from the edge at rest, disturbed and harvested (growing lifts it clear): 3 poses, bare and with 3 marks.
    expect(growthErrors(planted('scaffold growth/stalk-cap/small origin=24,28', 'scaffold growth/stalk-cap/small origin=24,30', SMALL))).toEqual([
      'growth form stalk-cap at small v0: touches the canvas edge: every drawn pixel must be 2 pixels from it (in 12 pictures, e.g. pose rest, no marks)',
      'growth form stalk-cap at small v1: touches the canvas edge: every drawn pixel must be 2 pixels from it (in 12 pictures, e.g. pose rest, no marks)',
    ]);
  });

  it('a missing stamp', () => {
    only(withoutBlock(SMALL, 'part growth/back/spore/small/v0'), 'growth marks at small: no stamp growth/back/spore/small/v0: a plant that bears spore there shows none');
  });

  it('names nothing asks for: an unknown form, an unknown mark, a third alternate, a stamp at v1, another slot', () => {
    const cup = growthErrors(SMALL.replaceAll('stalk-cap', 'stalk-cup'));
    expect(cup).toHaveLength(5);
    expect(cup[0]).toMatch(/^part growth\/torso\/stalk-cup\/small\/v0: no growth form is named 'stalk-cup' \(broad-tree, tiered-conifer, /);
    expect(cup[4]).toMatch(/^scaffold growth\/stalk-cup\/small: no growth form is named 'stalk-cup' \(/);
    expect(growthErrors(SMALL.replaceAll('growth/back/spore/', 'growth/back/pollen/')))
      .toEqual(["part growth/back/pollen/small/v0: no plant bears a mark named 'pollen' (fruit, flower, spore)", 'growth marks at small: no stamp growth/back/spore/small/v0: a plant that bears spore there shows none']);
    expect(growthErrors(planted('part growth/torso/stalk-cap/small/v1', 'part growth/torso/stalk-cap/small/v2', SMALL))[0])
      .toBe('part growth/torso/stalk-cap/small/v2: a growth form has the alternates v0 and v1 only');
    expect(growthErrors(`${SMALL}\n\npart growth/back/fruit/small/v1\nframe rest anchor=0,0\n66\n`)).toEqual(['part growth/back/fruit/small/v1: a mark stamp is asked for at v0 only']);
    expect(growthErrors(`${SMALL}\n\npart growth/head/stalk-cap/small/v0\nframe rest anchor=0,0\n33\n`))
      .toEqual(['part growth/head/stalk-cap/small/v0: a growth form has no part in slot head: its support is in torso, its foliage in bodyFeature, the mark stamps in back']);
  });

  it('a fallback line for the growth family', () => {
    only(`${SMALL}\n\nfallback growth growth/torso/stalk-cap/small/v0\n`,
      'fallback growth small: the growth family takes no fallback: a plant whose form is missing draws its kingdom\'s (flora, fungi, microbe)');
  });

  it('a growth form checked without the palette: the ramps a plant\'s colour genes name are missing', () => {
    const lines = growthErrors(SMALL.slice(SMALL.indexOf('part growth/')));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^palette: no ramp c0, c0-under, c1, .*c16-under: a generated plant of that colour would show black \(check a growth form together with the palette file\)$/);
  });
});
