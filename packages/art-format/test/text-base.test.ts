import { describe, expect, it } from 'vitest';
import { catalogueReader, parseCatalogueText } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';

const PALETTE = 'palette\ncolour 0 000000\ncolour 1 ffffff\ncolour 5 0000ff\nramp r 0 1 1 0\noutline 1\neye 1\neyeHighlight 5\nglow 5\n';
const TORSO = 'quadruped/torso/sturdy/medium/v0';
const HEAD = 'quadruped/head/h0/medium/v0';
const part = (id: string, pixel = '1'): string => `part ${id}\nframe rest anchor=0,0\n${pixel}\n`;
const SCAFFOLD = 'scaffold quadruped/sturdy/medium origin=0,0\npose rest\nentry torso 0 rest 0 0\n';
const SPECIES = 'species civet quadruped medium legs=4 eyes=2 iris=0 tail=1';
const FIRST = `${PALETTE}\n${part(TORSO)}\n${SCAFFOLD}\nfallback quadruped ${TORSO}\n${SPECIES}\n`;
const first = (): Catalogue => parseCatalogueText(FIRST);
/** The catalogue of the texts read one after another. */
const read = (...texts: string[]): Catalogue => {
  const reader = catalogueReader();
  for (const text of texts) reader.add(text);
  return reader.catalogue();
};
/** The words `last` is refused in, read after `before` (the first text, unless given). */
const thrown = (last: string, ...before: string[]): string => {
  const reader = catalogueReader();
  for (const text of before.length > 0 ? before : [FIRST]) reader.add(text);
  try {
    reader.add(last);
  } catch (e) {
    return (e as Error).message;
  }
  return 'did not throw';
};
/** Every list of a catalogue in its order, which toEqual does not compare for a Map or for the keys of a record. */
const order = (c: Catalogue): unknown => [[...c.parts.keys()], [...c.scaffolds.keys()], [...c.fallbacks], [...c.species.keys()], Object.keys(c.palette.ramps), c.palette.colours, Object.keys(c.palette)];

