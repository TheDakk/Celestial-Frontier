import { describe, expect, it } from 'vitest';
import { parseCatalogueText } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';

const PALETTE = 'palette\ncolour 0 000000\ncolour 1 ffffff\ncolour 5 0000ff\nramp r 0 1 1 0\noutline 1\neye 1\neyeHighlight 5\nglow 5\n';
const TORSO = 'quadruped/torso/sturdy/medium/v0';
const HEAD = 'quadruped/head/h0/medium/v0';
const part = (id: string, pixel = '1'): string => `part ${id}\nframe rest anchor=0,0\n${pixel}\n`;
const SCAFFOLD = 'scaffold quadruped/sturdy/medium origin=0,0\npose rest\nentry torso 0 rest 0 0\n';
const SPECIES = 'species civet quadruped medium legs=4 eyes=2 iris=0 tail=1';
const FIRST = `${PALETTE}\n${part(TORSO)}\n${SCAFFOLD}\nfallback quadruped ${TORSO}\n${SPECIES}\n`;
const first = (): Catalogue => parseCatalogueText(FIRST);

const thrown = (text: string, base: Catalogue): string => {
  try {
    parseCatalogueText(text, base);
  } catch (e) {
    return (e as Error).message;
  }
  return 'did not throw';
};

describe('parseCatalogueText: a text read against a catalogue already taken', () => {
  it('gives the catalogue of the two texts joined', () => {
    const second = `palette\ncolour 2 ff0000\nramp s 0 2 5 1\nglow 2\n\n${part(HEAD, '2')}\nfallback fish ${TORSO}\nspecies otter quadruped medium legs=4 eyes=2 iris=1 tail=1 eyeHighlight=5\n`;
    expect(parseCatalogueText(second, first())).toEqual(parseCatalogueText(`${FIRST}\n${second}`));
    // Read against a catalogue that was itself read against one: three texts, each read once.
    const third = `${part('quadruped/tail/t0/medium/v0', '3')}\npalette\nramp t 2 2 2 2\noutline 2\n`;
    expect(parseCatalogueText(third, parseCatalogueText(second, first()))).toEqual(parseCatalogueText(`${FIRST}\n${second}\n${third}`));
    expect(parseCatalogueText('', first())).toEqual(first());
  });

  it('refuses a second definition of what the catalogue holds, in the words and with the line of the text itself', () => {
    expect(thrown(`# two\n${part(HEAD)}\n${part(TORSO)}`, first())).toBe(`line 6: duplicate id ${TORSO}`);
    expect(thrown(SCAFFOLD, first())).toBe('line 1: duplicate id quadruped/sturdy/medium');
    expect(thrown(`${part('quadruped/torso/lean/medium/v0')}\nfallback quadruped quadruped/torso/lean/medium/v0\n`, first())).toBe('line 5: duplicate fallback quadruped medium');
    expect(thrown(`\n${SPECIES}\n`, first())).toBe('line 2: duplicate species civet');
    expect(thrown('palette\nramp r 1 1 1 1\n', first())).toBe('line 2: duplicate ramp r');
    expect(thrown('palette\ncolour 2 ff0000\ncolour 5 00ff00\n', first())).toBe('line 3: duplicate colour 5');
  });

  it('looks in the catalogue and in the text for what a line needs, and refuses what neither holds', () => {
    // A stand-in whose part the catalogue holds; a ramp and a species highlight of the catalogue's colours.
    const taken = parseCatalogueText(`fallback fish ${TORSO}\npalette\nramp s 5 5 0 1\neye 5\nspecies otter quadruped medium legs=4 eyes=2 iris=1 tail=1 eyeHighlight=5\n`, first());
    expect(taken.fallbacks.get('fish/medium')).toBe(TORSO);
    expect(taken.palette.ramps['s']).toEqual([5, 5, 0, 1]);
    expect(taken.species.get('otter')!.eyeHighlight).toBe(5);
    expect(thrown(`fallback fish ${HEAD}\n`, first())).toBe(`fallback fish medium: part ${HEAD} missing or has no rest frame`);
    // Colours 2 to 4 sit between the catalogue's colours and were never defined.
    expect(thrown('palette\nramp s 0 1 3 5\n', first())).toBe('palette: colour 3 used but not defined');
    expect(thrown('palette\nglow 4\n', first())).toBe('palette: colour 4 used but not defined');
    expect(thrown('species otter quadruped medium legs=4 eyes=2 iris=1 tail=1 eyeHighlight=2\n', first())).toBe('species otter line 1: eyeHighlight colour 2 is not defined');
    // The gap stays a gap in the catalogue read from two texts, too.
    expect(thrown('palette\nglow 4\n', parseCatalogueText('palette\ncolour 7 070707\n', first()))).toBe('palette: colour 4 used but not defined');
  });

  it('keeps each single palette setting the text does not give, and takes the ones it gives', () => {
    const { palette } = parseCatalogueText('palette\ncolour 2 ff0000\nglow 2\n', first());
    expect([palette.outline, palette.eye, palette.eyeHighlight, palette.glow]).toEqual([1, 1, 5, 2]);
    expect(palette.colours).toEqual([0x000000, 0xffffff, 0xff0000, 0, 0, 0x0000ff]);
  });

  it('never changes the catalogue it was given, taken or refused', () => {
    const base = first();
    parseCatalogueText(`palette\ncolour 2 ff0000\nramp s 0 2 5 1\noutline 0\neye 0\neyeHighlight 0\nglow 0\n${part(HEAD)}\n${SCAFFOLD.replace('sturdy', 'lean')}\nfallback fish ${TORSO}\nspecies otter quadruped medium legs=4 eyes=2 iris=1 tail=1\n`, base);
    expect(base).toEqual(first());
    // Each line is taken before the last one refuses the text.
    for (const setting of ['outline', 'eye', 'eyeHighlight', 'glow']) {
      expect(thrown(`palette\ncolour 2 ff0000\nramp s 0 2 5 1\n${setting} 0\n${part(HEAD)}\n${SCAFFOLD.replace('sturdy', 'lean')}\nfallback fish ${TORSO}\nspecies otter quadruped medium legs=4 eyes=2 iris=1 tail=1\npart nonsense\n`, base), setting).toBe('part nonsense: bad id');
      expect(base, setting).toEqual(first());
    }
    // Colour 2 was in the refused text only: a later text still cannot use it.
    expect(thrown('palette\nglow 2\n', base)).toBe('palette: colour 2 used but not defined');
  });

  it('refuses by name a text that begins inside a block: it is read on its own, not as the end of the text before', () => {
    const inside = ': the text begins inside a block, and a text read after a catalogue already taken must begin with palette, part, scaffold, fallback or species';
    expect(thrown('# more of the torso\n\nframe walk anchor=0,0\n1\n', first())).toBe(`line 3: frame outside a part${inside}`);
    expect(thrown('11\n', first())).toBe(`line 1: pixel row outside a frame${inside}`);
    expect(thrown('layer flow\n1\n', first())).toBe(`line 1: layer outside a frame${inside}`);
    expect(thrown('pose walk\nentry torso 0 rest 0 0\n', first())).toBe(`line 1: pose outside a scaffold${inside}`);
    expect(thrown('entry torso 0 rest 0 0\n', first())).toBe(`line 1: entry outside a pose${inside}`);
    expect(thrown('colour 2 ff0000\n', first())).toBe(`line 1: colour outside a palette${inside}`);
    // Once the text has begun a block of its own, a line outside one is told as in any text.
    expect(thrown(`fallback fish ${TORSO}\nframe walk anchor=0,0\n1\n`, first())).toBe('line 2: frame outside a part');
    // A text read alone is told as it always was.
    expect(() => parseCatalogueText('frame walk anchor=0,0\n1\n')).toThrow(/^line 1: frame outside a part$/);
  });
});
