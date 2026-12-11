import { describe, expect, it } from 'vitest';
import { THEME_COLOURS, TIER_SIZE, colourTable } from '@cf/art-format';
import { showColours } from '@cf/art-compose';
import { bodyOf, eyeHighlightOf, recipeFor } from '@cf/art-recipe';
import { testPartsText } from '@cf/art-testparts';
import rosters from '../../../fixtures/current/rosters.json' with { type: 'json' };
import { buildCatalogue, createCreaturePictures } from '../src/creature';
import { CIVET_PACK } from './support/civet-pack';

type Genome = Record<string, unknown>;
const earth = (rosters as unknown as { earth: Genome[][] }).earth[0]!;
const everyone = (rosters as unknown as Record<string, Genome[][]>);
/** Every recorded genome, each once (the rosters repeat some). */
const all = [...new Map(Object.values(everyone).flat(2).map((g) => [JSON.stringify(g), g])).values()];

/** The Civet: the second fauna genome of Earth's recorded roster, with the name the game's name pass writes on it. */
const civet = (): Genome => ({ ...earth.find((g) => g.seed === 3212817920)!, _earthName: 'Civet' });
const placeholder = () => buildCatalogue([testPartsText()]).catalogue;
const mediumFauna = all.filter((g) => g.kingdom === 'fauna' && bodyOf(g).tier === 'medium' && bodyOf(g).family === 'quadruped');
const plant = all.find((g) => g.kingdom === 'flora' && bodyOf(g).tier === 'medium')!;
/** What the cache holds of a medium picture: a byte a pixel for its values, and two a pixel for it as it is shown. */
const MEDIUM_BYTES = TIER_SIZE.medium[0] * TIER_SIZE.medium[1] * 3;

