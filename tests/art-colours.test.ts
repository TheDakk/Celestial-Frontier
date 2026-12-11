import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { catalogueReader, colourTable, parseCatalogueText } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';
import { checkPack, formatReport } from '../tools/check-pack.mjs';
import { testCatalogue, testCountsPackText, testGrowthCatalogue, testGrowthPackText, testPartsText, testSpeciesCatalogue, testSpeciesPackText } from '@cf/art-testparts';

// The placeholder catalogues, held to what they were while a palette's colours were a list as long as its highest
// number: every field but the colours by a hash recorded then, and the colours by the placeholder texts themselves.

/** A catalogue without its colours, as one line: maps as their entries in order, pixels as numbers. */
function withoutColours(catalogue: Catalogue): string {
  const plain = (_key: string, value: unknown): unknown =>
    value instanceof Map ? { map: [...value] } : value instanceof Uint8Array ? { pixels: Buffer.from(value).toString('hex') } : value;
  const { colours, ...palette } = catalogue.palette;
  expect(colours).toBeDefined();
  return createHash('sha256').update(JSON.stringify({ ...catalogue, palette }, plain)).digest('hex');
}
/** The colours a text defines, read from its `colour` lines alone: the number and 0xRRGGBB of each, in the text's order. */
const coloursOf = (text: string): [number, number][] => [...text.matchAll(/^colour (\d+) ([0-9a-fA-F]{6})\s*$/gm)].map((m) => [Number(m[1]), parseInt(m[2] as string, 16)]);

const CASES: readonly { name: string; texts: readonly string[]; made: () => Catalogue; hash: string }[] = [
  { name: 'the placeholder pack', texts: [testPartsText()], made: testCatalogue, hash: '09ba5c15921dc18b1403e4c3b56a63936848437ddf2c959371ab51f50909b2c8' },
  { name: 'with its species', texts: [testPartsText(), testSpeciesPackText()], made: testSpeciesCatalogue, hash: '4284a93a4e04a24ab3944f190f97ddfcf72c0c2afff800d8f709f2ec05d0946c' },
  { name: 'with its growth forms', texts: [testPartsText(), testGrowthPackText()], made: testGrowthCatalogue, hash: 'b12c6351ebf198d556802b9f74f8f61a6ef125efd15b2b527e62f8c3a66112fe' },
  { name: 'the counts pack', texts: [testCountsPackText()], made: () => parseCatalogueText(testCountsPackText()), hash: 'ec0b0471e4a41dfdf3cb5f9e489543b90805c00b8b32f549658ac9e772a51689' },
];

describe('the placeholder catalogues', () => {
  it.each(CASES)('$name: every field but the colours is what it was, read whole and read text by text', ({ texts, made, hash }) => {
    expect(withoutColours(made())).toBe(hash);
    const reader = catalogueReader();
    for (const text of texts) reader.add(text);
    expect(withoutColours(reader.catalogue())).toBe(hash);
  });

  it.each(CASES)('$name: its colours are the colours its texts define, each under its own number, and no other number is a colour', ({ texts, made }) => {
    const defined = texts.flatMap(coloursOf);
    expect(defined.length).toBeGreaterThan(0);
    const reader = catalogueReader();
    for (const text of texts) reader.add(text);
    for (const { palette } of [made(), reader.catalogue()]) {
      expect([...palette.colours]).toEqual(defined);
      expect(palette.colours.size).toBe(defined.length);
      const highest = Math.max(...defined.map(([number]) => number));
      for (let number = 0; number <= highest + 2; number++) {
        const held = defined.find(([n]) => n === number);
        expect(palette.colours.get(number), String(number)).toBe(held?.[1]);
      }
    }
  });

  it('every ramp of the placeholder palette is shown in the colours its numbers name in the text', () => {
    const byNumber = new Map(coloursOf(testPartsText()));
    const { palette } = testCatalogue();
    const names = Object.keys(palette.ramps);
    expect(names.length).toBeGreaterThan(10);
    for (const name of names) {
      const { table } = colourTable(palette, { primary: name, accent: name, underside: name, iris: name, bone: name });
      const wanted = (palette.ramps[name] as readonly number[]).map((number) => byNumber.get(number));
      for (const first of [1, 5, 9, 17, 21]) expect(table.slice(first, first + 4), name).toEqual(wanted);
    }
    const settings = [palette.eye, palette.eyeHighlight, palette.glow, palette.outline].map((number) => byNumber.get(number));
    expect(colourTable(palette, { primary: 'c0', accent: 'c0', underside: 'c0', iris: 'c0' }).table.slice(13, 17)).toEqual(settings);
  });
});

describe('the pack checker\'s summary of a palette', () => {
  it('says one more than its highest colour number, as it did while the colours were a list by number', () => {
    const report = checkPack('palette\ncolour 0 000000\ncolour 7 ffffff\ncolour 15259 123456\n');
    expect(report.summary?.colours).toBe(15260);
    expect(formatReport(report)).toContain('palette colours: 15260, ramps: 0');
    expect(checkPack('palette\n').summary?.colours).toBe(0);
    expect(checkPack('palette\ncolour 0 000000\ncolour 1 ffffff\n').summary?.colours).toBe(2);
  });
});