describe('catalogueReader: a text read after the texts already taken', () => {
  it('gives the catalogue of the two texts joined', () => {
    const second = `palette\ncolour 2 ff0000\nramp s 0 2 5 1\nglow 2\n\n${part(HEAD, '2')}\nfallback fish ${TORSO}\nspecies otter quadruped medium legs=4 eyes=2 iris=1 tail=1 eyeHighlight=5\n`;
    expect(read(FIRST, second)).toEqual(parseCatalogueText(`${FIRST}\n${second}`));
    expect(order(read(FIRST, second))).toEqual(order(parseCatalogueText(`${FIRST}\n${second}`)));
    // Three texts, each read once, each defining something of every kind: all in the order of the joined text.
    const third = `${part('quadruped/tail/t0/medium/v0', '3')}\n${SCAFFOLD.replace('sturdy', 'lean')}\nfallback serpent ${HEAD}\nspecies stoat quadruped medium legs=4 eyes=2 iris=1 tail=1\npalette\ncolour 3 00ff00\nramp a 2 2 2 2\noutline 2\n`;
    expect(read(FIRST, second, third)).toEqual(parseCatalogueText(`${FIRST}\n${second}\n${third}`));
    expect(order(read(FIRST, second, third))).toEqual(order(parseCatalogueText(`${FIRST}\n${second}\n${third}`)));
    expect(read(FIRST, '')).toEqual(first());
    expect(read()).toEqual(parseCatalogueText(''));
  });

  it('refuses a second definition of what the catalogue holds, in the words and with the line of the text itself', () => {
    expect(thrown(`# two\n${part(HEAD)}\n${part(TORSO)}`)).toBe(`line 6: duplicate id ${TORSO}`);
    expect(thrown(SCAFFOLD)).toBe('line 1: duplicate id quadruped/sturdy/medium');
    expect(thrown(`${part('quadruped/torso/lean/medium/v0')}\nfallback quadruped quadruped/torso/lean/medium/v0\n`)).toBe('line 5: duplicate fallback quadruped medium');
    expect(thrown(`\n${SPECIES}\n`)).toBe('line 2: duplicate species civet');
    expect(thrown('palette\nramp r 1 1 1 1\n')).toBe('line 2: duplicate ramp r');
    expect(thrown('palette\ncolour 2 ff0000\ncolour 5 00ff00\n')).toBe('line 3: duplicate colour 5');
  });

  it('looks in the catalogue and in the text for what a line needs, and refuses what neither holds', () => {
    // A stand-in whose part the catalogue holds; a ramp and a species highlight of the catalogue's colours.
    const taken = read(FIRST, `fallback fish ${TORSO}\npalette\nramp s 5 5 0 1\neye 5\nspecies otter quadruped medium legs=4 eyes=2 iris=1 tail=1 eyeHighlight=5\n`);
    expect(taken.fallbacks.get('fish/medium')).toBe(TORSO);
    expect(taken.palette.ramps['s']).toEqual([5, 5, 0, 1]);
    expect(taken.species.get('otter')!.eyeHighlight).toBe(5);
    expect(thrown(`fallback fish ${HEAD}\n`)).toBe(`fallback fish medium: part ${HEAD} missing or has no rest frame`);
    // Colours 2 to 4 sit between the catalogue's colours and were never defined.
    expect(thrown('palette\nramp s 0 1 3 5\n')).toBe('palette: colour 3 used but not defined');
    expect(thrown('palette\nglow 4\n')).toBe('palette: colour 4 used but not defined');
    expect(thrown('species otter quadruped medium legs=4 eyes=2 iris=1 tail=1 eyeHighlight=2\n')).toBe('species otter line 1: eyeHighlight colour 2 is not defined');
    // The gap stays a gap in the catalogue read from two texts, too.
    expect(thrown('palette\nglow 4\n', FIRST, 'palette\ncolour 7 070707\n')).toBe('palette: colour 4 used but not defined');
    // And what the first text defined stays defined after a second: used by a third, and not defined again.
    expect(read(FIRST, 'palette\ncolour 7 070707\n', 'palette\nglow 5\n').palette.glow).toBe(5);
    expect(thrown('palette\ncolour 0 000001\n', FIRST, 'palette\ncolour 7 070707\n')).toBe('line 2: duplicate colour 0');
  });

  it('keeps each single palette setting the text does not give, and takes the ones it gives', () => {
    const { palette } = read(FIRST, 'palette\ncolour 2 ff0000\nglow 2\n');
    expect([palette.outline, palette.eye, palette.eyeHighlight, palette.glow]).toEqual([1, 1, 5, 2]);
    expect(palette.colours).toEqual([0x000000, 0xffffff, 0xff0000, 0, 0, 0x0000ff]);
  });

  it('a refused text leaves the reader as it was, and a text taken later does not change a catalogue already handed out', () => {
    const reader = catalogueReader();
    reader.add(FIRST);
    const handed = reader.catalogue();
    const rest = `${part(HEAD)}\n${SCAFFOLD.replace('sturdy', 'lean')}\nfallback fish ${TORSO}\nspecies otter quadruped medium legs=4 eyes=2 iris=1 tail=1\n`;
    // Each line is taken before the last one refuses the text.
    for (const setting of ['outline', 'eye', 'eyeHighlight', 'glow']) {
      expect(() => { reader.add(`palette\ncolour 2 ff0000\nramp s 0 2 5 1\n${setting} 0\n${rest}part nonsense\n`); }, setting).toThrow(/^part nonsense: bad id$/);
      expect(reader.catalogue(), setting).toEqual(first());
    }
    // Colour 2 was in the refused texts only: a later text still cannot use it, and can define it.
    expect(() => { reader.add('palette\nglow 2\n'); }).toThrow(/^palette: colour 2 used but not defined$/);
    reader.add(`palette\ncolour 2 ff0000\nramp s 0 2 5 1\noutline 0\neye 0\neyeHighlight 0\nglow 0\n${rest}`);
    expect(reader.catalogue().parts.size).toBe(2);
    expect(handed).toEqual(first());
  });

  it('the parser itself takes a text only: a catalogue handed to it, from anywhere, is not read', () => {
    // A catalogue cannot say which of its colours are defined (2 to 4 here are gaps), so none can be read after:
    // only the reader, which holds that itself, reads a text after others.
    const loose = parseCatalogueText as (text: string, base?: Catalogue) => Catalogue;
    for (const base of [first(), { ...first() }, structuredClone(first())]) {
      expect(loose(part(HEAD, '2'), base)).toEqual(parseCatalogueText(part(HEAD, '2')));
      expect(() => loose('palette\nglow 0\n', base)).toThrow(/^palette: colour 0 used but not defined$/);
    }
  });

  it('refuses by name a text that begins inside a block: it is read on its own, not as the end of the text before', () => {
    const inside = ': the text begins inside a block, and a text read after a catalogue already taken must begin with palette, part, scaffold, fallback or species';
    expect(thrown('# more of the torso\n\nframe walk anchor=0,0\n1\n')).toBe(`line 3: frame outside a part${inside}`);
    expect(thrown('11\n')).toBe(`line 1: pixel row outside a frame${inside}`);
    expect(thrown('layer flow\n1\n')).toBe(`line 1: layer outside a frame${inside}`);
    expect(thrown('pose walk\nentry torso 0 rest 0 0\n')).toBe(`line 1: pose outside a scaffold${inside}`);
    expect(thrown('entry torso 0 rest 0 0\n')).toBe(`line 1: entry outside a pose${inside}`);
    expect(thrown('colour 2 ff0000\n')).toBe(`line 1: colour outside a palette${inside}`);
    // Once the text has begun a block of its own, a line outside one is told as in any text.
    expect(thrown(`fallback fish ${TORSO}\nframe walk anchor=0,0\n1\n`)).toBe('line 2: frame outside a part');
    // A text read alone is told as it always was.
    expect(() => parseCatalogueText('frame walk anchor=0,0\n1\n')).toThrow(/^line 1: frame outside a part$/);
  });
});
