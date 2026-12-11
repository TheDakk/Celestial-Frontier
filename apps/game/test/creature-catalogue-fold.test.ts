import { describe, expect, it, vi } from 'vitest';
import { parseCatalogueText } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';
import { buildCatalogue } from '../src/creature';

// Every text the format is handed to read, by its length: what the cost of a build is counted from.
const parsed = vi.hoisted(() => ({ lengths: [] as number[] }));
vi.mock('@cf/art-format', async (original) => {
  const real = await original<typeof import('@cf/art-format')>();
  return {
    ...real,
    parseCatalogueText: (text: string) => { parsed.lengths.push(text.length); return real.parseCatalogueText(text); },
    catalogueReader: () => {
      const reader = real.catalogueReader();
      return { add: (text: string) => { parsed.lengths.push(text.length); reader.add(text); }, catalogue: () => reader.catalogue() };
    },
  };
});

/**
 * The catalogue as it was built before packs were folded in: when the joined text is refused, every pack is added by
 * reading the whole joined text again. Kept here as the measure of what the build must still answer.
 */
function oldBuildCatalogue(texts: readonly string[]): ReturnType<typeof buildCatalogue> {
  const fromPackStart = (message: string, linesBefore: number): string =>
    message.replace(/\bline (\d+)/g, (whole: string, n: string) => (Number(n) > linesBefore ? `line ${Number(n) - linesBefore}` : whole));
  try {
    return { catalogue: parseCatalogueText(texts.join('\n')), problems: [], refused: [] };
  } catch { /* some pack is refused: find which */ }
  const refused: { index: number; words: string }[] = [];
  const taken: string[] = [];
  let catalogue = parseCatalogueText('');
  texts.forEach((text, i) => {
    try {
      catalogue = parseCatalogueText([...taken, text].join('\n'));
      taken.push(text);
    } catch (error) {
      const linesBefore = taken.length === 0 ? 0 : taken.join('\n').split('\n').length;
      refused.push({ index: i, words: fromPackStart(error instanceof Error ? error.message : String(error), linesBefore) });
    }
  });
  return { catalogue, problems: refused.map((one) => `pack ${one.index + 1} of ${texts.length}: ${one.words}`), refused };
}

const PALETTE = 'palette\ncolour 0 000000\ncolour 1 ffffff\ncolour 4 00ff00\nramp r 0 1 1 0\noutline 0\neye 1\neyeHighlight 1\nglow 4\n';
const part = (id: string, pixel: string): string => `part ${id}\nframe rest anchor=0,0\n${pixel}\n`;
const TORSO = 'quadruped/torso/sturdy/medium/v0';
const HEAD = 'quadruped/head/h0/medium/v0';
const TAIL = 'quadruped/tail/t1/medium/v0';
const SCAFFOLD = 'scaffold quadruped/sturdy/medium origin=0,0\npose rest\nentry torso 0 rest 0 0\n';
const SPECIES = 'species civet quadruped medium legs=4 eyes=2 iris=0 tail=1\n';
const BODY = `${part(TORSO, '1')}\n${SCAFFOLD}\nfallback quadruped ${TORSO}\n${SPECIES}`;
/** A text nothing takes, so every case below is built pack by pack. */
const BAD = 'part nonsense\n';

/** Every list of a catalogue in its order, which toEqual does not compare for a Map or for the keys of a record. */
const order = (c: Catalogue): unknown => [[...c.parts.keys()], [...c.scaffolds.keys()], [...c.fallbacks], [...c.species.keys()], Object.keys(c.palette.ramps), [...c.palette.colours], Object.keys(c.palette)];

