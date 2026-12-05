import { afterEach, describe, expect, it, vi } from 'vitest';
import { fmtBig, galaxyDescriptor, planetDescriptor } from '@cf/domain-descriptors';
import { civilization } from '@cf/domain-ecology';
import { HOME_GAL_SEED } from '@cf/domain-worldconfig';
import { galaxiesInCell, systemFor } from '@cf/domain-worldgen';

// LEGACY celestial-frontier.html, v1.8.9: a count under a million, a galaxy's diameter and a civilization's local
// year were written by `toLocaleString()` with no language named, so the device's own language chose the form:
// "105,700" in English, "105.700" in Danish and German, "105 700" in Norwegian, "1,05,700" in Indian English.
// Rule 2 says a seed's results are the same on every device, so the three texts are written in one form, the one
// the fixtures were recorded in: a comma between thousands and no decimals.

/** A device's language, and what it writes for 1234.5 and for 105700 when left to itself. */
const DEVICES: ReadonlyArray<readonly [language: string, small: string, large: string]> = [
  ['en-US', '1,234.5', '105,700'],
  ['da', '1.234,5', '105.700'],
  ['nb', '1 234,5', '105 700'],
  ['cy', '1,234.5', '105,700'],
  ['de', '1.234,5', '105.700'],
  ['en-IN', '1,234.5', '1,05,700'],
];

/** Makes every `toLocaleString` of a number that names no language answer as a device of this language does. */
function device(language: string): void {
  const own = new Intl.NumberFormat(language);
  const named = Number.prototype.toLocaleString;
  vi.spyOn(Number.prototype, 'toLocaleString').mockImplementation(function (this: number, locales?: unknown, options?: unknown) {
    return locales === undefined ? own.format(Number(this)) : named.call(this, locales as never, options as never);
  });
}

type Row = readonly [string, string, ...unknown[]];
const row = (rows: readonly Row[], label: string): string | undefined => rows.find(([key]) => key === label)?.[1];
const HOME = { x: 90, y: -60, size: 78, sp: 0, tilt: 0.62, rot: 0.5, seed: HOME_GAL_SEED, home: true };
/** The Diameter row of a galaxy already measured at this many light-years. */
const diameter = (dia: number): string | undefined =>
  row(galaxyDescriptor({ ...HOME, seed: 7, home: false, _stats: { stars: 2e11, planets: 3e11, dia, mass: 1e12 } } as never).rows as never, 'Diameter');
/** The Local year row of a planet of a star. */
const localYear = (star: number, planet: number): string | undefined => {
  const sys = systemFor(star);
  const pl = (sys.planets ?? [])[planet]!;
  return row(planetDescriptor(pl.P as never, sys, pl).rows as never, 'Local year');
};
/** A civilization's year label, the generator's six draws given. */
const yearLabel = (draws: readonly number[]): string | undefined => {
  let at = 0;
  return civilization({ seed: 555 }, null, 'temperate', { level: 'Abundant complex biosphere', key: 'complex' }, () => draws[at++] ?? 0).yearLabel;
};

describe('the numbers of the survey card are written in one form on every device', () => {
  afterEach(() => vi.restoreAllMocks());

  it('the instrument is real: inside the test each device writes a number in its own form', () => {
    for (const [language, small, large] of DEVICES) {
      device(language);
      expect([language, (1234.5).toLocaleString(), (105700).toLocaleString()]).toEqual([language, small, large]);
      vi.restoreAllMocks();
    }
    // The forms differ, so a text left to the device differs too.
    expect(new Set(DEVICES.map(([, , large]) => large)).size).toBe(4);
  });

  for (const [language] of DEVICES) {
    describe(`on a device set to ${language}`, () => {
      it('a count under a million has a comma between thousands and no decimals', () => {
        device(language);
        expect([0, 7, 999, 999.4, 999.5, 1000, 1234.5, 105700, 999999].map(fmtBig))
          .toEqual(['0', '7', '999', '999', '1,000', '1,000', '1,235', '105,700', '999,999']);
        // From a million up the text was never the device's.
        expect([1e6, 3.4e7, 2.5e9, 2e11, 1.5e12].map(fmtBig)).toEqual(['1 million', '34 million', '2.5 billion', '200 billion', '1.5 trillion']);
        // No galaxy has a negative count; the function still answers as it did in English.
        expect([-7, -1234, -105700.2, NaN].map(fmtBig)).toEqual(['-7', '-1,234', '-105,700', 'NaN']);
      });

      it('a galaxy\'s diameter has a comma between thousands and no decimals', () => {
        device(language);
        expect(row(galaxyDescriptor(HOME as never).rows as never, 'Diameter')).toBe('~100,000 light-years');
        expect(galaxiesInCell(-6, 4).slice(0, 3).map((galaxy) => row(galaxyDescriptor(galaxy as never).rows as never, 'Diameter')))
          .toEqual(['~68,495 light-years', '~31,143 light-years', '~72,565 light-years']);
        expect([0, 999, 1000, 2835.2, 105700, 1234567, 12345678.9].map(diameter)).toEqual([
          '~0 light-years', '~999 light-years', '~1,000 light-years', '~2,835 light-years', '~105,700 light-years',
          '~1,234,567 light-years', '~12,345,679 light-years',
        ]);
      });

      it('a civilization\'s local year has a comma between thousands', () => {
        device(language);
        // The least and the greatest year the generator can draw.
        expect(yearLabel([0, 0, 0, 0, 0, 0])).toBe('Local year ~1,000');
        expect(yearLabel([0, 0.9999, 0.9999, 0.9999, 0, 0])).toBe('Local year ~39,999');
        expect([localYear(19, 1), localYear(19, 2), localYear(69, 2), localYear(215, 0)]).toEqual(['~33,351', '~4,013', '~2,850', '~16,679']);
      });
    });
  }
});