describe('a creature picture', () => {
  it("the Civet's genome with the test species pack loaded composes with no gap; without it, one gap species:civet", () => {
    const loaded = buildCatalogue([testPartsText(), CIVET_PACK]);
    expect(loaded.problems).toEqual([]);
    const withPack = createCreaturePictures(loaded.catalogue);
    const drawn = withPack.picture(civet(), [], 'rest');
    expect(drawn.gaps).toEqual([]);
    expect([drawn.buffer.w, drawn.buffer.h]).toEqual([...TIER_SIZE.small]);
    expect(drawn.buffer.pixels.some((p) => p !== 0)).toBe(true);
    expect([...withPack.gaps()]).toEqual([]);

    const told: Array<{ key: string; gap: string }> = [];
    const without = createCreaturePictures(placeholder(), undefined, (event) => told.push(event));
    const fallen = without.picture(civet(), [], 'rest');
    expect(fallen.gaps.filter((gap) => gap.startsWith('species:'))).toEqual(['species:civet']);
    expect(without.gaps().get('species:civet')).toBe(1);
    // Asked again, and in another pose: still one creature showing the gap, and the gap is told once.
    without.picture(civet(), [], 'rest');
    without.picture(civet(), [], 'hit');
    expect(without.gaps().get('species:civet')).toBe(1);
    expect(told.filter((event) => event.gap === 'species:civet')).toHaveLength(1);
    expect(told.map((event) => event.gap).sort()).toEqual([...without.gaps().keys()].sort());
    // A second creature with the same gap is counted, and not told again.
    without.picture({ ...civet(), seed: 7 }, [], 'rest');
    expect(without.gaps().get('species:civet')).toBe(2);
    expect(told.filter((event) => event.gap === 'species:civet')).toHaveLength(1);
  });

  it("a species whose pack lacks its head is drawn as its family's stand-in for its size, and both gaps are counted; lacking only an optional part of its own it is drawn", () => {
    const start = CIVET_PACK.indexOf('part quadruped/head/civet/small/v0');
    const headless = CIVET_PACK.slice(0, start) + CIVET_PACK.slice(CIVET_PACK.indexOf('part quadruped/tail/civet/small/v0'));
    const loaded = buildCatalogue([testPartsText(), headless]);
    expect(loaded.problems).toEqual([]);
    const pictures = createCreaturePictures(loaded.catalogue);
    const shown = pictures.picture(civet(), [], 'rest');
    expect(shown.gaps).toEqual(['missing:quadruped/head/civet/small/v0', 'fallback:quadruped']);
    expect([...pictures.gaps()]).toEqual([['missing:quadruped/head/civet/small/v0', 1], ['fallback:quadruped', 1]]);
    // The stand-in alone: what a small quadruped with no scaffold in the placeholder pack is drawn as, moved to this scaffold's origin.
    const standIn = loaded.catalogue.parts.get(loaded.catalogue.fallbacks.get('quadruped/small')!)!.frames['rest']!;
    const solid = (pixels: Uint8Array): number => pixels.filter((p) => p !== 0 && p !== 16).length;
    expect(solid(shown.buffer.pixels)).toBe(solid(standIn.pixels));
    const whole = createCreaturePictures(buildCatalogue([testPartsText(), CIVET_PACK]).catalogue).picture(civet(), [], 'rest');
    expect(shown.buffer.pixels).not.toEqual(whole.buffer.pixels);
  });

  it('a plant with no flora stand-in in the catalogue gives a marked tile and the gap fallback:flora/medium, and does not throw', () => {
    expect(plant).toBeDefined();
    const text = testPartsText();
    const bare = buildCatalogue([text.split('\n').filter((line) => !line.startsWith('fallback flora ')).join('\n')]);
    expect(bare.problems).toEqual([]);
    const pictures = createCreaturePictures(bare.catalogue);
    const marked = pictures.picture(plant, [], 'rest');
    expect(marked.gaps).toContain('fallback:flora/medium');
    expect(pictures.gaps().get('fallback:flora/medium')).toBe(1);
    const { w, h, pixels } = marked.buffer;
    expect([w, h]).toEqual([...TIER_SIZE.medium]);
    // The mark: a 12 by 12 block of the outline value about the middle, an 8 by 8 block of the glow value inside it.
    const at = (x: number, y: number): number => pixels[y * w + x]!;
    const count = (value: number): number => pixels.filter((p) => p === value).length;
    expect([count(16), count(15), count(0)]).toEqual([144 - 64, 64, w * h - 144]);
    expect([at(42, 26), at(53, 37), at(41, 26), at(54, 37), at(44, 28), at(51, 35), at(43, 28)]).toEqual([16, 16, 0, 0, 15, 15, 16]);

    // With the stand-in in the catalogue the same plant is drawn as the stand-in, with no such gap.
    const whole = createCreaturePictures(placeholder()).picture(plant, [], 'rest');
    expect(whole.gaps).not.toContain('fallback:flora/medium');
    expect(whole.gaps).toContain('fallback:flora');
    expect(whole.buffer.pixels).not.toEqual(pixels);
  });

  it('a genome no recipe can be made of gives a marked tile and a counted gap, and does not throw', () => {
    const loop: Genome = { kingdom: 'fauna' };
    loop.self = loop;
    const pictures = createCreaturePictures(placeholder());
    const marked = pictures.picture(loop, [], 'rest');
    expect(marked.gaps).toEqual(['recipe:unreadable']);
    expect(marked.buffer.pixels.filter((p) => p === 16)).toHaveLength(80);
    expect(pictures.gaps().get('recipe:unreadable')).toBe(1);
  });

  it('the cache drops the least recently used picture when over its budget; a dropped picture recomposes to the same pixels', () => {
    const [a, b, c] = mediumFauna as [Genome, Genome, Genome];
    expect(c).toBeDefined();
    const pictures = createCreaturePictures(placeholder(), 2 * MEDIUM_BYTES + 100);
    const firstA = pictures.picture(a, [], 'rest').buffer;
    const firstB = pictures.picture(b, [], 'rest').buffer;
    expect(pictures.bytesHeld()).toBe(2 * MEDIUM_BYTES);
    // A is used again, so B is the least recently used when C arrives.
    expect(pictures.picture(a, [], 'rest').buffer).toBe(firstA);
    pictures.picture(c, [], 'rest');
    expect(pictures.bytesHeld()).toBe(2 * MEDIUM_BYTES);
    expect(pictures.picture(a, [], 'rest').buffer).toBe(firstA);
    const kept = Uint8Array.from(firstB.pixels);
    const againB = pictures.picture(b, [], 'rest').buffer;
    expect(againB).not.toBe(firstB);
    expect(againB.pixels).toEqual(kept);
    expect(pictures.bytesHeld()).toBe(2 * MEDIUM_BYTES);
    // Another pose is another picture.
    expect(pictures.picture(b, [], 'hit').buffer).not.toBe(againB);
    // A budget smaller than one picture holds none, and the picture is still given.
    const none = createCreaturePictures(placeholder(), MEDIUM_BYTES - 1);
    expect(none.picture(a, [], 'rest').buffer.pixels).toEqual(firstA.pixels);
    expect(none.bytesHeld()).toBe(0);
    // A picture larger than the whole budget is given and not held, and costs no held picture its place.
    const tight = createCreaturePictures(placeholder(), MEDIUM_BYTES + 100);
    const heldA = tight.picture(a, [], 'rest').buffer;
    const large = tight.picture(civet(), [], 'rest').buffer;
    expect(large.pixels.byteLength).toBe(TIER_SIZE.large[0] * TIER_SIZE.large[1]);
    expect(tight.picture(a, [], 'rest').buffer).toBe(heldA);
    expect(tight.bytesHeld()).toBe(MEDIUM_BYTES);
  });

  it('a picture is given in its colours too: every drawn pixel has one of the palette, a clear pixel none, and a marked tile its two', () => {
    const pictures = createCreaturePictures(placeholder());
    const [a] = mediumFauna as [Genome];
    const { buffer, shown } = pictures.picture(a, [], 'rest');
    expect([shown.w, shown.h, shown.pixels.length, shown.colours[0]]).toEqual([buffer.w, buffer.h, buffer.pixels.length, 0]);
    // A pixel is clear in both or in neither; each drawn pixel names a colour of the list, and the list holds no colour twice.
    expect([...shown.pixels].every((place, i) => (place === 0) === (buffer.pixels[i] === 0) && place < shown.colours.length)).toBe(true);
    expect([shown.colours.length > 2, new Set(shown.colours).size]).toEqual([true, shown.colours.length]);
    // The same picture is the same colours every time.
    expect(createCreaturePictures(placeholder()).picture(a, [], 'rest').shown).toEqual(shown);
    // With no pack at all a creature is the marked tile, in its two fixed colours.
    const tile = createCreaturePictures(buildCatalogue([]).catalogue).picture(a, [], 'rest');
    expect([tile.gaps.length > 0, tile.shown.colours]).toEqual([true, [0, 0x4a5a7a, 0xc7d8ff]]);
  });

  it('a themed creature wears its theme: its hide is tinted and its rim lit, by the art packages\' own rule', () => {
    const pictures = createCreaturePictures(placeholder());
    for (const name of ['Civet', 'Brittle Star']) {
      const genome = earth.find((g) => g._earthName === name) ?? { ...earth.find((g) => g.seed === 3212817920)!, _earthName: 'Civet' };
      const recipe = recipeFor(genome, [], placeholder());
      const theme = THEME_COLOURS[recipe.theme!];
      expect([recipe.theme !== null, recipe.rim > 0], name).toEqual([true, true]);
      const { buffer, shown } = pictures.picture(genome, [], 'rest');
      const ramps = { ...recipe.ramps, eyeHighlight: eyeHighlightOf(recipe, placeholder()) };
      const as = (tint: number | undefined, percent: 0 | 50 | 75): number[] =>
        [...showColours(buffer, colourTable(placeholder().palette, ramps, tint).table, { colour: tint ?? 0, percent })].map((colour, i) => (buffer.pixels[i] === 0 ? 0 : colour));
      const worn = [...shown.pixels].map((place) => shown.colours[place]!);
      expect(worn, name).toEqual(as(theme, recipe.rim));
      // The instrument: without the tint, and without the rim, the picture is another.
      expect([worn.join() === as(undefined, 0).join(), worn.join() === as(theme, 0).join()], name).toEqual([false, false]);
    }
  });

  it('a species is painted in its own bone colours when it has them and in the shared ones when not; a generated creature keeps the shared ones', () => {
    // The Civet with the four bone values (l m n o: 21 to 24) drawn across its back, and a palette with the shared bone ramp.
    const boned = CIVET_PACK.replace('222222222222\n222222222222\n222222222222', '222222222222\n2222lmno2222\n222222222222');
    expect(boned).not.toBe(CIVET_PACK);
    const SHARED = [0x101010, 0x202020, 0x303030, 0x404040];
    const OWN = [0xa00001, 0xb00002, 0xc00003, 0xd00004];
    const colours = [...SHARED, ...OWN].map((colour, i) => `colour ${100 + i} ${colour.toString(16).padStart(6, '0')}`).join('\n');
    const shared = `palette\n${colours}\nramp bone 100 101 102 103\n`;
    const own = `${shared}ramp civet-bone 104 105 106 107\n`;
    /** The colour painted on each pixel of the picture that holds a bone value, by that value. */
    const painted = (picture: { buffer: { pixels: Uint8Array }; shown: { pixels: Uint16Array; colours: readonly number[] } }): number[][] =>
      [21, 22, 23, 24].map((value) => [...new Set([...picture.buffer.pixels].flatMap((p, i) => (p === value ? [picture.shown.colours[picture.shown.pixels[i]!]!] : [])))]);

    for (const [palette, expected] of [[own, OWN], [shared, SHARED]] as const) {
      const loaded = buildCatalogue([testPartsText(), palette, boned]);
      expect(loaded.problems).toEqual([]);
      const picture = createCreaturePictures(loaded.catalogue).picture(civet(), [], 'rest');
      expect(picture.gaps).toEqual([]);
      // Every bone value is in the picture, and each is painted in one colour: its place in the ramp.
      expect(painted(picture)).toEqual(expected.map((colour) => [colour]));
      // The table a scene lights the picture by says the same.
      expect(picture.table.slice(21, 25)).toEqual([...expected]);
    }

    // A generated creature never takes a species' ramp: with both ramps in the palette its picture is the one the art
    // packages' own rule gives with no bone ramp named, pixel for pixel.
    const loaded = buildCatalogue([testPartsText(), own, boned]).catalogue;
    const pictures = createCreaturePictures(loaded);
    for (const genome of [...mediumFauna.slice(0, 3), plant]) {
      const recipe = recipeFor(genome, [], loaded);
      const theme = recipe.theme === null ? undefined : THEME_COLOURS[recipe.theme];
      const { buffer, shown, table } = pictures.picture(genome, [], 'rest');
      const plain = colourTable(loaded.palette, { ...recipe.ramps, eyeHighlight: eyeHighlightOf(recipe, loaded) }, theme).table;
      expect(table).toEqual(plain);
      const lit = showColours(buffer, plain, { colour: theme ?? 0, percent: theme === undefined ? 0 : recipe.rim });
      expect([...shown.pixels].map((place) => shown.colours[place]!)).toEqual([...lit].map((colour, i) => (buffer.pixels[i] === 0 ? 0 : colour)));
    }
  });

  it('the same genome gives the same pixels on a second catalogue built from the same texts', () => {
    const [a, b] = mediumFauna as [Genome, Genome];
    const first = createCreaturePictures(placeholder());
    const second = createCreaturePictures(placeholder());
    for (const pose of ['rest', 'strike', 'faint']) {
      const one = first.picture(a, ['x'], pose);
      const two = second.picture(a, ['x'], pose);
      expect(two.buffer).not.toBe(one.buffer);
      expect(two.buffer.pixels).toEqual(one.buffer.pixels);
      expect(two.gaps).toEqual(one.gaps);
    }
    expect(first.picture(b, [], 'rest').buffer.pixels).not.toEqual(first.picture(a, [], 'rest').buffer.pixels);
    expect(first.picture(a, [], 'rest').buffer.pixels.some((p) => p !== 0)).toBe(true);
  });
});