const CASES: Record<string, readonly string[]> = {
  'a second part in a later pack': [PALETTE, BODY, `# again\n${part(TAIL, '4')}\n${part(TORSO, '3')}`, part(HEAD, '2')],
  'a second scaffold in a later pack': [PALETTE, BODY, `${part(HEAD, '2')}${SCAFFOLD}`, part(TAIL, '4')],
  'a second stand-in in a later pack': [PALETTE, BODY, `${part(HEAD, '2')}\nfallback quadruped ${HEAD}\n`, part(TAIL, '4')],
  'a second species in a later pack': [PALETTE, BODY, `${part(HEAD, '2')}\n${SPECIES}`, part(TAIL, '4')],
  'a second ramp in a later pack': [PALETTE, BODY, 'palette\ncolour 2 ff0000\nramp r 2 2 2 2\n', part(TAIL, '4')],
  'a second colour in a later pack': [PALETTE, BODY, 'palette\ncolour 2 ff0000\ncolour 1 fffffe\n', part(TAIL, '4')],
  'a colour no pack defines': [PALETTE, BODY, 'palette\nramp s 0 1 3 4\n', 'palette\nglow 2\n', part(TAIL, '4')],
  'a species highlight no pack defines': [PALETTE, BODY, `${part(HEAD, '2')}\nspecies otter quadruped medium legs=4 eyes=2 iris=0 tail=1 eyeHighlight=3\n`, part(TAIL, '4')],
  'a stand-in whose part no pack holds': [PALETTE, BODY, `${part(TAIL, '4')}\nfallback fish ${HEAD}\n`, `fallback serpent ${TAIL}\n`],
  'a line that does not parse after a second part in the same pack': [PALETTE, BODY, `${part(TORSO, '3')}\nnonsense here\n`, `${part(HEAD, '2')}\nnonsense here\n`],
  'the palette pack given last': [`${BODY}\npalette\nramp s 0 1 1 4\n`, `${part(HEAD, '2')}\nspecies otter quadruped medium legs=4 eyes=2 iris=0 tail=1 eyeHighlight=4\n`, part(TAIL, '4'), BAD, PALETTE],
  'two refused packs, and settings a refused pack gave': [PALETTE, `palette\noutline 4\neye 4\neyeHighlight 4\nglow 1\n${BAD}`, BODY, `${part(HEAD, '2')}\n${part(TORSO, '3')}`, part(HEAD, '5'), 'palette\ncolour 2 ff0000\neye 2\n'],
  'packs that each add a part, a scaffold, a stand-in, a species, a ramp and a colour': [PALETTE, BODY, BAD,
    `${part(HEAD, '2')}\n${SCAFFOLD.replace('sturdy', 'lean')}\nfallback fish ${HEAD}\nspecies otter quadruped medium legs=4 eyes=2 iris=0 tail=1\npalette\ncolour 3 0000ff\nramp b 3 3 3 3\n`,
    `${part(TAIL, '4')}\n${SCAFFOLD.replace('sturdy', 'agile')}\nfallback bird ${TAIL}\nspecies stoat quadruped medium legs=4 eyes=2 iris=0 tail=1\npalette\ncolour 2 ff0000\nramp a 2 2 2 2\n`],
  'every pack refused': [BAD, `fallback fish ${HEAD}\n`],
  'packs with no line end at their end, and empty ones': [PALETTE.trimEnd(), '', part(TORSO, '1').trimEnd(), '# nothing', BAD.trimEnd(), part(TORSO, '3').trimEnd(), `${part(HEAD, '2')}\n\n`, `\n\n${part(TORSO, '6')}`],
  'a pack that needs a later pack: the joined text is taken': [`fallback quadruped ${TORSO}\npalette\nramp s 0 1 1 4\n`, part(TORSO, '1'), PALETTE],
  'every pack fine': [PALETTE, BODY, part(HEAD, '2'), part(TAIL, '4')],
  'no packs': [],
};

describe('the catalogue built pack by pack answers as the one that read the joined text again for every pack', () => {
  for (const [name, texts] of Object.entries(CASES)) {
    it(name, () => {
      const old = oldBuildCatalogue(texts);
      const built = buildCatalogue(texts);
      expect(built.refused).toEqual(old.refused);
      expect(built.problems).toEqual(old.problems);
      expect(built.catalogue).toEqual(old.catalogue);
      expect(order(built.catalogue)).toEqual(order(old.catalogue));
    });
  }

  it('the cases are what their names say: which packs are refused, and in which words', () => {
    const words = (name: string): string[] => buildCatalogue(CASES[name]!).problems;
    expect(words('a second part in a later pack')).toEqual([`pack 3 of 4: line 6: duplicate id ${TORSO}`]);
    expect(words('a second scaffold in a later pack')).toEqual(['pack 3 of 4: line 4: duplicate id quadruped/sturdy/medium']);
    expect(words('a second stand-in in a later pack')).toEqual(['pack 3 of 4: line 5: duplicate fallback quadruped medium']);
    expect(words('a second species in a later pack')).toEqual(['pack 3 of 4: line 5: duplicate species civet']);
    expect(words('a second ramp in a later pack')).toEqual(['pack 3 of 4: line 3: duplicate ramp r']);
    expect(words('a second colour in a later pack')).toEqual(['pack 3 of 4: line 3: duplicate colour 1']);
    expect(words('a colour no pack defines')).toEqual(['pack 3 of 5: palette: colour 3 used but not defined', 'pack 4 of 5: palette: colour 2 used but not defined']);
    expect(words('a species highlight no pack defines')).toEqual(['pack 3 of 4: species otter line 5: eyeHighlight colour 3 is not defined']);
    expect(words('a stand-in whose part no pack holds')).toEqual([`pack 3 of 4: fallback fish medium: part ${HEAD} missing or has no rest frame`, `pack 4 of 4: fallback serpent medium: part ${TAIL} missing or has no rest frame`]);
    expect(words('a line that does not parse after a second part in the same pack')).toEqual([`pack 3 of 4: line 1: duplicate id ${TORSO}`, "pack 4 of 4: line 5: unknown directive 'nonsense'"]);
    expect(words('the palette pack given last')).toEqual(['pack 1 of 5: palette: colour 0 used but not defined', 'pack 2 of 5: species otter line 5: eyeHighlight colour 4 is not defined', 'pack 4 of 5: part nonsense: bad id']);
    expect(buildCatalogue(CASES['two refused packs, and settings a refused pack gave']!).refused.map((one) => one.index)).toEqual([1, 3]);
    expect(words('a pack that needs a later pack: the joined text is taken')).toEqual([]);
    expect(words('every pack fine')).toEqual([]);
  });

  it('a refused pack that gave a palette setting before it was refused does not change it', () => {
    for (const setting of ['outline', 'eye', 'eyeHighlight', 'glow'] as const) {
      const built = buildCatalogue([PALETTE, `palette\ncolour 2 ff0000\nramp s 2 2 2 2\n${setting} 2\n${part(TAIL, '4')}\n${BAD}`, part(HEAD, '2')]);
      expect(built.refused.map((one) => one.index), setting).toEqual([1]);
      const { palette } = built.catalogue;
      expect([palette.outline, palette.eye, palette.eyeHighlight, palette.glow], setting).toEqual([0, 1, 1, 4]);
      // Nor does anything else of it stay: its colour, its ramp, its part.
      expect([...palette.colours], setting).toEqual([[0, 0x000000], [1, 0xffffff], [4, 0x00ff00]]);
      expect(Object.keys(palette.ramps), setting).toEqual(['r']);
      expect([...built.catalogue.parts.keys()], setting).toEqual([HEAD]);
    }
  });

  it('a pack that begins inside a block is refused by name when the packs are taken one by one', () => {
    // The third text goes on with the torso of the second. Joined, with nothing else wrong, it is one part as before.
    const more = '\nframe walk anchor=0,0\n3\n';
    const joined = buildCatalogue([PALETTE, part(TORSO, '1'), more]);
    expect(joined.problems).toEqual([]);
    expect(Object.keys(joined.catalogue.parts.get(TORSO)!.frames)).toEqual(['rest', 'walk']);
    // With another pack refused, each is read on its own: the text that begins no block of its own is left out, by name.
    const folded = buildCatalogue([PALETTE, part(TORSO, '1'), more, BAD, part(HEAD, '2')]);
    expect(folded.refused).toEqual([
      { index: 2, words: 'line 2: frame outside a part: the text begins inside a block, and a text read after a catalogue already taken must begin with palette, part, scaffold, fallback or species' },
      { index: 3, words: 'part nonsense: bad id' },
    ]);
    expect(Object.keys(folded.catalogue.parts.get(TORSO)!.frames)).toEqual(['rest']);
    expect([...folded.catalogue.parts.keys()]).toEqual([TORSO, HEAD]);
    // A row of pixels first, after a pack whose last frame has no line end after it: the same.
    expect(buildCatalogue([PALETTE, part(TORSO, '1').trimEnd(), '2\n', BAD]).refused[0]!.words).toMatch(/^line 1: pixel row outside a frame: the text begins inside a block, /);
  });

  it('with one pack refused, each pack is read once more, not the joined text once for every pack', () => {
    const packs = Array.from({ length: 30 }, (_, i) => part(`quadruped/torso/sturdy/medium/v${i}`, '1234'.repeat(100)));
    const texts = [PALETTE, ...packs.slice(0, 20), part('quadruped/torso/sturdy/medium/v3', '5'), ...packs.slice(20)];
    const whole = texts.join('\n').length;
    parsed.lengths.length = 0;
    const built = buildCatalogue(texts);
    expect(built.refused.map((one) => one.index)).toEqual([21]);
    expect(built.catalogue.parts.size).toBe(30);
    // The joined text once, then every pack once: twice the whole at most, where the old build read fifteen times it.
    const characters = parsed.lengths.reduce((sum, length) => sum + length, 0);
    expect(characters).toBeGreaterThan(whole);
    expect(characters).toBeLessThanOrEqual(2 * whole);
    // And when nothing is refused, the joined text alone.
    parsed.lengths.length = 0;
    expect(buildCatalogue([PALETTE, ...packs]).refused).toEqual([]);
    expect(parsed.lengths).toEqual([[PALETTE, ...packs].join('\n').length]);
  });
});
